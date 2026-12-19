import crypto from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import {
  ajustesPorEstiloVoz,
  calculateVoiceQuotaStatus,
  etiquetaPlan,
  evaluarVozCatalogoParaOrganizacion,
  formatUsdCents,
  montoCuotaInstalacionCents,
  periodoAnterior,
  maskEncryptedSecret,
  normalizarEstiloVoz,
  normalizarMatrizPlanesVoz,
  normalizeEmail,
  normalizarTelefonoPY,
  resolverCapacidadesPlan,
  slugifyTenantName
} from "@voxly/logica";
import { horariosAtencionConfigurados } from "@voxly/logica";
import type {
  ElevenLabsClient,
  EvolutionWhatsAppProvider,
  VapiTelephonyClient
} from "@voxly/apis";
import type { AppEnv } from "../config/env.js";
import { getOrCreateGlobalVoiceConfig } from "../lib/concurrency-locks.js";
import { getCachedBranchMenu } from "../lib/menu-cache.js";
import { checkDatabaseConnection, getPrismaClient } from "../lib/prisma.js";
import { refreshBranchWhatsAppStatus } from "../lib/whatsapp-status.js";
import {
  consultarVinculacionWhatsapp,
  iniciarVinculacionWhatsapp
} from "../lib/whatsapp-vinculacion.js";
import { verificarCorreoGoogle } from "../lib/verificar-correo-google.js";
import { calcularUsoOrganizaciones, esPeriodoValido } from "../lib/uso-consumo.js";
import { resolverPlanEfectivo, valorPersonalizadoONull } from "../lib/plan-efectivo.js";
import {
  LOGO_MAX_BYTES,
  borrarLogoOrganizacion,
  decodificarBase64,
  guardarLogoOrganizacion,
  leerLogoOrganizacion
} from "../lib/archivos-restaurante.js";
import {
  resincronizarAsistentesOrganizacion,
  sincronizarAsistenteVozSucursal
} from "../lib/voz-asistente-sync.js";
import { checkRedisConnection } from "../lib/redis.js";
import {
  enviarCorreoBienvenida,
  type ResultadoCorreo
} from "../lib/correo-bienvenida.js";
import {
  enviarAvisoAdmins,
  type AvisoAdmin
} from "../lib/correo-avisos-admin.js";
import { createAuthMiddleware } from "../middleware/auth.js";

const CreateOrganizacionSchema = z.object({
  nombre: z.string().min(2).max(120),
  rubro: z
    .enum(["GASTRONOMIA", "HOTEL", "LAVADERO", "CLINICA", "OTRO"])
    .default("GASTRONOMIA"),
  ruc_empresa: z.string().max(40).optional(),
  telefono_contacto: z
    .string()
    .max(30)
    .transform((valor, ctx) => {
      const telefono = normalizarTelefonoPY(valor);
      if (!telefono) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "El teléfono tiene que ser de Paraguay: +595 y 9 números (ej. +595 981 123 456)."
        });
        return z.NEVER;
      }
      return telefono;
    }),
  moneda: z.enum(["PYG", "USD", "BRL", "ARS"]).default("PYG"),
  zona_horaria: z.string().min(3).default("America/Asuncion"),
  modo_canales: z
    .enum(["POR_SUCURSAL", "CENTRALIZADO"])
    .default("POR_SUCURSAL"),
  plan: z.enum(["ESENCIAL", "PRO", "ENTERPRISE"]).default("PRO"),
  // Montos en centavos de dólar. Si no vienen, se usan los de lista del plan.
  precio_mensual: z.coerce.number().int().min(0).max(10_000_000).optional(),
  instalacion_total: z.coerce.number().int().min(0).max(10_000_000).optional(),
  instalacion_cuotas: z.coerce.number().int().min(1).max(12).optional(),
  dia_vencimiento: z.coerce.number().int().min(1).max(28).default(5),
  // Si no viene o es igual al del plan, el restaurante sigue los minutos del plan.
  limite_minutos_voz: z.coerce.number().int().min(0).max(50000).optional(),
  notas_internas: z.string().optional(),
  // Primera Sucursal (Casa Matriz)
  sucursal_nombre: z.string().min(2).default("Casa Matriz"),
  sucursal_ciudad: z.string().default("Asunción"),
  sucursal_direccion: z.string().optional(),
  telefono_emergencia: z.string().optional(),
  // Primer Usuario (DUENO)
  email_dueno: z.string().email("El Gmail del dueño debe ser válido"),
  nombre_dueno: z.string().min(2).max(100),
  // Cuota 1 de la instalación: pendiente salvo que ya la hayan pagado
  estado_setup: z.enum(["PENDIENTE", "PAGADO"]).default("PENDIENTE")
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
    "VOZ_PERSONALIZADA",
    "EXCEDENTE_CHAT",
    "LINEA_EXTRA"
  ]),
  periodo_mes: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Formato YYYY-MM requerido"),
  // Centavos de dólar
  // Tope: USD 100.000 por cargo, evita montos absurdos por error de tipeo.
  monto: z.coerce.number().int().min(0).max(10_000_000),
  estado: z
    .enum(["PENDIENTE", "PAGADO", "VENCIDO", "ANULADO"])
    .default("PAGADO"),
  metodo_pago: z
    .enum(["TRANSFERENCIA", "EFECTIVO", "TARJETA", "OTRO"])
    .optional(),
  comprobante_ref: z.string().max(120).optional(),
  fecha_vencimiento: z
    .string()
    .max(40)
    .refine((v) => !Number.isNaN(new Date(v).getTime()), "Fecha inválida")
    .optional(),
  notas: z.string().max(1000).optional()
});

const UpdateCanalesSucursalSchema = z.object({
  vapi_assistant_id: z.string().nullable().optional(),
  elevenlabs_voice_id: z.string().nullable().optional(),
  telefono_emergencia: z.string().nullable().optional(),
  telefono_local: z.string().nullable().optional(),
  whatsapp_numero: z.string().nullable().optional()
});

const SubirLogoOrganizacionSchema = z.object({
  /** Imagen PNG, JPG o WebP en base64 (o data URL). Máximo 2 MB. */
  archivo_base64: z.string().min(20).max(3_000_000)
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

/** Combina la matriz guardada con la nueva; los campos que no vienen conservan su valor. */
function combinarMatrizPlanes(
  guardada: unknown,
  nueva: Record<"ESENCIAL" | "PRO" | "ENTERPRISE", Record<string, unknown>>
) {
  const actual = normalizarMatrizPlanesVoz(guardada);
  const resultado: Record<string, unknown> = {};
  for (const plan of ["ESENCIAL", "PRO", "ENTERPRISE"] as const) {
    const definidos = Object.fromEntries(
      Object.entries(nueva[plan]).filter(([, v]) => v !== undefined)
    );
    resultado[plan] = { ...actual[plan], ...definidos };
  }
  return normalizarMatrizPlanesVoz(resultado);
}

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
class CobroConcurrenteError extends Error {}

export async function registerAdminRoutes(
  app: FastifyInstance,
  env: AppEnv,
  whatsappProvider: EvolutionWhatsAppProvider,
  elevenLabsClient?: ElevenLabsClient,
  vapiTelephonyClient?: VapiTelephonyClient
): Promise<void> {
  const prisma = getPrismaClient();

  /**
   * Aviso interno a los súper administradores de HQ. Se manda en segundo plano
   * para no demorar la respuesta; nunca rompe la operación si el correo falla.
   */
  function avisarAdmins(
    aviso: AvisoAdmin,
    actorId: string,
    log: { warn: (obj: object, msg: string) => void }
  ): void {
    void (async () => {
      try {
        const admins = await prisma.usuario.findMany({
          where: { rol: "SUPER_ADMIN", activo: true },
          select: { id: true, email: true, nombre: true }
        });
        const actor = admins.find((a) => a.id === actorId);
        await enviarAvisoAdmins(
          env,
          aviso,
          admins,
          { email: actor?.email ?? "", nombre: actor?.nombre ?? "Un administrador" },
          log
        );
      } catch (error) {
        log.warn(
          { motivo: error instanceof Error ? error.message.slice(0, 200) : "desconocido" },
          "No se pudo enviar el aviso a HQ"
        );
      }
    })();
  }

  async function enviarBienvenidaUsuario(
    usuarioId: string,
    log: { warn: (obj: object, msg: string) => void }
  ): Promise<ResultadoCorreo> {
    const usuario = await prisma.usuario.findUnique({
      where: { id: usuarioId },
      include: { organizacion: true, sucursal: true }
    });
    if (
      !usuario ||
      !usuario.organizacion ||
      (usuario.rol !== "DUENO" && usuario.rol !== "ENCARGADO")
    ) {
      return "ERROR";
    }
    return enviarCorreoBienvenida(
      env,
      {
        nombre: usuario.nombre,
        email: usuario.email,
        rol: usuario.rol,
        organizacionNombre: usuario.organizacion.nombre,
        sucursalNombre: usuario.sucursal?.nombre ?? null,
        loginUrl: `${env.FRONTEND_URL.replace(/\/$/, "")}/login`
      },
      log
    );
  }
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

      const configPlanes = await getOrCreateGlobalVoiceConfig();
      const efectivoPorOrg = new Map(
        organizaciones.map((o) => [o.id, resolverPlanEfectivo(o, configPlanes)])
      );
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

      // Todo en centavos de dólar; los pagos viejos en guaraníes no se suman.
      const mrrEstimadoCents = organizaciones
        .filter((o) => o.activo && o.moneda_cobro === "USD")
        .reduce((acc, o) => acc + (efectivoPorOrg.get(o.id)?.precioMensualCents ?? 0), 0);

      let recaudadoMesCents = 0;
      let pendienteMesCents = 0;
      let vencidoMesCents = 0;

      for (const p of pagosMes) {
        if (p.moneda !== "USD") continue;
        if (p.estado === "PAGADO") recaudadoMesCents += p.monto;
        else if (p.estado === "PENDIENTE") pendienteMesCents += p.monto;
        else if (p.estado === "VENCIDO") vencidoMesCents += p.monto;
      }

      const alertasConsumoVoz = organizaciones
        .map((o) => {
          const limite = efectivoPorOrg.get(o.id)?.minutosIncluidos ?? 0;
          const q = calculateVoiceQuotaStatus(o.minutos_voz_usados_mes, limite);
          return {
            organizacionId: o.id,
            nombre: o.nombre,
            plan: o.plan,
            usados: o.minutos_voz_usados_mes,
            limite,
            porcentaje: q.percentage,
            nivel: q.level
          };
        })
        .filter((item) => item.limite > 0 && item.nivel !== "NORMAL");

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
              mensaje: `Cobro ${pago.estado.toLowerCase()} (${pago.concepto} • ${pago.periodo_mes}) por ${pago.moneda === "USD" ? formatUsdCents(pago.monto) : `Gs. ${pago.monto.toLocaleString("es-PY")}`}`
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
            mrrEstimadoCents,
            recaudadoMesCents,
            pendienteMesCents,
            vencidoMesCents,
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
                  productos: { where: { archivado: false } },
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

      const configPlanes = await getOrCreateGlobalVoiceConfig();
      const items = orgs.map((org) => {
        const efectivo = resolverPlanEfectivo(org, configPlanes);
        const quota = calculateVoiceQuotaStatus(
          org.minutos_voz_usados_mes,
          efectivo.minutosIncluidos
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
          precioMensual: efectivo.precioMensualCents,
          precioPersonalizado: efectivo.precioPersonalizado,
          diaVencimiento: org.dia_vencimiento,
          limiteMinutosVoz: efectivo.minutosIncluidos,
          minutosPersonalizados: efectivo.minutosPersonalizados,
          limiteConversaciones: efectivo.conversacionesIncluidas,
          conversacionesPersonalizadas: efectivo.conversacionesPersonalizadas,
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
          habilitarVozTelefonica: org.habilitar_voz_telefonica,
          maxLlamadasSimultaneas: org.max_llamadas_simultaneas,
          politicaExcesoMinutos: org.politica_exceso_minutos,
          politicaDesbordeConcurrencia: org.politica_desborde_concurrencia,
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
            vapiPhoneNumberId: s.vapi_phone_number_id,
            telefonoVozIa: s.telefono_voz_ia,
            elevenlabsVoiceId: s.elevenlabs_voice_id,
            usaVozPersonalizadaSucursal: s.usa_voz_personalizada_sucursal,
            vozPersonalizadaNombre: s.voz_personalizada_nombre,
            botWhatsappActivo: s.bot_whatsapp_activo,
            saludoWhatsappPersonalizado: s.saludo_whatsapp_personalizado,
            notifWhatsappPedidos: s.notif_whatsapp_pedidos,
            notifWhatsappReservas: s.notif_whatsapp_reservas,
            botVozActivo: s.bot_voz_activo,
            saludoVozPersonalizado: s.saludo_voz_personalizado,
            despedidaVozPersonalizada: s.despedida_voz_personalizada,
            puentePdfEnLlamada: s.puente_pdf_en_llamada,
            puenteGpsEnLlamada: s.puente_gps_en_llamada,
            puenteResumenAliasWhatsapp: s.puente_resumen_alias_whatsapp,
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

      const correoDueno = await verificarCorreoGoogle(data.email_dueno);
      if (!correoDueno.ok) {
        return reply.code(400).send({
          status: "error",
          code: "EMAIL_NOT_GOOGLE",
          message: correoDueno.motivo
        });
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
      const planLista = normalizarMatrizPlanesVoz(
        (await getOrCreateGlobalVoiceConfig()).planes_config_json
      )[data.plan];
      // null = sigue la matriz de HQ → Bots, Voces y Planes (y sus cambios futuros).
      const precioPersonalizado = valorPersonalizadoONull(
        data.precio_mensual,
        planLista.precioMensualCents
      );
      const minutosPersonalizados =
        data.plan === "ESENCIAL" || !data.limite_minutos_voz
          ? null
          : valorPersonalizadoONull(data.limite_minutos_voz, planLista.minutosIncluidos);
      const precioMensualCents = precioPersonalizado ?? planLista.precioMensualCents;
      const instalacionTotal = data.instalacion_total ?? planLista.instalacionCents;
      const instalacionCuotas = data.instalacion_cuotas ?? planLista.cuotasInstalacion;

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
            precio_mensual: precioPersonalizado,
            moneda_cobro: "USD",
            instalacion_total: instalacionTotal,
            instalacion_cuotas: instalacionCuotas,
            periodo_consumo: periodoActual,
            // Al pasar los minutos del plan, la IA sigue atendiendo y se cobra el excedente.
            politica_exceso_minutos: "PERMITIR_Y_COBRAR_EXCEDENTE",
            dia_vencimiento: data.dia_vencimiento,
            // El plan Start no incluye llamadas; los demás usan los minutos del plan.
            limite_minutos_voz: minutosPersonalizados,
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

        // Instalación en cuotas: la primera ahora; las siguientes salen con las próximas mensualidades.
        const primeraCuota = montoCuotaInstalacionCents(instalacionTotal, instalacionCuotas, 1);
        if (primeraCuota > 0) {
          await tx.pagoSaaS.create({
            data: {
              organizacion_id: organizacion.id,
              concepto: "SETUP_INICIAL",
              periodo_mes: periodoActual,
              monto: primeraCuota,
              moneda: "USD",
              estado: data.estado_setup,
              metodo_pago: "TRANSFERENCIA",
              fecha_vencimiento: new Date(),
              fecha_pago: data.estado_setup === "PAGADO" ? new Date() : null,
              registrado_por_id: actorId,
              notas: `Instalación cuota 1 de ${instalacionCuotas} (total ${formatUsdCents(instalacionTotal)})`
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
              precioMensual: precioMensualCents,
              precioPersonalizado: precioPersonalizado !== null,
              duenoEmail: dueno.email,
              casaMatriz: casaMatriz.nombre
            },
            ip: request.ip
          }
        });

        return { organizacion, casaMatriz, dueno };
      });

      const correoBienvenida = await enviarBienvenidaUsuario(
        created.dueno.id,
        request.log
      );
      avisarAdmins(
        {
          tipo: "RESTAURANTE_CREADO",
          organizacionNombre: created.organizacion.nombre,
          plan: created.organizacion.plan,
          duenoNombre: created.dueno.nombre,
          duenoEmail: created.dueno.email,
          casaMatriz: created.casaMatriz.nombre,
          bienvenida: correoBienvenida
        },
        actorId,
        request.log
      );

      return reply.code(201).send({
        status: "ok",
        organizacionId: created.organizacion.id,
        slug: created.organizacion.slug,
        correoBienvenida
      });
    }
  );

  // Detalle completo de una Organización (/admin/organizaciones/:id)
  app.get(
    "/admin/organizaciones/:id",
    { preHandler: [requireSuperAdmin] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const configDetalle = await getOrCreateGlobalVoiceConfig();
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
          ...(() => {
            const efectivo = resolverPlanEfectivo(org, configDetalle);
            return {
              precioMensual: efectivo.precioMensualCents,
              precioPersonalizado: efectivo.precioPersonalizado,
              limiteMinutosVoz: efectivo.minutosIncluidos,
              minutosPersonalizados: efectivo.minutosPersonalizados,
              limiteConversaciones: efectivo.conversacionesIncluidas,
              conversacionesPersonalizadas: efectivo.conversacionesPersonalizadas
            };
          })(),
          diaVencimiento: org.dia_vencimiento,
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

      const targetActivo = body.data.activo;
      const sucursalesOrg = await prisma.sucursal.findMany({
        where: { organizacion_id: id },
        select: { id: true, evolution_instance: true, whatsapp_conectado: true }
      });

      const updated = await prisma.$transaction(async (tx) => {
        const org = await tx.organizacion.update({
          where: { id },
          data: { activo: targetActivo }
        });

        // Baja total automática: si se suspende/da de baja, apaga bots de WhatsApp, Voz IA y marca WhatsApp desconectado
        await tx.sucursal.updateMany({
          where: { organizacion_id: id },
          data: targetActivo
            ? {
                bot_whatsapp_activo: true,
                bot_voz_activo: true
              }
            : {
                bot_whatsapp_activo: false,
                bot_voz_activo: false,
                whatsapp_conectado: false
              }
        });

        await tx.auditLog.create({
          data: {
            actor_id: actorId,
            organizacion_id: org.id,
            accion: targetActivo
              ? "REACTIVAR_ORG_Y_BOTS"
              : "DAR_DE_BAJA_ORG_Y_APAGAR_BOTS",
            detalle_json: {
              nivel: "ORGANIZACION",
              nombre: org.nombre,
              nuevoEstadoActivo: org.activo,
              sucursalesAfectadas: sucursalesOrg.length
            },
            ip: request.ip
          }
        });

        return org;
      });

      // Si se dio de baja, cerrar sesión de todas sus instancias en Evolution API de forma segura
      if (!targetActivo) {
        for (const suc of sucursalesOrg) {
          if (suc.evolution_instance) {
            try {
              await whatsappProvider.logoutInstance(
                id,
                suc.evolution_instance
              );
            } catch {
              // Tolerante a fallos si Evolution API no está levantado en local
            }
          }
        }
      }

      return reply.send({
        status: "ok",
        organizacion: {
          id: updated.id,
          activo: updated.activo,
          sucursalesAfectadas: sucursalesOrg.length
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

      const orgDeSucursal = await prisma.organizacion.findUnique({
        where: { id },
        select: {
          nombre: true,
          _count: { select: { sucursales: true } },
          usuarios: {
            where: { rol: "DUENO", activo: true },
            select: { nombre: true, email: true }
          }
        }
      });
      if (orgDeSucursal) {
        avisarAdmins(
          {
            tipo: "SUCURSAL_AGREGADA",
            organizacionNombre: orgDeSucursal.nombre,
            sucursalNombre: sucursal.nombre,
            ciudad: sucursal.ciudad ?? "Sin ciudad",
            totalSucursales: orgDeSucursal._count.sucursales,
            duenos: orgDeSucursal.usuarios
          },
          actorId,
          request.log
        );
      }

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

      const correoUsuario = await verificarCorreoGoogle(parsed.data.email);
      if (!correoUsuario.ok) {
        return reply.code(400).send({
          status: "error",
          code: "EMAIL_NOT_GOOGLE",
          message: correoUsuario.motivo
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

      const correoBienvenida = await enviarBienvenidaUsuario(
        user.id,
        request.log
      );
      const orgYSucursal = await prisma.organizacion.findUnique({
        where: { id },
        select: {
          nombre: true,
          sucursales: user.sucursal_id
            ? { where: { id: user.sucursal_id }, select: { nombre: true } }
            : false
        }
      });
      avisarAdmins(
        {
          tipo: "USUARIO_HABILITADO",
          organizacionNombre: orgYSucursal?.nombre ?? "Restaurante",
          usuarioNombre: user.nombre,
          usuarioEmail: user.email,
          rol: user.rol === "DUENO" ? "DUENO" : "ENCARGADO",
          sucursalNombre: orgYSucursal?.sucursales?.[0]?.nombre ?? null,
          bienvenida: correoBienvenida
        },
        actorId,
        request.log
      );

      return reply.code(201).send({
        status: "ok",
        correoBienvenida,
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

  // Reenviar el correo de bienvenida a un usuario del restaurante
  app.post(
    "/admin/usuarios/:usuarioId/bienvenida",
    {
      preHandler: [requireSuperAdmin],
      config: { rateLimit: { max: 20, timeWindow: "15 minutes" } }
    },
    async (request, reply) => {
      const { usuarioId } = request.params as { usuarioId: string };
      const usuario = await prisma.usuario.findUnique({
        where: { id: usuarioId },
        select: { id: true, rol: true, activo: true }
      });
      if (
        !usuario ||
        (usuario.rol !== "DUENO" && usuario.rol !== "ENCARGADO")
      ) {
        return reply.code(404).send({
          status: "error",
          code: "NOT_FOUND",
          message: "Usuario de restaurante no encontrado."
        });
      }
      if (!usuario.activo) {
        return reply.code(409).send({
          status: "error",
          code: "USER_REVOKED",
          message: "Ese usuario tiene el acceso revocado."
        });
      }
      const correoBienvenida = await enviarBienvenidaUsuario(
        usuario.id,
        request.log
      );
      return reply.send({ status: "ok", correoBienvenida });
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
            moneda: "USD",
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
          comprobante_ref: z.string().max(120).optional()
        })
        .safeParse(request.body);
      const actorId = request.authSession?.userId;

      if (!body.success || !actorId || !z.string().uuid().safeParse(pagoId).success) {
        return reply.code(400).send({ status: "error", code: "INVALID_PAYLOAD" });
      }

      // Transiciones permitidas: un cargo anulado es definitivo y uno cobrado
      // solo puede anularse (no volver a "pendiente" para cobrarlo dos veces).
      const ORIGENES_PERMITIDOS: Record<string, readonly ("PENDIENTE" | "PAGADO" | "VENCIDO" | "ANULADO")[]> = {
        PENDIENTE: ["PENDIENTE", "VENCIDO"],
        VENCIDO: ["PENDIENTE", "VENCIDO"],
        PAGADO: ["PENDIENTE", "VENCIDO"],
        ANULADO: ["PENDIENTE", "VENCIDO", "PAGADO"]
      };
      const origenes = ORIGENES_PERMITIDOS[body.data.estado] ?? [];

      const actual = await prisma.pagoSaaS.findUnique({
        where: { id: pagoId },
        select: { estado: true }
      });
      if (!actual) {
        return reply.code(404).send({ status: "error", code: "PAGO_NO_ENCONTRADO" });
      }
      if (!origenes.includes(actual.estado)) {
        return reply.code(409).send({
          status: "error",
          code: "TRANSICION_NO_PERMITIDA",
          message: `Un cargo ${actual.estado.toLowerCase()} no puede pasar a ${body.data.estado.toLowerCase()}.`
        });
      }

      const updated = await prisma.$transaction(async (tx) => {
        const reclamado = await tx.pagoSaaS.updateMany({
          where: { id: pagoId, estado: { in: [...origenes] } },
          data: { estado: body.data.estado }
        });
        if (reclamado.count !== 1) {
          throw new CobroConcurrenteError("El cargo cambió de estado mientras se actualizaba.");
        }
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
              estadoAnterior: actual.estado,
              nuevoEstado: p.estado,
              monto: p.monto
            },
            ip: request.ip
          }
        });

        return p;
      }).catch((error: unknown) => {
        if (error instanceof CobroConcurrenteError) return null;
        throw error;
      });

      if (!updated) {
        return reply.code(409).send({
          status: "error",
          code: "TRANSICION_NO_PERMITIDA",
          message: "El cargo cambió de estado mientras se actualizaba. Recargá e intentá de nuevo."
        });
      }

      return reply.send({ status: "ok", pagoId: updated.id, estado: updated.estado });
    }
  );

  // Registrar un pago recibido que cubre uno o varios cargos pendientes de un restaurante
  const RegistrarCobroSchema = z.object({
    organizacion_id: z.string().uuid(),
    pago_ids: z.array(z.string().uuid()).min(1, "Elegí al menos un cargo.").max(60),
    metodo_pago: z.enum(["TRANSFERENCIA", "EFECTIVO", "TARJETA", "OTRO"]),
    comprobante_ref: z.string().trim().max(120).optional(),
    // Día en que pagaron (AAAA-MM-DD). Si no viene, hoy.
    fecha_pago: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional()
  });

  app.post(
    "/admin/pagos/registrar-cobro",
    { preHandler: [requireSuperAdmin] },
    async (request, reply) => {
      const parsed = RegistrarCobroSchema.safeParse(request.body);
      const actorId = request.authSession?.userId;
      if (!parsed.success || !actorId) {
        return reply.code(400).send({
          status: "error",
          code: "VALIDATION_ERROR",
          message: parsed.error?.issues[0]?.message ?? "Datos del pago inválidos."
        });
      }
      const d = parsed.data;
      const ids = [...new Set(d.pago_ids)];

      const cargos = await prisma.pagoSaaS.findMany({
        where: { id: { in: ids }, organizacion_id: d.organizacion_id }
      });
      if (cargos.length !== ids.length) {
        return reply.code(400).send({
          status: "error",
          code: "CARGO_INVALIDO",
          message: "Algún cargo no existe o es de otro restaurante."
        });
      }
      if (cargos.some((c) => c.estado === "PAGADO" || c.estado === "ANULADO")) {
        return reply.code(409).send({
          status: "error",
          code: "CARGO_YA_CERRADO",
          message: "Algún cargo ya estaba pagado o anulado. Actualizá la pantalla."
        });
      }

      const fechaPago = d.fecha_pago
        ? new Date(`${d.fecha_pago}T12:00:00-03:00`)
        : new Date();
      if (Number.isNaN(fechaPago.getTime()) || fechaPago.getTime() > Date.now() + 86_400_000) {
        return reply.code(400).send({
          status: "error",
          code: "FECHA_INVALIDA",
          message: "La fecha del pago no puede ser futura."
        });
      }

      const totales: Record<string, number> = {};
      for (const c of cargos) totales[c.moneda] = (totales[c.moneda] ?? 0) + c.monto;

      try {
      await prisma.$transaction(async (tx) => {
        const cobrados = await tx.pagoSaaS.updateMany({
          where: { id: { in: ids }, estado: { in: ["PENDIENTE", "VENCIDO"] } },
          data: {
            estado: "PAGADO",
            metodo_pago: d.metodo_pago,
            comprobante_ref: d.comprobante_ref || null,
            fecha_pago: fechaPago
          }
        });
        // Dos registros simultáneos: el segundo encuentra menos cargos pendientes y se revierte.
        if (cobrados.count !== ids.length) {
          throw new CobroConcurrenteError();
        }
        await tx.auditLog.create({
          data: {
            actor_id: actorId,
            organizacion_id: d.organizacion_id,
            accion: "REGISTRAR_COBRO",
            detalle_json: {
              pagoIds: ids,
              totales,
              metodoPago: d.metodo_pago,
              comprobanteRef: d.comprobante_ref ?? null,
              fechaPago: fechaPago.toISOString()
            },
            ip: request.ip
          }
        });
      });
      } catch (err) {
        if (err instanceof CobroConcurrenteError) {
          return reply.code(409).send({
            status: "error",
            code: "CARGO_YA_COBRADO",
            message: "Alguno de los cargos ya se registró como pagado. Actualizá la lista."
          });
        }
        throw err;
      }

      return reply.send({ status: "ok", cargosPagados: ids.length, totales });
    }
  );

  // Uso y consumo real por restaurante y por sucursal (GET /admin/uso?periodo=YYYY-MM)
  app.get(
    "/admin/uso",
    { preHandler: [requireSuperAdmin] },
    async (request, reply) => {
      const { periodo: periodoQuery } = request.query as { periodo?: string };
      const periodo = periodoQuery ?? getCurrentPeriodMonth();
      if (!esPeriodoValido(periodo)) {
        return reply.code(400).send({
          status: "error",
          code: "VALIDATION_ERROR",
          message: "El período debe tener el formato AAAA-MM."
        });
      }
      const organizaciones = await calcularUsoOrganizaciones(prisma, periodo);
      return reply.send({ status: "ok", periodo, organizaciones });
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
        .object({ periodo_mes: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional() })
        .safeParse(request.body ?? {});
      if (!body.success) {
        return reply.code(400).send({
          status: "error",
          code: "VALIDATION_ERROR",
          message: "Mes inválido (formato AAAA-MM)."
        });
      }

      const periodo = body.data.periodo_mes ?? getCurrentPeriodMonth();
      // Nunca un mes futuro: adelantaría cuotas de instalación y mensualidades.
      if (periodo > getCurrentPeriodMonth()) {
        return reply.code(400).send({
          status: "error",
          code: "PERIODO_FUTURO",
          message: "No se pueden generar cargos de un mes que todavía no empezó."
        });
      }
      const periodoPrevio = periodoAnterior(periodo);

      const configCierre = await getOrCreateGlobalVoiceConfig();
      const matriz = normalizarMatrizPlanesVoz(configCierre.planes_config_json);

      const activeOrgs = await prisma.organizacion.findMany({
        where: { activo: true },
        include: {
          pagos_saas: {
            where: {
              estado: { not: "ANULADO" },
              OR: [
                { periodo_mes: { in: [periodo, periodoPrevio] } },
                { concepto: "SETUP_INICIAL" }
              ]
            }
          }
        }
      });
      const ids = activeOrgs.map((o) => o.id);

      // Uso real: el del mes anterior define los excedentes; el actual, sucursales y líneas extra.
      const [usoPrevio, usoActual] = await Promise.all([
        calcularUsoOrganizaciones(prisma, periodoPrevio, { organizacionIds: ids }),
        calcularUsoOrganizaciones(prisma, periodo, { organizacionIds: ids })
      ]);
      const usoPrevioPorOrg = new Map(usoPrevio.map((u) => [u.organizacionId, u]));
      const usoActualPorOrg = new Map(usoActual.map((u) => [u.organizacionId, u]));

      const resumen = {
        mensualidades: 0,
        cuotasInstalacion: 0,
        sucursalesExtra: 0,
        lineasExtra: 0,
        excedentes: 0,
        contadoresReiniciados: 0
      };
      const [yStr, mStr] = periodo.split("-");

      await prisma.$transaction(
        async (tx) => {
          // Un solo cierre a la vez: un doble clic o dos admins esperan su turno y, al
          // entrar, ven los cargos que ya creó el primero (no se duplican).
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('voxly:generar-mensualidades'))`;
          for (const org of activeOrgs) {
            const plan = matriz[org.plan];
            const etiqueta = etiquetaPlan(org.plan);
            const vencimiento = new Date(
              Number(yStr),
              Number(mStr) - 1,
              org.dia_vencimiento,
              23,
              59,
              59
            );
            const existe = async (concepto: string, per: string): Promise<boolean> =>
              (await tx.pagoSaaS.count({
                where: {
                  organizacion_id: org.id,
                  concepto: concepto as "MENSUALIDAD",
                  periodo_mes: per,
                  estado: { not: "ANULADO" }
                }
              })) > 0;
            const crear = async (
              concepto:
                | "MENSUALIDAD"
                | "SETUP_INICIAL"
                | "SUCURSAL_EXTRA"
                | "LINEA_EXTRA"
                | "EXCEDENTE_CHAT"
                | "EXCEDENTE_MINUTOS",
              periodoMes: string,
              monto: number,
              moneda: string,
              notas: string
            ): Promise<boolean> => {
              if (monto <= 0 || (await existe(concepto, periodoMes))) return false;
              await tx.pagoSaaS.create({
                data: {
                  organizacion_id: org.id,
                  concepto,
                  periodo_mes: periodoMes,
                  monto,
                  moneda,
                  estado: "PENDIENTE",
                  fecha_vencimiento: vencimiento,
                  registrado_por_id: actorId,
                  notas
                }
              });
              return true;
            };

            // 1. Mensualidad del plan
            if (
              await crear(
                "MENSUALIDAD",
                periodo,
                resolverPlanEfectivo(org, configCierre).precioMensualCents,
                org.moneda_cobro,
                `Mensualidad plan ${etiqueta} (${periodo})`
              )
            ) {
              resumen.mensualidades++;
            }

            // 2. Siguiente cuota de la instalación (una por mes)
            const cuotasCobradas = await tx.pagoSaaS.count({
              where: {
                organizacion_id: org.id,
                concepto: "SETUP_INICIAL",
                estado: { not: "ANULADO" }
              }
            });
            if (
              org.instalacion_total > 0 &&
              cuotasCobradas > 0 &&
              cuotasCobradas < org.instalacion_cuotas
            ) {
              const numero = cuotasCobradas + 1;
              if (
                await crear(
                  "SETUP_INICIAL",
                  periodo,
                  montoCuotaInstalacionCents(org.instalacion_total, org.instalacion_cuotas, numero),
                  "USD",
                  `Instalación cuota ${numero} de ${org.instalacion_cuotas} (total ${formatUsdCents(org.instalacion_total)})`
                )
              ) {
                resumen.cuotasInstalacion++;
              }
            }

            // 3. Sucursales y líneas simultáneas extra de este mes
            const actual = usoActualPorOrg.get(org.id)?.factura;
            if (
              actual &&
              (await crear(
                "SUCURSAL_EXTRA",
                periodo,
                actual.montoSucursalesExtraCents,
                "USD",
                `${actual.sucursalesExtra} sucursal(es) extra × ${formatUsdCents(plan.precioSucursalExtraCents)} (${periodo})`
              ))
            ) {
              resumen.sucursalesExtra++;
            }
            if (
              actual &&
              (await crear(
                "LINEA_EXTRA",
                periodo,
                actual.montoLineasExtraCents,
                "USD",
                `${actual.lineasExtra} línea(s) de llamada extra × ${formatUsdCents(plan.precioLineaExtraCents)} (${periodo})`
              ))
            ) {
              resumen.lineasExtra++;
            }

            // 4. Excedentes del mes anterior (uso real medido)
            const previo = usoPrevioPorOrg.get(org.id)?.factura;
            if (previo) {
              if (
                await crear(
                  "EXCEDENTE_CHAT",
                  periodoPrevio,
                  previo.montoConversacionesExtraCents,
                  "USD",
                  `${previo.conversacionesExtra} conversaciones extra × ${formatUsdCents(plan.precioConversacionExtraCents)} (${periodoPrevio})`
                )
              ) {
                resumen.excedentes++;
              }
              if (
                await crear(
                  "EXCEDENTE_MINUTOS",
                  periodoPrevio,
                  previo.montoMinutosExtraCents,
                  "USD",
                  `${previo.minutosExtra} minutos extra × ${formatUsdCents(plan.precioMinutoExtraCents)} (${periodoPrevio})`
                )
              ) {
                resumen.excedentes++;
              }
            }

            // 5. Mes nuevo: se reinicia el contador de minutos que usa el control de llamadas
            // (Sin mes registrado = restaurante de antes de esta versión: solo se anota el mes, sin borrar lo usado.)
            if (periodo === getCurrentPeriodMonth() && org.periodo_consumo !== periodo) {
              const reiniciar = org.periodo_consumo !== null;
              await tx.organizacion.update({
                where: { id: org.id },
                data: {
                  periodo_consumo: periodo,
                  ...(reiniciar ? { minutos_voz_usados_mes: 0 } : {})
                }
              });
              if (reiniciar) resumen.contadoresReiniciados++;
            }
          }

          await tx.auditLog.create({
            data: {
              actor_id: actorId,
              accion: "GENERAR_MENSUALIDADES_MES",
              detalle_json: { periodoMes: periodo, ...resumen },
              ip: request.ip
            }
          });
        },
        { timeout: 60_000 }
      );

      return reply.send({
        status: "ok",
        periodoMes: periodo,
        cuotasGeneradas: resumen.mensualidades,
        ...resumen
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
      const whatsapp = actorId
        ? await iniciarVinculacionWhatsapp(env, whatsappProvider, {
            sucursalId,
            actorId,
            ip: request.ip
          })
        : null;
      if (!whatsapp) {
        return reply.code(404).send({
          status: "error",
          code: "NOT_FOUND",
          message: "Sucursal no encontrada."
        });
      }
      return reply.send({ status: "ok", whatsapp });
    }
  );

  // Sincronización manual del Webhook de Evolution API por Sucursal (Fase 5)
  app.post(
    "/admin/sucursales/:sucursalId/whatsapp/sync-webhook",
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

      if (!sucursal.evolution_instance) {
        return reply.code(400).send({
          status: "error",
          code: "NO_EVOLUTION_INSTANCE",
          message:
            "Primero vincula WhatsApp QR para crear la instancia de esta sucursal."
        });
      }

      const webhookUrl =
        env.EVOLUTION_WEBHOOK_URL ??
        `http://host.docker.internal:${env.PORT}/api/webhooks/whatsapp`;
      const webhookSecret =
        env.EVOLUTION_WEBHOOK_SECRET ?? env.WHATSAPP_WEBHOOK_SECRET;

      const webhookSync = await whatsappProvider.setWebhook(
        sucursal.evolution_instance,
        webhookUrl,
        webhookSecret
      );

      await prisma.auditLog.create({
        data: {
          actor_id: actorId,
          organizacion_id: sucursal.organizacion_id,
          accion: "SINCRONIZAR_WEBHOOK_WHATSAPP",
          detalle_json: {
            sucursalId: sucursal.id,
            instanceName: sucursal.evolution_instance,
            synced: webhookSync.synced
          },
          ip: request.ip
        }
      });

      return reply.send({
        status: "ok",
        webhook: {
          synced: webhookSync.synced,
          providerReachable: webhookSync.providerReachable,
          eventsConfigured: webhookSync.eventsConfigured,
          message: webhookSync.message
        }
      });
    }
  );

  // Semáforo de Diagnóstico Seguro del Bot por Sucursal (GET /admin/diagnostico-bot/:sucursalId)
  app.get(
    "/admin/diagnostico-bot/:sucursalId",
    { preHandler: [requireSuperAdmin] },
    async (request, reply) => {
      const { sucursalId } = request.params as { sucursalId: string };

      const [sucursal, globalCfg, dbState, redisState] = await Promise.all([
        prisma.sucursal.findUnique({
          where: { id: sucursalId },
          include: {
            organizacion: true,
            _count: {
              select: {
                productos: { where: { disponible: true } },
                zonas_delivery: true
              }
            }
          }
        }),
        getOrCreateGlobalVoiceConfig(),
        checkDatabaseConnection(),
        checkRedisConnection(env)
      ]);

      if (!sucursal) {
        return reply.code(404).send({
          status: "error",
          code: "NOT_FOUND",
          message: "Sucursal no encontrada."
        });
      }

      const isRealKey = (raw: string | undefined | null): boolean => {
        const val = (raw ?? "").trim();
        return (
          val.length > 16 &&
          !val.includes("placeholder") &&
          !val.includes("REEMPLAZAR") &&
          !val.includes("dev_only") &&
          !val.includes("VOICE_PROVIDER")
        );
      };

      const cachedMenu = await getCachedBranchMenu(env, sucursal.id);
      const cachedCount =
        cachedMenu?.categorias.reduce(
          (acc, cat) => acc + cat.productos.length,
          0
        ) ?? 0;

      const vozOficialId =
        globalCfg.voz_predeterminada_provider_id?.trim() ||
        env.VOXLY_DEFAULT_VOICE_ID?.trim() ||
        "";

      const waLive = await refreshBranchWhatsAppStatus(
        whatsappProvider,
        sucursal
      );

      const openaiConfigurado = isRealKey(env.OPENAI_API_KEY);
      const elevenLabsConfigurado = isRealKey(
        env.ELEVENLABS_API_KEY ?? env.VOICE_PROVIDER_API_KEY
      );
      const vapiConfigurado =
        (vapiTelephonyClient?.getMissingEnvKeys().length ?? 1) === 0;
      const webhookSincronizado = sucursal.evolution_instance
        ? whatsappProvider.isWebhookSynced(sucursal.evolution_instance)
        : false;

      const horariosYTransferenciaCargados = Boolean(
        sucursal.datos_transferencia?.trim() &&
          horariosAtencionConfigurados(sucursal.horarios_atencion_json)
      );

      return reply.send({
        status: "ok",
        diagnostico: {
          sucursalId: sucursal.id,
          sucursalNombre: sucursal.nombre,
          organizacionNombre: sucursal.organizacion.nombre,
          postgresOk: dbState === "connected",
          redisOk: redisState === "connected",
          openaiConfigurado,
          elevenLabsConfigurado,
          vozOficialConfigurada:
            vozOficialId.length >= 6 && !vozOficialId.includes("REEMPLAZAR"),
          vapiConfigurado,
          whatsappConectado: waLive.connectionStatus === "CONECTADO",
          whatsappEstado: waLive.connectionStatus,
          whatsappError: waLive.errorMessage,
          webhookSincronizado,
          menuEnRedis: {
            activo: cachedCount > 0,
            cantidadPlatos:
              cachedCount > 0 ? cachedCount : sucursal._count.productos
          },
          pdfMenuCargado: Boolean(sucursal.menu_pdf_url),
          googleCalendarConectado: sucursal.google_calendar_conectado,
          horariosYTransferenciaCargados,
          zonasDeliveryCount: sucursal._count.zonas_delivery,
          timestamp: new Date().toISOString()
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
      const whatsapp = await consultarVinculacionWhatsapp(whatsappProvider, sucursalId);
      return reply.send({ status: "ok", whatsapp });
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

      // Nunca se marca "conectado" a ciegas: se verifica en vivo con Evolution API.
      const live = await refreshBranchWhatsAppStatus(whatsappProvider, sucursal);

      if (live.connectionStatus !== "CONECTADO") {
        return reply.code(409).send({
          status: "error",
          code:
            live.connectionStatus === "ERROR"
              ? "WHATSAPP_ESTADO_NO_VERIFICABLE"
              : "WHATSAPP_AUN_NO_VINCULADO",
          message:
            live.errorMessage ??
            "Todavía no se detecta la vinculación. Escanea el QR desde WhatsApp → Dispositivos vinculados y vuelve a intentar.",
          whatsapp: {
            sucursalId: sucursal.id,
            instanceName: sucursal.evolution_instance,
            connectionStatus: live.connectionStatus,
            errorCode: live.errorCode,
            errorMessage: live.errorMessage
          }
        });
      }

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
          connectionStatus: live.connectionStatus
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

  // Logo del restaurante: lo carga SOLO el equipo Voxly (super admin) desde HQ
  app.post(
    "/admin/organizaciones/:id/logo",
    { preHandler: [requireSuperAdmin], bodyLimit: 4 * 1024 * 1024 },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsed = SubirLogoOrganizacionSchema.safeParse(request.body);
      const actorId = request.authSession?.userId;
      if (!parsed.success || !actorId) {
        return reply.code(400).send({
          status: "error",
          code: "INVALID_LOGO",
          message: "Subí una imagen PNG, JPG o WebP de hasta 2 MB."
        });
      }

      const org = await prisma.organizacion.findUnique({
        where: { id },
        select: { id: true }
      });
      if (!org) {
        return reply.code(404).send({ status: "error", code: "NOT_FOUND" });
      }

      const contenido = decodificarBase64(parsed.data.archivo_base64);
      if (contenido.length > LOGO_MAX_BYTES) {
        return reply.code(400).send({
          status: "error",
          code: "LOGO_TOO_LARGE",
          message: "El logo supera los 2 MB. Usá una imagen más liviana."
        });
      }

      let guardado: Awaited<ReturnType<typeof guardarLogoOrganizacion>>;
      try {
        guardado = await guardarLogoOrganizacion(org.id, contenido);
      } catch {
        return reply.code(400).send({
          status: "error",
          code: "INVALID_LOGO_FORMAT",
          message: "El archivo no es una imagen PNG, JPG o WebP válida."
        });
      }

      const updated = await prisma.organizacion.update({
        where: { id: org.id },
        data: { logo_url: guardado.url }
      });
      await prisma.auditLog.create({
        data: {
          actor_id: actorId,
          organizacion_id: org.id,
          accion: "SUBIR_LOGO_ORGANIZACION",
          detalle_json: { mimeType: guardado.mimeType, bytes: contenido.length },
          ip: request.ip
        }
      });

      return reply.send({
        status: "ok",
        organizacion: { id: updated.id, logoUrl: updated.logo_url }
      });
    }
  );

  app.delete(
    "/admin/organizaciones/:id/logo",
    { preHandler: [requireSuperAdmin] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const actorId = request.authSession?.userId;
      const org = await prisma.organizacion.findUnique({
        where: { id },
        select: { id: true }
      });
      if (!org || !actorId) {
        return reply.code(404).send({ status: "error", code: "NOT_FOUND" });
      }
      await borrarLogoOrganizacion(org.id);
      await prisma.organizacion.update({
        where: { id: org.id },
        data: { logo_url: null }
      });
      await prisma.auditLog.create({
        data: {
          actor_id: actorId,
          organizacion_id: org.id,
          accion: "QUITAR_LOGO_ORGANIZACION",
          detalle_json: {},
          ip: request.ip
        }
      });
      return reply.send({ status: "ok", organizacion: { id: org.id, logoUrl: null } });
    }
  );

  // Logo público del restaurante (marca, no es dato sensible). Se usa en el panel, Caja, Cocina e impresión.
  app.get("/public/logos/:orgId", async (request, reply) => {
    const { orgId } = request.params as { orgId: string };
    const logo = await leerLogoOrganizacion(orgId);
    if (!logo) {
      return reply.code(404).send({ status: "error", code: "NOT_FOUND" });
    }
    return reply
      .header("Content-Type", logo.mimeType)
      .header("Cache-Control", "public, max-age=86400")
      .header("Cross-Origin-Resource-Policy", "cross-origin")
      .send(logo.contenido);
  });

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
          voz_catalogo_id: z.string().uuid().optional(),
          estilo: z.enum(["ALEGRE", "NORMAL", "SERIO"]).optional(),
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

      let voiceIdPreview = parsed.data.voice_id ?? null;
      if (parsed.data.voz_catalogo_id) {
        const vozCat = await prisma.vozCatalogo.findUnique({
          where: { id: parsed.data.voz_catalogo_id }
        });
        voiceIdPreview = vozCat?.elevenlabs_voice_id ?? voiceIdPreview;
      }
      const globalCfgPreview = await getOrCreateGlobalVoiceConfig();
      const preview = await elevenLabsClient.createVoicePreview(
        voiceIdPreview,
        parsed.data.sample_text,
        ajustesPorEstiloVoz(normalizarEstiloVoz(parsed.data.estilo), {
          estabilidad: globalCfgPreview.voz_estabilidad,
          similitud: globalCfgPreview.voz_similitud,
          velocidad: globalCfgPreview.voz_velocidad
        })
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
  // MÓDULO FASE 6: CATÁLOGO DE VOCES (oficiales Voxly + voces propias por cliente)
  // ==========================================================================
  const MAX_AUDIO_BYTES = 10 * 1024 * 1024;
  const MIN_AUDIO_BYTES = 20 * 1024;

  app.get(
    "/admin/voces",
    { preHandler: [requireSuperAdmin] },
    async (_request, reply) => {
      const voces = await prisma.vozCatalogo.findMany({
        orderBy: [{ tipo: "asc" }, { orden: "asc" }, { createdAt: "asc" }],
        include: {
          organizacion: { select: { id: true, nombre: true, plan: true } },
          _count: { select: { organizaciones_que_usan: true } }
        }
      });
      return reply.send({
        status: "ok",
        elevenlabsConfigurado: elevenLabsClient?.isConfigured() ?? false,
        voces: voces.map((v) => ({
          id: v.id,
          nombre: v.nombre,
          genero: v.genero,
          tipo: v.tipo,
          descripcion: v.descripcion,
          elevenlabsVoiceId: v.elevenlabs_voice_id,
          estado: v.estado,
          orden: v.orden,
          errorDetalle: v.error_detalle,
          consentimientoConfirmadoAt:
            v.consentimiento_confirmado_at?.toISOString() ?? null,
          organizacion: v.organizacion
            ? {
                id: v.organizacion.id,
                nombre: v.organizacion.nombre,
                plan: v.organizacion.plan,
                planEtiqueta: etiquetaPlan(v.organizacion.plan)
              }
            : null,
          organizacionesQueLaUsan: v._count.organizaciones_que_usan,
          createdAt: v.createdAt.toISOString()
        }))
      });
    }
  );

  app.post(
    "/admin/voces/oficiales",
    { preHandler: [requireSuperAdmin] },
    async (request, reply) => {
      const parsed = z
        .object({
          nombre: z.string().trim().min(2).max(80),
          genero: z.enum(["MASCULINA", "FEMENINA"]),
          elevenlabs_voice_id: z.string().trim().min(5).max(80),
          descripcion: z.string().trim().max(200).nullable().optional(),
          orden: z.coerce.number().int().min(0).max(99).optional()
        })
        .safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({
          status: "error",
          code: "INVALID_OFFICIAL_VOICE",
          message:
            parsed.error.issues[0]?.message ?? "Datos de voz oficial inválidos."
        });
      }
      const d = parsed.data;
      try {
        const voz = await prisma.vozCatalogo.create({
          data: {
            nombre: d.nombre,
            genero: d.genero,
            tipo: "OFICIAL",
            elevenlabs_voice_id: d.elevenlabs_voice_id,
            descripcion: d.descripcion ?? null,
            orden: d.orden ?? 0,
            estado: "ACTIVA"
          }
        });
        // La primera voz oficial registrada pasa a ser la predeterminada de Voxly
        // (la usan los restaurantes que todavía no eligieron voz).
        const globalCfgActual = await getOrCreateGlobalVoiceConfig();
        if (!globalCfgActual.voz_predeterminada_provider_id?.trim()) {
          await prisma.configuracionGlobalVoz.update({
            where: { id: globalCfgActual.id },
            data: {
              voz_predeterminada_provider_id: voz.elevenlabs_voice_id,
              voz_predeterminada_nombre: voz.nombre
            }
          });
        }
        if (request.authSession?.userId) {
          await prisma.auditLog.create({
            data: {
              actor_id: request.authSession.userId,
              accion: "REGISTRAR_VOZ_OFICIAL",
              detalle_json: { vozId: voz.id, nombre: voz.nombre, genero: voz.genero },
              ip: request.ip
            }
          });
        }
        return reply.code(201).send({ status: "ok", vozId: voz.id });
      } catch (error) {
        if ((error as { code?: string }).code === "P2002") {
          return reply.code(409).send({
            status: "error",
            code: "VOICE_ALREADY_REGISTERED",
            message: "Ese Voice ID ya está registrado en el catálogo."
          });
        }
        throw error;
      }
    }
  );

  app.post(
    "/admin/voces/clonar",
    { preHandler: [requireSuperAdmin], bodyLimit: 42 * 1024 * 1024 },
    async (request, reply) => {
      const parsed = z
        .object({
          organizacion_id: z.string().uuid(),
          nombre: z.string().trim().min(2).max(80),
          genero: z.enum(["MASCULINA", "FEMENINA"]),
          descripcion: z.string().trim().max(200).nullable().optional(),
          consentimiento_confirmado: z.literal(true, {
            errorMap: () => ({
              message:
                "Confirmá que la persona dueña de la voz dio su permiso para usarla."
            })
          }),
          asignar_a_organizacion: z.boolean().optional(),
          archivos: z
            .array(
              z.object({
                nombre_archivo: z.string().trim().min(1).max(120),
                mime_type: z
                  .string()
                  .regex(/^audio\//, "Solo se aceptan archivos de audio."),
                base64: z.string().min(10)
              })
            )
            .min(1, "Subí al menos un audio.")
            .max(3, "Máximo 3 audios por voz.")
        })
        .safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({
          status: "error",
          code: "INVALID_VOICE_CLONE",
          message:
            parsed.error.issues[0]?.message ?? "Datos de clonación inválidos."
        });
      }
      const d = parsed.data;

      if (!elevenLabsClient || !elevenLabsClient.isConfigured()) {
        return reply.code(503).send({
          status: "error",
          code: "ELEVENLABS_NOT_CONFIGURED",
          message:
            "Falta configurar ELEVENLABS_API_KEY en el servidor para crear voces."
        });
      }

      const [org, globalCfg] = await Promise.all([
        prisma.organizacion.findUnique({ where: { id: d.organizacion_id } }),
        getOrCreateGlobalVoiceConfig()
      ]);
      if (!org) {
        return reply.code(404).send({ status: "error", code: "NOT_FOUND" });
      }
      const capacidades = resolverCapacidadesPlan(org, globalCfg);
      if (!(capacidades.puedeUsarVozPersonalizada || org.usa_voz_personalizada)) {
        return reply.code(403).send({
          status: "error",
          code: "PLAN_WITHOUT_CUSTOM_VOICE",
          message: `El plan ${etiquetaPlan(org.plan)} de ${org.nombre} no incluye voz propia. Pasalo a Signature o activá el add-on de voz personalizada.`
        });
      }

      const archivos: { data: Buffer; filename: string; mimeType: string }[] =
        [];
      for (const a of d.archivos) {
        const limpio = a.base64.includes(",")
          ? a.base64.slice(a.base64.indexOf(",") + 1)
          : a.base64;
        const data = Buffer.from(limpio, "base64");
        if (data.length < MIN_AUDIO_BYTES || data.length > MAX_AUDIO_BYTES) {
          return reply.code(400).send({
            status: "error",
            code: "INVALID_AUDIO_SIZE",
            message: `El audio "${a.nombre_archivo}" debe pesar entre 20 KB y 10 MB.`
          });
        }
        archivos.push({
          data,
          filename: a.nombre_archivo,
          mimeType: a.mime_type
        });
      }

      const clon = await elevenLabsClient.createInstantVoiceClone({
        nombre: `${d.nombre} · ${org.nombre}`,
        descripcion: d.descripcion ?? `Voz propia de ${org.nombre} (Voxly)`,
        archivos
      });
      if (!clon.ok || !clon.voiceId) {
        return reply.code(502).send({
          status: "error",
          code: clon.errorCode ?? "PROVEEDOR_NO_DISPONIBLE",
          message: clon.errorMessage ?? "No se pudo crear la voz."
        });
      }

      const voz = await prisma.vozCatalogo.create({
        data: {
          nombre: d.nombre,
          genero: d.genero,
          tipo: "CLIENTE",
          descripcion: d.descripcion ?? null,
          elevenlabs_voice_id: clon.voiceId,
          organizacion_id: org.id,
          estado: "ACTIVA",
          consentimiento_confirmado_at: new Date(),
          consentimiento_usuario_id: request.authSession?.userId ?? null
        }
      });
      if (d.asignar_a_organizacion !== false) {
        await prisma.organizacion.update({
          where: { id: org.id },
          data: { voz_catalogo_id: voz.id }
        });
      }
      if (request.authSession?.userId) {
        await prisma.auditLog.create({
          data: {
            actor_id: request.authSession.userId,
            organizacion_id: org.id,
            accion: "CLONAR_VOZ_CLIENTE",
            detalle_json: {
              vozId: voz.id,
              nombre: voz.nombre,
              archivos: archivos.length,
              consentimiento: true
            },
            ip: request.ip
          }
        });
      }
      if (vapiTelephonyClient && d.asignar_a_organizacion !== false) {
        void resincronizarAsistentesOrganizacion(
          env,
          vapiTelephonyClient,
          org.id,
          request.log
        );
      }
      return reply.code(201).send({ status: "ok", vozId: voz.id });
    }
  );

  app.patch(
    "/admin/voces/:id",
    { preHandler: [requireSuperAdmin] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsed = z
        .object({
          nombre: z.string().trim().min(2).max(80).optional(),
          descripcion: z.string().trim().max(200).nullable().optional(),
          genero: z.enum(["MASCULINA", "FEMENINA"]).optional(),
          orden: z.coerce.number().int().min(0).max(99).optional(),
          estado: z.enum(["ACTIVA", "ARCHIVADA"]).optional()
        })
        .safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({
          status: "error",
          code: "INVALID_VOICE_UPDATE",
          message: parsed.error.issues[0]?.message ?? "Datos inválidos."
        });
      }
      const existente = await prisma.vozCatalogo.findUnique({ where: { id } });
      if (!existente) {
        return reply.code(404).send({ status: "error", code: "NOT_FOUND" });
      }
      const d = parsed.data;
      await prisma.$transaction(async (tx) => {
        await tx.vozCatalogo.update({
          where: { id },
          data: {
            ...(d.nombre !== undefined ? { nombre: d.nombre } : {}),
            ...(d.descripcion !== undefined
              ? { descripcion: d.descripcion }
              : {}),
            ...(d.genero !== undefined ? { genero: d.genero } : {}),
            ...(d.orden !== undefined ? { orden: d.orden } : {}),
            ...(d.estado !== undefined ? { estado: d.estado } : {})
          }
        });
        // Al archivar, las organizaciones que la usaban vuelven a la voz oficial por defecto.
        if (d.estado === "ARCHIVADA") {
          await tx.organizacion.updateMany({
            where: { voz_catalogo_id: id },
            data: { voz_catalogo_id: null }
          });
        }
      });
      if (request.authSession?.userId) {
        await prisma.auditLog.create({
          data: {
            actor_id: request.authSession.userId,
            organizacion_id: existente.organizacion_id,
            accion: "ACTUALIZAR_VOZ_CATALOGO",
            detalle_json: { vozId: id, cambios: d },
            ip: request.ip
          }
        });
      }
      return reply.send({ status: "ok" });
    }
  );

  app.patch(
    "/admin/organizaciones/:id/voz",
    { preHandler: [requireSuperAdmin] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsed = z
        .object({
          voz_catalogo_id: z.string().uuid().nullable().optional(),
          estilo_voz: z.enum(["ALEGRE", "NORMAL", "SERIO"]).optional()
        })
        .safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({
          status: "error",
          code: "INVALID_ORG_VOICE",
          message: parsed.error.issues[0]?.message ?? "Datos inválidos."
        });
      }
      const d = parsed.data;
      const [org, globalCfg] = await Promise.all([
        prisma.organizacion.findUnique({ where: { id } }),
        getOrCreateGlobalVoiceConfig()
      ]);
      if (!org) {
        return reply.code(404).send({ status: "error", code: "NOT_FOUND" });
      }
      if (d.voz_catalogo_id) {
        const voz = await prisma.vozCatalogo.findUnique({
          where: { id: d.voz_catalogo_id }
        });
        if (!voz) {
          return reply.code(404).send({ status: "error", code: "VOICE_NOT_FOUND" });
        }
        const evaluacion = evaluarVozCatalogoParaOrganizacion(
          voz,
          org,
          globalCfg
        );
        if (!evaluacion.permitida) {
          return reply.code(403).send({
            status: "error",
            code: "VOICE_NOT_ALLOWED",
            message: evaluacion.motivo
          });
        }
      }
      await prisma.organizacion.update({
        where: { id },
        data: {
          ...(d.voz_catalogo_id !== undefined
            ? { voz_catalogo_id: d.voz_catalogo_id }
            : {}),
          ...(d.estilo_voz !== undefined ? { estilo_voz: d.estilo_voz } : {})
        }
      });
      if (vapiTelephonyClient) {
        void resincronizarAsistentesOrganizacion(
          env,
          vapiTelephonyClient,
          id,
          request.log
        );
      }
      return reply.send({ status: "ok" });
    }
  );

  // ==========================================================================
  // MÓDULO FASE 4: BOTS, VOCES GLOBALES, MATRIZ DE PLANES Y CONCURRENCIA (/admin)
  // ==========================================================================
  app.get(
    "/admin/configuracion-global-voz",
    { preHandler: [requireSuperAdmin] },
    async (_request, reply) => {
      const cfg = await getOrCreateGlobalVoiceConfig();
      const planes = normalizarMatrizPlanesVoz(cfg.planes_config_json);
      return reply.send({
        status: "ok",
        configuracionGlobal: {
          id: cfg.id,
          proveedorTelefonia: cfg.proveedor_telefonia,
          vozPredeterminadaNombre: cfg.voz_predeterminada_nombre,
          vozPredeterminadaProviderId: cfg.voz_predeterminada_provider_id ?? "",
          vozEstabilidad: cfg.voz_estabilidad,
          vozSimilitud: cfg.voz_similitud,
          vozVelocidad: cfg.voz_velocidad,
          planesConfig: planes,
          missingTelephonyKeys: vapiTelephonyClient?.getMissingEnvKeys() ?? [],
          updatedAt: cfg.updatedAt.toISOString()
        }
      });
    }
  );

  const centavos = z.coerce.number().int().min(0).max(10_000_000);
  const SinglePlanMatrixSchema = z.object({
    vozTelefonica: z.boolean(),
    vozPersonalizada: z.boolean(),
    minutosIncluidos: z.coerce.number().int().min(0).max(50000),
    maxLlamadasSimultaneas: z.coerce.number().int().min(0).max(200),
    // Comercial (opcional: si falta se conserva el valor de lista)
    conversacionesIncluidas: z.coerce.number().int().min(0).max(10_000_000).optional(),
    precioMensualCents: centavos.optional(),
    instalacionCents: centavos.optional(),
    cuotasInstalacion: z.coerce.number().int().min(1).max(12).optional(),
    precioConversacionExtraCents: centavos.optional(),
    precioMinutoExtraCents: centavos.optional(),
    precioLineaExtraCents: centavos.optional(),
    precioSucursalExtraCents: centavos.optional()
  });

  const UpdateGlobalVoiceConfigSchema = z.object({
    proveedor_telefonia: z.enum(["VAPI", "RETELL"]).optional(),
    voz_predeterminada_nombre: z.string().min(2).max(100).optional(),
    voz_predeterminada_provider_id: z.string().max(120).nullable().optional(),
    voz_estabilidad: z.coerce.number().min(0).max(1).optional(),
    voz_similitud: z.coerce.number().min(0).max(1).optional(),
    voz_velocidad: z.coerce.number().min(0.5).max(1.5).optional(),
    planes_config_json: z
      .object({
        ESENCIAL: SinglePlanMatrixSchema,
        PRO: SinglePlanMatrixSchema,
        ENTERPRISE: SinglePlanMatrixSchema
      })
      .optional()
  });

  app.put(
    "/admin/configuracion-global-voz",
    { preHandler: [requireSuperAdmin] },
    async (request, reply) => {
      const parsed = UpdateGlobalVoiceConfigSchema.safeParse(
        request.body ?? {}
      );
      const actorId = request.authSession?.userId;
      if (!parsed.success || !actorId) {
        return reply.code(400).send({
          status: "error",
          code: "INVALID_GLOBAL_VOICE_CONFIG",
          message:
            parsed.error?.issues[0]?.message ??
            "Configuración global de voz inválida."
        });
      }

      const d = parsed.data;
      await getOrCreateGlobalVoiceConfig();

      const updated = await prisma.configuracionGlobalVoz.update({
        where: { id: "default" },
        data: {
          ...(d.proveedor_telefonia !== undefined
            ? { proveedor_telefonia: d.proveedor_telefonia }
            : {}),
          ...(d.voz_predeterminada_nombre !== undefined
            ? { voz_predeterminada_nombre: d.voz_predeterminada_nombre.trim() }
            : {}),
          ...(d.voz_predeterminada_provider_id !== undefined
            ? {
                voz_predeterminada_provider_id:
                  d.voz_predeterminada_provider_id?.trim() || null
              }
            : {}),
          ...(d.voz_estabilidad !== undefined
            ? { voz_estabilidad: d.voz_estabilidad }
            : {}),
          ...(d.voz_similitud !== undefined
            ? { voz_similitud: d.voz_similitud }
            : {}),
          ...(d.voz_velocidad !== undefined
            ? { voz_velocidad: d.voz_velocidad }
            : {}),
          ...(d.planes_config_json !== undefined
            ? {
                planes_config_json: combinarMatrizPlanes(
                  (await getOrCreateGlobalVoiceConfig()).planes_config_json,
                  d.planes_config_json
                ) as unknown as Prisma.InputJsonValue
              }
            : {})
        }
      });

      await prisma.auditLog.create({
        data: {
          actor_id: actorId,
          accion: "ACTUALIZAR_CONFIG_GLOBAL_VOZ_PLANES",
          detalle_json: {
            proveedorTelefonia: updated.proveedor_telefonia,
            vozPredeterminadaNombre: updated.voz_predeterminada_nombre
          },
          ip: request.ip
        }
      });

      return reply.send({
        status: "ok",
        configuracionGlobal: {
          id: updated.id,
          proveedorTelefonia: updated.proveedor_telefonia,
          vozPredeterminadaNombre: updated.voz_predeterminada_nombre,
          vozPredeterminadaProviderId:
            updated.voz_predeterminada_provider_id ?? "",
          vozEstabilidad: updated.voz_estabilidad,
          vozSimilitud: updated.voz_similitud,
          vozVelocidad: updated.voz_velocidad,
          planesConfig: normalizarMatrizPlanesVoz(updated.planes_config_json),
          updatedAt: updated.updatedAt.toISOString()
        }
      });
    }
  );

  // Override comercial de Plan, Telefonía, Concurrencia y Políticas por Organización
  app.patch(
    "/admin/organizaciones/:id/plan-voz-concurrencia",
    { preHandler: [requireSuperAdmin] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const actorId = request.authSession?.userId;
      const parsed = z
        .object({
          plan: z.enum(["ESENCIAL", "PRO", "ENTERPRISE"]).optional(),
          habilitar_voz_telefonica: z.boolean().nullable().optional(),
          max_llamadas_simultaneas: z.coerce
            .number()
            .int()
            .min(0)
            .max(200)
            .nullable()
            .optional(),
          // null = según el plan (HQ → Bots, Voces y Planes); un número = personalizado.
          limite_minutos_voz: z.coerce.number().int().min(0).max(50000).nullable().optional(),
          precio_mensual: z.coerce.number().int().min(0).max(10_000_000).nullable().optional(),
          limite_conversaciones_mes: z.coerce
            .number()
            .int()
            .min(0)
            .max(1_000_000)
            .nullable()
            .optional(),
          politica_exceso_minutos: z
            .enum(["DESVIAR_HUMANO", "PERMITIR_Y_COBRAR_EXCEDENTE"])
            .optional(),
          politica_desborde_concurrencia: z
            .enum(["DESVIAR_HUMANO", "RECHAZAR_OCUPADO"])
            .optional()
        })
        .safeParse(request.body ?? {});

      if (!parsed.success || !actorId) {
        return reply.code(400).send({ status: "error", code: "INVALID_PAYLOAD" });
      }

      const d = parsed.data;
      const actual = await prisma.organizacion.findUnique({
        where: { id },
        select: { plan: true }
      });
      if (!actual) {
        return reply.code(404).send({ status: "error", code: "NOT_FOUND" });
      }
      const configPlanes = await getOrCreateGlobalVoiceConfig();
      const planDestino = normalizarMatrizPlanesVoz(configPlanes.planes_config_json)[
        d.plan ?? actual.plan
      ];
      const updated = await prisma.organizacion.update({
        where: { id },
        data: {
          ...(d.plan !== undefined ? { plan: d.plan } : {}),
          ...(d.precio_mensual !== undefined
            ? {
                precio_mensual: valorPersonalizadoONull(
                  d.precio_mensual,
                  planDestino.precioMensualCents
                )
              }
            : {}),
          ...(d.limite_conversaciones_mes !== undefined
            ? {
                limite_conversaciones_mes: valorPersonalizadoONull(
                  d.limite_conversaciones_mes,
                  planDestino.conversacionesIncluidas
                )
              }
            : {}),
          ...(d.habilitar_voz_telefonica !== undefined
            ? { habilitar_voz_telefonica: d.habilitar_voz_telefonica }
            : {}),
          ...(d.max_llamadas_simultaneas !== undefined
            ? { max_llamadas_simultaneas: d.max_llamadas_simultaneas }
            : {}),
          ...(d.limite_minutos_voz !== undefined
            ? {
                limite_minutos_voz: d.limite_minutos_voz
                  ? valorPersonalizadoONull(d.limite_minutos_voz, planDestino.minutosIncluidos)
                  : null
              }
            : {}),
          ...(d.politica_exceso_minutos !== undefined
            ? { politica_exceso_minutos: d.politica_exceso_minutos }
            : {}),
          ...(d.politica_desborde_concurrencia !== undefined
            ? {
                politica_desborde_concurrencia:
                  d.politica_desborde_concurrencia
              }
            : {})
        }
      });

      await prisma.auditLog.create({
        data: {
          actor_id: actorId,
          organizacion_id: updated.id,
          accion: "ACTUALIZAR_CONCURRENCIA_Y_PLAN_VOZ",
          detalle_json: {
            plan: updated.plan,
            habilitarVozTelefonica: updated.habilitar_voz_telefonica,
            maxLlamadasSimultaneas: updated.max_llamadas_simultaneas,
            limiteMinutosVoz: updated.limite_minutos_voz,
            precioMensual: updated.precio_mensual,
            limiteConversacionesMes: updated.limite_conversaciones_mes
          },
          ip: request.ip
        }
      });

      const efectivo = resolverPlanEfectivo(updated, configPlanes);
      return reply.send({
        status: "ok",
        organizacionId: updated.id,
        efectivo: {
          precioMensual: efectivo.precioMensualCents,
          precioPersonalizado: efectivo.precioPersonalizado,
          limiteMinutosVoz: efectivo.minutosIncluidos,
          minutosPersonalizados: efectivo.minutosPersonalizados,
          limiteConversaciones: efectivo.conversacionesIncluidas,
          conversacionesPersonalizadas: efectivo.conversacionesPersonalizadas
        }
      });
    }
  );

  // Configurar Infraestructura de Bots (Chatbot WhatsApp + Bot Llamadas) por Sucursal desde HQ
  app.patch(
    "/admin/sucursales/:sucursalId/bots-canales",
    { preHandler: [requireSuperAdmin] },
    async (request, reply) => {
      const { sucursalId } = request.params as { sucursalId: string };
      const actorId = request.authSession?.userId;
      const parsed = z
        .object({
          bot_whatsapp_activo: z.boolean().optional(),
          saludo_whatsapp_personalizado: z.string().nullable().optional(),
          notif_whatsapp_pedidos: z.boolean().optional(),
          notif_whatsapp_reservas: z.boolean().optional(),
          bot_voz_activo: z.boolean().optional(),
          telefono_voz_ia: z.string().nullable().optional(),
          vapi_phone_number_id: z.string().nullable().optional(),
          vapi_assistant_id: z.string().nullable().optional(),
          telefono_emergencia: z.string().nullable().optional(),
          usa_voz_personalizada_sucursal: z.boolean().optional(),
          voz_personalizada_nombre: z.string().nullable().optional(),
          elevenlabs_voice_id: z.string().nullable().optional(),
          saludo_voz_personalizado: z.string().nullable().optional(),
          despedida_voz_personalizada: z.string().nullable().optional(),
          puente_pdf_en_llamada: z.boolean().optional(),
          puente_gps_en_llamada: z.boolean().optional(),
          puente_resumen_alias_whatsapp: z.boolean().optional()
        })
        .safeParse(request.body ?? {});

      if (!parsed.success || !actorId) {
        return reply.code(400).send({ status: "error", code: "INVALID_PAYLOAD" });
      }

      const d = parsed.data;
      const updated = await prisma.sucursal.update({
        where: { id: sucursalId },
        data: {
          ...(d.bot_whatsapp_activo !== undefined
            ? { bot_whatsapp_activo: d.bot_whatsapp_activo }
            : {}),
          ...(d.saludo_whatsapp_personalizado !== undefined
            ? {
                saludo_whatsapp_personalizado:
                  d.saludo_whatsapp_personalizado?.trim() || null
              }
            : {}),
          ...(d.notif_whatsapp_pedidos !== undefined
            ? { notif_whatsapp_pedidos: d.notif_whatsapp_pedidos }
            : {}),
          ...(d.notif_whatsapp_reservas !== undefined
            ? { notif_whatsapp_reservas: d.notif_whatsapp_reservas }
            : {}),
          ...(d.bot_voz_activo !== undefined
            ? { bot_voz_activo: d.bot_voz_activo }
            : {}),
          ...(d.telefono_voz_ia !== undefined
            ? { telefono_voz_ia: d.telefono_voz_ia?.trim() || null }
            : {}),
          ...(d.vapi_phone_number_id !== undefined
            ? { vapi_phone_number_id: d.vapi_phone_number_id?.trim() || null }
            : {}),
          ...(d.vapi_assistant_id !== undefined
            ? { vapi_assistant_id: d.vapi_assistant_id?.trim() || null }
            : {}),
          ...(d.telefono_emergencia !== undefined
            ? { telefono_emergencia: d.telefono_emergencia?.trim() || null }
            : {}),
          ...(d.usa_voz_personalizada_sucursal !== undefined
            ? {
                usa_voz_personalizada_sucursal:
                  d.usa_voz_personalizada_sucursal
              }
            : {}),
          ...(d.voz_personalizada_nombre !== undefined
            ? {
                voz_personalizada_nombre:
                  d.voz_personalizada_nombre?.trim() || null
              }
            : {}),
          ...(d.elevenlabs_voice_id !== undefined
            ? { elevenlabs_voice_id: d.elevenlabs_voice_id?.trim() || null }
            : {}),
          ...(d.saludo_voz_personalizado !== undefined
            ? {
                saludo_voz_personalizado:
                  d.saludo_voz_personalizado?.trim() || null
              }
            : {}),
          ...(d.despedida_voz_personalizada !== undefined
            ? {
                despedida_voz_personalizada:
                  d.despedida_voz_personalizada?.trim() || null
              }
            : {}),
          ...(d.puente_pdf_en_llamada !== undefined
            ? { puente_pdf_en_llamada: d.puente_pdf_en_llamada }
            : {}),
          ...(d.puente_gps_en_llamada !== undefined
            ? { puente_gps_en_llamada: d.puente_gps_en_llamada }
            : {}),
          ...(d.puente_resumen_alias_whatsapp !== undefined
            ? {
                puente_resumen_alias_whatsapp: d.puente_resumen_alias_whatsapp
              }
            : {})
        }
      });

      await prisma.auditLog.create({
        data: {
          actor_id: actorId,
          organizacion_id: updated.organizacion_id,
          accion: "CONFIGURAR_BOTS_SUCURSAL_HQ",
          detalle_json: {
            sucursalId: updated.id,
            sucursalNombre: updated.nombre,
            botWhatsappActivo: updated.bot_whatsapp_activo,
            botVozActivo: updated.bot_voz_activo,
            telefonoVozIa: updated.telefono_voz_ia
          },
          ip: request.ip
        }
      });

      return reply.send({ status: "ok", sucursalId: updated.id });
    }
  );

  // Botón Plug-and-Play "Sincronizar Asistente de Voz" en /admin
  app.post(
    "/admin/sucursales/:sucursalId/sincronizar-asistente-voz",
    { preHandler: [requireSuperAdmin] },
    async (request, reply) => {
      const { sucursalId } = request.params as { sucursalId: string };
      const actorId = request.authSession?.userId;

      if (!vapiTelephonyClient || !actorId) {
        return reply.code(400).send({
          status: "error",
          code: "TELEPHONY_CLIENT_UNAVAILABLE",
          message: "Cliente de telefonía no disponible."
        });
      }

      const resultado = await sincronizarAsistenteVozSucursal(
        env,
        vapiTelephonyClient,
        sucursalId
      );
      if (!resultado) {
        return reply.code(404).send({ status: "error", code: "NOT_FOUND" });
      }
      const { sync: syncRes, vozResuelta, capacidades } = resultado;

      await prisma.auditLog.create({
        data: {
          actor_id: actorId,
          organizacion_id: resultado.organizacionId,
          accion: "SINCRONIZAR_ASISTENTE_VOZ_IA",
          detalle_json: {
            sucursalId,
            configured: syncRes.configured,
            synced: syncRes.synced,
            vozTipo: vozResuelta.tipo,
            vozEstilo: vozResuelta.estilo,
            maxLlamadasSimultaneas: capacidades.maxLlamadasSimultaneas
          },
          ip: request.ip
        }
      });

      return reply.send({
        status: "ok",
        sync: syncRes,
        vozActivaTipo: vozResuelta.tipo,
        vozActivaNombre: vozResuelta.nombre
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

      const efectivoCuota = resolverPlanEfectivo(updated, await getOrCreateGlobalVoiceConfig());
      return reply.send({
        status: "ok",
        cuota: {
          organizacionId: updated.id,
          limiteMinutosVoz: efectivoCuota.minutosIncluidos,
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
