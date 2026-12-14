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

function extractRequestedSucursalId(request: FastifyRequest): string | null {
  for (const source of [request.params, request.query, request.body]) {
    if (source && typeof source === "object") {
      const rec = source as Record<string, unknown>;
      if (
        typeof rec["sucursal_id"] === "string" &&
        rec["sucursal_id"].length > 0
      ) {
        return rec["sucursal_id"];
      }
      if (
        typeof rec["sucursalId"] === "string" &&
        rec["sucursalId"].length > 0
      ) {
        return rec["sucursalId"];
      }
    }
  }
  return null;
}

/**
 * Middleware Zero-Trust Multi-Sucursal (Fase 1 + Fase 2 PINs Operativos):
 * - Extrae `rol`, `organizacion_id` y `sucursal_id` EXCLUSIVAMENTE de la cookie JWT verificada.
 * - Soporta sesiones Google Whitelist (`SUPER_ADMIN`, `DUENO`, `ENCARGADO`) y sesiones PIN (`PIN_CAJA`, `PIN_COCINA`).
 * - Aplica bloqueo duro (`403 Forbidden`) si un operador PIN intenta acceder a `/dashboard`, `/reportes`, `/admin` o a otra sucursal.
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

    // ========================================================================
    // CASO A: SESIÓN OPERATIVA POR PIN (PIN_CAJA / PIN_COCINA)
    // ========================================================================
    if (payload.rol === "PIN_CAJA" || payload.rol === "PIN_COCINA") {
      if (!payload.organizacionId || !payload.sucursalId) {
        await reply.code(403).send({
          status: "error",
          code: "INVALID_PIN_SCOPE",
          message: "Sesión PIN sin sucursal asignada."
        });
        return null;
      }

      const sucursal = await prisma.sucursal.findFirst({
        where: {
          id: payload.sucursalId,
          organizacion_id: payload.organizacionId
        },
        include: { organizacion: true }
      });

      if (!sucursal || !sucursal.activo || !sucursal.organizacion.activo) {
        await reply.code(403).send({
          status: "error",
          code: "BRANCH_OR_ORG_SUSPENDED",
          message: "La sucursal o el restaurante se encuentra suspendido."
        });
        return null;
      }

      // Si la sesión pertenece a un empleado con PIN propio, se revalida en cada
      // request: al darlo de baja pierde el acceso al instante, no a las 14 h.
      if (payload.sub.startsWith("emp_pin:")) {
        const empleadoId = payload.sub.slice("emp_pin:".length);
        const empleado = await prisma.empleadoPin.findFirst({
          where: { id: empleadoId, sucursal_id: sucursal.id, activo: true },
          select: { id: true }
        });
        if (!empleado) {
          await reply.code(401).send({
            status: "error",
            code: "PIN_REVOKED",
            message: "Tu acceso fue dado de baja. Pedí un PIN nuevo al encargado."
          });
          return null;
        }
      }

      if (
        detectCrossTenantAttempt(payload.organizacionId, request.body) ||
        detectCrossTenantAttempt(payload.organizacionId, request.query) ||
        detectCrossTenantAttempt(payload.organizacionId, request.params)
      ) {
        await reply.code(403).send({
          status: "error",
          code: "CROSS_TENANT_FORBIDDEN",
          message: "VIOLACIÓN ZERO-TRUST: Acceso cruzado bloqueado."
        });
        return null;
      }

      const requestedBranch = extractRequestedSucursalId(request);
      if (requestedBranch && requestedBranch !== payload.sucursalId) {
        await reply.code(403).send({
          status: "error",
          code: "CROSS_BRANCH_FORBIDDEN",
          message:
            "VIOLACIÓN ZERO-TRUST: Una sesión por PIN está bloqueada exclusivamente a su sucursal."
        });
        return null;
      }

      const tenantContext = createTenantContext({
        organizacionId: sucursal.organizacion.id,
        sucursalId: sucursal.id,
        slug: sucursal.organizacion.slug,
        rubro: sucursal.organizacion.rubro as TenantRubro,
        timezone: sucursal.organizacion.zona_horaria,
        currency: (sucursal.organizacion.moneda as CurrencyCode) ?? "PYG"
      });

      const pinSession: AuthenticatedSession = {
        userId: payload.sub,
        email: payload.email,
        nombre: payload.nombre,
        avatarUrl: null,
        rol: payload.rol,
        organizacionId: sucursal.organizacion.id,
        sucursalId: sucursal.id,
        tenantContext
      };

      request.authSession = pinSession;
      return pinSession;
    }

    // ========================================================================
    // CASO B: SESIÓN GOOGLE WHITELIST (SUPER_ADMIN / DUENO / ENCARGADO)
    // ========================================================================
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

      if (!usuario.organizacion.activo) {
        await reply.code(403).send({
          status: "error",
          code: "TENANT_SUSPENDED",
          message:
            "El acceso de esta organización se encuentra temporalmente suspendido."
        });
        return null;
      }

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
        message:
          "Acceso restringido exclusivamente a desarrolladores SUPER_ADMIN."
      });
    }
  }

  /**
   * Exclusivo para DUENO y ENCARGADO (/dashboard, /reportes, /configuracion, /menu).
   * BLOQUEO ABSOLUTO (403 Forbidden) para sesiones PIN_CAJA y PIN_COCINA.
   */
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
        code: "FORBIDDEN_PIN_OR_ROLE",
        message:
          "Acceso denegado: Las terminales por PIN no tienen permiso para acceder al Dashboard ni a Reportes."
      });
    }
  }

  /**
   * Permite gestionar catálogo/menú tanto a DUENO y ENCARGADO como a SUPER_ADMIN (durante onboarding en /admin),
   * bloqueando estrictamente a PIN_CAJA y PIN_COCINA.
   */
  async function requireCatalogManager(
    request: FastifyRequest,
    reply: FastifyReply
  ): Promise<void> {
    const session = await authenticateRequest(request, reply);
    if (!session) return;

    if (
      session.rol !== "DUENO" &&
      session.rol !== "ENCARGADO" &&
      session.rol !== "SUPER_ADMIN"
    ) {
      await reply.code(403).send({
        status: "error",
        code: "FORBIDDEN_CATALOG_ACCESS",
        message: "Las terminales por PIN no pueden modificar el catálogo."
      });
    }
  }

  /**
   * Acceso a terminal /caja: permitido a PIN_CAJA, ENCARGADO (de su sucursal), DUENO y SUPER_ADMIN.
   * Bloqueado para PIN_COCINA.
   */
  async function requireCajaAccess(
    request: FastifyRequest,
    reply: FastifyReply
  ): Promise<void> {
    const session = await authenticateRequest(request, reply);
    if (!session) return;

    if (
      session.rol !== "PIN_CAJA" &&
      session.rol !== "ENCARGADO" &&
      session.rol !== "DUENO" &&
      session.rol !== "SUPER_ADMIN"
    ) {
      await reply.code(403).send({
        status: "error",
        code: "FORBIDDEN_CAJA_ACCESS",
        message: "La terminal de Cocina no tiene permiso para operar Caja."
      });
    }
  }

  /**
   * Acceso a terminal /cocina (KDS): permitido a PIN_COCINA, ENCARGADO, DUENO y SUPER_ADMIN.
   */
  async function requireCocinaAccess(
    request: FastifyRequest,
    reply: FastifyReply
  ): Promise<void> {
    const session = await authenticateRequest(request, reply);
    if (!session) return;

    if (
      session.rol !== "PIN_COCINA" &&
      session.rol !== "PIN_CAJA" &&
      session.rol !== "ENCARGADO" &&
      session.rol !== "DUENO" &&
      session.rol !== "SUPER_ADMIN"
    ) {
      await reply.code(403).send({
        status: "error",
        code: "FORBIDDEN_COCINA_ACCESS",
        message: "No autorizado para acceder a la pantalla de Cocina."
      });
    }
  }

  return {
    authenticateRequest,
    requireSuperAdmin,
    requireTenantMember,
    requireCatalogManager,
    requireCajaAccess,
    requireCocinaAccess
  };
}
