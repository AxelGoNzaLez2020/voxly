import type { FastifyInstance } from "fastify";
import type { EvolutionWhatsAppProvider } from "@voxly/apis";
import type { AppEnv } from "../config/env.js";
import { getPrismaClient } from "../lib/prisma.js";
import { createAuthMiddleware } from "../middleware/auth.js";

/**
 * Rutas aisladas por TenantContext Multi-Sucursal para DUENO y ENCARGADO (/dashboard).
 * - El `organizacionId` y `sucursalId` se extraen y verifican EXCLUSIVAMENTE desde la cookie JWT.
 * - Si es DUENO con 2+ sucursales, puede consultar "ALL" (Todas las sucursales) o una sucursal propia.
 * - Si es ENCARGADO, queda estrictamente bloqueado a su única sucursal asignada.
 */
export async function registerTenantRoutes(
  app: FastifyInstance,
  env: AppEnv,
  whatsappProvider: EvolutionWhatsAppProvider
): Promise<void> {
  const prisma = getPrismaClient();
  const { requireTenantMember } = createAuthMiddleware(env);

  app.get(
    "/tenant/dashboard-summary",
    { preHandler: [requireTenantMember] },
    async (request, reply) => {
      const session = request.authSession;
      const tenantCtx = session?.tenantContext;

      if (!session || !tenantCtx) {
        return reply.code(403).send({
          status: "error",
          code: "MISSING_TENANT_CONTEXT",
          message: "Contexto multi-tenant no disponible."
        });
      }

      const query = request.query as { sucursalId?: string };

      const organizacion = await prisma.organizacion.findUnique({
        where: { id: tenantCtx.organizacionId },
        include: {
          sucursales: {
            orderBy: [{ es_casa_matriz: "desc" }, { createdAt: "asc" }]
          }
        }
      });

      if (!organizacion || !organizacion.activo) {
        return reply.code(403).send({
          status: "error",
          code: "TENANT_SUSPENDED",
          message: "La organización se encuentra suspendida."
        });
      }

      // Determinamos qué sucursal(es) puede ver el usuario
      const availableBranches =
        session.rol === "ENCARGADO"
          ? organizacion.sucursales.filter((s) => s.id === session.sucursalId)
          : organizacion.sucursales;

      let selectedSucursalId: string = "ALL";

      if (session.rol === "ENCARGADO") {
        selectedSucursalId = session.sucursalId ?? availableBranches[0]?.id ?? "ALL";
      } else if (availableBranches.length === 1 && availableBranches[0]) {
        selectedSucursalId = availableBranches[0].id;
      } else if (
        query.sucursalId &&
        query.sucursalId !== "ALL" &&
        availableBranches.some((b) => b.id === query.sucursalId)
      ) {
        selectedSucursalId = query.sucursalId;
      }

      const branchFilter =
        selectedSucursalId !== "ALL"
          ? {
              organizacion_id: organizacion.id,
              sucursal_id: selectedSucursalId
            }
          : {
              organizacion_id: organizacion.id
            };

      const [productosCount, pedidosCount, clientesCount] = await Promise.all([
        prisma.producto.count({ where: branchFilter }),
        prisma.pedido.count({ where: branchFilter }),
        prisma.cliente.count({ where: { organizacion_id: organizacion.id } })
      ]);

      const branchesWithLiveStatus = await Promise.all(
        availableBranches.map(async (b) => {
          let liveWaStatus: "CONECTADO" | "PENDIENTE_QR" | "DESCONECTADO" =
            b.whatsapp_conectado ? "CONECTADO" : "DESCONECTADO";

          if (b.evolution_instance && !b.whatsapp_conectado) {
            const st = await whatsappProvider.getConnectionStatus(
              organizacion.id,
              b.evolution_instance
            );
            liveWaStatus = st.normalizedStatus;
          }

          return {
            id: b.id,
            nombre: b.nombre,
            ciudad: b.ciudad,
            direccion: b.direccion,
            telefonoLocal: b.telefono_local,
            telefonoEmergencia: b.telefono_emergencia,
            esCasaMatriz: b.es_casa_matriz,
            activo: b.activo,
            evolutionInstance: b.evolution_instance,
            whatsappStatus: liveWaStatus
          };
        })
      );

      const selectedBranchObj =
        selectedSucursalId === "ALL"
          ? null
          : (branchesWithLiveStatus.find((b) => b.id === selectedSucursalId) ??
            null);

      return reply.send({
        status: "ok",
        dashboard: {
          organizacion: {
            id: organizacion.id,
            nombre: organizacion.nombre,
            slug: organizacion.slug,
            rubro: organizacion.rubro,
            plan: organizacion.plan,
            moneda: organizacion.moneda,
            zonaHoraria: organizacion.zona_horaria,
            limiteMinutosVoz: organizacion.limite_minutos_voz,
            minutosVozUsadosMes: organizacion.minutos_voz_usados_mes,
            activo: organizacion.activo
          },
          user: {
            email: session.email,
            nombre: session.nombre,
            rol: session.rol,
            assignedSucursalId: session.sucursalId
          },
          branchSelector: {
            canSelectAll:
              session.rol === "DUENO" && branchesWithLiveStatus.length > 1,
            canSwitchBranch:
              session.rol === "DUENO" && branchesWithLiveStatus.length > 1,
            selectedSucursalId,
            selectedBranch: selectedBranchObj,
            sucursales: branchesWithLiveStatus
          },
          metrics: {
            productosCount,
            pedidosCount,
            clientesCount
          }
        }
      });
    }
  );
}
