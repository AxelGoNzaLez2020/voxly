import { randomBytes, timingSafeEqual } from "node:crypto";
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
import {
  checkPinRateLimit,
  clearPinFailedAttempts,
  recordPinFailedAttempt,
  verifyOperationalPinAsync
} from "../lib/pin-crypto.js";
import { getPrismaClient } from "../lib/prisma.js";

const DirectGoogleLoginSchema = z.object({
  email: z.string().email("Formato de correo inválido"),
  nombre: z.string().optional(),
  avatarUrl: z.string().url().optional()
});

const PinLoginSchema = z.object({
  codigo_acceso: z
    .string()
    .min(2, "Ingresa el código corto de la sucursal")
    .max(40),
  rol_operativo: z.enum(["CAJA", "COCINA"]),
  pin: z.string().regex(/^\d{4,6}$/, "El PIN debe tener 4 dígitos numéricos")
});

const OAUTH_STATE_COOKIE = "voxly_oauth_state";

function serializeOAuthStateCookie(
  value: string,
  isProduction: boolean,
  maxAgeSeconds: number
): string {
  return [
    `${OAUTH_STATE_COOKIE}=${encodeURIComponent(value)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAgeSeconds}`,
    ...(isProduction ? ["Secure"] : [])
  ].join("; ");
}

function readCookie(header: string | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const [rawKey, ...rest] = part.trim().split("=");
    if (rawKey === name) return decodeURIComponent(rest.join("="));
  }
  return null;
}

function sameSecret(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
}

function isRealGoogleOAuthConfigured(env: AppEnv): boolean {
  return (
    Boolean(env.GOOGLE_CLIENT_ID) &&
    !env.GOOGLE_CLIENT_ID.includes("OPCIONAL_EN_DEV") &&
    Boolean(env.GOOGLE_CLIENT_SECRET) &&
    !env.GOOGLE_CLIENT_SECRET.includes("OPCIONAL_EN_DEV")
  );
}

/**
 * Rutas de Autenticación:
 * 1. Google OAuth Whitelist con Ruteo Invisible (SUPER_ADMIN -> /admin, DUENO/ENCARGADO -> /dashboard)
 * 2. Acceso Operativo por PIN (/acceso-pin) con Rate Limiting estricto (5 intentos / 15 min) y alcance mínimo (PIN_CAJA -> /caja, PIN_COCINA -> /cocina)
 */
export async function registerAuthRoutes(
  app: FastifyInstance,
  env: AppEnv
): Promise<void> {
  const prisma = getPrismaClient();
  const isProd = env.NODE_ENV === "production";
  // Entrar indicando solo un correo (sin pasar por Google) es un atajo para
  // probar en la compu de desarrollo. En producción queda bloqueado: solo se
  // entra con Google real (con verificación de identidad) o con PIN.
  const devEmailLoginAllowed = !isProd;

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

    if (!usuario || !usuario.activo) {
      return { ok: false, reason: "unauthorized" };
    }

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

    await prisma.usuario.update({
      where: { id: usuario.id },
      data: {
        ultimo_acceso_at: new Date(),
        ...(input.avatarUrl ? { avatar_url: input.avatarUrl } : {}),
        ...(input.nombre &&
        input.nombre.trim().length > 0 &&
        usuario.nombre === email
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

  // 1. GET /auth/google
  app.get("/auth/google", async (request, reply) => {
    const query = request.query as { email?: string };

    if (isRealGoogleOAuthConfigured(env) && !query.email) {
      const state = randomBytes(24).toString("base64url");
      const googleAuthUrl = new URL(
        "https://accounts.google.com/o/oauth2/v2/auth"
      );
      googleAuthUrl.searchParams.set("client_id", env.GOOGLE_CLIENT_ID);
      googleAuthUrl.searchParams.set("redirect_uri", env.GOOGLE_CALLBACK_URL);
      googleAuthUrl.searchParams.set("response_type", "code");
      googleAuthUrl.searchParams.set("scope", "openid email profile");
      googleAuthUrl.searchParams.set("prompt", "select_account");
      googleAuthUrl.searchParams.set("state", state);
      return reply
        .header("Set-Cookie", serializeOAuthStateCookie(state, isProd, 600))
        .redirect(googleAuthUrl.toString());
    }

    if (!devEmailLoginAllowed) {
      return reply.redirect(`${env.FRONTEND_URL}/login?error=unauthorized`);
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

  // 2. GET /auth/google/callback
  app.get("/auth/google/callback", async (request, reply) => {
    const query = request.query as {
      code?: string;
      error?: string;
      email?: string;
      state?: string;
    };

    const clearStateCookie = serializeOAuthStateCookie("", isProd, 0);

    if (query.error) {
      return reply
        .header("Set-Cookie", clearStateCookie)
        .redirect(`${env.FRONTEND_URL}/login?error=unauthorized`);
    }

    if (query.code && isRealGoogleOAuthConfigured(env)) {
      // Protección contra sesiones forzadas: el "state" que volvió de Google
      // tiene que ser el mismo que guardamos al mandar a la persona a Google.
      const expectedState = readCookie(
        request.headers.cookie,
        OAUTH_STATE_COOKIE
      );
      if (
        !expectedState ||
        !query.state ||
        !sameSecret(expectedState, query.state)
      ) {
        return reply
          .header("Set-Cookie", clearStateCookie)
          .redirect(`${env.FRONTEND_URL}/login?error=unauthorized`);
      }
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
          const tokenData = (await tokenRes.json()) as {
            access_token?: string;
          };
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
    } else if (devEmailLoginAllowed && query.email) {
      verifiedEmail = query.email;
    }

    if (!verifiedEmail) {
      return reply
        .header("Set-Cookie", clearStateCookie)
        .redirect(`${env.FRONTEND_URL}/login?error=unauthorized`);
    }

    const result = await verifyWhitelistAndIssueJwt({
      rawEmail: verifiedEmail,
      nombre: verifiedName,
      avatarUrl: verifiedPicture
    });

    if (!result.ok) {
      return reply
        .header("Set-Cookie", serializeClearSessionCookie(isProd))
        .header("Set-Cookie", clearStateCookie)
        .redirect(`${env.FRONTEND_URL}/login?error=${result.reason}`);
    }

    return reply
      .header("Set-Cookie", serializeSessionCookie(result.token, isProd))
      .header("Set-Cookie", clearStateCookie)
      .redirect(`${env.FRONTEND_URL}${result.redirectPath}`);
  });

  // 3. POST /auth/google/login (protegido contra abuso de intentos por IP)
  app.post(
    "/auth/google/login",
    {
      config: {
        rateLimit: {
          max: env.NODE_ENV === "test" ? 120 : 25,
          timeWindow: "15 minutes"
        }
      }
    },
    async (request, reply) => {
    if (!devEmailLoginAllowed) {
      return reply.code(404).send({
        status: "error",
        code: "NOT_FOUND",
        message: "Ingresá con el botón de Google."
      });
    }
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
              ? "El acceso de tu organización o sucursal se encuentra suspendido temporalmente."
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

  // 4. GET /auth/pin/branch-info?local=CODIGO — Consulta pública segura de nombre de sucursal para /acceso-pin
  app.get(
    "/auth/pin/branch-info",
    // Endpoint público: se limita para que no se puedan barrer códigos de local.
    { config: { rateLimit: { max: env.NODE_ENV === "test" ? 200 : 60, timeWindow: "5 minutes" } } },
    async (request, reply) => {
    const query = request.query as { local?: string };
    const code = (query.local ?? "").trim().toUpperCase();

    if (!code) {
      return reply.code(400).send({
        status: "error",
        code: "MISSING_BRANCH_CODE",
        message: "Ingresa el código de acceso del local."
      });
    }

    const sucursal = await prisma.sucursal.findFirst({
      where: {
        codigo_acceso: {
          equals: code,
          mode: "insensitive"
        }
      },
      include: {
        organizacion: {
          select: {
            nombre: true,
            activo: true
          }
        },
        empleados_pin: {
          where: { activo: true },
          select: { id: true }
        }
      }
    });

    if (!sucursal || !sucursal.activo || !sucursal.organizacion.activo) {
      return reply.code(404).send({
        status: "error",
        code: "BRANCH_NOT_FOUND_OR_INACTIVE",
        message: "Código de local no encontrado o sucursal inactiva."
      });
    }

    return reply.send({
      status: "ok",
      branch: {
        codigoAcceso: sucursal.codigo_acceso,
        sucursalNombre: sucursal.nombre,
        ciudad: sucursal.ciudad,
        organizacionNombre: sucursal.organizacion.nombre,
        restauranteNombre: sucursal.organizacion.nombre,
        hasPinCaja:
          Boolean(sucursal.pin_caja_hash) || sucursal.empleados_pin.length > 0,
        hasPinCocina:
          Boolean(sucursal.pin_cocina_hash) ||
          sucursal.empleados_pin.length > 0
      }
    });
  });

  // 5. POST /auth/pin/login — Autenticación Operativa por PIN Individual de Empleado o PIN General de Puesto (Rate Limit 5 intentos / 15 min)
  app.post("/auth/pin/login", async (request, reply) => {
    const parsed = PinLoginSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        status: "error",
        code: "INVALID_PIN_PAYLOAD",
        message:
          parsed.error.issues[0]?.message ?? "Datos de acceso PIN inválidos."
      });
    }

    const codigo = parsed.data.codigo_acceso.trim().toUpperCase();
    const rolOperativo = parsed.data.rol_operativo;
    const pin = parsed.data.pin.trim();
    const clientIp = request.ip || "127.0.0.1";

    const rateCheck = checkPinRateLimit(clientIp, codigo);
    if (!rateCheck.allowed) {
      return reply.code(429).send({
        status: "error",
        code: "PIN_RATE_LIMIT_EXCEEDED",
        message:
          "Demasiados intentos de PIN fallidos. El acceso para este local se bloqueó temporalmente por 15 minutos."
      });
    }

    const sucursal = await prisma.sucursal.findFirst({
      where: {
        codigo_acceso: {
          equals: codigo,
          mode: "insensitive"
        }
      },
      include: {
        organizacion: true,
        empleados_pin: true
      }
    });

    if (!sucursal || !sucursal.activo || !sucursal.organizacion.activo) {
      recordPinFailedAttempt(clientIp, codigo);
      return reply.code(403).send({
        status: "error",
        code: "BRANCH_INVALID_OR_SUSPENDED",
        message: "Código de local inválido o restaurante suspendido."
      });
    }

    // 1. Verificar primero contra los PINs individuales registrados en EmpleadosOperativos (EmpleadoPin)
    // Verificación asíncrona (no bloquea el servidor mientras calcula scrypt).
    let matchedEmployee: (typeof sucursal.empleados_pin)[number] | undefined;
    for (const emp of sucursal.empleados_pin) {
      if (await verifyOperationalPinAsync(pin, emp.pin_hash)) {
        matchedEmployee = emp;
        break;
      }
    }

    let operatorSub = `pin:${rolOperativo.toLowerCase()}:${sucursal.id}`;
    let operatorName = `Terminal ${rolOperativo} • ${sucursal.nombre}`;

    if (matchedEmployee) {
      // Si el empleado fue dado de baja / despedido (activo === false), su PIN queda 100% inutilizado de inmediato
      // PIN dado de baja o de otro puesto: misma respuesta que un PIN incorrecto
      // (no se confirma que el PIN exista ni a quién pertenece) y cuenta como intento fallido.
      if (
        !matchedEmployee.activo ||
        (matchedEmployee.puesto !== "AMBOS" && matchedEmployee.puesto !== rolOperativo)
      ) {
        recordPinFailedAttempt(clientIp, codigo);
        const afterFail = checkPinRateLimit(clientIp, codigo);
        return reply.code(401).send({
          status: "error",
          code: "INVALID_PIN",
          remainingAttempts: afterFail.remainingAttempts,
          message: `PIN incorrecto o sin acceso a ${rolOperativo === "CAJA" ? "Caja" : "Cocina"}. Intentos restantes: ${afterFail.remainingAttempts}.`
        });
      }

      await prisma.empleadoPin.update({
        where: { id: matchedEmployee.id },
        data: { ultimo_acceso_at: new Date() }
      });

      operatorSub = `emp_pin:${matchedEmployee.id}`;
      operatorName = `${matchedEmployee.nombre} • ${rolOperativo}`;
    } else {
      // 2. Fallback al PIN general del puesto de la sucursal
      const targetHash =
        rolOperativo === "CAJA"
          ? sucursal.pin_caja_hash
          : sucursal.pin_cocina_hash;

      if (!targetHash) {
        return reply.code(403).send({
          status: "error",
          code: "PIN_NOT_CONFIGURED",
          message: `El PIN de ${rolOperativo} no está configurado en esta sucursal.`
        });
      }

      const isValid = await verifyOperationalPinAsync(pin, targetHash);
      if (!isValid) {
        recordPinFailedAttempt(clientIp, codigo);
        const afterFail = checkPinRateLimit(clientIp, codigo);
        return reply.code(401).send({
          status: "error",
          code: "INVALID_PIN",
          remainingAttempts: afterFail.remainingAttempts,
          message: `PIN incorrecto. Intentos restantes: ${afterFail.remainingAttempts}.`
        });
      }
    }

    clearPinFailedAttempts(clientIp, codigo);

    const assignedRole: UserRole =
      rolOperativo === "CAJA" ? "PIN_CAJA" : "PIN_COCINA";
    const redirectUrl = rolOperativo === "CAJA" ? "/caja" : "/cocina";

    const token = signSessionJwt(
      {
        sub: operatorSub,
        email: `${rolOperativo.toLowerCase()}@${sucursal.organizacion.slug}.local`,
        nombre: operatorName,
        rol: assignedRole,
        organizacionId: sucursal.organizacion_id,
        sucursalId: sucursal.id
      },
      env.SESSION_SECRET,
      60 * 60 * 14 // Turno operativo de 14 horas
    );

    return reply
      .code(200)
      .header("Set-Cookie", serializeSessionCookie(token, isProd, 60 * 60 * 14))
      .send({
        status: "ok",
        redirectUrl,
        session: {
          rol: assignedRole,
          organizacionId: sucursal.organizacion_id,
          sucursalId: sucursal.id,
          sucursalNombre: sucursal.nombre,
          restauranteNombre: sucursal.organizacion.nombre
        }
      });
  });

  // 6. GET /auth/whitelist-preview (Solo en desarrollo local)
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

  // 7. GET /auth/me — Verifica la sesión actual (Google o PIN)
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

    if (payload.rol === "PIN_CAJA" || payload.rol === "PIN_COCINA") {
      if (!payload.organizacionId || !payload.sucursalId) {
        return reply.code(403).send({ status: "error" });
      }
      const sucursal = await prisma.sucursal.findFirst({
        where: {
          id: payload.sucursalId,
          organizacion_id: payload.organizacionId
        },
        include: { organizacion: true }
      });

      if (!sucursal || !sucursal.activo || !sucursal.organizacion.activo) {
        return reply
          .code(403)
          .header("Set-Cookie", serializeClearSessionCookie(isProd))
          .send({
            status: "error",
            code: "BRANCH_SUSPENDED",
            reason: "suspended"
          });
      }

      return reply.send({
        status: "ok",
        user: {
          id: payload.sub,
          email: payload.email,
          nombre: payload.nombre,
          avatarUrl: null,
          rol: payload.rol,
          organizacionId: sucursal.organizacion.id,
          sucursalId: sucursal.id,
          organizacion: {
            id: sucursal.organizacion.id,
            nombre: sucursal.organizacion.nombre,
            slug: sucursal.organizacion.slug,
            rubro: sucursal.organizacion.rubro,
            plan: sucursal.organizacion.plan,
            moneda: sucursal.organizacion.moneda,
            zonaHoraria: sucursal.organizacion.zona_horaria,
            activo: sucursal.organizacion.activo,
            logoUrl: sucursal.organizacion.logo_url,
            sucursales: [
              {
                id: sucursal.id,
                nombre: sucursal.nombre,
                ciudad: sucursal.ciudad,
                esCasaMatriz: sucursal.es_casa_matriz,
                activo: sucursal.activo,
                whatsappConectado: sucursal.whatsapp_conectado,
                evolutionInstance: sucursal.evolution_instance,
                codigoAcceso: sucursal.codigo_acceso
              }
            ]
          }
        }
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
              logoUrl: usuario.organizacion.logo_url,
              sucursales: usuario.organizacion.sucursales.map((s) => ({
                id: s.id,
                nombre: s.nombre,
                ciudad: s.ciudad,
                esCasaMatriz: s.es_casa_matriz,
                activo: s.activo,
                whatsappConectado: s.whatsapp_conectado,
                evolutionInstance: s.evolution_instance,
                codigoAcceso: s.codigo_acceso
              }))
            }
          : null
      }
    });
  });

  // 8. POST /auth/logout
  app.post("/auth/logout", async (_request, reply) => {
    return reply
      .header("Set-Cookie", serializeClearSessionCookie(isProd))
      .send({ status: "ok" });
  });
}
