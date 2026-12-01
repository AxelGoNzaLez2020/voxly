import crypto from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  calculateVoiceQuotaStatus,
  maskEncryptedSecret,
  normalizeEmail,
  slugifyTenantName
} from "@voxly/logica";
import { encryptSecretAes256Gcm } from "@voxly/logica/crypto";
import type {
  ElevenLabsClient,
  EvolutionWhatsAppProvider
} from "@voxly/apis";
import type { AppEnv } from "../config/env.js";
import { checkDatabaseConnection, getPrismaClient } from "../lib/prisma.js";
import { checkRedisConnection } from "../lib/redis.js";
import { createAuthMiddleware } from "../middleware/auth.js";

const CreateOrganizacionSchema = z.object({
  nombre: z.string().min(2).max(120),
  rubro: z
    .enum(["GASTRONOMIA", "HOTEL", "LAVADERO", "CLINICA", "OTRO"])
    .default("GASTRONOMIA"),
  ruc_empresa: z.string().max(40).optional(),
  telefono_contacto: z.string().min(6).max(30),
  moneda: z.enum(["PYG", "USD", "BRL", "ARS"]).default("PYG"),
  zona_horaria: z.string().min(3).default("America/Asuncion"),
  modo_canales: z
    .enum(["POR_SUCURSAL", "CENTRALIZADO"])
    .default("POR_SUCURSAL"),
  plan: z.enum(["ESENCIAL", "PRO", "ENTERPRISE"]).default("PRO"),
  precio_mensual: z.coerce.number().int().min(0).default(350000),
  dia_vencimiento: z.coerce.number().int().min(1).max(28).default(5),
  limite_minutos_voz: z.coerce.number().int().min(10).default(300),
  notas_internas: z.string().optional(),
  // Primera Sucursal (Casa Matriz)
  sucursal_nombre: z.string().min(2).default("Casa Matriz"),
  sucursal_ciudad: z.string().default("Asunción"),
  sucursal_direccion: z.string().optional(),
  telefono_emergencia: z.string().optional(),
  // Primer Usuario (DUENO)
  email_dueno: z.string().email("El Gmail del dueño debe ser válido"),
  nombre_dueno: z.string().min(2).max(100),
  // Pago inicial opcional (SETUP_INICIAL)
  crear_pago_setup: z.boolean().default(true),
  monto_setup: z.coerce.number().int().min(0).default(500000),
  estado_setup: z.enum(["PENDIENTE", "PAGADO"]).default("PAGADO")
});

const CreateSucursalSchema = z.object({
  nombre: z.string().min(2).max(100),
  ciudad: z.string().max(80).default("Asunción"),
  direccion: z.string().max(200).optional(),
  telefono_local: z.string().max(30).optional(),
  telefono_emergencia: z.string().max(30).optional(),
  es_casa_matriz: z.boolean().default(false)
});

const CreateTenantUserSchema = z.object({
  email: z.string().email("Correo Gmail inválido"),
  nombre: z.string().min(2).max(100),
  rol: z.enum(["DUENO", "ENCARGADO"]),
  sucursal_id: z.string().uuid().nullable().optional()
});

const CreatePagoSchema = z.object({
  organizacion_id: z.string().uuid(),
  concepto: z.enum([
    "SETUP_INICIAL",
    "MENSUALIDAD",
    "SUCURSAL_EXTRA",
    "EXCEDENTE_MINUTOS",
    "VOZ_PERSONALIZADA"
  ]),
  periodo_mes: z.string().regex(/^\d{4}-\d{2}$/, "Formato YYYY-MM requerido"),
  monto: z.coerce.number().int().min(0),
  estado: z
    .enum(["PENDIENTE", "PAGADO", "VENCIDO", "ANULADO"])
    .default("PAGADO"),
  metodo_pago: z
    .enum(["TRANSFERENCIA", "EFECTIVO", "TARJETA", "OTRO"])
    .optional(),
  comprobante_ref: z.string().max(120).optional(),
  fecha_vencimiento: z.string().optional(),
  notas: z.string().optional()
});

const UpdateCanalesSucursalSchema = z.object({
  vapi_assistant_id: z.string().nullable().optional(),
  elevenlabs_voice_id: z.string().nullable().optional(),
  telefono_emergencia: z.string().nullable().optional(),
  telefono_local: z.string().nullable().optional(),
  whatsapp_numero: z.string().nullable().optional()
});

const UpdateIdentidadVozBotSchema = z.object({
  logo_url: z.string().nullable().optional(),
  modo_canales: z.enum(["POR_SUCURSAL", "CENTRALIZADO"]).optional(),
  usa_voz_personalizada: z.boolean().optional(),
  costo_addon_voz: z.coerce.number().int().min(0).optional(),
  elevenlabs_voice_id_org: z.string().nullable().optional(),
  modo_audio_whatsapp: z
    .enum(["SOLO_TEXTO", "ESPEJO_AUDIO", "SIEMPRE_AUDIO"])
    .optional(),
  nivel_formalidad: z
    .enum(["FORMAL_EJECUTIVO", "PROFESIONAL_CERCANO", "CERCANO_LOCAL"])
    .optional(),
  nivel_emojis: z.enum(["NINGUNO", "MINIMO"]).optional(),
  nombre_asistente: z.string().max(80).nullable().optional(),
  ritmo_humano_seg: z.coerce.number().int().min(1).max(5).optional()
});

const UpdateVoiceQuotaSchema = z.object({
  limite_minutos_voz: z.coerce.number().int().min(10).optional(),
  minutos_voz_usados_mes: z.coerce.number().int().min(0).optional(),
  reset_ciclo: z.boolean().optional()
});

function getCurrentPeriodMonth(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

/**
 * HQ Completo de Desarrolladores (/admin) — 6 Módulos:
 * 1. Resumen SaaS
 * 2. Empresas y Sucursales (+ Detalle, Usuarios DUENO/ENCARGADO, Kill Switch Global y por Sucursal)
 * 3. Pagos y Suscripciones (+ Generador idempotente de mensualidades)
 * 4. Canales (WhatsApp QR en vivo con AES-256-GCM + Voz Vapi/ElevenLabs + Desvío de emergencia)
 * 5. Consumo y Cuotas de Voz
 * 6. Auditoría (AuditLog) y Salud de Infraestructura
 */
export async function registerAdminRoutes(
  app: FastifyInstance,
  env: AppEnv,
  whatsappProvider: EvolutionWhatsAppProvider,
  elevenLabsClient?: ElevenLabsClient
): Promise<void> {
  const prisma = getPrismaClient();
  const { requireSuperAdmin } = createAuthMiddleware(env);

  // ==========================================================================
  // MÓDULO 1: RESUMEN SAAS (GET /admin/resumen)
  // ==========================================================================
  app.get(
    "/admin/resumen",
    { preHandler: [requireSuperAdmin] },
    async (_request, reply) => {
      const periodoActual = getCurrentPeriodMonth();

      const [organizaciones, pagosMes] = await Promise.all([
        prisma.organizacion.findMany({
          include: {
            sucursales: true,
            pagos_saas: {
              where: {
                OR: [
                  { estado: "VENCIDO" },
                  { estado: "PENDIENTE", periodo_mes: periodoActual }
                ]
              }
            }
          },
          orderBy: { createdAt: "desc" }
        }),
        prisma.pagoSaaS.findMany({
          where: { periodo_mes: periodoActual }
        })
      ]);

      const empresasActivas = organizaciones.filter((o) => o.activo).length;
      const empresasSuspendidas = organizaciones.length - empresasActivas;

      let totalSucursales = 0;
      let sucursalesActivas = 0;
      let whatsappsConectados = 0;

      for (const org of organizaciones) {
        totalSucursales += org.sucursales.length;
        for (const suc of org.sucursales) {
          if (suc.activo) sucursalesActivas++;
          if (suc.whatsapp_conectado) whatsappsConectados++;
        }
      }

      const mrrEstimadoGs = organizaciones
        .filter((o) => o.activo)
        .reduce((acc, o) => acc + o.precio_mensual, 0);

      let recaudadoMesGs = 0;
      let pendienteMesGs = 0;
      let vencidoMesGs = 0;

      for (const p of pagosMes) {
        if (p.estado === "PAGADO") recaudadoMesGs += p.monto;
        else if (p.estado === "PENDIENTE") pendienteMesGs += p.monto;
        else if (p.estado === "VENCIDO") vencidoMesGs += p.monto;
      }

      const alertasConsumoVoz = organizaciones
        .map((o) => {
          const q = calculateVoiceQuotaStatus(
            o.minutos_voz_usados_mes,
            o.limite_minutos_voz
          );
          return {
            organizacionId: o.id,
            nombre: o.nombre,
            plan: o.plan,
            usados: o.minutos_voz_usados_mes,
            limite: o.limite_minutos_voz,
            porcentaje: q.percentage,
            nivel: q.level
          };
        })
        .filter((item) => item.nivel !== "NORMAL");

      const alertasPrioritarias: Array<{
        readonly id: string;
        readonly tipo: "PAGO_PENDIENTE" | "WHATSAPP_DESCONECTADO" | "CUOTA_VOZ";
        readonly organizacionId: string;
        readonly organizacionNombre: string;
        readonly mensaje: string;
      }> = [];

      for (const org of organizaciones) {
        for (const pago of org.pagos_saas) {
          if (pago.estado === "VENCIDO" || pago.estado === "PENDIENTE") {
            alertasPrioritarias.push({
              id: `pago_${pago.id}`,
              tipo: "PAGO_PENDIENTE",
              organizacionId: org.id,
              organizacionNombre: org.nombre,
              mensaje: `Cobro ${pago.estado.toLowerCase()} (${pago.concepto} • ${pago.periodo_mes}) por Gs. ${pago.monto.toLocaleString("es-PY")}`
            });
          }
        }
        for (const suc of org.sucursales) {
          if (org.activo && suc.activo && !suc.whatsapp_conectado) {
            alertasPrioritarias.push({
              id: `wa_${suc.id}`,
              tipo: "WHATSAPP_DESCONECTADO",
              organizacionId: org.id,
              organizacionNombre: org.nombre,
              mensaje: `Sucursal "${suc.nombre}" sin WhatsApp conectado`
            });
          }
        }
      }

      return reply.send({
        status: "ok",
        resumen: {
          periodoActual,
          kpis: {
            empresasActivas,
            empresasSuspendidas,
            totalEmpresas: organizaciones.length,
            totalSucursales,
            sucursalesActivas,
            mrrEstimadoGs,
            recaudadoMesGs,
            pendienteMesGs,
            vencidoMesGs,
            whatsappsConectados,
            alertasConsumoCount: alertasConsumoVoz.length
          },
          alertasConsumoVoz,
          alertasPrioritarias: alertasPrioritarias.slice(0, 12)
        }
      });
    }
  );

  // ==========================================================================
  // MÓDULO 2: EMPRESAS Y SUCURSALES (/admin/organizaciones)
  // ==========================================================================
  app.get(
    "/admin/organizaciones",
    { preHandler: [requireSuperAdmin] },
    async (_request, reply) => {
      const orgs = await prisma.organizacion.findMany({
        orderBy: { createdAt: "desc" },
        include: {
          sucursales: {
            orderBy: [{ es_casa_matriz: "desc" }, { createdAt: "asc" }],
            include: {
              _count: {
                select: {
                  productos: true,
                  zonas_delivery: true
                }
              }
            }
          },
          usuarios: {
            orderBy: [{ rol: "asc" }, { createdAt: "asc" }]
          },
          pagos_saas: {
            orderBy: { createdAt: "desc" },
            take: 5
          }
        }
      });

      const items = orgs.map((org) => {
        const quota = calculateVoiceQuotaStatus(
          org.minutos_voz_usados_mes,
          org.limite_minutos_voz
        );
        const dueno = org.usuarios.find((u) => u.rol === "DUENO") ?? null;
        const tieneVencidos = org.pagos_saas.some(
          (p) => p.estado === "VENCIDO"
        );
        const tienePendientes = org.pagos_saas.some(
          (p) => p.estado === "PENDIENTE"
        );

        return {
          id: org.id,
          nombre: org.nombre,
          slug: org.slug,
          rubro: org.rubro,
          rucEmpresa: org.ruc_empresa,
          telefonoContacto: org.telefono_contacto,
          moneda: org.moneda,
          zonaHoraria: org.zona_horaria,
          modoCanales: org.modo_canales,
          plan: org.plan,
          precioMensual: org.precio_mensual,
          diaVencimiento: org.dia_vencimiento,
          limiteMinutosVoz: org.limite_minutos_voz,
          minutosVozUsadosMes: org.minutos_voz_usados_mes,
          quotaPorcentaje: quota.percentage,
          quotaNivel: quota.level,
          activo: org.activo,
          notasInternas: org.notas_internas,
          logoUrl: org.logo_url,
          usaVozPersonalizada: org.usa_voz_personalizada,
          costoAddonVoz: org.costo_addon_voz,
          elevenlabsVoiceIdOrg: org.elevenlabs_voice_id_org,
          modoAudioWhatsapp: org.modo_audio_whatsapp,
          nivelFormalidad: org.nivel_formalidad,
          nivelEmojis: org.nivel_emojis,
          nombreAsistente: org.nombre_asistente,
          ritmoHumanoSeg: org.ritmo_humano_seg,
          estadoPago: tieneVencidos
            ? "VENCIDO"
            : tienePendientes
              ? "PENDIENTE"
              : "AL_DIA",
          dueno: dueno
            ? {
                id: dueno.id,
                email: dueno.email,
                nombre: dueno.nombre,
                activo: dueno.activo
              }
            : null,
          sucursales: org.sucursales.map((s) => ({
            id: s.id,
            nombre: s.nombre,
            ciudad: s.ciudad,
            direccion: s.direccion,
            telefonoLocal: s.telefono_local,
            telefonoEmergencia: s.telefono_emergencia,
            esCasaMatriz: s.es_casa_matriz,
            evolutionInstance: s.evolution_instance,
            maskedToken: maskEncryptedSecret(s.evolution_token_enc),
            whatsappConectado: s.whatsapp_conectado,
            whatsappNumero: s.whatsapp_numero,
            vapiAssistantId: s.vapi_assistant_id,
            elevenlabsVoiceId: s.elevenlabs_voice_id,
            menuPdfUrl: s.menu_pdf_url,
            aceptaDelivery: s.acepta_delivery,
            aceptaRetiro: s.acepta_retiro,
            emiteFacturaRuc: s.emite_factura_ruc,
            datosTransferencia: s.datos_transferencia,
            aceptaReservas: s.acepta_reservas,
            productosCount: s._count.productos,
            zonasCount: s._count.zonas_delivery,
            activo: s.activo
          })),
          usuarios: org.usuarios.map((u) => ({
            id: u.id,
            email: u.email,
            nombre: u.nombre,
            rol: u.rol,
            activo: u.activo,
            sucursalId: u.sucursal_id,
            ultimoAccesoAt: u.ultimo_acceso_at?.toISOString() ?? null
          })),
          createdAt: org.createdAt.toISOString()
        };
      });

      return reply.send({
        status: "ok",
        organizaciones: items
      });
    }
  );

  // Alta Transaccional Atómica: Organizacion + Sucursal ("Casa Matriz") + Usuario (DUENO) + PagoSaaS + AuditLog
  app.post(
    "/admin/organizaciones",
    { preHandler: [requireSuperAdmin] },
    async (request, reply) => {
      const parsed = CreateOrganizacionSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          status: "error",
          code: "VALIDATION_ERROR",
          message:
            parsed.error.issues[0]?.message ?? "Datos de organización inválidos."
        });
      }

      const data = parsed.data;
      const actorId = request.authSession?.userId;
      if (!actorId) {
        return reply.code(401).send({ status: "error", code: "UNAUTHENTICATED" });
      }

      const normalizedOwnerEmail = normalizeEmail(data.email_dueno);
      const existingUser = await prisma.usuario.findUnique({
        where: { email: normalizedOwnerEmail }
      });

      if (existingUser) {
        return reply.code(409).send({
          status: "error",
          code: "EMAIL_ALREADY_REGISTERED",
          message: `El correo ${normalizedOwnerEmail} ya está registrado en la Lista Blanca.`
        });
      }

      const baseSlug = slugifyTenantName(data.nombre);
      const periodoActual = getCurrentPeriodMonth();

      const created = await prisma.$transaction(async (tx) => {
        const existingSlug = await tx.organizacion.findUnique({
          where: { slug: baseSlug }
        });

        const finalSlug = existingSlug
          ? `${baseSlug}-${crypto.randomBytes(2).toString("hex")}`
          : baseSlug;

        const organizacion = await tx.organizacion.create({
          data: {
            nombre: data.nombre.trim(),
            slug: finalSlug,
            rubro: data.rubro,
            ruc_empresa: data.ruc_empresa?.trim() || null,
            telefono_contacto: data.telefono_contacto.trim(),
            moneda: data.moneda,
            zona_horaria: data.zona_horaria,
            modo_canales: data.modo_canales,
            plan: data.plan,
            precio_mensual: data.precio_mensual,
            dia_vencimiento: data.dia_vencimiento,
            limite_minutos_voz: data.limite_minutos_voz,
            activo: true,
            notas_internas: data.notas_internas?.trim() || null
          }
        });

        const casaMatriz = await tx.sucursal.create({
          data: {
            organizacion_id: organizacion.id,
            nombre: data.sucursal_nombre.trim() || "Casa Matriz",
            ciudad: data.sucursal_ciudad.trim() || "Asunción",
            direccion: data.sucursal_direccion?.trim() || null,
            telefono_local: data.telefono_contacto.trim(),
            telefono_emergencia:
              data.telefono_emergencia?.trim() || data.telefono_contacto.trim(),
            es_casa_matriz: true,
            activo: true
          }
        });

        const dueno = await tx.usuario.create({
          data: {
            email: normalizedOwnerEmail,
            nombre: data.nombre_dueno.trim(),
            rol: "DUENO",
            activo: true,
            organizacion_id: organizacion.id,
            sucursal_id: null
          }
        });

        if (data.crear_pago_setup && data.monto_setup > 0) {
          await tx.pagoSaaS.create({
            data: {
              organizacion_id: organizacion.id,
              concepto: "SETUP_INICIAL",
              periodo_mes: periodoActual,
              monto: data.monto_setup,
              moneda: data.moneda,
              estado: data.estado_setup,
              metodo_pago: "TRANSFERENCIA",
              fecha_vencimiento: new Date(),
              fecha_pago: data.estado_setup === "PAGADO" ? new Date() : null,
              registrado_por_id: actorId,
              notas: "Setup inicial generado en alta transaccional"
            }
          });
        }

        await tx.auditLog.create({
          data: {
            actor_id: actorId,
            organizacion_id: organizacion.id,
            accion: "CREAR_ORG",
            detalle_json: {
              nombre: organizacion.nombre,
              slug: organizacion.slug,
              plan: organizacion.plan,
              precioMensual: organizacion.precio_mensual,
              duenoEmail: dueno.email,
              casaMatriz: casaMatriz.nombre
            },
            ip: request.ip
          }
        });

        return { organizacion, casaMatriz, dueno };
      });

      return reply.code(201).send({
        status: "ok",
        organizacionId: created.organizacion.id,
        slug: created.organizacion.slug
      });
    }
  );

  // Detalle completo de una Organización (/admin/organizaciones/:id)
  app.get(
    "/admin/organizaciones/:id",
    { preHandler: [requireSuperAdmin] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const org = await prisma.organizacion.findUnique({
        where: { id },
        include: {
          sucursales: {
            orderBy: [{ es_casa_matriz: "desc" }, { createdAt: "asc" }]
          },
          usuarios: {
            orderBy: [{ rol: "asc" }, { createdAt: "asc" }]
          },
          pagos_saas: {
            orderBy: { createdAt: "desc" }
          }
        }
      });

      if (!org) {
        return reply.code(404).send({
          status: "error",
          code: "NOT_FOUND",
          message: "Organización no encontrada."
        });
      }

      return reply.send({
        status: "ok",
        organizacion: {
          id: org.id,
          nombre: org.nombre,
          slug: org.slug,
          rubro: org.rubro,
          rucEmpresa: org.ruc_empresa,
          telefonoContacto: org.telefono_contacto,
          moneda: org.moneda,
          zonaHoraria: org.zona_horaria,
          modoCanales: org.modo_canales,
          plan: org.plan,
          precioMensual: org.precio_mensual,
          diaVencimiento: org.dia_vencimiento,
          limiteMinutosVoz: org.limite_minutos_voz,
          minutosVozUsadosMes: org.minutos_voz_usados_mes,
          activo: org.activo,
          notasInternas: org.notas_internas,
          sucursales: org.sucursales.map((s) => ({
            id: s.id,
            nombre: s.nombre,
            ciudad: s.ciudad,
            direccion: s.direccion,
            telefonoLocal: s.telefono_local,
            telefonoEmergencia: s.telefono_emergencia,
            esCasaMatriz: s.es_casa_matriz,
            evolutionInstance: s.evolution_instance,
            maskedToken: maskEncryptedSecret(s.evolution_token_enc),
            whatsappConectado: s.whatsapp_conectado,
            vapiAssistantId: s.vapi_assistant_id,
            elevenlabsVoiceId: s.elevenlabs_voice_id,
            activo: s.activo
          })),
          usuarios: org.usuarios.map((u) => ({
            id: u.id,
            email: u.email,
            nombre: u.nombre,
            rol: u.rol,
            activo: u.activo,
            sucursalId: u.sucursal_id,
            ultimoAccesoAt: u.ultimo_acceso_at?.toISOString() ?? null
          })),
          pagos: org.pagos_saas.map((p) => ({
            id: p.id,
            concepto: p.concepto,
            periodoMes: p.periodo_mes,
            monto: p.monto,
            moneda: p.moneda,
            estado: p.estado,
            metodoPago: p.metodo_pago,
            comprobanteRef: p.comprobante_ref,
            fechaVencimiento: p.fecha_vencimiento.toISOString()
          }))
        }
      });
    }
  );

  // Kill Switch Global de la Organización (PATCH /admin/organizaciones/:id/kill-switch)
  app.patch(
    "/admin/organizaciones/:id/kill-switch",
    { preHandler: [requireSuperAdmin] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const body = z.object({ activo: z.boolean() }).safeParse(request.body);
      const actorId = request.authSession?.userId;

      if (!body.success || !actorId) {
        return reply.code(400).send({ status: "error", code: "INVALID_PAYLOAD" });
      }

      const updated = await prisma.$transaction(async (tx) => {
        const org = await tx.organizacion.update({
          where: { id },
          data: { activo: body.data.activo }
        });

        await tx.auditLog.create({
          data: {
            actor_id: actorId,
            organizacion_id: org.id,
            accion: "TOGGLE_KILL_SWITCH",
            detalle_json: {
              nivel: "ORGANIZACION",
              nombre: org.nombre,
              nuevoEstadoActivo: org.activo
            },
            ip: request.ip
          }
        });

        return org;
      });

      return reply.send({
        status: "ok",
        organizacion: {
          id: updated.id,
          activo: updated.activo
        }
      });
    }
  );

  // Agregar nueva Sucursal a una Organización (POST /admin/organizaciones/:id/sucursales)
  app.post(
    "/admin/organizaciones/:id/sucursales",
    { preHandler: [requireSuperAdmin] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsed = CreateSucursalSchema.safeParse(request.body);
      const actorId = request.authSession?.userId;

      if (!parsed.success || !actorId) {
        return reply.code(400).send({
          status: "error",
          code: "VALIDATION_ERROR",
          message: parsed.error?.issues[0]?.message ?? "Datos de sucursal inválidos"
        });
      }

      const sucursal = await prisma.$transaction(async (tx) => {
        const createdSuc = await tx.sucursal.create({
          data: {
            organizacion_id: id,
            nombre: parsed.data.nombre.trim(),
            ciudad: parsed.data.ciudad.trim(),
            direccion: parsed.data.direccion?.trim() || null,
            telefono_local: parsed.data.telefono_local?.trim() || null,
            telefono_emergencia: parsed.data.telefono_emergencia?.trim() || null,
            es_casa_matriz: parsed.data.es_casa_matriz,
            activo: true
          }
        });

        await tx.auditLog.create({
          data: {
            actor_id: actorId,
            organizacion_id: id,
            accion: "CREAR_SUCURSAL",
            detalle_json: {
              sucursalId: createdSuc.id,
              nombre: createdSuc.nombre,
              ciudad: createdSuc.ciudad
            },
            ip: request.ip
          }
        });

        return createdSuc;
      });

      return reply.code(201).send({
        status: "ok",
        sucursal: {
          id: sucursal.id,
          nombre: sucursal.nombre,
          ciudad: sucursal.ciudad,
          activo: sucursal.activo
        }
      });
    }
  );

  // Kill Switch individual por Sucursal (PATCH /admin/sucursales/:sucursalId/kill-switch)
  app.patch(
    "/admin/sucursales/:sucursalId/kill-switch",
    { preHandler: [requireSuperAdmin] },
    async (request, reply) => {
      const { sucursalId } = request.params as { sucursalId: string };
      const body = z.object({ activo: z.boolean() }).safeParse(request.body);
      const actorId = request.authSession?.userId;

      if (!body.success || !actorId) {
        return reply.code(400).send({ status: "error", code: "INVALID_PAYLOAD" });
      }

      const updated = await prisma.$transaction(async (tx) => {
        const suc = await tx.sucursal.update({
          where: { id: sucursalId },
          data: { activo: body.data.activo }
        });

        await tx.auditLog.create({
          data: {
            actor_id: actorId,
            organizacion_id: suc.organizacion_id,
            accion: "TOGGLE_KILL_SWITCH_SUCURSAL",
            detalle_json: {
              sucursalId: suc.id,
              sucursalNombre: suc.nombre,
              nuevoEstadoActivo: suc.activo
            },
            ip: request.ip
          }
        });

        return suc;
      });

      return reply.send({
        status: "ok",
        sucursal: {
          id: updated.id,
          activo: updated.activo
        }
      });
    }
  );

  // Agregar Usuario DUENO o ENCARGADO a una Organización
  app.post(
    "/admin/organizaciones/:id/usuarios",
    { preHandler: [requireSuperAdmin] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsed = CreateTenantUserSchema.safeParse(request.body);
      const actorId = request.authSession?.userId;

      if (!parsed.success || !actorId) {
        return reply.code(400).send({
          status: "error",
          code: "VALIDATION_ERROR",
          message: parsed.error?.issues[0]?.message ?? "Datos de usuario inválidos"
        });
      }

      if (parsed.data.rol === "ENCARGADO" && !parsed.data.sucursal_id) {
        return reply.code(400).send({
          status: "error",
          code: "BRANCH_REQUIRED_FOR_MANAGER",
          message: "Un ENCARGADO debe tener obligatoriamente una sucursal asignada."
        });
      }

      const normalized = normalizeEmail(parsed.data.email);
      const exists = await prisma.usuario.findUnique({
        where: { email: normalized }
      });

      if (exists) {
        return reply.code(409).send({
          status: "error",
          code: "EMAIL_ALREADY_REGISTERED",
          message: "Ese correo Gmail ya está registrado en la plataforma."
        });
      }

      const user = await prisma.$transaction(async (tx) => {
        const u = await tx.usuario.create({
          data: {
            email: normalized,
            nombre: parsed.data.nombre.trim(),
            rol: parsed.data.rol,
            activo: true,
            organizacion_id: id,
            sucursal_id:
              parsed.data.rol === "ENCARGADO"
                ? (parsed.data.sucursal_id ?? null)
                : null
          }
        });

        await tx.auditLog.create({
          data: {
            actor_id: actorId,
            organizacion_id: id,
            accion: "AUTORIZAR_USUARIO_CLIENTE",
            detalle_json: {
              email: u.email,
              rol: u.rol,
              sucursalId: u.sucursal_id
            },
            ip: request.ip
          }
        });

        return u;
      });

      return reply.code(201).send({
        status: "ok",
        usuario: {
          id: user.id,
          email: user.email,
          nombre: user.nombre,
          rol: user.rol,
          activo: user.activo,
          sucursalId: user.sucursal_id
        }
      });
    }
  );

  // Activar/Desactivar un Usuario de Cliente
  app.patch(
    "/admin/usuarios/:usuarioId/toggle-activo",
    { preHandler: [requireSuperAdmin] },
    async (request, reply) => {
      const { usuarioId } = request.params as { usuarioId: string };
      const body = z.object({ activo: z.boolean() }).safeParse(request.body);
      const actorId = request.authSession?.userId;

      if (!body.success || !actorId) {
        return reply.code(400).send({ status: "error", code: "INVALID_PAYLOAD" });
      }

      const updated = await prisma.usuario.update({
        where: { id: usuarioId },
        data: { activo: body.data.activo }
      });

      await prisma.auditLog.create({
        data: {
          actor_id: actorId,
          organizacion_id: updated.organizacion_id,
          accion: "TOGGLE_USUARIO_ACTIVO",
          detalle_json: {
            email: updated.email,
            activo: updated.activo
          },
          ip: request.ip
        }
      });

      return reply.send({
        status: "ok",
        usuario: { id: updated.id, activo: updated.activo }
      });
    }
  );

  // ==========================================================================
  // MÓDULO 3: PAGOS Y SUSCRIPCIONES (/admin/pagos)
  // ==========================================================================
  app.get(
    "/admin/pagos",
    { preHandler: [requireSuperAdmin] },
    async (request, reply) => {
      const query = request.query as {
        estado?: "PENDIENTE" | "PAGADO" | "VENCIDO" | "ANULADO";
        periodo_mes?: string;
      };

      const pagos = await prisma.pagoSaaS.findMany({
        where: {
          ...(query.estado ? { estado: query.estado } : {}),
          ...(query.periodo_mes ? { periodo_mes: query.periodo_mes } : {})
        },
        include: {
          organizacion: {
            select: {
              id: true,
              nombre: true,
              plan: true,
              activo: true
            }
          },
          registrado_por: {
            select: {
              email: true,
              nombre: true
            }
          }
        },
        orderBy: { createdAt: "desc" }
      });

      return reply.send({
        status: "ok",
        pagos: pagos.map((p) => ({
          id: p.id,
          organizacionId: p.organizacion_id,
          organizacionNombre: p.organizacion.nombre,
          organizacionPlan: p.organizacion.plan,
          organizacionActiva: p.organizacion.activo,
          concepto: p.concepto,
          periodoMes: p.periodo_mes,
          monto: p.monto,
          moneda: p.moneda,
          estado: p.estado,
          metodoPago: p.metodo_pago,
          comprobanteRef: p.comprobante_ref,
          fechaVencimiento: p.fecha_vencimiento.toISOString(),
          fechaPago: p.fecha_pago?.toISOString() ?? null,
          registradoPor: p.registrado_por.email,
          notas: p.notas,
          createdAt: p.createdAt.toISOString()
        }))
      });
    }
  );

  // Registrar nuevo Pago / Cobro SaaS
  app.post(
    "/admin/pagos",
    { preHandler: [requireSuperAdmin] },
    async (request, reply) => {
      const parsed = CreatePagoSchema.safeParse(request.body);
      const actorId = request.authSession?.userId;

      if (!parsed.success || !actorId) {
        return reply.code(400).send({
          status: "error",
          code: "VALIDATION_ERROR",
          message: parsed.error?.issues[0]?.message ?? "Datos de pago inválidos"
        });
      }

      const d = parsed.data;
      const pago = await prisma.$transaction(async (tx) => {
        const created = await tx.pagoSaaS.create({
          data: {
            organizacion_id: d.organizacion_id,
            concepto: d.concepto,
            periodo_mes: d.periodo_mes,
            monto: d.monto,
            moneda: "PYG",
            estado: d.estado,
            metodo_pago: d.metodo_pago ?? "TRANSFERENCIA",
            comprobante_ref: d.comprobante_ref?.trim() || null,
            fecha_vencimiento: d.fecha_vencimiento
              ? new Date(d.fecha_vencimiento)
              : new Date(),
            fecha_pago: d.estado === "PAGADO" ? new Date() : null,
            registrado_por_id: actorId,
            notas: d.notas?.trim() || null
          }
        });

        await tx.auditLog.create({
          data: {
            actor_id: actorId,
            organizacion_id: d.organizacion_id,
            accion: "REGISTRAR_PAGO",
            detalle_json: {
              pagoId: created.id,
              concepto: created.concepto,
              periodoMes: created.periodo_mes,
              monto: created.monto,
              estado: created.estado
            },
            ip: request.ip
          }
        });

        return created;
      });

      return reply.code(201).send({
        status: "ok",
        pagoId: pago.id
      });
    }
  );

  // Actualizar estado de un PagoSaaS (ej. marcar PENDIENTE como PAGADO o VENCIDO)
  app.patch(
    "/admin/pagos/:pagoId/estado",
    { preHandler: [requireSuperAdmin] },
    async (request, reply) => {
      const { pagoId } = request.params as { pagoId: string };
      const body = z
        .object({
          estado: z.enum(["PENDIENTE", "PAGADO", "VENCIDO", "ANULADO"]),
          metodo_pago: z
            .enum(["TRANSFERENCIA", "EFECTIVO", "TARJETA", "OTRO"])
            .optional(),
          comprobante_ref: z.string().optional()
        })
        .safeParse(request.body);
      const actorId = request.authSession?.userId;

      if (!body.success || !actorId) {
        return reply.code(400).send({ status: "error", code: "INVALID_PAYLOAD" });
      }

      const updated = await prisma.$transaction(async (tx) => {
        const p = await tx.pagoSaaS.update({
          where: { id: pagoId },
          data: {
            estado: body.data.estado,
            ...(body.data.metodo_pago ? { metodo_pago: body.data.metodo_pago } : {}),
            ...(body.data.comprobante_ref
              ? { comprobante_ref: body.data.comprobante_ref }
              : {}),
            fecha_pago: body.data.estado === "PAGADO" ? new Date() : null
          }
        });

        await tx.auditLog.create({
          data: {
            actor_id: actorId,
            organizacion_id: p.organizacion_id,
            accion: "ACTUALIZAR_ESTADO_PAGO",
            detalle_json: {
              pagoId: p.id,
              nuevoEstado: p.estado,
              monto: p.monto
            },
            ip: request.ip
          }
        });

        return p;
      });

      return reply.send({ status: "ok", pagoId: updated.id, estado: updated.estado });
    }
  );

  // Generador Idempotente de Mensualidades del Mes (POST /admin/pagos/generar-mensualidades)
  app.post(
    "/admin/pagos/generar-mensualidades",
    { preHandler: [requireSuperAdmin] },
    async (request, reply) => {
      const actorId = request.authSession?.userId;
      if (!actorId) {
        return reply.code(401).send({ status: "error" });
      }

      const body = z
        .object({ periodo_mes: z.string().regex(/^\d{4}-\d{2}$/).optional() })
        .safeParse(request.body ?? {});

      const periodo =
        (body.success && body.data.periodo_mes) || getCurrentPeriodMonth();

      const activeOrgs = await prisma.organizacion.findMany({
        where: { activo: true },
        include: {
          pagos_saas: {
            where: {
              periodo_mes: periodo,
              concepto: "MENSUALIDAD",
              estado: { not: "ANULADO" }
            }
          }
        }
      });

      const orgsMissingQuota = activeOrgs.filter(
        (o) => o.pagos_saas.length === 0
      );

      let creadosCount = 0;
      await prisma.$transaction(async (tx) => {
        for (const org of orgsMissingQuota) {
          const [yStr, mStr] = periodo.split("-");
          const vencDate = new Date(
            Number(yStr),
            Number(mStr) - 1,
            org.dia_vencimiento,
            23,
            59,
            59
          );

          await tx.pagoSaaS.create({
            data: {
              organizacion_id: org.id,
              concepto: "MENSUALIDAD",
              periodo_mes: periodo,
              monto: org.precio_mensual,
              moneda: org.moneda_cobro,
              estado: "PENDIENTE",
              fecha_vencimiento: vencDate,
              registrado_por_id: actorId,
              notas: `Mensualidad automática Plan ${org.plan} (${periodo})`
            }
          });
          creadosCount++;
        }

        await tx.auditLog.create({
          data: {
            actor_id: actorId,
            accion: "GENERAR_MENSUALIDADES_MES",
            detalle_json: {
              periodoMes: periodo,
              cuotasGeneradas: creadosCount
            },
            ip: request.ip
          }
        });
      });

      return reply.send({
        status: "ok",
        periodoMes: periodo,
        cuotasGeneradas: creadosCount
      });
    }
  );

  // ==========================================================================
  // MÓDULO 4: CANALES (WHATSAPP QR EN VIVO Y VOZ POR SUCURSAL)
  // ==========================================================================
  app.post(
    "/admin/sucursales/:sucursalId/whatsapp/connect",
    { preHandler: [requireSuperAdmin] },
    async (request, reply) => {
      const { sucursalId } = request.params as { sucursalId: string };
      const actorId = request.authSession?.userId;

      const sucursal = await prisma.sucursal.findUnique({
        where: { id: sucursalId },
        include: { organizacion: true }
      });

      if (!sucursal || !actorId) {
        return reply.code(404).send({
          status: "error",
          code: "NOT_FOUND",
          message: "Sucursal no encontrada."
        });
      }

      const cleanBranchSlug = slugifyTenantName(sucursal.nombre).replace(
        /-/g,
        "_"
      );
      const instanceName =
        sucursal.evolution_instance ??
        `voxly_${sucursal.organizacion.slug.replace(/-/g, "_")}_${cleanBranchSlug}`;

      const rawInstanceToken = `evo_${crypto.randomBytes(24).toString("hex")}`;
      const encryptedToken =
        sucursal.evolution_token_enc ??
        encryptSecretAes256Gcm(rawInstanceToken, env.ENCRYPTION_MASTER_KEY);

      if (!sucursal.evolution_instance || !sucursal.evolution_token_enc) {
        await prisma.sucursal.update({
          where: { id: sucursal.id },
          data: {
            evolution_instance: instanceName,
            evolution_token_enc: encryptedToken
          }
        });
      }

      const instanceResult = await whatsappProvider.createInstance({
        restauranteId: sucursal.organizacion_id,
        instanceName,
        instanceToken: rawInstanceToken
      });

      await prisma.auditLog.create({
        data: {
          actor_id: actorId,
          organizacion_id: sucursal.organizacion_id,
          accion: "CONECTAR_WHATSAPP",
          detalle_json: {
            sucursalId: sucursal.id,
            sucursalNombre: sucursal.nombre,
            instanceName
          },
          ip: request.ip
        }
      });

      return reply.send({
        status: "ok",
        whatsapp: {
          sucursalId: sucursal.id,
          instanceName,
          connectionStatus: instanceResult.status,
          qrBase64: instanceResult.qrBase64,
          maskedToken: maskEncryptedSecret(encryptedToken)
        }
      });
    }
  );

  // Polling suave cada 3.5s para el modal de QR de una Sucursal
  app.get(
    "/admin/sucursales/:sucursalId/whatsapp/status",
    { preHandler: [requireSuperAdmin] },
    async (request, reply) => {
      const { sucursalId } = request.params as { sucursalId: string };

      const sucursal = await prisma.sucursal.findUnique({
        where: { id: sucursalId }
      });

      if (!sucursal || !sucursal.evolution_instance) {
        return reply.send({
          status: "ok",
          whatsapp: {
            sucursalId,
            instanceName: null,
            connectionStatus: "DESCONECTADO",
            qrBase64: null,
            maskedToken: null
          }
        });
      }

      const connStatus = await whatsappProvider.getConnectionStatus(
        sucursal.organizacion_id,
        sucursal.evolution_instance
      );

      if (
        connStatus.normalizedStatus === "CONECTADO" &&
        !sucursal.whatsapp_conectado
      ) {
        await prisma.sucursal.update({
          where: { id: sucursal.id },
          data: { whatsapp_conectado: true }
        });
      }

      let qrBase64: string | null = null;
      if (connStatus.normalizedStatus === "PENDIENTE_QR") {
        const qr = await whatsappProvider.getQrCode(
          sucursal.organizacion_id,
          sucursal.evolution_instance
        );
        qrBase64 = qr.qrBase64;
      }

      return reply.send({
        status: "ok",
        whatsapp: {
          sucursalId: sucursal.id,
          instanceName: sucursal.evolution_instance,
          connectionStatus: connStatus.normalizedStatus,
          qrBase64,
          maskedToken: maskEncryptedSecret(sucursal.evolution_token_enc)
        }
      });
    }
  );

  // Confirmar vinculación QR de una Sucursal
  app.post(
    "/admin/sucursales/:sucursalId/whatsapp/confirm-scan",
    { preHandler: [requireSuperAdmin] },
    async (request, reply) => {
      const { sucursalId } = request.params as { sucursalId: string };
      const actorId = request.authSession?.userId;

      const sucursal = await prisma.sucursal.findUnique({
        where: { id: sucursalId }
      });

      if (!sucursal || !sucursal.evolution_instance || !actorId) {
        return reply.code(404).send({
          status: "error",
          code: "INSTANCE_NOT_FOUND",
          message: "La sucursal aún no tiene una instancia inicializada."
        });
      }

      const st = whatsappProvider.markInstanceConnected(
        sucursal.evolution_instance
      );

      await prisma.sucursal.update({
        where: { id: sucursal.id },
        data: { whatsapp_conectado: true }
      });

      await prisma.auditLog.create({
        data: {
          actor_id: actorId,
          organizacion_id: sucursal.organizacion_id,
          accion: "WHATSAPP_VINCULADO_OK",
          detalle_json: {
            sucursalId: sucursal.id,
            sucursalNombre: sucursal.nombre,
            instanceName: sucursal.evolution_instance
          },
          ip: request.ip
        }
      });

      return reply.send({
        status: "ok",
        whatsapp: {
          sucursalId: sucursal.id,
          instanceName: sucursal.evolution_instance,
          connectionStatus: st.normalizedStatus
        }
      });
    }
  );

  // Desconectar WhatsApp de una Sucursal
  app.post(
    "/admin/sucursales/:sucursalId/whatsapp/logout",
    { preHandler: [requireSuperAdmin] },
    async (request, reply) => {
      const { sucursalId } = request.params as { sucursalId: string };
      const actorId = request.authSession?.userId;

      const sucursal = await prisma.sucursal.findUnique({
        where: { id: sucursalId }
      });

      if (sucursal?.evolution_instance) {
        await whatsappProvider.logoutInstance(
          sucursal.organizacion_id,
          sucursal.evolution_instance
        );
        await prisma.sucursal.update({
          where: { id: sucursal.id },
          data: { whatsapp_conectado: false }
        });

        if (actorId) {
          await prisma.auditLog.create({
            data: {
              actor_id: actorId,
              organizacion_id: sucursal.organizacion_id,
              accion: "DESCONECTAR_WHATSAPP",
              detalle_json: {
                sucursalId: sucursal.id,
                sucursalNombre: sucursal.nombre
              },
              ip: request.ip
            }
          });
        }
      }

      return reply.send({
        status: "ok",
        whatsapp: {
          sucursalId,
          connectionStatus: "DESCONECTADO"
        }
      });
    }
  );

  // Actualizar IDs de Voz (Vapi / ElevenLabs) y Teléfono de Emergencia por Sucursal
  app.patch(
    "/admin/sucursales/:sucursalId/canales",
    { preHandler: [requireSuperAdmin] },
    async (request, reply) => {
      const { sucursalId } = request.params as { sucursalId: string };
      const parsed = UpdateCanalesSucursalSchema.safeParse(request.body);
      const actorId = request.authSession?.userId;

      if (!parsed.success || !actorId) {
        return reply.code(400).send({ status: "error", code: "INVALID_PAYLOAD" });
      }

      const d = parsed.data;
      const updated = await prisma.sucursal.update({
        where: { id: sucursalId },
        data: {
          ...(d.vapi_assistant_id !== undefined
            ? { vapi_assistant_id: d.vapi_assistant_id?.trim() || null }
            : {}),
          ...(d.elevenlabs_voice_id !== undefined
            ? { elevenlabs_voice_id: d.elevenlabs_voice_id?.trim() || null }
            : {}),
          ...(d.telefono_emergencia !== undefined
            ? { telefono_emergencia: d.telefono_emergencia?.trim() || null }
            : {}),
          ...(d.telefono_local !== undefined
            ? { telefono_local: d.telefono_local?.trim() || null }
            : {}),
          ...(d.whatsapp_numero !== undefined
            ? { whatsapp_numero: d.whatsapp_numero?.trim() || null }
            : {})
        }
      });

      await prisma.auditLog.create({
        data: {
          actor_id: actorId,
          organizacion_id: updated.organizacion_id,
          accion: "CONFIGURAR_CANALES_VOZ",
          detalle_json: {
            sucursalId: updated.id,
            sucursalNombre: updated.nombre,
            vapiAssistantId: updated.vapi_assistant_id,
            elevenlabsVoiceId: updated.elevenlabs_voice_id,
            telefonoEmergencia: updated.telefono_emergencia,
            whatsappNumero: updated.whatsapp_numero
          },
          ip: request.ip
        }
      });

      return reply.send({
        status: "ok",
        sucursal: {
          id: updated.id,
          vapiAssistantId: updated.vapi_assistant_id,
          elevenlabsVoiceId: updated.elevenlabs_voice_id,
          telefonoEmergencia: updated.telefono_emergencia,
          whatsappNumero: updated.whatsapp_numero
        }
      });
    }
  );

  // Configurar Identidad (Logo), Motor de Voz IA (Oficial vs Personalizada) y Personalidad/Seriedad del Bot (Fase 3)
  app.patch(
    "/admin/organizaciones/:id/identidad-voz-bot",
    { preHandler: [requireSuperAdmin] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsed = UpdateIdentidadVozBotSchema.safeParse(request.body);
      const actorId = request.authSession?.userId;

      if (!parsed.success || !actorId) {
        return reply.code(400).send({
          status: "error",
          code: "INVALID_IDENTITY_VOICE_BOT_PAYLOAD",
          message:
            parsed.error?.issues[0]?.message ??
            "Configuración de identidad/voz/bot inválida."
        });
      }

      const d = parsed.data;
      const updated = await prisma.organizacion.update({
        where: { id },
        data: {
          ...(d.logo_url !== undefined
            ? { logo_url: d.logo_url?.trim() || null }
            : {}),
          ...(d.modo_canales !== undefined
            ? { modo_canales: d.modo_canales }
            : {}),
          ...(d.usa_voz_personalizada !== undefined
            ? { usa_voz_personalizada: d.usa_voz_personalizada }
            : {}),
          ...(d.costo_addon_voz !== undefined
            ? { costo_addon_voz: d.costo_addon_voz }
            : {}),
          ...(d.elevenlabs_voice_id_org !== undefined
            ? {
                elevenlabs_voice_id_org:
                  d.elevenlabs_voice_id_org?.trim() || null
              }
            : {}),
          ...(d.modo_audio_whatsapp !== undefined
            ? { modo_audio_whatsapp: d.modo_audio_whatsapp }
            : {}),
          ...(d.nivel_formalidad !== undefined
            ? { nivel_formalidad: d.nivel_formalidad }
            : {}),
          ...(d.nivel_emojis !== undefined
            ? { nivel_emojis: d.nivel_emojis }
            : {}),
          ...(d.nombre_asistente !== undefined
            ? { nombre_asistente: d.nombre_asistente?.trim() || null }
            : {}),
          ...(d.ritmo_humano_seg !== undefined
            ? { ritmo_humano_seg: d.ritmo_humano_seg }
            : {})
        }
      });

      await prisma.auditLog.create({
        data: {
          actor_id: actorId,
          organizacion_id: updated.id,
          accion: "CONFIGURAR_IDENTIDAD_VOZ_BOT_IA",
          detalle_json: {
            usaVozPersonalizada: updated.usa_voz_personalizada,
            costoAddonVoz: updated.costo_addon_voz,
            modoAudioWhatsapp: updated.modo_audio_whatsapp,
            nivelFormalidad: updated.nivel_formalidad,
            nivelEmojis: updated.nivel_emojis,
            nombreAsistente: updated.nombre_asistente,
            ritmoHumanoSeg: updated.ritmo_humano_seg
          },
          ip: request.ip
        }
      });

      return reply.send({
        status: "ok",
        organizacion: {
          id: updated.id,
          logoUrl: updated.logo_url,
          modoCanales: updated.modo_canales,
          usaVozPersonalizada: updated.usa_voz_personalizada,
          costoAddonVoz: updated.costo_addon_voz,
          elevenlabsVoiceIdOrg: updated.elevenlabs_voice_id_org,
          modoAudioWhatsapp: updated.modo_audio_whatsapp,
          nivelFormalidad: updated.nivel_formalidad,
          nivelEmojis: updated.nivel_emojis,
          nombreAsistente: updated.nombre_asistente,
          ritmoHumanoSeg: updated.ritmo_humano_seg
        }
      });
    }
  );

  // Reproductor de prueba de voz en /admin (Voz Oficial Voxly o Voz Personalizada ElevenLabs)
  app.post(
    "/admin/voces/preview",
    { preHandler: [requireSuperAdmin] },
    async (request, reply) => {
      const parsed = z
        .object({
          voice_id: z.string().nullable().optional(),
          sample_text: z.string().max(400).optional()
        })
        .safeParse(request.body ?? {});

      if (!parsed.success || !elevenLabsClient) {
        return reply.code(400).send({
          status: "error",
          code: "VOICE_PREVIEW_UNAVAILABLE",
          message: "No se pudo generar la vista previa de voz."
        });
      }

      const preview = await elevenLabsClient.createVoicePreview(
        parsed.data.voice_id,
        parsed.data.sample_text
      );

      return reply.send({
        status: "ok",
        audioBase64: preview.audioBase64,
        mimeType: preview.mimeType,
        usedElevenLabs: preview.usedElevenLabs,
        warningMessage: preview.warningMessage
      });
    }
  );

  // ==========================================================================
  // MÓDULO 5: CONSUMO Y CUOTAS DE VOZ (PATCH /admin/organizaciones/:id/cuota-voz)
  // ==========================================================================
  app.patch(
    "/admin/organizaciones/:id/cuota-voz",
    { preHandler: [requireSuperAdmin] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsed = UpdateVoiceQuotaSchema.safeParse(request.body);
      const actorId = request.authSession?.userId;

      if (!parsed.success || !actorId) {
        return reply.code(400).send({ status: "error", code: "INVALID_PAYLOAD" });
      }

      const d = parsed.data;
      const updated = await prisma.organizacion.update({
        where: { id },
        data: {
          ...(typeof d.limite_minutos_voz === "number"
            ? { limite_minutos_voz: d.limite_minutos_voz }
            : {}),
          ...(d.reset_ciclo
            ? { minutos_voz_usados_mes: 0 }
            : typeof d.minutos_voz_usados_mes === "number"
              ? { minutos_voz_usados_mes: d.minutos_voz_usados_mes }
              : {})
        }
      });

      await prisma.auditLog.create({
        data: {
          actor_id: actorId,
          organizacion_id: updated.id,
          accion: d.reset_ciclo ? "RESETEAR_CICLO_VOZ" : "AJUSTAR_CUOTA_VOZ",
          detalle_json: {
            organizacionNombre: updated.nombre,
            limiteMinutosVoz: updated.limite_minutos_voz,
            minutosVozUsadosMes: updated.minutos_voz_usados_mes
          },
          ip: request.ip
        }
      });

      return reply.send({
        status: "ok",
        cuota: {
          organizacionId: updated.id,
          limiteMinutosVoz: updated.limite_minutos_voz,
          minutosVozUsadosMes: updated.minutos_voz_usados_mes
        }
      });
    }
  );

  // ==========================================================================
  // MÓDULO 6: AUDITORÍA Y SALUD DE INFRAESTRUCTURA (GET /admin/sistema)
  // ==========================================================================
  app.get(
    "/admin/sistema",
    { preHandler: [requireSuperAdmin] },
    async (_request, reply) => {
      const [dbState, redisState, evolutionHealthy, auditLogs] =
        await Promise.all([
          checkDatabaseConnection(),
          checkRedisConnection(env),
          whatsappProvider.checkHealth(),
          prisma.auditLog.findMany({
            orderBy: { createdAt: "desc" },
            take: 50,
            include: {
              actor: {
                select: { email: true, nombre: true }
              },
              organizacion: {
                select: { nombre: true, slug: true }
              }
            }
          })
        ]);

      return reply.send({
        status: "ok",
        salud: {
          postgresql: dbState === "connected" ? "OK" : "ERROR",
          redis: redisState === "connected" ? "OK" : "ERROR",
          evolutionApi: evolutionHealthy ? "OK" : "STANDBY",
          timestamp: new Date().toISOString()
        },
        auditLogs: auditLogs.map((log) => ({
          id: log.id,
          accion: log.accion,
          actorEmail: log.actor.email,
          actorNombre: log.actor.nombre,
          organizacionNombre: log.organizacion?.nombre ?? "Sistema Global",
          detalle: log.detalle_json,
          ip: log.ip,
          createdAt: log.createdAt.toISOString()
        }))
      });
    }
  );
}
