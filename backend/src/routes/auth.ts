import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { normalizeEmail, type UserRole } from "@voxly/logica";
import type { AppEnv } from "../config/env.js";
import {
  extractCookieValue,
  serializeClearSessionCookie,
  serializeSessionCookie,
  signSessionJwt,
  verifySessionJwt
} from "../lib/jwt.js";
import { getPrismaClient } from "../lib/prisma.js";

const DirectGoogleLoginSchema = z.object({
  email: z.string().email("Formato de correo inválido"),
  nombre: z.string().optional(),
  avatarUrl: z.string().url().optional()
});

function isRealGoogleOAuthConfigured(env: AppEnv): boolean {
  return (
    Boolean(env.GOOGLE_CLIENT_ID) &&
    !env.GOOGLE_CLIENT_ID.includes("OPCIONAL_EN_DEV") &&
    Boolean(env.GOOGLE_CLIENT_SECRET) &&
    !env.GOOGLE_CLIENT_SECRET.includes("OPCIONAL_EN_DEV")
  );
}

/**
 * Rutas de Autenticación Google OAuth con Ruteo Invisible (Opción A):
 * - Sin registro público y sin botón "Soy Admin".
 * - SUPER_ADMIN -> /admin
 * - DUENO / ENCARGADO (activos) -> /dashboard
 * - Suspendido -> /login?error=suspended
 * - No registrado -> /login?error=unauthorized
 */
export async function registerAuthRoutes(
  app: FastifyInstance,
  env: AppEnv
): Promise<void> {
  const prisma = getPrismaClient();
  const isProd = env.NODE_ENV === "production";

  async function verifyWhitelistAndIssueJwt(input: {
    rawEmail: string;
    nombre?: string | undefined;
    avatarUrl?: string | undefined;
  }): Promise<
    | {
        ok: true;
        token: string;
        redirectPath: "/admin" | "/dashboard";
        user: {
          id: string;
          email: string;
          nombre: string;
          rol: UserRole;
          organizacionId: string | null;
          sucursalId: string | null;
        };
      }
    | {
        ok: false;
        reason: "unauthorized" | "suspended";
      }
  > {
    const email = normalizeEmail(input.rawEmail);

    const usuario = await prisma.usuario.findUnique({
      where: { email },
      include: {
        organizacion: true,
        sucursal: true
      }
    });

    // 1. Si no existe en la Lista Blanca o está desactivado -> Bloqueo inmediato sin crear usuario
    if (!usuario || !usuario.activo) {
      return { ok: false, reason: "unauthorized" };
    }

    // 2. Si es DUENO o ENCARGADO, verificamos Kill Switch Global y Kill Switch por Sucursal
    if (usuario.rol === "DUENO" || usuario.rol === "ENCARGADO") {
      if (!usuario.organizacion || !usuario.organizacion.activo) {
        return { ok: false, reason: "suspended" };
      }
      if (
        usuario.rol === "ENCARGADO" &&
        (!usuario.sucursal || !usuario.sucursal.activo)
      ) {
        return { ok: false, reason: "suspended" };
      }
    }

    // 3. Actualiza ultimo_acceso_at y metadatos de Google
    await prisma.usuario.update({
      where: { id: usuario.id },
      data: {
        ultimo_acceso_at: new Date(),
        ...(input.avatarUrl ? { avatar_url: input.avatarUrl } : {}),
        ...(input.nombre && input.nombre.trim().length > 0 && usuario.nombre === email
          ? { nombre: input.nombre.trim() }
          : {})
      }
    });

    const token = signSessionJwt(
      {
        sub: usuario.id,
        email: usuario.email,
        nombre: usuario.nombre,
        rol: usuario.rol,
        organizacionId: usuario.organizacion_id,
        sucursalId: usuario.sucursal_id
      },
      env.SESSION_SECRET
    );

    const redirectPath =
      usuario.rol === "SUPER_ADMIN" ? "/admin" : "/dashboard";

    return {
      ok: true,
      token,
      redirectPath,
      user: {
        id: usuario.id,
        email: usuario.email,
        nombre: usuario.nombre,
        rol: usuario.rol,
        organizacionId: usuario.organizacion_id,
        sucursalId: usuario.sucursal_id
      }
    };
  }

  // 1. GET /auth/google — Inicia flujo OAuth 2.0 con Google (o handshake local de desarrollo)
  app.get("/auth/google", async (request, reply) => {
    const query = request.query as { email?: string };

    if (isRealGoogleOAuthConfigured(env) && !query.email) {
      const googleAuthUrl = new URL(
        "https://accounts.google.com/o/oauth2/v2/auth"
      );
      googleAuthUrl.searchParams.set("client_id", env.GOOGLE_CLIENT_ID);
      googleAuthUrl.searchParams.set("redirect_uri", env.GOOGLE_CALLBACK_URL);
      googleAuthUrl.searchParams.set("response_type", "code");
      googleAuthUrl.searchParams.set("scope", "openid email profile");
      googleAuthUrl.searchParams.set("prompt", "select_account");
      return reply.redirect(googleAuthUrl.toString());
    }

    const defaultEmail =
      env.SUPER_ADMIN_EMAILS.split(",")[0]?.trim() || env.SUPER_ADMIN_EMAIL;
    const targetEmail = query.email ?? defaultEmail;
    const result = await verifyWhitelistAndIssueJwt({ rawEmail: targetEmail });

    if (!result.ok) {
      return reply
        .header("Set-Cookie", serializeClearSessionCookie(isProd))
        .redirect(`${env.FRONTEND_URL}/login?error=${result.reason}`);
    }

    return reply
      .header("Set-Cookie", serializeSessionCookie(result.token, isProd))
      .redirect(`${env.FRONTEND_URL}${result.redirectPath}`);
  });

  // 2. GET /auth/google/callback — Callback oficial OAuth 2.0 de Google
  app.get("/auth/google/callback", async (request, reply) => {
    const query = request.query as { code?: string; error?: string; email?: string };

    if (query.error) {
      return reply.redirect(`${env.FRONTEND_URL}/login?error=unauthorized`);
    }

    let verifiedEmail: string | null = null;
    let verifiedName: string | undefined;
    let verifiedPicture: string | undefined;

    if (query.code && isRealGoogleOAuthConfigured(env)) {
      try {
        const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            code: query.code,
            client_id: env.GOOGLE_CLIENT_ID,
            client_secret: env.GOOGLE_CLIENT_SECRET,
            redirect_uri: env.GOOGLE_CALLBACK_URL,
            grant_type: "authorization_code"
          }).toString()
        });

        if (tokenRes.ok) {
          const tokenData = (await tokenRes.json()) as { access_token?: string };
          if (tokenData.access_token) {
            const profileRes = await fetch(
              "https://www.googleapis.com/oauth2/v3/userinfo",
              {
                headers: { Authorization: `Bearer ${tokenData.access_token}` }
              }
            );
            if (profileRes.ok) {
              const profile = (await profileRes.json()) as {
                email?: string;
                email_verified?: boolean;
                name?: string;
                picture?: string;
              };
              if (profile.email && profile.email_verified) {
                verifiedEmail = profile.email;
                verifiedName = profile.name;
                verifiedPicture = profile.picture;
              }
            }
          }
        }
      } catch {
        return reply.redirect(`${env.FRONTEND_URL}/login?error=unauthorized`);
      }
    } else if (env.NODE_ENV !== "production" && query.email) {
      verifiedEmail = query.email;
    }

    if (!verifiedEmail) {
      return reply.redirect(`${env.FRONTEND_URL}/login?error=unauthorized`);
    }

    const result = await verifyWhitelistAndIssueJwt({
      rawEmail: verifiedEmail,
      nombre: verifiedName,
      avatarUrl: verifiedPicture
    });

    if (!result.ok) {
      return reply
        .header("Set-Cookie", serializeClearSessionCookie(isProd))
        .redirect(`${env.FRONTEND_URL}/login?error=${result.reason}`);
    }

    return reply
      .header("Set-Cookie", serializeSessionCookie(result.token, isProd))
      .redirect(`${env.FRONTEND_URL}${result.redirectPath}`);
  });

  // 3. POST /auth/google/login — Autenticación JSON para el botón "Continuar con Google"
  app.post("/auth/google/login", async (request, reply) => {
    const parsed = DirectGoogleLoginSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        status: "error",
        code: "INVALID_EMAIL",
        message: "Debes proporcionar un correo de Google válido."
      });
    }

    const result = await verifyWhitelistAndIssueJwt({
      rawEmail: parsed.data.email,
      nombre: parsed.data.nombre,
      avatarUrl: parsed.data.avatarUrl
    });

    if (!result.ok) {
      return reply
        .code(403)
        .header("Set-Cookie", serializeClearSessionCookie(isProd))
        .send({
          status: "error",
          code:
            result.reason === "suspended"
              ? "TENANT_SUSPENDED"
              : "UNAUTHORIZED_WHITELIST",
          reason: result.reason,
          redirectUrl: `/login?error=${result.reason}`,
          message:
            result.reason === "suspended"
              ? "El acceso de tu organización o sucursal se encuentra suspendido temporalmente (Kill Switch activo)."
              : "Tu cuenta de Google no figura en la Lista Blanca autorizada de Voxly."
        });
    }

    return reply
      .code(200)
      .header("Set-Cookie", serializeSessionCookie(result.token, isProd))
      .send({
        status: "ok",
        redirectUrl: result.redirectPath,
        user: result.user
      });
  });

  // 4. GET /auth/whitelist-preview (Solo en desarrollo local para el selector de cuentas Google)
  app.get("/auth/whitelist-preview", async (_request, reply) => {
    if (env.NODE_ENV === "production") {
      return reply.code(404).send({ status: "error" });
    }

    const usuarios = await prisma.usuario.findMany({
      orderBy: [{ rol: "asc" }, { createdAt: "desc" }],
      include: {
        organizacion: {
          select: {
            id: true,
            nombre: true,
            rubro: true,
            activo: true
          }
        },
        sucursal: {
          select: {
            id: true,
            nombre: true,
            activo: true
          }
        }
      }
    });

    return reply.send({
      status: "ok",
      oauthMode: isRealGoogleOAuthConfigured(env)
        ? "google_cloud"
        : "local_whitelist_handshake",
      accounts: usuarios.map((u) => ({
        email: u.email,
        nombre: u.nombre,
        rol: u.rol,
        activo: u.activo,
        organizacionNombre: u.organizacion?.nombre ?? null,
        organizacionActiva: u.organizacion?.activo ?? null,
        sucursalNombre: u.sucursal?.nombre ?? null,
        sucursalActiva: u.sucursal?.activo ?? null
      }))
    });
  });

  // 5. GET /auth/me — Verifica la sesión actual desde la cookie HttpOnly y valida Kill Switch en vivo
  app.get("/auth/me", async (request, reply) => {
    const token = extractCookieValue(request.headers.cookie);
    if (!token) {
      return reply.code(401).send({
        status: "error",
        code: "UNAUTHENTICATED",
        message: "No hay sesión activa."
      });
    }

    const payload = verifySessionJwt(token, env.SESSION_SECRET);
    if (!payload) {
      return reply
        .code(401)
        .header("Set-Cookie", serializeClearSessionCookie(isProd))
        .send({
          status: "error",
          code: "INVALID_SESSION",
          message: "Sesión inválida o expirada."
        });
    }

    const usuario = await prisma.usuario.findUnique({
      where: { id: payload.sub },
      include: {
        organizacion: {
          include: {
            sucursales: {
              orderBy: [{ es_casa_matriz: "desc" }, { createdAt: "asc" }]
            }
          }
        },
        sucursal: true
      }
    });

    if (!usuario || !usuario.activo) {
      return reply
        .code(403)
        .header("Set-Cookie", serializeClearSessionCookie(isProd))
        .send({
          status: "error",
          code: "UNAUTHORIZED_WHITELIST",
          reason: "unauthorized"
        });
    }

    if (usuario.rol === "DUENO" || usuario.rol === "ENCARGADO") {
      if (!usuario.organizacion || !usuario.organizacion.activo) {
        return reply
          .code(403)
          .header("Set-Cookie", serializeClearSessionCookie(isProd))
          .send({
            status: "error",
            code: "TENANT_SUSPENDED",
            reason: "suspended"
          });
      }
      if (
        usuario.rol === "ENCARGADO" &&
        (!usuario.sucursal || !usuario.sucursal.activo)
      ) {
        return reply
          .code(403)
          .header("Set-Cookie", serializeClearSessionCookie(isProd))
          .send({
            status: "error",
            code: "BRANCH_SUSPENDED",
            reason: "suspended"
          });
      }
    }

    return reply.send({
      status: "ok",
      user: {
        id: usuario.id,
        email: usuario.email,
        nombre: usuario.nombre,
        avatarUrl: usuario.avatar_url,
        rol: usuario.rol,
        organizacionId: usuario.organizacion_id,
        sucursalId: usuario.sucursal_id,
        organizacion: usuario.organizacion
          ? {
              id: usuario.organizacion.id,
              nombre: usuario.organizacion.nombre,
              slug: usuario.organizacion.slug,
              rubro: usuario.organizacion.rubro,
              plan: usuario.organizacion.plan,
              moneda: usuario.organizacion.moneda,
              zonaHoraria: usuario.organizacion.zona_horaria,
              activo: usuario.organizacion.activo,
              sucursales: usuario.organizacion.sucursales.map((s) => ({
                id: s.id,
                nombre: s.nombre,
                ciudad: s.ciudad,
                esCasaMatriz: s.es_casa_matriz,
                activo: s.activo,
                whatsappConectado: s.whatsapp_conectado,
                evolutionInstance: s.evolution_instance
              }))
            }
          : null
      }
    });
  });

  // 6. POST /auth/logout — Destruye la cookie HttpOnly
  app.post("/auth/logout", async (_request, reply) => {
    return reply
      .header("Set-Cookie", serializeClearSessionCookie(isProd))
      .send({ status: "ok" });
  });
}
