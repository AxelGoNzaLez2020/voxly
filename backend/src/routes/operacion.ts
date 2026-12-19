import crypto from "node:crypto";
import { Prisma } from "@prisma/client";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import {
  calcularRangoReporte,
  calcularResumenPedido,
  evaluarCancelacionPedido,
  normalizarNombrePlato,
  validarTransicionPedido,
  type EstadoPedidoOperativo,
  type TipoEntregaPedido
} from "@voxly/logica";
import { construirHorariosAtencion, MAX_FRANJAS_POR_DIA } from "@voxly/logica";
import type {
  EvolutionWhatsAppProvider,
  OpenAIMenuExtractorClient
} from "@voxly/apis";
import type { AppEnv } from "../config/env.js";
import {
  getCachedBranchMenu,
  invalidateAndRebuildBranchMenuCache
} from "../lib/menu-cache.js";
import {
  hashOperationalPin,
  verifyOperationalPin
} from "../lib/pin-crypto.js";
import { esLinkDeMapasSeguro } from "../lib/link-mapas.js";
import { getPrismaClient } from "../lib/prisma.js";
import {
  emitBranchRealtimeEvent,
  subscribeToBranchRoom
} from "../lib/realtime.js";
import { sendOrderOrReservationWhatsAppNotification } from "../lib/whatsapp-notifier.js";
import {
  CARTA_MAX_FOTOS,
  borrarCartaBot,
  decodificarBase64,
  descartarCartaPendiente,
  existePdfCartaBot,
  fotosCartaDesdeJson,
  guardarCartaPendiente,
  leerFotoCartaBot,
  leerPdfCartaBot,
  publicarCartaPendienteParaBot
} from "../lib/archivos-restaurante.js";
import { aplicarImportacionCarta, quitarPlatosDeCarta } from "../lib/carta-import.js";
import {
  createAuthMiddleware,
  type AuthenticatedSession
} from "../middleware/auth.js";

const CreateProductoSchema = z.object({
  sucursal_id: z.string().uuid(),
  nombre: z.string().min(2).max(160),
  descripcion: z.string().max(600).optional(),
  categoria: z.string().min(2).max(80),
  precio_venta: z.coerce.number().int().min(0).optional(),
  precio_gs: z.coerce.number().int().min(0).optional(),
  costo_insumo: z.coerce.number().int().min(0).optional(),
  costo_insumo_gs: z.coerce.number().int().min(0).optional(),
  disponible: z.boolean().default(true),
  modificadores: z
    .array(
      z.object({
        nombre: z.string().min(1).max(80),
        precio_extra: z.coerce.number().int().min(0).default(0),
        obligatorio: z.boolean().default(false),
        disponible: z.boolean().optional()
      })
    )
    .default([])
});

const ExtractAiMenuSchema = z.object({
  sucursal_id: z.string().uuid(),
  archivos: z
    .array(
      z.object({
        file_name: z.string().min(1).max(180),
        mime_type: z.string().max(80),
        base64_data: z.string().min(10)
      })
    )
    .max(CARTA_MAX_FOTOS)
    .optional(),
  fileName: z.string().min(1).max(180).optional(),
  file_name: z.string().min(1).max(180).optional(),
  mimeType: z.string().optional(),
  mime_type: z.string().optional(),
  fileBase64: z.string().optional(),
  base64_data: z.string().optional(),
  rawTextOrCsv: z.string().optional(),
  raw_text: z.string().optional()
});

const ConfirmImportAiMenuSchema = z.object({
  sucursal_id: z.string().uuid(),
  reemplazar_catalogo: z.boolean().optional().default(false),
  modo: z.enum(["REEMPLAZAR", "SUMAR_ACTUALIZAR"]).optional(),
  guardar_carta_para_bot: z.boolean().optional().default(false),
  platos: z
    .array(
      z.object({
        categoria: z.string().min(1).max(80),
        nombre: z.string().min(1).max(160),
        descripcion: z.string().max(600).nullable().optional(),
        precio_venta: z.coerce.number().int().min(0).optional(),
        precio_gs: z.coerce.number().int().min(0).optional(),
        costo_insumo: z.coerce.number().int().min(0).optional(),
        costo_insumo_gs: z.coerce.number().int().min(0).optional(),
        confianza_baja: z.boolean().optional(),
        modificadores: z
          .array(
            z.object({
              nombre: z.string().min(1),
              precio_extra: z.coerce.number().int().min(0).default(0),
              obligatorio: z.boolean().default(false)
            })
          )
          .default([])
      })
    )
    .min(1)
    .max(800)
});

const CloneBranchMenuSchema = z.object({
  source_sucursal_id: z.string().uuid(),
  target_sucursal_id: z.string().uuid(),
  reemplazar_destino: z.boolean().optional().default(false)
});

const UpdateBranchConfigSchema = z.object({
  sucursal_id: z.string().uuid(),
  codigo_acceso: z
    .string()
    .min(3)
    .max(30)
    .regex(/^[A-Za-z0-9_-]+$/, "Solo letras, números y guiones")
    .optional(),
  permite_cancelacion_cliente: z.boolean().optional(),
  minutos_limite_cancelacion: z.coerce
    .number()
    .int()
    .min(0)
    .max(120)
    .optional(),
  telefono_emergencia: z.string().max(40).nullable().optional(),
  whatsapp_numero: z.string().max(40).nullable().optional(),
  acepta_delivery: z.boolean().optional(),
  acepta_retiro: z.boolean().optional(),
  emite_factura_ruc: z.boolean().optional(),
  datos_transferencia: z.string().max(1500).nullable().optional(),
  // Horarios con horas (versión 2). null = sin horarios. Se aceptan los textos viejos por compatibilidad.
  horarios_atencion_json: z
    .union([
      z.object({
        version: z.literal(2),
        dias: z
          .array(
            z.object({
              dia: z.number().int().min(1).max(7),
              abierto: z.boolean(),
              franjas: z
                .array(
                  z.object({
                    desde: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
                    hasta: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
                  })
                )
                .max(MAX_FRANJAS_POR_DIA)
            })
          )
          .max(7)
      }),
      z.object({ resumen: z.string().max(500) }),
      z.null()
    ])
    .optional(),
  instrucciones_extra_local: z.string().max(2000).nullable().optional(),
  direccion: z.string().max(300).nullable().optional(),
  ciudad: z.string().max(120).nullable().optional(),
  // El bot reenvía este link a los clientes: solo https y de un servicio de mapas
  // conocido, para que nadie pueda colar un link de phishing en nombre del local.
  ubicacion_maps_url: z
    .string()
    .max(600)
    .refine((v) => v.trim() === "" || esLinkDeMapasSeguro(v.trim()), {
      message: "Pegá un link de Google Maps, Apple Maps o Waze (https)."
    })
    .nullable()
    .optional(),
  /** Ignorado: el logo se carga solo desde HQ. Se acepta para no romper clientes viejos. */
  logo_url: z.string().nullable().optional()
});

const GeneratePinSchema = z.object({
  sucursal_id: z.string().uuid(),
  rol_operativo: z.enum(["CAJA", "COCINA"]),
  custom_pin: z
    .string()
    .regex(/^\d{4}$/, "El PIN debe ser de 4 dígitos numéricos")
    .optional(),
  pin: z
    .string()
    .regex(/^\d{4}$/, "El PIN debe ser de 4 dígitos numéricos")
    .optional()
});

const CreateZonaDeliverySchema = z.object({
  sucursal_id: z.string().uuid(),
  nombre_zona: z.string().min(2).max(100).optional(),
  nombre: z.string().min(2).max(100).optional(),
  costo_envio: z.coerce.number().int().min(0).optional(),
  tarifa_gs: z.coerce.number().int().min(0).optional(),
  radio_km: z.coerce.number().min(0).nullable().optional(),
  activa: z.boolean().optional()
});

const CreateManualPedidoSchema = z.object({
  sucursal_id: z.string().uuid(),
  canal: z
    .enum(["VOZ", "WHATSAPP", "MOSTRADOR", "MANUAL"])
    .default("MOSTRADOR"),
  tipo_entrega: z
    .enum(["DELIVERY", "RETIRO", "MOSTRADOR"])
    .default("MOSTRADOR"),
  zona_delivery_id: z.string().uuid().nullable().optional(),
  metodo_pago: z
    .enum(["EFECTIVO", "TRANSFERENCIA", "TARJETA", "POS_TARJETA", "QR"])
    .default("EFECTIVO"),
  pagado: z.boolean().default(false),
  con_factura_ruc: z.boolean().default(false),
  enviar_directo_a_cocina: z.boolean().optional().default(false),
  cliente_nombre: z.string().max(120).optional(),
  cliente_telefono: z.string().max(40).optional(),
  cliente_direccion: z.string().max(240).nullable().optional(),
  direccion_entrega: z.string().max(240).nullable().optional(),
  cliente_ruc: z.string().max(40).nullable().optional(),
  ruc_factura: z.string().max(40).nullable().optional(),
  cliente_razon_social: z.string().max(140).nullable().optional(),
  razon_social: z.string().max(140).nullable().optional(),
  notas_generales: z.string().max(300).nullable().optional(),
  items: z
    .array(
      z.object({
        producto_id: z.string().uuid(),
        cantidad: z.coerce.number().int().min(1),
        notas: z.string().max(160).nullable().optional(),
        notas_item: z.string().max(160).nullable().optional(),
        modificadores_ids: z.array(z.string().uuid()).optional(),
        modificadores: z
          .array(
            z.object({
              id: z.string().uuid().optional(),
              nombre: z.string(),
              precio_extra: z.coerce.number().int().min(0)
            })
          )
          .optional()
      })
    )
    .min(1)
});

const UpdateEstadoPedidoSchema = z.object({
  nuevo_estado: z
    .enum(["NUEVO", "EN_COCINA", "LISTO", "EN_CAMINO", "ENTREGADO"])
    .optional(),
  estado: z
    .enum(["NUEVO", "EN_COCINA", "LISTO", "EN_CAMINO", "ENTREGADO"])
    .optional(),
  pagado: z.boolean().optional()
});

const CancelarPedidoSchema = z.object({
  motivo: z.string().min(2).max(240).optional(),
  motivo_cancelacion: z.string().min(2).max(240).optional(),
  actor: z.enum(["CLIENTE_IA", "LOCAL"]).optional(),
  cancelado_por: z.enum(["CLIENTE_IA", "LOCAL"]).optional(),
  forzar_local: z.boolean().default(true)
});

/**
 * Resuelve y valida qué `sucursalId` tiene permitido operar la sesión actual.
 */
async function resolveAuthorizedSucursal(
  session: AuthenticatedSession,
  requestedSucursalId: string | undefined | null
): Promise<{
  readonly sucursalId: string;
  readonly organizacionId: string;
} | null> {
  const prisma = getPrismaClient();

  if (
    session.rol === "PIN_CAJA" ||
    session.rol === "PIN_COCINA" ||
    session.rol === "ENCARGADO"
  ) {
    if (!session.sucursalId || !session.organizacionId) return null;
    if (requestedSucursalId && requestedSucursalId !== session.sucursalId) {
      return null;
    }
    return {
      sucursalId: session.sucursalId,
      organizacionId: session.organizacionId
    };
  }

  if (session.rol === "DUENO") {
    if (!session.organizacionId) return null;
    if (requestedSucursalId && requestedSucursalId !== "ALL") {
      const suc = await prisma.sucursal.findFirst({
        where: {
          id: requestedSucursalId,
          organizacion_id: session.organizacionId
        }
      });
      if (!suc) return null;
      return { sucursalId: suc.id, organizacionId: suc.organizacion_id };
    }

    const defaultSuc = await prisma.sucursal.findFirst({
      where: { organizacion_id: session.organizacionId },
      orderBy: [{ es_casa_matriz: "desc" }, { createdAt: "asc" }]
    });
    if (!defaultSuc) return null;
    return {
      sucursalId: defaultSuc.id,
      organizacionId: defaultSuc.organizacion_id
    };
  }

  if (session.rol === "SUPER_ADMIN") {
    if (requestedSucursalId && requestedSucursalId !== "ALL") {
      const suc = await prisma.sucursal.findUnique({
        where: { id: requestedSucursalId }
      });
      if (!suc) return null;
      return { sucursalId: suc.id, organizacionId: suc.organizacion_id };
    }
    const firstSuc = await prisma.sucursal.findFirst({
      orderBy: [{ es_casa_matriz: "desc" }, { createdAt: "asc" }]
    });
    if (!firstSuc) return null;
    return {
      sucursalId: firstSuc.id,
      organizacionId: firstSuc.organizacion_id
    };
  }

  return null;
}

export async function registerOperacionRoutes(
  app: FastifyInstance,
  env: AppEnv,
  menuExtractor: OpenAIMenuExtractorClient,
  whatsappProvider?: EvolutionWhatsAppProvider
): Promise<void> {
  const prisma = getPrismaClient();
  const {
    authenticateRequest,
    requireCatalogManager,
    requireTenantMember,
    requireCajaAccess,
    requireCocinaAccess
  } = createAuthMiddleware(env);

  // ==========================================================================
  // 1. STREAM EN TIEMPO REAL POR SALA DE SUCURSAL (SSE / WEBSOCKET)
  // ==========================================================================
  app.get("/operacion/realtime/stream", async (request, reply) => {
    const session = await authenticateRequest(request, reply);
    if (!session) return;

    const query = request.query as { sucursalId?: string };
    const resolved = await resolveAuthorizedSucursal(session, query.sucursalId);
    if (!resolved) {
      return reply.code(403).send({
        status: "error",
        code: "FORBIDDEN_BRANCH_ROOM",
        message: "No tienes acceso a la sala en tiempo real de esta sucursal."
      });
    }

    reply.raw.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no"
    });

    reply.raw.write(
      `event: connected\ndata: ${JSON.stringify({
        room: `sucursal:${resolved.sucursalId}`,
        timestamp: new Date().toISOString()
      })}\n\n`
    );

    const unsubscribe = subscribeToBranchRoom(
      resolved.sucursalId,
      reply.raw,
      session.rol === "PIN_COCINA" ? "COCINA" : "COMPLETO"
    );
    const heartbeat = setInterval(() => {
      try {
        reply.raw.write(": ping\n\n");
      } catch {
        clearInterval(heartbeat);
      }
    }, 20000);

    request.raw.on("close", () => {
      clearInterval(heartbeat);
      unsubscribe();
    });
  });

  // ==========================================================================
  // 2. CATÁLOGO, STOCK EN VIVO, IMPORTADOR IA Y CLONADO MULTI-SUCURSAL
  // ==========================================================================
  app.get(
    "/operacion/menu",
    { preHandler: [requireCatalogManager] },
    async (request, reply) => {
      const session = request.authSession;
      if (!session) return;

      const query = request.query as { sucursalId?: string };
      const resolved = await resolveAuthorizedSucursal(
        session,
        query.sucursalId
      );
      if (!resolved) {
        return reply.code(403).send({
          status: "error",
          code: "FORBIDDEN_BRANCH",
          message: "Sucursal no autorizada."
        });
      }

      const [sucursal, allOrgBranches, productos, cachedMenu] =
        await Promise.all([
          prisma.sucursal.findUnique({
            where: { id: resolved.sucursalId },
            include: { organizacion: true }
          }),
          prisma.sucursal.findMany({
            where: { organizacion_id: resolved.organizacionId },
            orderBy: [{ es_casa_matriz: "desc" }, { createdAt: "asc" }]
          }),
          prisma.producto.findMany({
            where: {
              organizacion_id: resolved.organizacionId,
              sucursal_id: resolved.sucursalId,
              archivado: false
            },
            orderBy: [{ categoria: "asc" }, { nombre: "asc" }],
            include: {
              modificadores: {
                orderBy: { nombre: "asc" }
              }
            }
          }),
          getCachedBranchMenu(env, resolved.sucursalId)
        ]);

      if (!sucursal) {
        return reply.code(404).send({ status: "error", code: "NOT_FOUND" });
      }

      const fotosCartaBot = fotosCartaDesdeJson(sucursal.menu_fotos_json);
      const pdfCartaBotDisponible = sucursal.menu_pdf_url
        ? await existePdfCartaBot(resolved.organizacionId, sucursal.id)
        : false;

      const mappedBranches = (
        session.rol === "ENCARGADO"
          ? allOrgBranches.filter((b) => b.id === session.sucursalId)
          : allOrgBranches
      ).map((b) => ({
        id: b.id,
        nombre: b.nombre,
        ciudad: b.ciudad,
        codigoAcceso: b.codigo_acceso,
        menuPdfUrl: b.menu_pdf_url,
        esCasaMatriz: b.es_casa_matriz
      }));

      return reply.send({
        status: "ok",
        sessionRole: session.rol,
        sucursal: {
          id: sucursal.id,
          nombre: sucursal.nombre,
          ciudad: sucursal.ciudad,
          codigoAcceso: sucursal.codigo_acceso,
          esCasaMatriz: sucursal.es_casa_matriz,
          menuPdfUrl: sucursal.menu_pdf_url,
          cartaBot: pdfCartaBotDisponible
            ? { tipo: "PDF", cantidad: 1, urls: [`/operacion/menu-pdf/${sucursal.id}`] }
            : fotosCartaBot.length > 0
              ? {
                  tipo: "FOTOS",
                  cantidad: fotosCartaBot.length,
                  urls: fotosCartaBot.map(
                    (f) => `/operacion/menu-fotos/${sucursal.id}/${f.archivo}`
                  )
                }
              : null,
          restauranteNombre: sucursal.organizacion.nombre
        },
        sucursales: mappedBranches,
        sucursalesOrganizacion: mappedBranches,
        redisCacheStatus: {
          key: `menu:sucursal:${sucursal.id}`,
          updatedAt: cachedMenu?.updatedAt ?? null,
          categoriasActivas: cachedMenu?.categorias.length ?? 0
        },
        productos: productos.map((p) => ({
          id: p.id,
          nombre: p.nombre,
          descripcion: p.descripcion,
          categoria: p.categoria,
          precioGs: p.precio_venta,
          precioVenta: p.precio_venta,
          costoInsumoGs: p.costo_insumo,
          costoInsumo: p.costo_insumo,
          disponible: p.disponible,
          imagenUrl: null,
          modificadores: p.modificadores.map((m) => ({
            id: m.id,
            nombre: m.nombre,
            precioExtra: m.precio_extra,
            obligatorio: m.obligatorio,
            disponible: m.disponible
          }))
        }))
      });
    }
  );

  // Crear Producto + Modificadores e invalidar caché Redis
  app.post(
    "/operacion/menu/productos",
    { preHandler: [requireCatalogManager] },
    async (request, reply) => {
      const session = request.authSession;
      const parsed = CreateProductoSchema.safeParse(request.body);
      if (!session || !parsed.success) {
        return reply.code(400).send({
          status: "error",
          code: "VALIDATION_ERROR",
          message:
            parsed.error?.issues[0]?.message ?? "Datos de producto inválidos."
        });
      }

      const d = parsed.data;
      const resolved = await resolveAuthorizedSucursal(session, d.sucursal_id);
      if (!resolved) {
        return reply.code(403).send({ status: "error", code: "FORBIDDEN" });
      }

      const precioVenta = d.precio_gs ?? d.precio_venta ?? 0;
      const costoInsumo = d.costo_insumo_gs ?? d.costo_insumo ?? 0;

      const created = await prisma.$transaction(async (tx) => {
        const prod = await tx.producto.create({
          data: {
            organizacion_id: resolved.organizacionId,
            sucursal_id: resolved.sucursalId,
            nombre: d.nombre.trim(),
            descripcion: d.descripcion?.trim() || null,
            categoria: d.categoria.trim(),
            precio_venta: precioVenta,
            costo_insumo: costoInsumo,
            disponible: d.disponible
          }
        });

        if (d.modificadores.length > 0) {
          await tx.modificadorProducto.createMany({
            data: d.modificadores
              .filter((m) => m.nombre.trim().length > 0)
              .map((m) => ({
                organizacion_id: resolved.organizacionId,
                sucursal_id: resolved.sucursalId,
                producto_id: prod.id,
                nombre: m.nombre.trim(),
                precio_extra: m.precio_extra,
                obligatorio: m.obligatorio,
                disponible: m.disponible ?? true
              }))
          });
        }

        return prod;
      });

      await invalidateAndRebuildBranchMenuCache(env, resolved.sucursalId);
      emitBranchRealtimeEvent({
        event: "menu:actualizado",
        sucursalId: resolved.sucursalId,
        organizacionId: resolved.organizacionId,
        data: { productoId: created.id }
      });

      return reply.code(201).send({
        status: "ok",
        productoId: created.id
      });
    }
  );

  // Switch Rápido de Stock en 1 toque (<1s) + regeneración de caché Redis
  app.patch(
    "/operacion/menu/productos/:productoId/stock",
    { preHandler: [requireCatalogManager] },
    async (request, reply) => {
      const session = request.authSession;
      const { productoId } = request.params as { productoId: string };
      const body = z
        .object({ disponible: z.boolean() })
        .safeParse(request.body);

      if (!session || !body.success) {
        return reply.code(400).send({ status: "error", code: "INVALID_BODY" });
      }

      const prod = await prisma.producto.findUnique({
        where: { id: productoId }
      });
      if (!prod) {
        return reply.code(404).send({ status: "error", code: "NOT_FOUND" });
      }

      const resolved = await resolveAuthorizedSucursal(
        session,
        prod.sucursal_id
      );
      if (!resolved) {
        return reply.code(403).send({ status: "error", code: "FORBIDDEN" });
      }

      const updated = await prisma.producto.update({
        where: { id: prod.id },
        data: { disponible: body.data.disponible }
      });

      const rebuilt = await invalidateAndRebuildBranchMenuCache(
        env,
        resolved.sucursalId
      );
      emitBranchRealtimeEvent({
        event: "menu:actualizado",
        sucursalId: resolved.sucursalId,
        organizacionId: resolved.organizacionId,
        data: { productoId: updated.id, disponible: updated.disponible }
      });

      return reply.send({
        status: "ok",
        producto: {
          id: updated.id,
          disponible: updated.disponible
        },
        redisUpdatedAt: rebuilt?.updatedAt ?? null
      });
    }
  );

  // Editar Producto + Modificadores (soporta PUT y PATCH)
  const updateProductoHandler = async (
    request: FastifyRequest,
    reply: import("fastify").FastifyReply
  ) => {
    const session = request.authSession;
    const { productoId } = request.params as { productoId: string };
    const body = z
      .object({
        nombre: z.string().min(2).max(160).optional(),
        descripcion: z.string().max(600).nullable().optional(),
        categoria: z.string().min(2).max(80).optional(),
        precio_venta: z.coerce.number().int().min(0).optional(),
        precio_gs: z.coerce.number().int().min(0).optional(),
        costo_insumo: z.coerce.number().int().min(0).optional(),
        costo_insumo_gs: z.coerce.number().int().min(0).optional(),
        disponible: z.boolean().optional(),
        modificadores: z
          .array(
            z.object({
              nombre: z.string().min(1).max(80),
              precio_extra: z.coerce.number().int().min(0).default(0),
              obligatorio: z.boolean().default(false),
              disponible: z.boolean().optional()
            })
          )
          .optional()
      })
      .safeParse(request.body);

    if (!session || !body.success) {
      return reply.code(400).send({ status: "error", code: "INVALID_BODY" });
    }

    const prod = await prisma.producto.findUnique({
      where: { id: productoId }
    });
    if (!prod) {
      return reply.code(404).send({ status: "error", code: "NOT_FOUND" });
    }

    const resolved = await resolveAuthorizedSucursal(session, prod.sucursal_id);
    if (!resolved) {
      return reply.code(403).send({ status: "error", code: "FORBIDDEN" });
    }

    const d = body.data;
    const precioVenta = d.precio_gs ?? d.precio_venta;
    const costoInsumo = d.costo_insumo_gs ?? d.costo_insumo;

    await prisma.$transaction(async (tx) => {
      await tx.producto.update({
        where: { id: prod.id },
        data: {
          ...(d.nombre ? { nombre: d.nombre.trim() } : {}),
          ...(d.descripcion !== undefined
            ? { descripcion: d.descripcion?.trim() || null }
            : {}),
          ...(d.categoria ? { categoria: d.categoria.trim() } : {}),
          ...(precioVenta !== undefined ? { precio_venta: precioVenta } : {}),
          ...(costoInsumo !== undefined ? { costo_insumo: costoInsumo } : {}),
          ...(d.disponible !== undefined ? { disponible: d.disponible } : {})
        }
      });

      if (d.modificadores) {
        await tx.modificadorProducto.deleteMany({
          where: { producto_id: prod.id }
        });
        const validMods = d.modificadores.filter(
          (m) => m.nombre.trim().length > 0
        );
        if (validMods.length > 0) {
          await tx.modificadorProducto.createMany({
            data: validMods.map((m) => ({
              organizacion_id: resolved.organizacionId,
              sucursal_id: resolved.sucursalId,
              producto_id: prod.id,
              nombre: m.nombre.trim(),
              precio_extra: m.precio_extra,
              obligatorio: m.obligatorio,
              disponible: m.disponible ?? true
            }))
          });
        }
      }
    });

    await invalidateAndRebuildBranchMenuCache(env, resolved.sucursalId);
    return reply.send({ status: "ok" });
  };

  app.patch(
    "/operacion/menu/productos/:productoId",
    { preHandler: [requireCatalogManager] },
    updateProductoHandler
  );
  app.put(
    "/operacion/menu/productos/:productoId",
    { preHandler: [requireCatalogManager] },
    updateProductoHandler
  );

  // Eliminar Producto
  app.delete(
    "/operacion/menu/productos/:productoId",
    { preHandler: [requireCatalogManager] },
    async (request, reply) => {
      const session = request.authSession;
      const { productoId } = request.params as { productoId: string };
      if (!session) return;

      const prod = await prisma.producto.findUnique({
        where: { id: productoId }
      });
      if (!prod) {
        return reply.code(404).send({ status: "error", code: "NOT_FOUND" });
      }

      const resolved = await resolveAuthorizedSucursal(
        session,
        prod.sucursal_id
      );
      if (!resolved) {
        return reply.code(403).send({ status: "error", code: "FORBIDDEN" });
      }

      const quitado = await prisma.$transaction((tx) =>
        quitarPlatosDeCarta(tx, resolved.organizacionId, resolved.sucursalId, [
          prod.id
        ])
      );
      await invalidateAndRebuildBranchMenuCache(env, resolved.sucursalId);

      return reply.send({
        status: "ok",
        archivado: quitado.archivados > 0
      });
    }
  );

  // Importador IA Paso 1: Subir PDF / Imagen / CSV, guardar PDF oficial y extraer tabla editable
  const extractAiMenuHandler = async (
    request: FastifyRequest,
    reply: import("fastify").FastifyReply
  ) => {
    const session = request.authSession;
    const parsed = ExtractAiMenuSchema.safeParse(request.body);
    if (!session || !parsed.success) {
      return reply.code(400).send({
        status: "error",
        code: "INVALID_UPLOAD",
        message: "Datos de archivo de carta inválidos."
      });
    }

    const d = parsed.data;
    const resolved = await resolveAuthorizedSucursal(session, d.sucursal_id);
    if (!resolved) {
      return reply.code(403).send({ status: "error", code: "FORBIDDEN" });
    }

    const fileName = d.file_name ?? d.fileName ?? "carta_oficial.pdf";
    const mimeType = d.mime_type ?? d.mimeType ?? "application/pdf";
    const fileBase64 = d.base64_data ?? d.fileBase64;
    const rawTextOrCsv = d.raw_text ?? d.rawTextOrCsv;

    const archivos = [
      ...(d.archivos ?? []).map((a) => ({
        fileName: a.file_name,
        mimeType: a.mime_type,
        base64: a.base64_data
      })),
      ...(fileBase64 ? [{ fileName, mimeType, base64: fileBase64 }] : [])
    ];

    // Lo subido queda como "carta pendiente": el bot solo la usa si el dueño lo confirma al importar.
    const cartaPendiente =
      archivos.length > 0
        ? await guardarCartaPendiente(
            resolved.organizacionId,
            resolved.sucursalId,
            archivos.map((a) => ({ contenido: decodificarBase64(a.base64) }))
          )
        : null;
    if (archivos.length === 0) {
      await descartarCartaPendiente(resolved.organizacionId, resolved.sucursalId);
    }

    const rawExtraction = await menuExtractor.extractMenuFromUpload({
      fileName,
      mimeType,
      archivos,
      ...(rawTextOrCsv ? { rawTextOrCsv } : {})
    });

    return reply.send({
      status: "ok",
      menuPdfUrl: null,
      cartaPendiente: cartaPendiente
        ? { tipo: cartaPendiente.tipo, cantidad: cartaPendiente.archivos.length }
        : null,
      extraction: {
        ok: rawExtraction.ok,
        sourceMode: rawExtraction.usedOpenAI ? "OPENAI_VISION" : "FALLBACK_ASSISTED",
        warnings: rawExtraction.warningMessage
          ? [rawExtraction.warningMessage]
          : [],
        platos: rawExtraction.platos.map((p) => ({
          nombre: p.nombre,
          descripcion: p.descripcion,
          categoria: p.categoria,
          precio_gs: p.precio_venta,
          precio_venta: p.precio_venta,
          costo_insumo_gs: p.costo_insumo,
          costo_insumo: p.costo_insumo,
          confianza_baja: p.confianza_baja,
          modificadores: p.modificadores
        }))
      }
    });
  };

  app.post(
    "/operacion/menu/import-preview",
    { preHandler: [requireCatalogManager], bodyLimit: 40 * 1024 * 1024 },
    extractAiMenuHandler
  );
  app.post(
    "/operacion/menu/importar-ia/extraer",
    { preHandler: [requireCatalogManager], bodyLimit: 40 * 1024 * 1024 },
    extractAiMenuHandler
  );

  // Servir PDF Oficial de la Carta de la Sucursal
  app.get(
    "/operacion/menu-pdf/:sucursalId",
    { preHandler: [requireCatalogManager] },
    async (request, reply) => {
      const session = request.authSession;
      const { sucursalId } = request.params as { sucursalId: string };
      if (!session) return;

      const resolved = await resolveAuthorizedSucursal(session, sucursalId);
      if (!resolved) {
        return reply.code(403).send({ status: "error", code: "FORBIDDEN" });
      }

      const buf = await leerPdfCartaBot(
        resolved.organizacionId,
        resolved.sucursalId
      );
      if (!buf) {
        return reply.code(404).send({
          status: "error",
          code: "PDF_NOT_FOUND",
          message: "El archivo PDF de la carta no se encuentra en el servidor."
        });
      }
      return reply
        .header("Content-Type", "application/pdf")
        .header("Content-Disposition", 'inline; filename="carta.pdf"')
        .header("Cross-Origin-Resource-Policy", "cross-origin")
        .send(buf);
    }
  );

  // Ver una foto de la carta guardada para el bot (solo usuarios del restaurante)
  app.get(
    "/operacion/menu-fotos/:sucursalId/:archivo",
    { preHandler: [requireTenantMember] },
    async (request, reply) => {
      const session = request.authSession;
      const { sucursalId, archivo } = request.params as {
        sucursalId: string;
        archivo: string;
      };
      if (!session) return;

      const resolved = await resolveAuthorizedSucursal(session, sucursalId);
      if (!resolved) {
        return reply.code(403).send({ status: "error", code: "FORBIDDEN" });
      }
      const buf = await leerFotoCartaBot(
        resolved.organizacionId,
        resolved.sucursalId,
        archivo
      );
      if (!buf) {
        return reply.code(404).send({ status: "error", code: "NOT_FOUND" });
      }
      const ext = archivo.split(".").pop();
      return reply
        .header(
          "Content-Type",
          ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg"
        )
        .header("Cache-Control", "private, max-age=300")
        .header("Cross-Origin-Resource-Policy", "cross-origin")
        .send(buf);
    }
  );

  // Dejar de usar la carta guardada en el bot (el bot pasa a describir los platos por texto)
  app.delete(
    "/operacion/menu/carta-bot",
    { preHandler: [requireCatalogManager] },
    async (request, reply) => {
      const session = request.authSession;
      const query = request.query as { sucursalId?: string };
      if (!session || !query.sucursalId) {
        return reply.code(400).send({ status: "error", code: "INVALID_BRANCH" });
      }
      const resolved = await resolveAuthorizedSucursal(session, query.sucursalId);
      if (!resolved) {
        return reply.code(403).send({ status: "error", code: "FORBIDDEN" });
      }
      await borrarCartaBot(resolved.organizacionId, resolved.sucursalId);
      await prisma.sucursal.update({
        where: { id: resolved.sucursalId },
        data: { menu_pdf_url: null, menu_fotos_json: Prisma.DbNull }
      });
      await invalidateAndRebuildBranchMenuCache(env, resolved.sucursalId);
      return reply.send({ status: "ok" });
    }
  );

  // Importador IA Paso 2: Confirmar e Importar X platos revisados en transacción atómica
  const confirmImportHandler = async (
    request: FastifyRequest,
    reply: import("fastify").FastifyReply
  ) => {
    const session = request.authSession;
    const parsed = ConfirmImportAiMenuSchema.safeParse(request.body);
    if (!session || !parsed.success) {
      return reply.code(400).send({
        status: "error",
        code: "INVALID_IMPORT_PAYLOAD",
        message: "Revisa los platos a importar."
      });
    }

    const d = parsed.data;
    const resolved = await resolveAuthorizedSucursal(session, d.sucursal_id);
    if (!resolved) {
      return reply.code(403).send({ status: "error", code: "FORBIDDEN" });
    }

    const modo =
      d.modo ?? (d.reemplazar_catalogo ? "REEMPLAZAR" : "SUMAR_ACTUALIZAR");

    const resultado = await prisma.$transaction(
      (tx) =>
        aplicarImportacionCarta(tx, {
          organizacionId: resolved.organizacionId,
          sucursalId: resolved.sucursalId,
          modo,
          platos: d.platos.map((plato) => ({
            nombre: plato.nombre,
            descripcion: plato.descripcion ?? null,
            categoria: plato.categoria,
            precioGs: plato.precio_gs ?? plato.precio_venta ?? 0,
            costoInsumoGs: plato.costo_insumo_gs ?? plato.costo_insumo ?? 0,
            modificadores: plato.modificadores.map((m) => ({
              nombre: m.nombre,
              precioExtraGs: m.precio_extra,
              obligatorio: m.obligatorio
            }))
          }))
        }),
      { timeout: 60_000, maxWait: 10_000 }
    );

    // Carta para el bot: solo si el dueño eligió usarla. Si no, la anterior queda como estaba.
    let cartaGuardada: "PDF" | "FOTOS" | null = null;
    if (d.guardar_carta_para_bot) {
      const publicada = await publicarCartaPendienteParaBot(
        resolved.organizacionId,
        resolved.sucursalId
      );
      if (publicada) {
        await prisma.sucursal.update({
          where: { id: resolved.sucursalId },
          data: {
            menu_pdf_url: publicada.menuPdfUrl,
            menu_fotos_json: publicada.menuFotos
              ? publicada.menuFotos.map((f) => ({
                  archivo: f.archivo,
                  mimeType: f.mimeType
                }))
              : Prisma.DbNull
          }
        });
        cartaGuardada = publicada.menuPdfUrl ? "PDF" : "FOTOS";
      }
    } else {
      await descartarCartaPendiente(resolved.organizacionId, resolved.sucursalId);
    }

    const rebuilt = await invalidateAndRebuildBranchMenuCache(
      env,
      resolved.sucursalId
    );

    return reply.code(201).send({
      status: "ok",
      modo,
      importedCount: resultado.creados + resultado.actualizados,
      creados: resultado.creados,
      actualizados: resultado.actualizados,
      eliminados: resultado.eliminados,
      archivados: resultado.archivados,
      cartaGuardada,
      redisUpdatedAt: rebuilt?.updatedAt ?? null
    });
  };

  app.post(
    "/operacion/menu/import-confirm",
    { preHandler: [requireCatalogManager] },
    confirmImportHandler
  );
  app.post(
    "/operacion/menu/importar-ia/confirmar",
    { preHandler: [requireCatalogManager] },
    confirmImportHandler
  );

  // Clonar Menú entre Sucursales de la misma Organización
  const cloneMenuHandler = async (
    request: FastifyRequest,
    reply: import("fastify").FastifyReply
  ) => {
    const session = request.authSession;
    const parsed = CloneBranchMenuSchema.safeParse(request.body);
    if (!session || !parsed.success) {
      return reply.code(400).send({ status: "error", code: "INVALID_BODY" });
    }

    if (session.rol === "ENCARGADO") {
      return reply.code(403).send({
        status: "error",
        code: "FORBIDDEN_CLONE",
        message:
          "Solo el DUEÑO o SUPER_ADMIN puede clonar menús entre sucursales."
      });
    }

    const { source_sucursal_id, target_sucursal_id } = parsed.data;
    if (source_sucursal_id === target_sucursal_id) {
      return reply.code(400).send({
        status: "error",
        code: "SAME_BRANCH",
        message: "La sucursal origen y destino deben ser distintas."
      });
    }

    const [sourceBranch, targetBranch] = await Promise.all([
      prisma.sucursal.findUnique({
        where: { id: source_sucursal_id },
        include: {
          productos: {
            where: { archivado: false },
            include: { modificadores: true }
          }
        }
      }),
      prisma.sucursal.findUnique({
        where: { id: target_sucursal_id }
      })
    ]);

    if (
      !sourceBranch ||
      !targetBranch ||
      sourceBranch.organizacion_id !== targetBranch.organizacion_id
    ) {
      return reply.code(403).send({
        status: "error",
        code: "CROSS_ORG_CLONE_FORBIDDEN",
        message: "Ambas sucursales deben pertenecer al mismo restaurante."
      });
    }

    if (
      session.rol === "DUENO" &&
      sourceBranch.organizacion_id !== session.organizacionId
    ) {
      return reply.code(403).send({ status: "error", code: "FORBIDDEN" });
    }

    const resultadoClon = await prisma.$transaction(
      (tx) =>
        aplicarImportacionCarta(tx, {
          organizacionId: targetBranch.organizacion_id,
          sucursalId: targetBranch.id,
          modo: parsed.data.reemplazar_destino ? "REEMPLAZAR" : "SUMAR_ACTUALIZAR",
          platos: sourceBranch.productos.map((prod) => ({
            nombre: prod.nombre,
            descripcion: prod.descripcion,
            categoria: prod.categoria,
            precioGs: prod.precio_venta,
            costoInsumoGs: prod.costo_insumo,
            modificadores: prod.modificadores.map((m) => ({
              nombre: m.nombre,
              precioExtraGs: m.precio_extra,
              obligatorio: m.obligatorio
            }))
          }))
        }),
      { timeout: 60_000, maxWait: 10_000 }
    );
    const clonedCount = resultadoClon.creados + resultadoClon.actualizados;

    await invalidateAndRebuildBranchMenuCache(env, targetBranch.id);

    return reply.send({
      status: "ok",
      clonedCount
    });
  };

  app.post(
    "/operacion/menu/clone",
    { preHandler: [requireCatalogManager] },
    cloneMenuHandler
  );
  app.post(
    "/operacion/menu/clonar",
    { preHandler: [requireCatalogManager] },
    cloneMenuHandler
  );

  // ==========================================================================
  // 3. CONFIGURACIÓN OPERATIVA, ACCESOS POR PIN Y ZONAS DE DELIVERY
  // ==========================================================================
  app.get(
    "/operacion/configuracion",
    { preHandler: [requireTenantMember] },
    async (request, reply) => {
      const session = request.authSession;
      if (!session) return;

      const query = request.query as { sucursalId?: string };
      const resolved = await resolveAuthorizedSucursal(
        session,
        query.sucursalId
      );
      if (!resolved) {
        return reply.code(403).send({ status: "error", code: "FORBIDDEN" });
      }

      const [sucursal, allBranches, zonas, empleadosPin, productosActivosCount] =
        await Promise.all([
          prisma.sucursal.findUnique({
            where: { id: resolved.sucursalId },
            include: { organizacion: true }
          }),
          prisma.sucursal.findMany({
            where: { organizacion_id: resolved.organizacionId },
            orderBy: [{ es_casa_matriz: "desc" }, { createdAt: "asc" }]
          }),
          prisma.zonaDelivery.findMany({
            where: {
              organizacion_id: resolved.organizacionId,
              sucursal_id: resolved.sucursalId
            },
            orderBy: { costo_envio: "asc" }
          }),
          prisma.empleadoPin.findMany({
            where: {
              organizacion_id: resolved.organizacionId,
              sucursal_id: resolved.sucursalId
            },
            orderBy: [{ activo: "desc" }, { createdAt: "desc" }]
          }),
          prisma.producto.count({
            where: {
              organizacion_id: resolved.organizacionId,
              sucursal_id: resolved.sucursalId,
              disponible: true
            }
          })
        ]);

      if (!sucursal) {
        return reply.code(404).send({ status: "error", code: "NOT_FOUND" });
      }

      const mappedBranches = (
        session.rol === "ENCARGADO"
          ? allBranches.filter((b) => b.id === session.sucursalId)
          : allBranches
      ).map((b) => ({
        id: b.id,
        nombre: b.nombre,
        ciudad: b.ciudad,
        codigoAcceso: b.codigo_acceso
      }));

      return reply.send({
        status: "ok",
        configuracion: {
          id: sucursal.id,
          sucursalId: sucursal.id,
          nombre: sucursal.nombre,
          sucursalNombre: sucursal.nombre,
          ciudad: sucursal.ciudad,
          direccion: sucursal.direccion,
          ubicacionMapsUrl: sucursal.ubicacion_maps_url,
          telefonoLocal: sucursal.telefono_local,
          telefonoEmergencia: sucursal.telefono_emergencia,
          whatsappNumero: sucursal.whatsapp_numero,
          whatsappConectado: sucursal.whatsapp_conectado,
          restauranteNombre: sucursal.organizacion.nombre,
          logoUrl: sucursal.organizacion.logo_url,
          usaVozPersonalizada: sucursal.organizacion.usa_voz_personalizada,
          modoAudioWhatsapp: sucursal.organizacion.modo_audio_whatsapp,
          nivelFormalidad: sucursal.organizacion.nivel_formalidad,
          nivelEmojis: sucursal.organizacion.nivel_emojis,
          nombreAsistente: sucursal.organizacion.nombre_asistente,
          ritmoHumanoSeg: sucursal.organizacion.ritmo_humano_seg,
          codigoAcceso: sucursal.codigo_acceso ?? "LOCAL-01",
          permiteCancelacionCliente: sucursal.permite_cancelacion_cliente,
          minutosLimiteCancelacion: sucursal.minutos_limite_cancelacion,
          aceptaDelivery: sucursal.acepta_delivery,
          aceptaRetiro: sucursal.acepta_retiro,
          emiteFacturaRuc: sucursal.emite_factura_ruc,
          datosTransferencia: sucursal.datos_transferencia,
          horariosAtencionJson: sucursal.horarios_atencion_json,
          instruccionesExtraLocal: sucursal.instrucciones_extra_local,
          menuPdfUrl: sucursal.menu_pdf_url,
          aceptaReservas: sucursal.acepta_reservas,
          productosActivosCount,
          hasPinCaja: Boolean(sucursal.pin_caja_hash),
          hasPinCocina: Boolean(sucursal.pin_cocina_hash),
          empleadosPin: empleadosPin.map((emp) => ({
            id: emp.id,
            nombre: emp.nombre,
            cargo: emp.cargo,
            puesto: emp.puesto,
            activo: emp.activo,
            ultimoAccesoAt: emp.ultimo_acceso_at?.toISOString() ?? null,
            createdAt: emp.createdAt.toISOString()
          })),
          zonasDelivery: zonas.map((z) => ({
            id: z.id,
            nombre: z.nombre_zona,
            nombreZona: z.nombre_zona,
            tarifaGs: z.costo_envio,
            costoEnvio: z.costo_envio,
            radioKm: z.radio_km,
            activa: true
          }))
        },
        sucursales: mappedBranches,
        sucursalesDisponibles: mappedBranches
      });
    }
  );

  const updateReglasHandler = async (
    request: FastifyRequest,
    reply: import("fastify").FastifyReply
  ) => {
    const session = request.authSession;
    const parsed = UpdateBranchConfigSchema.safeParse(request.body);
    if (!session || !parsed.success) {
      return reply.code(400).send({
        status: "error",
        code: "INVALID_CONFIG",
        message: parsed.error?.issues[0]?.message ?? "Configuración inválida."
      });
    }

    const d = parsed.data;
    const resolved = await resolveAuthorizedSucursal(session, d.sucursal_id);
    if (!resolved) {
      return reply.code(403).send({ status: "error", code: "FORBIDDEN" });
    }

    // El logo del restaurante lo carga solo el equipo Voxly desde HQ: `logo_url` se ignora aquí.

    const updated = await prisma.sucursal.update({
      where: { id: resolved.sucursalId },
      data: {
        ...(d.codigo_acceso
          ? { codigo_acceso: d.codigo_acceso.trim().toUpperCase() }
          : {}),
        ...(d.permite_cancelacion_cliente !== undefined
          ? { permite_cancelacion_cliente: d.permite_cancelacion_cliente }
          : {}),
        ...(d.minutos_limite_cancelacion !== undefined
          ? { minutos_limite_cancelacion: d.minutos_limite_cancelacion }
          : {}),
        ...(d.telefono_emergencia !== undefined
          ? { telefono_emergencia: d.telefono_emergencia }
          : {}),
        ...(d.whatsapp_numero !== undefined
          ? { whatsapp_numero: d.whatsapp_numero?.trim() || null }
          : {}),
        ...(d.acepta_delivery !== undefined
          ? { acepta_delivery: d.acepta_delivery }
          : {}),
        ...(d.acepta_retiro !== undefined
          ? { acepta_retiro: d.acepta_retiro }
          : {}),
        ...(d.emite_factura_ruc !== undefined
          ? { emite_factura_ruc: d.emite_factura_ruc }
          : {}),
        ...(d.datos_transferencia !== undefined
          ? { datos_transferencia: d.datos_transferencia?.trim() || null }
          : {}),
        ...(d.horarios_atencion_json !== undefined
          ? {
              horarios_atencion_json: (() => {
                const h = d.horarios_atencion_json;
                if (h === null) return Prisma.DbNull;
                if ("version" in h) {
                  // Se rearma en el servidor: ordena los turnos y recalcula el texto que lee el bot.
                  const armado = construirHorariosAtencion(h.dias);
                  return armado
                    ? (armado as unknown as Prisma.InputJsonValue)
                    : Prisma.DbNull;
                }
                return h.resumen.trim() ? { resumen: h.resumen.trim() } : Prisma.DbNull;
              })()
            }
          : {}),
        ...(d.instrucciones_extra_local !== undefined
          ? {
              instrucciones_extra_local:
                d.instrucciones_extra_local?.trim() || null
            }
          : {}),
        ...(d.direccion !== undefined
          ? { direccion: d.direccion?.trim() || null }
          : {}),
        ...(d.ciudad !== undefined ? { ciudad: d.ciudad?.trim() || null } : {}),
        ...(d.ubicacion_maps_url !== undefined
          ? { ubicacion_maps_url: d.ubicacion_maps_url?.trim() || null }
          : {})
      }
    });

    return reply.send({
      status: "ok",
      configuracion: {
        codigoAcceso: updated.codigo_acceso,
        permiteCancelacionCliente: updated.permite_cancelacion_cliente,
        minutosLimiteCancelacion: updated.minutos_limite_cancelacion,
        aceptaDelivery: updated.acepta_delivery,
        aceptaRetiro: updated.acepta_retiro,
        emiteFacturaRuc: updated.emite_factura_ruc,
        datosTransferencia: updated.datos_transferencia,
        horariosAtencionJson: updated.horarios_atencion_json,
        instruccionesExtraLocal: updated.instrucciones_extra_local,
        direccion: updated.direccion,
        ciudad: updated.ciudad,
        ubicacionMapsUrl: updated.ubicacion_maps_url
      }
    });
  };

  app.patch(
    "/operacion/configuracion/reglas",
    { preHandler: [requireTenantMember] },
    updateReglasHandler
  );
  app.put(
    "/operacion/configuracion/reglas",
    { preHandler: [requireTenantMember] },
    updateReglasHandler
  );

  // Generar o Regenerar PIN de 4 dígitos para Caja o Cocina (se devuelve 1 sola vez en claro, en BD solo hash)
  const generatePinHandler = async (
    request: FastifyRequest,
    reply: import("fastify").FastifyReply
  ) => {
    const session = request.authSession;
    const parsed = GeneratePinSchema.safeParse(request.body);
    if (!session || !parsed.success) {
      return reply.code(400).send({ status: "error", code: "INVALID_BODY" });
    }

    const d = parsed.data;
    const resolved = await resolveAuthorizedSucursal(session, d.sucursal_id);
    if (!resolved) {
      return reply.code(403).send({ status: "error", code: "FORBIDDEN" });
    }

    const plainPin =
      d.pin ?? d.custom_pin ?? String(crypto.randomInt(1000, 10000));
    const hashed = hashOperationalPin(plainPin);

    const updated = await prisma.sucursal.update({
      where: { id: resolved.sucursalId },
      data:
        d.rol_operativo === "CAJA"
          ? { pin_caja_hash: hashed }
          : { pin_cocina_hash: hashed }
    });

    return reply.send({
      status: "ok",
      rolOperativo: d.rol_operativo,
      pinPlainOneTime: plainPin,
      plainPinOnce: plainPin,
      codigoAcceso: updated.codigo_acceso ?? "LOCAL-01"
    });
  };

  app.post(
    "/operacion/configuracion/pins",
    { preHandler: [requireTenantMember] },
    generatePinHandler
  );
  app.post(
    "/operacion/configuracion/generar-pin",
    { preHandler: [requireTenantMember] },
    generatePinHandler
  );

  // ==========================================================================
  // 3.B GESTIÓN DE PIN INDIVIDUAL POR EMPLEADO (ALTA, BAJA INSTANTÁNEA Y ROTACIÓN)
  // ==========================================================================
  app.post(
    "/operacion/configuracion/empleados-pin",
    { preHandler: [requireTenantMember] },
    async (request, reply) => {
      const session = request.authSession;
      const body = z
        .object({
          sucursal_id: z.string().uuid(),
          nombre: z.string().min(2).max(120),
          cargo: z.string().max(80).nullable().optional(),
          puesto: z.enum(["CAJA", "COCINA", "AMBOS"]).default("CAJA"),
          pin: z
            .string()
            .regex(/^\d{4}$/, "El PIN debe tener exactamente 4 dígitos")
            .optional()
        })
        .safeParse(request.body);

      if (!session || !body.success) {
        return reply.code(400).send({
          status: "error",
          code: "INVALID_EMPLOYEE_PIN",
          message:
            body.error?.issues[0]?.message ?? "Datos del empleado inválidos."
        });
      }

      const d = body.data;
      const resolved = await resolveAuthorizedSucursal(session, d.sucursal_id);
      if (!resolved) {
        return reply.code(403).send({ status: "error", code: "FORBIDDEN" });
      }

      const existingEmployees = await prisma.empleadoPin.findMany({
        where: {
          organizacion_id: resolved.organizacionId,
          sucursal_id: resolved.sucursalId
        }
      });

      let plainPin = d.pin ?? String(crypto.randomInt(1000, 10000));
      if (!d.pin) {
        for (let attempt = 0; attempt < 20; attempt++) {
          const candidate = String(crypto.randomInt(1000, 10000));
          const collision = existingEmployees.some((emp) =>
            verifyOperationalPin(candidate, emp.pin_hash)
          );
          if (!collision) {
            plainPin = candidate;
            break;
          }
        }
      } else {
        const collision = existingEmployees.some((emp) =>
          verifyOperationalPin(plainPin, emp.pin_hash)
        );
        if (collision) {
          return reply.code(409).send({
            status: "error",
            code: "PIN_ALREADY_IN_USE",
            message:
              "Ese PIN de 4 dígitos ya está asignado a otro empleado de esta sucursal. Elige uno distinto."
          });
        }
      }

      const hashed = hashOperationalPin(plainPin);
      const sucursal = await prisma.sucursal.findUnique({
        where: { id: resolved.sucursalId },
        select: { codigo_acceso: true }
      });

      const created = await prisma.empleadoPin.create({
        data: {
          organizacion_id: resolved.organizacionId,
          sucursal_id: resolved.sucursalId,
          nombre: d.nombre.trim(),
          cargo: d.cargo?.trim() || null,
          puesto: d.puesto,
          pin_hash: hashed,
          activo: true
        }
      });

      return reply.code(201).send({
        status: "ok",
        empleado: {
          id: created.id,
          nombre: created.nombre,
          cargo: created.cargo,
          puesto: created.puesto,
          activo: created.activo
        },
        pinPlainOneTime: plainPin,
        codigoAcceso: sucursal?.codigo_acceso ?? "LOCAL-01"
      });
    }
  );

  // Dar de Baja (Inutilizar PIN por despido o salida) o Reactivar Empleado
  app.patch(
    "/operacion/configuracion/empleados-pin/:empleadoId/estado",
    { preHandler: [requireTenantMember] },
    async (request, reply) => {
      const session = request.authSession;
      const { empleadoId } = request.params as { empleadoId: string };
      const body = z
        .object({ activo: z.boolean() })
        .safeParse(request.body);

      if (!session || !body.success) {
        return reply.code(400).send({ status: "error", code: "INVALID_BODY" });
      }

      const emp = await prisma.empleadoPin.findUnique({
        where: { id: empleadoId }
      });
      if (!emp) {
        return reply.code(404).send({ status: "error", code: "NOT_FOUND" });
      }

      const resolved = await resolveAuthorizedSucursal(
        session,
        emp.sucursal_id
      );
      if (!resolved) {
        return reply.code(403).send({ status: "error", code: "FORBIDDEN" });
      }

      const updated = await prisma.empleadoPin.update({
        where: { id: emp.id },
        data: { activo: body.data.activo }
      });

      return reply.send({
        status: "ok",
        empleado: {
          id: updated.id,
          nombre: updated.nombre,
          activo: updated.activo
        }
      });
    }
  );

  // Regenerar PIN de 4 dígitos para un Empleado existente
  app.post(
    "/operacion/configuracion/empleados-pin/:empleadoId/regenerar-pin",
    { preHandler: [requireTenantMember] },
    async (request, reply) => {
      const session = request.authSession;
      const { empleadoId } = request.params as { empleadoId: string };
      if (!session) return;

      const emp = await prisma.empleadoPin.findUnique({
        where: { id: empleadoId },
        include: {
          sucursal: { select: { codigo_acceso: true } }
        }
      });
      if (!emp) {
        return reply.code(404).send({ status: "error", code: "NOT_FOUND" });
      }

      const resolved = await resolveAuthorizedSucursal(
        session,
        emp.sucursal_id
      );
      if (!resolved) {
        return reply.code(403).send({ status: "error", code: "FORBIDDEN" });
      }

      const plainPin = String(crypto.randomInt(1000, 10000));
      const hashed = hashOperationalPin(plainPin);

      await prisma.empleadoPin.update({
        where: { id: emp.id },
        data: {
          pin_hash: hashed,
          activo: true
        }
      });

      return reply.send({
        status: "ok",
        empleadoNombre: emp.nombre,
        puesto: emp.puesto,
        pinPlainOneTime: plainPin,
        codigoAcceso: emp.sucursal.codigo_acceso ?? "LOCAL-01"
      });
    }
  );

  // Eliminar Empleado con PIN
  app.delete(
    "/operacion/configuracion/empleados-pin/:empleadoId",
    { preHandler: [requireTenantMember] },
    async (request, reply) => {
      const session = request.authSession;
      const { empleadoId } = request.params as { empleadoId: string };
      if (!session) return;

      const emp = await prisma.empleadoPin.findUnique({
        where: { id: empleadoId }
      });
      if (!emp) {
        return reply.code(404).send({ status: "error", code: "NOT_FOUND" });
      }

      const resolved = await resolveAuthorizedSucursal(
        session,
        emp.sucursal_id
      );
      if (!resolved) {
        return reply.code(403).send({ status: "error", code: "FORBIDDEN" });
      }

      await prisma.empleadoPin.delete({ where: { id: emp.id } });
      return reply.send({ status: "ok" });
    }
  );

  // Crear Zona de Delivery
  app.post(
    "/operacion/configuracion/zonas",
    { preHandler: [requireTenantMember] },
    async (request, reply) => {
      const session = request.authSession;
      const parsed = CreateZonaDeliverySchema.safeParse(request.body);
      if (!session || !parsed.success) {
        return reply.code(400).send({ status: "error", code: "INVALID_ZONA" });
      }

      const d = parsed.data;
      const resolved = await resolveAuthorizedSucursal(session, d.sucursal_id);
      if (!resolved) {
        return reply.code(403).send({ status: "error", code: "FORBIDDEN" });
      }

      const nombreZona = (d.nombre ?? d.nombre_zona ?? "Zona").trim();
      const costoEnvio = d.tarifa_gs ?? d.costo_envio ?? 0;

      const zona = await prisma.zonaDelivery.create({
        data: {
          organizacion_id: resolved.organizacionId,
          sucursal_id: resolved.sucursalId,
          nombre_zona: nombreZona,
          costo_envio: costoEnvio,
          radio_km: d.radio_km ?? null
        }
      });

      return reply.code(201).send({
        status: "ok",
        zona: {
          id: zona.id,
          nombre: zona.nombre_zona,
          nombreZona: zona.nombre_zona,
          tarifaGs: zona.costo_envio,
          costoEnvio: zona.costo_envio,
          radioKm: zona.radio_km,
          activa: true
        }
      });
    }
  );

  app.delete(
    "/operacion/configuracion/zonas/:zonaId",
    { preHandler: [requireTenantMember] },
    async (request, reply) => {
      const session = request.authSession;
      const { zonaId } = request.params as { zonaId: string };
      if (!session) return;

      const zona = await prisma.zonaDelivery.findUnique({
        where: { id: zonaId }
      });
      if (!zona) {
        return reply.code(404).send({ status: "error", code: "NOT_FOUND" });
      }

      const resolved = await resolveAuthorizedSucursal(
        session,
        zona.sucursal_id
      );
      if (!resolved) {
        return reply.code(403).send({ status: "error", code: "FORBIDDEN" });
      }

      await prisma.zonaDelivery.delete({ where: { id: zona.id } });
      return reply.send({ status: "ok" });
    }
  );

  // ==========================================================================
  // 4. PANTALLA DE RECEPCIÓN / CAJA (/caja)
  // ==========================================================================
  app.get(
    "/operacion/caja/pedidos",
    { preHandler: [requireCajaAccess] },
    async (request, reply) => {
      const session = request.authSession;
      if (!session) return;

      const query = request.query as { sucursalId?: string };
      const resolved = await resolveAuthorizedSucursal(
        session,
        query.sucursalId
      );
      if (!resolved) {
        return reply.code(403).send({ status: "error", code: "FORBIDDEN" });
      }

      const [sucursal, pedidos, productosDisponibles, zonas] =
        await Promise.all([
          prisma.sucursal.findUnique({
            where: { id: resolved.sucursalId },
            include: { organizacion: true }
          }),
          prisma.pedido.findMany({
            where: {
              organizacion_id: resolved.organizacionId,
              sucursal_id: resolved.sucursalId
            },
            orderBy: { createdAt: "desc" },
            take: 60,
            include: {
              cliente: true,
              zona_delivery: true,
              items: {
                include: {
                  producto: {
                    select: { id: true, nombre: true, categoria: true }
                  }
                }
              }
            }
          }),
          prisma.producto.findMany({
            where: {
              organizacion_id: resolved.organizacionId,
              sucursal_id: resolved.sucursalId,
              disponible: true
            },
            orderBy: [{ categoria: "asc" }, { nombre: "asc" }],
            include: {
              modificadores: {
                where: { disponible: true }
              }
            }
          }),
          prisma.zonaDelivery.findMany({
            where: {
              organizacion_id: resolved.organizacionId,
              sucursal_id: resolved.sucursalId
            },
            orderBy: { costo_envio: "asc" }
          })
        ]);

      return reply.send({
        status: "ok",
        sessionRole: session.rol,
        sucursal: {
          id: sucursal?.id ?? resolved.sucursalId,
          nombre: sucursal?.nombre ?? "Sucursal",
          restauranteNombre: sucursal?.organizacion.nombre ?? "Restaurante",
          logoUrl: sucursal?.organizacion.logo_url ?? null,
          codigoAcceso: sucursal?.codigo_acceso ?? "LOCAL-01"
        },
        pedidos: pedidos.map((p) => ({
          id: p.id,
          numeroDiario: p.numero_diario,
          canal: p.canal === "MOSTRADOR" ? "MANUAL" : p.canal,
          tipoEntrega: p.tipo_entrega,
          estado: p.estado,
          subtotal: p.subtotal,
          costoDelivery: p.costo_delivery,
          total: p.total,
          metodoPago: p.metodo_pago,
          pagado: p.pagado,
          conFacturaRuc: p.con_factura_ruc,
          rucFactura: p.cliente.ruc,
          razonSocial: p.cliente.razon_social,
          direccionEntrega: p.cliente.ultima_direccion,
          latitud: p.cliente.ultima_lat,
          longitud: p.cliente.ultima_lng,
          notasGenerales: p.notas_generales,
          motivoCancelacion: p.motivo_cancelacion,
          canceladoPor: p.cancelado_por,
          requiereDevolucionPago: p.requiere_devolucion_pago,
          zonaNombre: p.zona_delivery?.nombre_zona ?? null,
          zonaDelivery: p.zona_delivery
            ? {
                id: p.zona_delivery.id,
                nombre: p.zona_delivery.nombre_zona,
                tarifaGs: p.zona_delivery.costo_envio
              }
            : null,
          cliente: {
            id: p.cliente.id,
            nombre: p.cliente.nombre ?? "Cliente Mostrador",
            telefono: p.cliente.telefono,
            direccion: p.cliente.ultima_direccion,
            lat: p.cliente.ultima_lat,
            lng: p.cliente.ultima_lng,
            ruc: p.cliente.ruc,
            razonSocial: p.cliente.razon_social
          },
          items: p.items.map((it) => {
            const rawMods = Array.isArray(it.modificadores_json)
              ? (it.modificadores_json as Array<{
                  nombre: string;
                  precio_extra?: number;
                  precioExtra?: number;
                }>)
              : [];
            return {
              id: it.id,
              productoId: it.producto.id,
              nombreSnapshot: it.producto.nombre,
              productoNombre: it.producto.nombre,
              cantidad: it.cantidad,
              precioUnitario: it.precio_unitario,
              subtotal: it.subtotal,
              notasItem: it.notas,
              notas: it.notas,
              modificadores: rawMods.map((m) => ({
                nombre: m.nombre,
                precioExtra: m.precioExtra ?? m.precio_extra ?? 0,
                precio_extra: m.precio_extra ?? m.precioExtra ?? 0
              }))
            };
          }),
          createdAt: p.createdAt.toISOString(),
          aceptadoCocinaAt: p.aceptado_at?.toISOString() ?? null,
          aceptadoAt: p.aceptado_at?.toISOString() ?? null,
          listoAt: p.listo_at?.toISOString() ?? null,
          enviadoAt: p.enviado_at?.toISOString() ?? null,
          entregadoAt: p.entregado_at?.toISOString() ?? null,
          canceladoAt: p.cancelado_at?.toISOString() ?? null
        })),
        catalogoManual: productosDisponibles.map((pr) => ({
          id: pr.id,
          nombre: pr.nombre,
          categoria: pr.categoria,
          precioVenta: pr.precio_venta,
          modificadores: pr.modificadores.map((m) => ({
            id: m.id,
            nombre: m.nombre,
            precioExtra: m.precio_extra
          }))
        })),
        zonasDelivery: zonas.map((z) => ({
          id: z.id,
          nombreZona: z.nombre_zona,
          costoEnvio: z.costo_envio
        }))
      });
    }
  );

  // Crear Pedido Manual desde /caja usando calcularResumenPedido de /logica + emisión WebSocket/SSE
  const createManualPedidoHandler = async (
    request: FastifyRequest,
    reply: import("fastify").FastifyReply
  ) => {
    const session = request.authSession;
    const parsed = CreateManualPedidoSchema.safeParse(request.body);
    if (!session || !parsed.success) {
      return reply.code(400).send({
        status: "error",
        code: "INVALID_ORDER_PAYLOAD",
        message:
          parsed.error?.issues[0]?.message ?? "Datos del pedido inválidos."
      });
    }

    const d = parsed.data;
    const resolved = await resolveAuthorizedSucursal(session, d.sucursal_id);
    if (!resolved) {
      return reply.code(403).send({ status: "error", code: "FORBIDDEN" });
    }

    const productIds = d.items.map((i) => i.producto_id);
    const dbProductos = await prisma.producto.findMany({
      where: {
        id: { in: productIds },
        organizacion_id: resolved.organizacionId,
        sucursal_id: resolved.sucursalId
      },
      include: { modificadores: true }
    });

    const prodMap = new Map(dbProductos.map((p) => [p.id, p]));

    let costoEnvioZona = 0;
    if (d.tipo_entrega === "DELIVERY" && d.zona_delivery_id) {
      const zona = await prisma.zonaDelivery.findFirst({
        where: {
          id: d.zona_delivery_id,
          organizacion_id: resolved.organizacionId,
          sucursal_id: resolved.sucursalId
        }
      });
      if (zona) {
        costoEnvioZona = zona.costo_envio;
      }
    }

    const itemsParaCalculo = d.items.map((itemReq) => {
      const prod = prodMap.get(itemReq.producto_id);
      if (!prod) {
        throw new Error("Producto no encontrado en esta sucursal.");
      }

      const selectedMods =
        itemReq.modificadores && itemReq.modificadores.length > 0
          ? itemReq.modificadores.map((m) => ({
              ...(m.id ? { id: m.id } : {}),
              nombre: m.nombre,
              precio_extra: m.precio_extra
            }))
          : prod.modificadores
              .filter((m) => (itemReq.modificadores_ids ?? []).includes(m.id))
              .map((m) => ({
                id: m.id,
                nombre: m.nombre,
                precio_extra: m.precio_extra
              }));

      const itemNote = itemReq.notas_item ?? itemReq.notas ?? undefined;

      return {
        producto_id: prod.id,
        nombre: prod.nombre,
        cantidad: itemReq.cantidad,
        precio_venta: prod.precio_venta,
        costo_insumo: prod.costo_insumo,
        ...(itemNote ? { notas: itemNote } : {}),
        modificadores: selectedMods
      };
    });

    const resumenCalculado = calcularResumenPedido({
      items: itemsParaCalculo,
      tipo_entrega: d.tipo_entrega as TipoEntregaPedido,
      costo_envio_zona: costoEnvioZona
    });

    const clienteNombre = (d.cliente_nombre ?? "Cliente Mostrador").trim();
    const clienteTelefono = (
      d.cliente_telefono ?? `+595900${Date.now().toString().slice(-6)}`
    ).trim();
    const clienteDireccion = (
      d.direccion_entrega ??
      d.cliente_direccion ??
      ""
    ).trim();
    const clienteRuc = (d.ruc_factura ?? d.cliente_ruc ?? "").trim();
    const clienteRazonSocial = (
      d.razon_social ??
      d.cliente_razon_social ??
      ""
    ).trim();

    const dbCanal: "VOZ" | "WHATSAPP" | "MOSTRADOR" =
      d.canal === "MANUAL" ? "MOSTRADOR" : d.canal;
    const dbMetodoPago: "EFECTIVO" | "TRANSFERENCIA" | "TARJETA" =
      d.metodo_pago === "POS_TARJETA"
        ? "TARJETA"
        : d.metodo_pago === "QR"
          ? "TRANSFERENCIA"
          : d.metodo_pago;

    const initialEstado = d.enviar_directo_a_cocina ? "EN_COCINA" : "NUEVO";
    const now = new Date();

    const createdPedido = await prisma.$transaction(async (tx) => {
      const cliente = await tx.cliente.upsert({
        where: {
          organizacion_id_telefono: {
            organizacion_id: resolved.organizacionId,
            telefono: clienteTelefono
          }
        },
        update: {
          nombre: clienteNombre,
          ...(clienteDireccion ? { ultima_direccion: clienteDireccion } : {}),
          ...(clienteRuc ? { ruc: clienteRuc } : {}),
          ...(clienteRazonSocial ? { razon_social: clienteRazonSocial } : {})
        },
        create: {
          organizacion_id: resolved.organizacionId,
          telefono: clienteTelefono,
          nombre: clienteNombre,
          ultima_direccion: clienteDireccion || null,
          ruc: clienteRuc || null,
          razon_social: clienteRazonSocial || null
        }
      });

      const lastOrder = await tx.pedido.findFirst({
        where: {
          organizacion_id: resolved.organizacionId,
          sucursal_id: resolved.sucursalId
        },
        orderBy: { numero_diario: "desc" },
        select: { numero_diario: true }
      });

      const nextNumeroDiario = (lastOrder?.numero_diario ?? 100) + 1;

      const pedido = await tx.pedido.create({
        data: {
          organizacion_id: resolved.organizacionId,
          sucursal_id: resolved.sucursalId,
          cliente_id: cliente.id,
          zona_delivery_id:
            d.tipo_entrega === "DELIVERY" ? (d.zona_delivery_id ?? null) : null,
          numero_diario: nextNumeroDiario,
          canal: dbCanal,
          tipo_entrega: d.tipo_entrega,
          estado: initialEstado,
          ...(initialEstado === "EN_COCINA" ? { aceptado_at: now } : {}),
          subtotal: resumenCalculado.subtotal,
          costo_delivery: resumenCalculado.costo_delivery,
          total: resumenCalculado.total,
          ganancia_estimada: resumenCalculado.ganancia_estimada,
          metodo_pago: dbMetodoPago,
          pagado: d.pagado,
          con_factura_ruc: Boolean(
            d.con_factura_ruc || clienteRuc.length > 0
          ),
          notas_generales: d.notas_generales?.trim() || null
        }
      });

      await tx.itemPedido.createMany({
        data: resumenCalculado.items.map((it) => ({
          organizacion_id: resolved.organizacionId,
          sucursal_id: resolved.sucursalId,
          pedido_id: pedido.id,
          producto_id: it.producto_id,
          cantidad: it.cantidad,
          precio_unitario: it.precio_unitario,
          costo_unitario: it.costo_unitario_snapshot,
          costo_unitario_snapshot: it.costo_unitario_snapshot,
          subtotal: it.subtotal,
          notas: it.notas,
          modificadores_json: it.modificadores_json
        }))
      });

      return pedido;
    });

    emitBranchRealtimeEvent({
      event:
        initialEstado === "EN_COCINA" ? "pedido:actualizado" : "pedido:nuevo",
      sucursalId: resolved.sucursalId,
      organizacionId: resolved.organizacionId,
      data: {
        pedidoId: createdPedido.id,
        numeroDiario: createdPedido.numero_diario,
        estado: createdPedido.estado
      }
    });

    return reply.code(201).send({
      status: "ok",
      pedidoId: createdPedido.id,
      numeroDiario: createdPedido.numero_diario,
      resumen: resumenCalculado
    });
  };

  app.post(
    "/operacion/caja/pedidos",
    { preHandler: [requireCajaAccess] },
    createManualPedidoHandler
  );
  app.post(
    "/operacion/caja/pedidos-manual",
    { preHandler: [requireCajaAccess] },
    createManualPedidoHandler
  );

  // Cambiar Estado de Pedido desde /caja (Aceptar y Cocinar, Enviar a Motoboy, Marcar Entregado)
  app.patch(
    "/operacion/caja/pedidos/:pedidoId/estado",
    { preHandler: [requireCajaAccess] },
    async (request, reply) => {
      const session = request.authSession;
      const { pedidoId } = request.params as { pedidoId: string };
      const parsed = UpdateEstadoPedidoSchema.safeParse(request.body);
      const nextEstado = parsed.data?.estado ?? parsed.data?.nuevo_estado;

      if (!session || !parsed.success || !nextEstado) {
        return reply.code(400).send({ status: "error", code: "INVALID_STATE" });
      }

      const pedido = await prisma.pedido.findUnique({
        where: { id: pedidoId },
        include: { cliente: true }
      });
      if (!pedido) {
        return reply.code(404).send({ status: "error", code: "NOT_FOUND" });
      }

      const resolved = await resolveAuthorizedSucursal(
        session,
        pedido.sucursal_id
      );
      if (!resolved) {
        return reply.code(403).send({ status: "error", code: "FORBIDDEN" });
      }

      const transicion = validarTransicionPedido(
        pedido.estado as EstadoPedidoOperativo,
        nextEstado as EstadoPedidoOperativo
      );

      if (!transicion.valido) {
        return reply.code(409).send({
          status: "error",
          code: "INVALID_STATE_TRANSITION",
          message: transicion.motivo
        });
      }

      const now = new Date();
      const updated = await prisma.pedido.update({
        where: { id: pedido.id },
        data: {
          estado: nextEstado,
          ...(parsed.data.pagado !== undefined
            ? { pagado: parsed.data.pagado }
            : {}),
          ...(nextEstado === "EN_COCINA" && !pedido.aceptado_at
            ? { aceptado_at: now }
            : {}),
          ...(nextEstado === "LISTO" && !pedido.listo_at
            ? { listo_at: now }
            : {}),
          ...(nextEstado === "EN_CAMINO" && !pedido.enviado_at
            ? { enviado_at: now }
            : {}),
          ...(nextEstado === "ENTREGADO" && !pedido.entregado_at
            ? { entregado_at: now }
            : {})
        }
      });

      emitBranchRealtimeEvent({
        event: "pedido:actualizado",
        sucursalId: resolved.sucursalId,
        organizacionId: resolved.organizacionId,
        data: {
          pedidoId: updated.id,
          numeroDiario: updated.numero_diario,
          estado: updated.estado
        }
      });

      // Notificación automática de estado al WhatsApp del cliente (Tarea 4.D)
      if (whatsappProvider && pedido.cliente.telefono) {
        if (nextEstado === "EN_COCINA") {
          void sendOrderOrReservationWhatsAppNotification({
            whatsappProvider,
            organizacionId: resolved.organizacionId,
            sucursalId: resolved.sucursalId,
            clienteId: pedido.cliente_id,
            telefonoCliente: pedido.cliente.telefono,
            rawMessage: `Confirmado. Tu pedido #${updated.numero_diario} ya está en cocina.`,
            categoriaNotificacion: "PEDIDO"
          });
        } else if (nextEstado === "EN_CAMINO") {
          void sendOrderOrReservationWhatsAppNotification({
            whatsappProvider,
            organizacionId: resolved.organizacionId,
            sucursalId: resolved.sucursalId,
            clienteId: pedido.cliente_id,
            telefonoCliente: pedido.cliente.telefono,
            rawMessage: `Tu pedido #${updated.numero_diario} ya salió en camino.`,
            categoriaNotificacion: "PEDIDO"
          });
        }
      }

      return reply.send({
        status: "ok",
        pedido: {
          id: updated.id,
          estado: updated.estado
        }
      });
    }
  );

  // Cancelar Pedido con evaluarCancelacionPedido de /logica + disparo de Alerta Roja en /cocina
  app.post(
    "/operacion/caja/pedidos/:pedidoId/cancelar",
    { preHandler: [requireCajaAccess] },
    async (request, reply) => {
      const session = request.authSession;
      const { pedidoId } = request.params as { pedidoId: string };
      const parsed = CancelarPedidoSchema.safeParse(request.body);
      const motivoCancel =
        parsed.data?.motivo_cancelacion ?? parsed.data?.motivo;
      const actorCancel =
        parsed.data?.cancelado_por ?? parsed.data?.actor ?? "LOCAL";

      if (!session || !parsed.success || !motivoCancel) {
        return reply.code(400).send({
          status: "error",
          code: "INVALID_CANCEL_REASON",
          message: "Debes indicar un motivo de cancelación."
        });
      }

      const pedido = await prisma.pedido.findUnique({
        where: { id: pedidoId },
        include: { sucursal: true }
      });

      if (!pedido) {
        return reply.code(404).send({ status: "error", code: "NOT_FOUND" });
      }

      const resolved = await resolveAuthorizedSucursal(
        session,
        pedido.sucursal_id
      );
      if (!resolved) {
        return reply.code(403).send({ status: "error", code: "FORBIDDEN" });
      }

      const transicion = validarTransicionPedido(
        pedido.estado as EstadoPedidoOperativo,
        "CANCELADO"
      );
      if (!transicion.valido) {
        return reply.code(409).send({
          status: "error",
          code: "CANNOT_CANCEL_TERMINAL_ORDER",
          message: transicion.motivo
        });
      }

      const evaluacion = evaluarCancelacionPedido(
        {
          estado: pedido.estado as EstadoPedidoOperativo,
          aceptado_at: pedido.aceptado_at,
          pagado: pedido.pagado,
          metodo_pago: pedido.metodo_pago
        },
        {
          permite_cancelacion_cliente:
            pedido.sucursal.permite_cancelacion_cliente,
          minutos_limite_cancelacion:
            pedido.sucursal.minutos_limite_cancelacion
        }
      );

      if (
        actorCancel === "CLIENTE_IA" &&
        !evaluacion.permitido &&
        !parsed.data.forzar_local
      ) {
        return reply.code(409).send({
          status: "error",
          code: "CANCEL_WINDOW_EXPIRED",
          evaluacion,
          message:
            evaluacion.motivoRechazo ??
            "No se puede cancelar automáticamente este pedido."
        });
      }

      const wasInKitchen = pedido.estado === "EN_COCINA";

      const updated = await prisma.pedido.update({
        where: { id: pedido.id },
        data: {
          estado: "CANCELADO",
          motivo_cancelacion: motivoCancel.trim(),
          cancelado_por: actorCancel,
          cancelado_at: new Date(),
          requiere_devolucion_pago: evaluacion.requiereDevolucion
        }
      });

      if (wasInKitchen || evaluacion.alertaCocina) {
        emitBranchRealtimeEvent({
          event: "pedido:cancelado_en_cocina",
          sucursalId: resolved.sucursalId,
          organizacionId: resolved.organizacionId,
          data: {
            pedidoId: updated.id,
            numeroDiario: updated.numero_diario,
            motivoCancelacion: updated.motivo_cancelacion,
            motivo: updated.motivo_cancelacion,
            canceladoPor: updated.cancelado_por
          }
        });
      } else {
        emitBranchRealtimeEvent({
          event: "pedido:actualizado",
          sucursalId: resolved.sucursalId,
          organizacionId: resolved.organizacionId,
          data: {
            pedidoId: updated.id,
            numeroDiario: updated.numero_diario,
            estado: "CANCELADO"
          }
        });
      }

      return reply.send({
        status: "ok",
        evaluacion,
        decision: {
          alertaCocina: wasInKitchen || evaluacion.alertaCocina,
          requiereDevolucionPago: evaluacion.requiereDevolucion
        },
        pedido: {
          id: updated.id,
          numeroDiario: updated.numero_diario,
          estado: updated.estado,
          requiereDevolucionPago: updated.requiere_devolucion_pago
        }
      });
    }
  );

  // ==========================================================================
  // 5. PANTALLA DE COCINA / KDS (/cocina — REGLA DE PRIVACIDAD: CERO PRECIOS)
  // ==========================================================================
  app.get(
    "/operacion/cocina/pedidos",
    { preHandler: [requireCocinaAccess] },
    async (request, reply) => {
      const session = request.authSession;
      if (!session) return;

      const query = request.query as { sucursalId?: string };
      const resolved = await resolveAuthorizedSucursal(
        session,
        query.sucursalId
      );
      if (!resolved) {
        return reply.code(403).send({ status: "error", code: "FORBIDDEN" });
      }

      const hace15Min = new Date(Date.now() - 15 * 60 * 1000);

      const [sucursal, comandasEnCocina, canceladosRecientes] =
        await Promise.all([
          prisma.sucursal.findUnique({
            where: { id: resolved.sucursalId },
            select: {
              id: true,
              nombre: true,
              codigo_acceso: true,
              organizacion: { select: { nombre: true, logo_url: true } }
            }
          }),
          prisma.pedido.findMany({
            where: {
              organizacion_id: resolved.organizacionId,
              sucursal_id: resolved.sucursalId,
              estado: "EN_COCINA"
            },
            orderBy: { aceptado_at: "asc" },
            select: {
              // ⚠️ REGLA DE PRIVACIDAD ABSOLUTA: Jamás seleccionamos subtotal, total, precio_unitario ni ganancia_estimada
              id: true,
              numero_diario: true,
              canal: true,
              tipo_entrega: true,
              notas_generales: true,
              aceptado_at: true,
              createdAt: true,
              items: {
                select: {
                  id: true,
                  cantidad: true,
                  notas: true,
                  modificadores_json: true,
                  producto: {
                    select: {
                      nombre: true,
                      categoria: true
                    }
                  }
                }
              }
            }
          }),
          prisma.pedido.findMany({
            where: {
              organizacion_id: resolved.organizacionId,
              sucursal_id: resolved.sucursalId,
              estado: "CANCELADO",
              aceptado_at: { not: null },
              cancelado_at: { gte: hace15Min }
            },
            orderBy: { cancelado_at: "desc" },
            take: 5,
            select: {
              id: true,
              numero_diario: true,
              motivo_cancelacion: true,
              cancelado_por: true,
              cancelado_at: true
            }
          })
        ]);

      const mappedKdsOrders = comandasEnCocina.map((c) => ({
        id: c.id,
        numeroDiario: c.numero_diario,
        canal: c.canal === "MOSTRADOR" ? "MANUAL" : c.canal,
        tipoEntrega: c.tipo_entrega,
        estado: "EN_COCINA" as const,
        notasGenerales: c.notas_generales,
        createdAt: c.createdAt.toISOString(),
        aceptadoCocinaAt: (c.aceptado_at ?? c.createdAt).toISOString(),
        aceptadoAt: (c.aceptado_at ?? c.createdAt).toISOString(),
        items: c.items.map((it) => {
          const modsArray = Array.isArray(it.modificadores_json)
            ? (it.modificadores_json as Array<{ nombre: string }>)
            : [];
          return {
            id: it.id,
            nombreSnapshot: it.producto.nombre,
            productoNombre: it.producto.nombre,
            categoria: it.producto.categoria,
            cantidad: it.cantidad,
            notasItem: it.notas,
            notas: it.notas,
            modificadores: modsArray.map((m) => ({
              nombre: m.nombre
            }))
          };
        })
      }));

      return reply.send({
        status: "ok",
        sessionRole: session.rol,
        sucursal: {
          id: sucursal?.id ?? resolved.sucursalId,
          nombre: sucursal?.nombre ?? "Cocina",
          codigoAcceso: sucursal?.codigo_acceso ?? "LOCAL-01",
          restauranteNombre: sucursal?.organizacion.nombre ?? "Restaurante",
          logoUrl: sucursal?.organizacion.logo_url ?? null
        },
        pedidos: mappedKdsOrders,
        comandas: mappedKdsOrders,
        alertasCancelacion: canceladosRecientes.map((al) => ({
          id: al.id,
          numeroDiario: al.numero_diario,
          motivo: al.motivo_cancelacion ?? "Cancelado por cliente",
          canceladoPor: al.cancelado_por ?? "CLIENTE_IA",
          canceladoAt: al.cancelado_at?.toISOString() ?? new Date().toISOString()
        }))
      });
    }
  );

  // Botón Gigante MARCAR LISTO en /cocina
  const marcarListoKdsHandler = async (
    request: FastifyRequest,
    reply: import("fastify").FastifyReply
  ) => {
    const session = request.authSession;
    const { pedidoId } = request.params as { pedidoId: string };
    if (!session) return;

    const pedido = await prisma.pedido.findUnique({
      where: { id: pedidoId },
      include: { cliente: true }
    });
    if (!pedido) {
      return reply.code(404).send({ status: "error", code: "NOT_FOUND" });
    }

    const resolved = await resolveAuthorizedSucursal(
      session,
      pedido.sucursal_id
    );
    if (!resolved) {
      return reply.code(403).send({ status: "error", code: "FORBIDDEN" });
    }

    const transicion = validarTransicionPedido(
      pedido.estado as EstadoPedidoOperativo,
      "LISTO"
    );
    if (!transicion.valido) {
      return reply.code(409).send({
        status: "error",
        code: "INVALID_KDS_TRANSITION",
        message: transicion.motivo
      });
    }

    const updated = await prisma.pedido.update({
      where: { id: pedido.id },
      data: {
        estado: "LISTO",
        listo_at: new Date()
      }
    });

    emitBranchRealtimeEvent({
      event: "pedido:actualizado",
      sucursalId: resolved.sucursalId,
      organizacionId: resolved.organizacionId,
      data: {
        pedidoId: updated.id,
        numeroDiario: updated.numero_diario,
        estado: "LISTO"
      }
    });

    // Notificación automática cuando el pedido de RETIRO está LISTO en Cocina
    if (
      whatsappProvider &&
      updated.tipo_entrega === "RETIRO" &&
      pedido.cliente.telefono
    ) {
      void sendOrderOrReservationWhatsAppNotification({
        whatsappProvider,
        organizacionId: resolved.organizacionId,
        sucursalId: resolved.sucursalId,
        clienteId: pedido.cliente_id,
        telefonoCliente: pedido.cliente.telefono,
        rawMessage: `Tu pedido #${updated.numero_diario} ya está listo. Podés pasar a retirar por el local.`,
        categoriaNotificacion: "PEDIDO"
      });
    }

    return reply.send({
      status: "ok",
      pedidoId: updated.id,
      estado: updated.estado
    });
  };

  app.patch(
    "/operacion/cocina/pedidos/:pedidoId/listo",
    { preHandler: [requireCocinaAccess] },
    marcarListoKdsHandler
  );
  app.post(
    "/operacion/cocina/pedidos/:pedidoId/marcar-listo",
    { preHandler: [requireCocinaAccess] },
    marcarListoKdsHandler
  );

  // ==========================================================================
  // 6. MÓDULO DE REPORTES DE VENTAS Y CIERRE DE CAJA (/dashboard/reportes)
  // ==========================================================================
  app.get(
    "/operacion/reportes",
    { preHandler: [requireTenantMember] },
    async (request: FastifyRequest, reply) => {
      const session = request.authSession;
      if (!session || !session.organizacionId) {
        return reply.code(403).send({ status: "error", code: "FORBIDDEN" });
      }

      const query = request.query as {
        preset?: "HOY" | "AYER" | "7D" | "MES" | "CUSTOM";
        desde?: string;
        hasta?: string;
        from?: string;
        to?: string;
        sucursalId?: string;
        canal?: "ALL" | "WHATSAPP" | "VOZ" | "MOSTRADOR" | "MANUAL";
        metodoPago?:
          | "ALL"
          | "EFECTIVO"
          | "TRANSFERENCIA"
          | "TARJETA"
          | "POS_TARJETA"
          | "QR";
      };

      // Si es ENCARGADO, queda bloqueado exclusivamente a su sucursal asignada
      let targetSucursalId: string | "ALL" = "ALL";
      if (session.rol === "ENCARGADO") {
        if (!session.sucursalId) {
          return reply.code(403).send({ status: "error", code: "NO_BRANCH" });
        }
        if (
          query.sucursalId &&
          query.sucursalId !== "ALL" &&
          query.sucursalId !== session.sucursalId
        ) {
          return reply.code(403).send({
            status: "error",
            code: "CROSS_BRANCH_REPORT_FORBIDDEN"
          });
        }
        targetSucursalId = session.sucursalId;
      } else if (query.sucursalId && query.sucursalId !== "ALL") {
        targetSucursalId = query.sucursalId;
      }

      const organizacionReporte = await prisma.organizacion.findUnique({
        where: { id: session.organizacionId },
        select: { nombre: true, logo_url: true, zona_horaria: true }
      });

      // Rango en días locales del restaurante ("7D" = últimos 7 días contando hoy)
      const rango = calcularRangoReporte({
        preset: query.preset ?? "HOY",
        ahora: new Date(),
        zonaHoraria: organizacionReporte?.zona_horaria ?? "America/Asuncion",
        desde: query.from ?? query.desde ?? null,
        hasta: query.to ?? query.hasta ?? null
      });
      const preset = rango.preset;
      const startDate = rango.desde;
      const endDate = rango.hasta;

      const normalizedCanal: "WHATSAPP" | "VOZ" | "MOSTRADOR" | undefined =
        query.canal && query.canal !== "ALL"
          ? query.canal === "MANUAL"
            ? "MOSTRADOR"
            : query.canal
          : undefined;

      // Caja guarda los pagos con QR como TRANSFERENCIA: ambos se filtran y reportan juntos.
      const normalizedMetodoPago:
        | "EFECTIVO"
        | "TRANSFERENCIA"
        | "TARJETA"
        | undefined =
        query.metodoPago && query.metodoPago !== "ALL"
          ? query.metodoPago === "POS_TARJETA"
            ? "TARJETA"
            : query.metodoPago === "QR"
              ? "TRANSFERENCIA"
              : query.metodoPago
          : undefined;
      const agruparRankingPorNombre = targetSucursalId === "ALL";

      const baseWhere = {
        organizacion_id: session.organizacionId,
        ...(targetSucursalId !== "ALL"
          ? { sucursal_id: targetSucursalId }
          : {}),
        ...(normalizedCanal ? { canal: normalizedCanal } : {}),
        ...(normalizedMetodoPago ? { metodo_pago: normalizedMetodoPago } : {}),
        createdAt: {
          gte: startDate,
          lte: endDate
        }
      };

      const [sucursalesOrg, pedidosPeriodo] = await Promise.all([
        prisma.sucursal.findMany({
          where: { organizacion_id: session.organizacionId },
          orderBy: [{ es_casa_matriz: "desc" }, { createdAt: "asc" }]
        }),
        prisma.pedido.findMany({
          where: baseWhere,
          orderBy: { createdAt: "desc" },
          include: {
            sucursal: { select: { nombre: true } },
            cliente: {
              select: {
                nombre: true,
                telefono: true,
                ruc: true,
                razon_social: true
              }
            },
            items: {
              include: {
                producto: {
                  select: { nombre: true, categoria: true, archivado: true }
                }
              }
            }
          }
        })
      ]);

      let ventasTotalesGs = 0;
      let subtotalComidaGs = 0;
      let totalDeliveryRecaudadoGs = 0;
      let gananciaBrutaRealGs = 0;
      let pedidosEntregadosCount = 0;
      let pedidosCanceladosCount = 0;

      let whatsappCount = 0;
      let whatsappGs = 0;
      let vozCount = 0;
      let vozGs = 0;
      let manualCount = 0;
      let manualGs = 0;

      const porMetodoPago: Record<string, { count: number; totalGs: number }> =
        {
          EFECTIVO: { count: 0, totalGs: 0 },
          TRANSFERENCIA: { count: 0, totalGs: 0 },
          POS_TARJETA: { count: 0, totalGs: 0 }
        };

      let conRucCount = 0;
      let conRucGs = 0;
      let sinRucCount = 0;
      let sinRucGs = 0;

      let sumMinutosAceptacion = 0;
      let countAceptacion = 0;
      let sumMinutosCocina = 0;
      let countCocina = 0;

      const rankingMap = new Map<
        string,
        {
          nombre: string;
          unidades: number;
          ingresosGs: number;
          margenGs: number;
        }
      >();

      for (const p of pedidosPeriodo) {
        if (p.estado === "CANCELADO") {
          pedidosCanceladosCount++;
          continue;
        }

        ventasTotalesGs += p.total;
        subtotalComidaGs += p.subtotal;
        totalDeliveryRecaudadoGs += p.costo_delivery;
        if (p.estado === "ENTREGADO") {
          pedidosEntregadosCount++;
        }

        if (p.canal === "WHATSAPP") {
          whatsappCount++;
          whatsappGs += p.total;
        } else if (p.canal === "VOZ") {
          vozCount++;
          vozGs += p.total;
        } else {
          manualCount++;
          manualGs += p.total;
        }

        let costoPedidoSnapshot = 0;
        for (const it of p.items) {
          const costoSnap =
            it.costo_unitario_snapshot > 0
              ? it.costo_unitario_snapshot
              : it.costo_unitario;
          const costoTotalItem = costoSnap * it.cantidad;
          costoPedidoSnapshot += costoTotalItem;

          // El ranking solo muestra platos que siguen en la carta (los agotados por hoy también);
          // la plata y el margen del pedido se siguen contando completos.
          if (it.producto.archivado) continue;

          const claveRanking = agruparRankingPorNombre
            ? normalizarNombrePlato(it.producto.nombre)
            : it.producto_id;
          const currentRank = rankingMap.get(claveRanking) ?? {
            nombre: it.producto.nombre,
            unidades: 0,
            ingresosGs: 0,
            margenGs: 0
          };
          currentRank.unidades += it.cantidad;
          currentRank.ingresosGs += it.subtotal;
          currentRank.margenGs += it.subtotal - costoTotalItem;
          rankingMap.set(claveRanking, currentRank);
        }

        gananciaBrutaRealGs += p.subtotal - costoPedidoSnapshot;

        const mpKey =
          p.metodo_pago === "TARJETA" ? "POS_TARJETA" : p.metodo_pago;
        const bucket = porMetodoPago[mpKey] ?? { count: 0, totalGs: 0 };
        bucket.count += 1;
        bucket.totalGs += p.total;
        porMetodoPago[mpKey] = bucket;

        if (p.con_factura_ruc || Boolean(p.cliente.ruc)) {
          conRucCount++;
          conRucGs += p.total;
        } else {
          sinRucCount++;
          sinRucGs += p.total;
        }

        if (p.aceptado_at) {
          const minAcept =
            (p.aceptado_at.getTime() - p.createdAt.getTime()) / 60000;
          if (minAcept >= 0 && minAcept < 300) {
            sumMinutosAceptacion += minAcept;
            countAceptacion++;
          }
        }
        if (p.aceptado_at && p.listo_at) {
          const minCoc =
            (p.listo_at.getTime() - p.aceptado_at.getTime()) / 60000;
          if (minCoc >= 0 && minCoc < 300) {
            sumMinutosCocina += minCoc;
            countCocina++;
          }
        }
      }

      const ventasEfectivasCount =
        pedidosPeriodo.length - pedidosCanceladosCount;
      const ticketPromedioGs =
        ventasEfectivasCount > 0
          ? Math.round(ventasTotalesGs / ventasEfectivasCount)
          : 0;
      const margenPorcentaje =
        subtotalComidaGs > 0
          ? Math.round((gananciaBrutaRealGs / subtotalComidaGs) * 100)
          : 0;
      const tasaCancelacionPorcentaje =
        pedidosPeriodo.length > 0
          ? Math.round((pedidosCanceladosCount / pedidosPeriodo.length) * 100)
          : 0;

      const showGrossProfit =
        session.rol === "DUENO" || session.rol === "SUPER_ADMIN";

      const rankingProductos = Array.from(rankingMap.values())
        .sort((a, b) => b.ingresosGs - a.ingresosGs)
        .slice(0, 5)
        .map((r) => ({
          nombre: r.nombre,
          unidades: r.unidades,
          ingresosGs: r.ingresosGs,
          margenGs: showGrossProfit ? r.margenGs : null
        }));

      const reportesPayload = {
        organizacion: {
          nombre: organizacionReporte?.nombre ?? "",
          logoUrl: organizacionReporte?.logo_url ?? null
        },
        filters: {
          preset,
          from: startDate.toISOString(),
          to: endDate.toISOString(),
          desdeDia: rango.desdeDia,
          hastaDia: rango.hastaDia,
          sucursalId: targetSucursalId,
          canViewAllBranches: showGrossProfit,
          showGrossProfit
        },
        sucursales: (
          session.rol === "ENCARGADO"
            ? sucursalesOrg.filter((s) => s.id === session.sucursalId)
            : sucursalesOrg
        ).map((s) => ({
          id: s.id,
          nombre: s.nombre,
          ciudad: s.ciudad
        })),
        kpis: {
          ventasTotalesGs,
          subtotalComidaGs,
          totalDeliveryRecaudadoGs,
          gananciaBrutaRealGs: showGrossProfit ? gananciaBrutaRealGs : null,
          margenPorcentaje: showGrossProfit ? margenPorcentaje : null,
          pedidosEntregadosCount,
          pedidosCanceladosCount,
          tasaCancelacionPorcentaje,
          ticketPromedioGs,
          ahorroRetornoIa: {
            whatsappCount,
            whatsappGs,
            vozCount,
            vozGs,
            manualCount,
            manualGs
          }
        },
        cierreCaja: {
          porMetodoPago,
          totalDeliveryParaMotoboysGs: totalDeliveryRecaudadoGs,
          facturacionRuc: {
            conRucCount,
            conRucGs,
            sinRucCount,
            sinRucGs
          }
        },
        rankingProductos,
        rendimientoOperativo: {
          promedioAceptacionMinutos:
            countAceptacion > 0
              ? Math.round((sumMinutosAceptacion / countAceptacion) * 10) / 10
              : null,
          promedioCocinaMinutos:
            countCocina > 0
              ? Math.round((sumMinutosCocina / countCocina) * 10) / 10
              : null,
          pedidosMedidosCaja: countAceptacion,
          pedidosMedidosCocina: countCocina
        },
        listadoVentas: pedidosPeriodo.map((p) => ({
          id: p.id,
          numeroDiario: p.numero_diario,
          sucursalNombre: p.sucursal.nombre,
          createdAt: p.createdAt.toISOString(),
          canal: p.canal === "MOSTRADOR" ? "MANUAL" : p.canal,
          tipoEntrega: p.tipo_entrega,
          estado: p.estado,
          clienteNombre: p.cliente.nombre ?? "Cliente Mostrador",
          rucFactura: p.cliente.ruc,
          razonSocial: p.cliente.razon_social,
          metodoPago:
            p.metodo_pago === "TARJETA" ? "POS_TARJETA" : p.metodo_pago,
          subtotalGs: p.subtotal,
          costoDeliveryGs: p.costo_delivery,
          totalGs: p.total,
          gananciaEstimadaGs: showGrossProfit ? p.ganancia_estimada : null
        })),
        auditoriaCancelaciones: pedidosPeriodo
          .filter((p) => p.estado === "CANCELADO")
          .map((p) => ({
            id: p.id,
            numeroDiario: p.numero_diario,
            sucursalNombre: p.sucursal.nombre,
            canceladoAt: (p.cancelado_at ?? p.createdAt).toISOString(),
            canceladoPor: p.cancelado_por ?? "LOCAL",
            motivoCancelacion: p.motivo_cancelacion ?? "Sin motivo especificado",
            totalGs: p.total,
            requiereDevolucionPago: p.requiere_devolucion_pago
          }))
      };

      return reply.send({
        status: "ok",
        reportes: reportesPayload,
        reporte: reportesPayload
      });
    }
  );
}
