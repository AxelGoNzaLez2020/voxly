import type { FastifyReply, FastifyRequest } from "fastify";
import {
  createTenantContext,
  type CurrencyCode,
  type TenantContext,
  type TenantRubro,
  type UserRole
} from "@voxly/logica";
import type { AppEnv } from "../config/env.js";
import { extractCookieValue, verifySessionJwt } from "../lib/jwt.js";
import { getPrismaClient } from "../lib/prisma.js";

export interface AuthenticatedSession {
  readonly userId: string;
  readonly email: string;
  readonly nombre: string;
  readonly avatarUrl: string | null;
  readonly rol: UserRole;
  readonly organizacionId: string | null;
  readonly sucursalId: string | null;
  readonly tenantContext: TenantContext | null;
}

declare module "fastify" {
  interface FastifyRequest {
    authSession?: AuthenticatedSession;
  }
}

/**
 * Detecta si un request intenta inyectar maliciosamente un `organizacion_id` o `restaurante_id`
 * distinto al de la sesión verificada en la cookie JWT.
 */
export function detectCrossTenantAttempt(
  sessionOrganizacionId: string | null,
  candidatePayload: unknown
): boolean {
  if (
    !sessionOrganizacionId ||
    !candidatePayload ||
    typeof candidatePayload !== "object"
  ) {
    return false;
  }

  const record = candidatePayload as Record<string, unknown>;
  const injectedId =
    typeof record["organizacion_id"] === "string"
      ? record["organizacion_id"]
      : typeof record["organizacionId"] === "string"
        ? record["organizacionId"]
        : typeof record["restaurante_id"] === "string"
          ? record["restaurante_id"]
          : typeof record["restauranteId"] === "string"
            ? record["restauranteId"]
            : null;

  return injectedId !== null && injectedId !== sessionOrganizacionId;
}

/**
 * Extrae cualquier `sucursal_id` / `sucursalId` solicitado en query, params o body
 * para validar en servidor que pertenezca estrictamente a la `organizacion_id` del usuario.
 */
function extractRequestedSucursalId(request: FastifyRequest): string | null {
  for (const source of [request.params, request.query, request.body]) {
    if (source && typeof source === "object") {
      const rec = source as Record<string, unknown>;
      if (typeof rec["sucursal_id"] === "string" && rec["sucursal_id"].length > 0) {
        return rec["sucursal_id"];
      }
      if (typeof rec["sucursalId"] === "string" && rec["sucursalId"].length > 0) {
        return rec["sucursalId"];
      }
    }
  }
  return null;
}

/**
 * Middleware Zero-Trust Multi-Sucursal:
 * 1. Extrae `rol`, `organizacion_id` y `sucursal_id` EXCLUSIVAMENTE desde la cookie JWT verificada.
 * 2. Verifica Kill Switch Global (`organizacion.activo`) y Kill Switch de Sucursal (`sucursal.activo`).
 * 3. Verifica que cualquier `sucursalId` consultada pertenezca a la `organizacion_id` del usuario
 *    (y si es ENCARGADO, que coincida con su única sucursal asignada); de lo contrario devuelve 403 Forbidden.
 */
export function createAuthMiddleware(env: AppEnv) {
  const prisma = getPrismaClient();

  async function authenticateRequest(
    request: FastifyRequest,
    reply: FastifyReply
  ): Promise<AuthenticatedSession | null> {
    const token = extractCookieValue(request.headers.cookie);

    if (!token) {
      await reply.code(401).send({
        status: "error",
        code: "UNAUTHENTICATED",
        message: "Sesión no encontrada o expirada."
      });
      return null;
    }

    const payload = verifySessionJwt(token, env.SESSION_SECRET);
    if (!payload) {
      await reply.code(401).send({
        status: "error",
        code: "INVALID_SESSION_TOKEN",
        message: "Firma de sesión inválida o expirada."
      });
      return null;
    }

    const usuario = await prisma.usuario.findUnique({
      where: { id: payload.sub },
      include: {
        organizacion: true,
        sucursal: true
      }
    });

    if (!usuario || !usuario.activo) {
      await reply.code(403).send({
        status: "error",
        code: "USER_UNAUTHORIZED",
        message: "Cuenta no autorizada o desactivada en la Lista Blanca."
      });
      return null;
    }

    let tenantContext: TenantContext | null = null;

    if (usuario.rol === "DUENO" || usuario.rol === "ENCARGADO") {
      if (!usuario.organizacion_id || !usuario.organizacion) {
        await reply.code(403).send({
          status: "error",
          code: "TENANT_NOT_ASSIGNED",
          message: "El usuario no tiene una organización asignada."
        });
        return null;
      }

      // Kill Switch Global de la Organización
      if (!usuario.organizacion.activo) {
        await reply.code(403).send({
          status: "error",
          code: "TENANT_SUSPENDED",
          message:
            "El acceso de esta organización se encuentra temporalmente suspendido."
        });
        return null;
      }

      // Si es ENCARGADO, debe tener sucursal asignada y activa (Kill Switch por Sucursal)
      if (usuario.rol === "ENCARGADO") {
        if (!usuario.sucursal_id || !usuario.sucursal) {
          await reply.code(403).send({
            status: "error",
            code: "BRANCH_NOT_ASSIGNED",
            message: "El encargado no tiene una sucursal asignada."
          });
          return null;
        }
        if (!usuario.sucursal.activo) {
          await reply.code(403).send({
            status: "error",
            code: "BRANCH_SUSPENDED",
            message: "La sucursal asignada se encuentra suspendida."
          });
          return null;
        }
      }

      // Bloquea cualquier intento de enviar otro organizacion_id en body, query o params
      if (
        detectCrossTenantAttempt(usuario.organizacion_id, request.body) ||
        detectCrossTenantAttempt(usuario.organizacion_id, request.query) ||
        detectCrossTenantAttempt(usuario.organizacion_id, request.params)
      ) {
        await reply.code(403).send({
          status: "error",
          code: "CROSS_TENANT_FORBIDDEN",
          message:
            "VIOLACIÓN ZERO-TRUST: Intento de acceso cruzado a otra organización bloqueado."
        });
        return null;
      }

      // Si el request solicita una sucursal específica (y no es "ALL"), validamos propiedad
      const requestedSucursalId = extractRequestedSucursalId(request);
      if (requestedSucursalId && requestedSucursalId !== "ALL") {
        if (
          usuario.rol === "ENCARGADO" &&
          requestedSucursalId !== usuario.sucursal_id
        ) {
          await reply.code(403).send({
            status: "error",
            code: "CROSS_BRANCH_FORBIDDEN",
            message:
              "VIOLACIÓN ZERO-TRUST: Un ENCARGADO solo puede acceder a su sucursal asignada."
          });
          return null;
        }

        const branchBelongs = await prisma.sucursal.findFirst({
          where: {
            id: requestedSucursalId,
            organizacion_id: usuario.organizacion_id
          },
          select: { id: true }
        });

        if (!branchBelongs) {
          await reply.code(403).send({
            status: "error",
            code: "CROSS_BRANCH_FORBIDDEN",
            message:
              "VIOLACIÓN ZERO-TRUST: La sucursal consultada no pertenece a tu organización."
          });
          return null;
        }
      }

      tenantContext = createTenantContext({
        organizacionId: usuario.organizacion.id,
        sucursalId:
          usuario.rol === "ENCARGADO"
            ? usuario.sucursal_id
            : requestedSucursalId && requestedSucursalId !== "ALL"
              ? requestedSucursalId
              : usuario.sucursal_id,
        slug: usuario.organizacion.slug,
        rubro: usuario.organizacion.rubro as TenantRubro,
        timezone: usuario.organizacion.zona_horaria,
        currency: (usuario.organizacion.moneda as CurrencyCode) ?? "PYG"
      });
    }

    const session: AuthenticatedSession = {
      userId: usuario.id,
      email: usuario.email,
      nombre: usuario.nombre,
      avatarUrl: usuario.avatar_url,
      rol: usuario.rol,
      organizacionId: usuario.organizacion_id,
      sucursalId: usuario.sucursal_id,
      tenantContext
    };

    request.authSession = session;
    return session;
  }

  async function requireSuperAdmin(
    request: FastifyRequest,
    reply: FastifyReply
  ): Promise<void> {
    const session = await authenticateRequest(request, reply);
    if (!session) return;

    if (session.rol !== "SUPER_ADMIN") {
      await reply.code(403).send({
        status: "error",
        code: "FORBIDDEN_SUPER_ADMIN_ONLY",
        message: "Acceso restringido exclusivamente a desarrolladores SUPER_ADMIN."
      });
    }
  }

  async function requireTenantMember(
    request: FastifyRequest,
    reply: FastifyReply
  ): Promise<void> {
    const session = await authenticateRequest(request, reply);
    if (!session) return;

    if (
      (session.rol !== "DUENO" && session.rol !== "ENCARGADO") ||
      !session.tenantContext
    ) {
      await reply.code(403).send({
        status: "error",
        code: "FORBIDDEN_TENANT_ONLY",
        message: "Acceso restringido a miembros autorizados de una organización activa."
      });
    }
  }

  return {
    authenticateRequest,
    requireSuperAdmin,
    requireTenantMember
  };
}
