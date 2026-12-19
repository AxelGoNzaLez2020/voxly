import type { FastifyInstance } from "fastify";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import {
  ajustesPorEstiloVoz,
  calcularResumenPedido,
  construirSystemPromptVoz,
  DEFAULT_HORARIOS_RESERVA,
  evaluarAdmisionLlamada,
  evaluarCancelacionPedido,
  etiquetaPlan,
  evaluarVozCatalogoParaOrganizacion,
  formatGuaranies,
  normalizarEstiloVoz,
  normalizarMatrizPlanesVoz,
  puedeUsarAudioWhatsApp,
  resolverCapacidadesPlan,
  resolverVozActiva,
  sanitizarRespuestaHumana,
  verificarDisponibilidadReserva,
  type BloqueOcupadoExternoInput,
  type HorariosReservaConfig,
  type NivelEmojisBot,
  type NivelFormalidadBot,
  type PoliticaDesbordeConcurrencia,
  type PoliticaExcesoMinutos,
  type TipoEntregaPedido,
  costoLlamadaMicros
} from "@voxly/logica";
import { horariosAtencionConfigurados } from "@voxly/logica";
import { textoHorariosParaBot } from "@voxly/logica";
import { decryptSecretAes256Gcm } from "@voxly/logica/crypto";
import type {
  ElevenLabsClient,
  EvolutionWhatsAppProvider,
  GoogleCalendarClient,
  GoogleCalendarStoredTokens,
  VapiTelephonyClient,
  VoiceTelephonyToolSpec
} from "@voxly/apis";
import type { AppEnv } from "../config/env.js";
import {
  acquireActiveCallSlot,
  countActiveCalls,
  getOrCreateGlobalVoiceConfig,
  getReservationLockRedisKey,
  releaseActiveCallSlot,
  withDistributedResourceLock
} from "../lib/concurrency-locks.js";
import { getCachedBranchMenu } from "../lib/menu-cache.js";
import {
  cantidadSegura,
  MAX_PERSONAS_RESERVA,
  MAX_UNIDADES_POR_ITEM
} from "../lib/cantidad-segura.js";
import { getPrismaClient } from "../lib/prisma.js";
import { emitBranchRealtimeEvent } from "../lib/realtime.js";
import { sendOrderOrReservationWhatsAppNotification } from "../lib/whatsapp-notifier.js";
import { refreshBranchWhatsAppStatus } from "../lib/whatsapp-status.js";
import {
  consultarVinculacionWhatsapp,
  iniciarVinculacionWhatsapp
} from "../lib/whatsapp-vinculacion.js";
import { resincronizarAsistentesOrganizacion } from "../lib/voz-asistente-sync.js";
import { sucursalTieneCartaParaBot } from "../lib/archivos-restaurante.js";
import { enviarCartaGuardadaPorWhatsapp } from "../lib/carta-bot-envio.js";
import {
  createAuthMiddleware,
  type AuthenticatedSession
} from "../middleware/auth.js";

export interface PuenteAccionLog {
  readonly tipo: "PDF_ENVIADO" | "GPS_SOLICITADO" | "RESUMEN_ALIAS_ENVIADO";
  readonly detalle: string;
  readonly timestamp: string;
}

export function buildVoiceTelephonyTools(flags: {
  readonly puentePdf: boolean;
  readonly puenteGps: boolean;
  readonly puenteResumen: boolean;
}): VoiceTelephonyToolSpec[] {
  const tools: VoiceTelephonyToolSpec[] = [
    {
      name: "buscarCliente",
      description:
        "Obtiene memoria guardada del cliente (nombre, última dirección/GPS y RUC) según su número telefónico.",
      parameters: { type: "object", properties: {}, additionalProperties: false }
    },
    {
      name: "consultarMenu",
      description:
        "Consulta el catálogo vivo en Redis (<5ms) con precios en Guaraníes, stock y modificadores.",
      parameters: {
        type: "object",
        properties: { categoria: { type: "string" } }
      }
    },
    {
      name: "calcularPedido",
      description:
        "Calcula de forma determinista el subtotal, delivery y total en Guaraníes usando /logica.",
      parameters: {
        type: "object",
        properties: {
          tipo_entrega: {
            type: "string",
            enum: ["DELIVERY", "RETIRO", "MOSTRADOR"]
          },
          zona_delivery_id: { type: "string" },
          items: {
            type: "array",
            items: {
              type: "object",
              properties: {
                producto_id: { type: "string" },
                cantidad: { type: "number" },
                modificador_ids: { type: "array", items: { type: "string" } },
                notas: { type: "string" }
              },
              required: ["producto_id", "cantidad"]
            }
          }
        },
        required: ["tipo_entrega", "items"]
      }
    },
    {
      name: "crearPedido",
      description:
        "Confirma e inserta el pedido por voz en PostgreSQL (canal VOZ) disparando la alarma en /caja.",
      parameters: {
        type: "object",
        properties: {
          tipo_entrega: {
            type: "string",
            enum: ["DELIVERY", "RETIRO", "MOSTRADOR"]
          },
          metodo_pago: {
            type: "string",
            enum: ["EFECTIVO", "TRANSFERENCIA", "POS_TARJETA"]
          },
          zona_delivery_id: { type: "string" },
          con_factura_ruc: { type: "boolean" },
          notas_generales: { type: "string" },
          items: {
            type: "array",
            items: {
              type: "object",
              properties: {
                producto_id: { type: "string" },
                cantidad: { type: "number" },
                modificador_ids: { type: "array", items: { type: "string" } },
                notas: { type: "string" }
              },
              required: ["producto_id", "cantidad"]
            }
          }
        },
        required: ["tipo_entrega", "metodo_pago", "items"]
      }
    },
    {
      name: "cancelarPedido",
      description:
        "Evalúa la cancelación del último pedido activo del cliente según la regla determinista de minutos.",
      parameters: {
        type: "object",
        properties: { motivo: { type: "string" } },
        required: ["motivo"]
      }
    },
    {
      name: "consultarDisponibilidadReserva",
      description:
        "Verifica cupos disponibles por franja cruzando reservas locales y bloqueos de Google Calendar.",
      parameters: {
        type: "object",
        properties: {
          fecha_hora_inicio: { type: "string" },
          cantidad_personas: { type: "number" }
        },
        required: ["cantidad_personas"]
      }
    },
    {
      name: "crearReserva",
      description:
        "Registra una reserva confirmada (canal VOZ) con lock distribuido en Redis y sincronización con Google Calendar.",
      parameters: {
        type: "object",
        properties: {
          nombre_cliente: { type: "string" },
          cantidad_personas: { type: "number" },
          fecha_hora_inicio: { type: "string" },
          zona_o_mesa: { type: "string" },
          notas: { type: "string" }
        },
        required: ["nombre_cliente", "cantidad_personas", "fecha_hora_inicio"]
      }
    },
    {
      name: "transferirAHumano",
      description:
        "Desvía la llamada telefónica en vivo al número de emergencia/encargado del restaurante.",
      parameters: {
        type: "object",
        properties: { motivo: { type: "string" } }
      }
    }
  ];

  if (flags.puentePdf) {
    tools.push({
      name: "enviarMenuPdfPorWhatsapp",
      description:
        "Envía la carta guardada de la sucursal (PDF o fotos) al WhatsApp del cliente mientras hablan por teléfono.",
      parameters: { type: "object", properties: {}, additionalProperties: false }
    });
  }

  if (flags.puenteGps) {
    tools.push({
      name: "solicitarUbicacionPorWhatsapp",
      description:
        "Envía un mensaje limpio por WhatsApp solicitando al cliente que comparta su pin de ubicación GPS.",
      parameters: { type: "object", properties: {}, additionalProperties: false }
    });
  }

  if (flags.puenteResumen) {
    tools.push({
      name: "enviarResumenYAliasPorWhatsapp",
      description:
        "Envía por WhatsApp el resumen confirmado del pedido o reserva junto con el alias bancario oficial de transferencia.",
      parameters: {
        type: "object",
        properties: {
          resumen: { type: "string" },
          incluir_alias: { type: "boolean" }
        },
        required: ["resumen"]
      }
    });
  }

  return tools;
}

async function resolveTenantBranchForDashboard(
  session: AuthenticatedSession | undefined,
  requestedSucursalId?: string | null
): Promise<{
  readonly organizacionId: string;
  readonly sucursalId: string;
} | null> {
  const prisma = getPrismaClient();
  if (!session || !session.organizacionId) return null;

  if (session.rol === "ENCARGADO") {
    if (!session.sucursalId) return null;
    if (
      requestedSucursalId &&
      requestedSucursalId !== "ALL" &&
      requestedSucursalId !== session.sucursalId
    ) {
      return null;
    }
    return {
      organizacionId: session.organizacionId,
      sucursalId: session.sucursalId
    };
  }

  if (requestedSucursalId && requestedSucursalId !== "ALL") {
    const suc = await prisma.sucursal.findFirst({
      where: {
        id: requestedSucursalId,
        organizacion_id: session.organizacionId
      },
      select: { id: true, organizacion_id: true }
    });
    if (!suc) return null;
    return { organizacionId: suc.organizacion_id, sucursalId: suc.id };
  }

  const first = await prisma.sucursal.findFirst({
    where: { organizacion_id: session.organizacionId },
    orderBy: [{ es_casa_matriz: "desc" }, { createdAt: "asc" }],
    select: { id: true, organizacion_id: true }
  });
  if (!first) return null;
  return { organizacionId: first.organizacion_id, sucursalId: first.id };
}

const UpdateBotsConfigSchema = z.object({
  sucursal_id: z.string().uuid(),
  // Pestaña 1: Chatbot WhatsApp
  bot_whatsapp_activo: z.boolean().optional(),
  saludo_whatsapp_personalizado: z.string().max(800).nullable().optional(),
  notif_whatsapp_pedidos: z.boolean().optional(),
  notif_whatsapp_reservas: z.boolean().optional(),
  nivel_formalidad: z
    .enum(["FORMAL_EJECUTIVO", "PROFESIONAL_CERCANO", "CERCANO_LOCAL"])
    .optional(),
  nivel_emojis: z.enum(["NINGUNO", "MINIMO"]).optional(),
  nombre_asistente: z.string().max(80).nullable().optional(),
  ritmo_humano_seg: z.coerce.number().int().min(1).max(5).optional(),
  modo_audio_whatsapp: z
    .enum(["SOLO_TEXTO", "ESPEJO_AUDIO", "SIEMPRE_AUDIO"])
    .optional(),
  // Pestaña 2: Bot de Llamadas (Voz IA)
  voz_catalogo_id: z.string().uuid().optional(),
  estilo_voz: z.enum(["ALEGRE", "NORMAL", "SERIO"]).optional(),
  bot_voz_activo: z.boolean().optional(),
  saludo_voz_personalizado: z.string().max(800).nullable().optional(),
  despedida_voz_personalizada: z.string().max(600).nullable().optional(),
  telefono_emergencia: z.string().max(40).nullable().optional(),
  puente_pdf_en_llamada: z.boolean().optional(),
  puente_gps_en_llamada: z.boolean().optional(),
  puente_resumen_alias_whatsapp: z.boolean().optional()
});

export async function registerVozLlamadasRoutes(
  app: FastifyInstance,
  env: AppEnv,
  deps: {
    readonly vapiClient: VapiTelephonyClient;
    readonly whatsappProvider: EvolutionWhatsAppProvider;
    readonly elevenLabsClient: ElevenLabsClient;
    readonly googleCalendarClient: GoogleCalendarClient;
  }
): Promise<void> {
  const prisma = getPrismaClient();
  const { requireTenantMember } = createAuthMiddleware(env);

  // ==========================================================================
  // 1. WEBHOOK CONCURRENTE DE TELEFONÍA IA (`POST /api/webhooks/voz`)
  // ==========================================================================
  const handleVoiceWebhook = async (
    request: {
      headers: Record<string, unknown>;
      body: unknown;
    },
    reply: {
      code: (statusCode: number) => { send: (payload: unknown) => unknown };
    }
  ) => {
    const parsed = deps.vapiClient.parseIncomingWebhook(
      request.headers,
      request.body
    );

    if (!parsed.authorized) {
      return reply.code(401).send({
        status: "error",
        code: "INVALID_VOICE_WEBHOOK_SECRET",
        message: "Secreto de webhook de telefonía inválido."
      });
    }

    // Resolver Sucursal + Organización desde metadata, assistantId, phoneNumberId o teléfono destino
    const sucursal = await prisma.sucursal.findFirst({
      where: parsed.sucursalIdDirect
        ? { id: parsed.sucursalIdDirect }
        : parsed.assistantId
          ? { vapi_assistant_id: parsed.assistantId }
          : parsed.phoneNumberId
            ? { vapi_phone_number_id: parsed.phoneNumberId }
            : parsed.telefonoDestino
              ? { telefono_voz_ia: parsed.telefonoDestino }
              : { id: "00000000-0000-0000-0000-000000000000" },
      include: {
        organizacion: { include: { voz_catalogo: true } },
        zonas_delivery: { orderBy: { costo_envio: "asc" } }
      }
    });

    if (!sucursal) {
      return reply.code(404).send({
        status: "error",
        code: "VOICE_BRANCH_NOT_FOUND",
        message: "No se encontró una sucursal vinculada a esta línea de voz."
      });
    }

    const org = sucursal.organizacion;
    const globalVoiceCfg = await getOrCreateGlobalVoiceConfig();
    const capacidades = resolverCapacidadesPlan(org, globalVoiceCfg);
    const vozActiva = resolverVozActiva(
      org,
      sucursal,
      globalVoiceCfg,
      env.VOXLY_DEFAULT_VOICE_ID
    );

    // ------------------------------------------------------------------------
    // EVENTO A: call-started (Admisión concurrente, Caller ID y contexto vivo)
    // ------------------------------------------------------------------------
    if (parsed.eventType === "call-started") {
      const llamadasActivasActuales = await countActiveCalls(env, org.id);
      const admision = evaluarAdmisionLlamada({
        capacidades,
        llamadasActivasActuales,
        orgActiva: org.activo,
        sucursalActiva: sucursal.activo,
        botVozActivo: sucursal.bot_voz_activo,
        politicaExceso: org.politica_exceso_minutos as PoliticaExcesoMinutos,
        politicaDesborde:
          org.politica_desborde_concurrencia as PoliticaDesbordeConcurrencia
      });

      // Upsert cliente por Caller ID dentro de organizacion_id
      const cliente = await prisma.cliente.upsert({
        where: {
          organizacion_id_telefono: {
            organizacion_id: org.id,
            telefono: parsed.telefonoOrigen
          }
        },
        update: {},
        create: {
          organizacion_id: org.id,
          telefono: parsed.telefonoOrigen
        }
      });

      if (!admision.admitida) {
        const rejectedCall = await prisma.llamadaVoz.upsert({
          where: { provider_call_id: parsed.providerCallId },
          update: {
            estado: admision.estadoRegistro,
            motivo_fin: admision.motivo,
            finalizada_at: new Date()
          },
          create: {
            organizacion_id: org.id,
            sucursal_id: sucursal.id,
            cliente_id: cliente.id,
            provider_call_id: parsed.providerCallId,
            telefono_origen: parsed.telefonoOrigen,
            telefono_destino: parsed.telefonoDestino ?? sucursal.telefono_voz_ia,
            estado: admision.estadoRegistro,
            voz_utilizada_tipo: vozActiva.tipo,
            iniciada_at: new Date(),
            finalizada_at: new Date(),
            duracion_segundos: 0,
            motivo_fin: admision.motivo,
            resumen_ia:
              admision.motivo === "limite_llamadas_simultaneas"
                ? `Llamada desbordada al superar el límite de ${capacidades.maxLlamadasSimultaneas} llamada(s) simultánea(s) del plan ${org.plan}.`
                : admision.motivo === "cuota_agotada"
                  ? "Llamada desviada porque la organización agotó su cuota mensual de minutos de voz."
                  : "Canal de voz inactivo en la sucursal; llamada desviada a atención humana."
          }
        });

        emitBranchRealtimeEvent({
          event: "llamada:actualizada",
          organizacionId: org.id,
          sucursalId: sucursal.id,
          data: {
            llamadaId: rejectedCall.id,
            estado: rejectedCall.estado,
            motivo: admision.motivo
          }
        });

        return reply.code(200).send({
          status: "rejected",
          admitida: false,
          accion: admision.accion,
          estadoRegistro: admision.estadoRegistro,
          motivo: admision.motivo,
          forwardingPhoneNumber:
            admision.accion === "DESVIAR_HUMANO"
              ? (sucursal.telefono_emergencia ?? sucursal.telefono_local ?? null)
              : null,
          llamadaId: rejectedCall.id
        });
      }

      // Admisión aprobada -> adquirir cupo concurrente en Redis
      const activeAfterAcquire = await acquireActiveCallSlot(
        env,
        org.id,
        parsed.providerCallId
      );

      const activeCall = await prisma.llamadaVoz.upsert({
        where: { provider_call_id: parsed.providerCallId },
        update: { estado: "EN_CURSO" },
        create: {
          organizacion_id: org.id,
          sucursal_id: sucursal.id,
          cliente_id: cliente.id,
          provider_call_id: parsed.providerCallId,
          telefono_origen: parsed.telefonoOrigen,
          telefono_destino: parsed.telefonoDestino ?? sucursal.telefono_voz_ia,
          estado: "EN_CURSO",
          voz_utilizada_tipo: vozActiva.tipo,
          iniciada_at: new Date()
        }
      });

      emitBranchRealtimeEvent({
        event: "llamada:concurrencia",
        organizacionId: org.id,
        sucursalId: sucursal.id,
        data: {
          llamadasActivas: activeAfterAcquire,
          maxLlamadasSimultaneas: capacidades.maxLlamadasSimultaneas,
          llamadaId: activeCall.id
        }
      });

      const cachedMenu = await getCachedBranchMenu(env, sucursal.id);
      const platosDisponibles =
        cachedMenu?.categorias.flatMap((cat) =>
          cat.productos.map((p) => ({
            id: p.id,
            categoria: cat.nombre,
            nombre: p.nombre,
            descripcion: p.descripcion,
            precioVenta: p.precioVenta,
            modificadores: p.modificadores
          }))
        ) ?? [];

      const systemPromptVoz = construirSystemPromptVoz(
        {
          organizacionNombre: org.nombre,
          sucursalNombre: sucursal.nombre,
          nivelFormalidad: (org.nivel_formalidad ??
            "PROFESIONAL_CERCANO") as NivelFormalidadBot,
          estiloVoz: vozActiva.estilo,
          nombreAsistente: org.nombre_asistente,
          saludoVozPersonalizado: sucursal.saludo_voz_personalizado,
          despedidaVozPersonalizada: sucursal.despedida_voz_personalizada,
          telefonoEmergencia: sucursal.telefono_emergencia,
          tieneMenuPdf: sucursalTieneCartaParaBot(sucursal),
          aceptaDelivery: sucursal.acepta_delivery,
          aceptaRetiro: sucursal.acepta_retiro,
          emiteFacturaRuc: sucursal.emite_factura_ruc,
          datosTransferencia: sucursal.datos_transferencia,
          horariosAtencionTexto: textoHorariosParaBot(sucursal.horarios_atencion_json, {
            ahora: new Date(),
            zonaHoraria: org.zona_horaria
          }),
          instruccionesExtraLocal: sucursal.instrucciones_extra_local,
          permiteCancelacionCliente: sucursal.permite_cancelacion_cliente,
          minutosLimiteCancelacion: sucursal.minutos_limite_cancelacion,
          aceptaReservas: sucursal.acepta_reservas,
          capacidadMaximaReservas: sucursal.capacidad_maxima_reservas,
          duracionReservaMin: sucursal.duracion_reserva_min,
          puentePdfEnLlamada: sucursal.puente_pdf_en_llamada,
          puenteGpsEnLlamada: sucursal.puente_gps_en_llamada,
          puenteResumenAliasWhatsapp: sucursal.puente_resumen_alias_whatsapp,
          platosDisponibles,
          zonasDelivery: sucursal.zonas_delivery.map((z) => ({
            id: z.id,
            nombreZona: z.nombre_zona,
            costoEnvio: z.costo_envio
          }))
        },
        {
          telefono: cliente.telefono,
          nombre: cliente.nombre,
          ultimaDireccion: cliente.ultima_direccion,
          ultimaLat: cliente.ultima_lat,
          ultimaLng: cliente.ultima_lng,
          ruc: cliente.ruc,
          razonSocial: cliente.razon_social
        }
      );

      return reply.code(200).send({
        status: "admitted",
        admitida: true,
        llamadaId: activeCall.id,
        llamadasActivas: activeAfterAcquire,
        maxLlamadasSimultaneas: capacidades.maxLlamadasSimultaneas,
        assistant: {
          firstMessage:
            sucursal.saludo_voz_personalizado?.trim() ||
            `Hola, gracias por llamar a ${org.nombre}, sucursal ${sucursal.nombre}. ¿En qué te puedo ayudar hoy?`,
          endCallMessage:
            sucursal.despedida_voz_personalizada?.trim() ||
            `Gracias por comunicarte con ${org.nombre}. Que tengas un excelente día.`,
          forwardingPhoneNumber:
            sucursal.telefono_emergencia ?? sucursal.telefono_local ?? null,
          voice: {
            provider: "11labs",
            voiceId: vozActiva.voiceId,
            model: "eleven_flash_v2_5",
            stability: vozActiva.estabilidad,
            similarityBoost: vozActiva.similitud,
            style: vozActiva.expresividad,
            useSpeakerBoost: true,
            speed: vozActiva.velocidad
          },
          model: {
            provider: "openai",
            model: "gpt-4o-mini",
            messages: [{ role: "system", content: systemPromptVoz }]
          }
        }
      });
    }

    // ------------------------------------------------------------------------
    // EVENTO B: tool-calls (Pedidos, Reservas con Lock Redis, Puente WhatsApp)
    // ------------------------------------------------------------------------
    if (parsed.eventType === "tool-calls") {
      const existingCall = await prisma.llamadaVoz.findUnique({
        where: { provider_call_id: parsed.providerCallId }
      });

      const cliente = await prisma.cliente.upsert({
        where: {
          organizacion_id_telefono: {
            organizacion_id: org.id,
            telefono: existingCall?.telefono_origen ?? parsed.telefonoOrigen
          }
        },
        update: {},
        create: {
          organizacion_id: org.id,
          telefono: existingCall?.telefono_origen ?? parsed.telefonoOrigen
        }
      });

      const appendPuenteAction = async (entry: PuenteAccionLog) => {
        if (!existingCall) return;
        const fresh = await prisma.llamadaVoz.findUnique({
          where: { id: existingCall.id },
          select: { acciones_puente_whatsapp_json: true }
        });
        const current = Array.isArray(fresh?.acciones_puente_whatsapp_json)
          ? (fresh.acciones_puente_whatsapp_json as unknown as PuenteAccionLog[])
          : [];
        await prisma.llamadaVoz.update({
          where: { id: existingCall.id },
          data: {
            acciones_puente_whatsapp_json: [
              ...current,
              entry
            ] as unknown as Prisma.InputJsonValue
          }
        });
      };

      const results: Array<{
        toolCallId: string;
        name: string;
        result: Record<string, unknown>;
      }> = [];

      for (const tc of parsed.toolCalls) {
        const args = tc.arguments;
        let result: Record<string, unknown> = { ok: false };

        switch (tc.name) {
          case "buscarCliente": {
            result = {
              ok: true,
              cliente: {
                nombre: cliente.nombre,
                telefono: cliente.telefono,
                ultima_direccion: cliente.ultima_direccion,
                tiene_gps:
                  typeof cliente.ultima_lat === "number" &&
                  typeof cliente.ultima_lng === "number",
                ruc: cliente.ruc,
                razon_social: cliente.razon_social
              }
            };
            break;
          }

          case "consultarMenu": {
            const menu = await getCachedBranchMenu(env, sucursal.id);
            const platos =
              menu?.categorias.flatMap((c) =>
                c.productos.map((p) => ({
                  id: p.id,
                  categoria: c.nombre,
                  nombre: p.nombre,
                  precio_gs: p.precioVenta,
                  precio_formateado: formatGuaranies(p.precioVenta),
                  modificadores: p.modificadores
                }))
              ) ?? [];
            result = {
              ok: true,
              sucursal: sucursal.nombre,
              platos
            };
            break;
          }

          case "calcularPedido":
          case "crearPedido": {
            const rawItems = Array.isArray(args["items"])
              ? (args["items"] as Array<Record<string, unknown>>)
              : [];

            const executeOrderLogic = async (): Promise<
              Record<string, unknown>
            > => {
              if (rawItems.length === 0) {
                return {
                  ok: false,
                  error: "Debe indicar al menos un plato."
                };
              }
              const productIds = rawItems
                .map((i) => String(i["producto_id"] ?? ""))
                .filter(Boolean);

              const dbProducts = await prisma.producto.findMany({
                where: {
                  id: { in: productIds },
                  organizacion_id: org.id,
                  sucursal_id: sucursal.id,
                  disponible: true
                },
                include: { modificadores: { where: { disponible: true } } }
              });
              const prodMap = new Map(dbProducts.map((p) => [p.id, p]));

              const itemsForCalc = [];
              for (const rawItem of rawItems) {
                const pId = String(rawItem["producto_id"] ?? "");
                const prod = prodMap.get(pId);
                if (!prod) {
                  return {
                    ok: false,
                    error: `El producto ${pId} no se encuentra disponible.`
                  };
                }
                const qty = cantidadSegura(rawItem["cantidad"], 1, MAX_UNIDADES_POR_ITEM);
                const modIds = Array.isArray(rawItem["modificador_ids"])
                  ? (rawItem["modificador_ids"] as string[])
                  : [];
                const selectedMods = prod.modificadores
                  .filter((m) => modIds.includes(m.id))
                  .map((m) => ({
                    id: m.id,
                    nombre: m.nombre,
                    precio_extra: m.precio_extra
                  }));

                itemsForCalc.push({
                  producto_id: prod.id,
                  nombre: prod.nombre,
                  cantidad: qty,
                  precio_venta: prod.precio_venta,
                  costo_insumo: prod.costo_insumo,
                  modificadores: selectedMods,
                  ...(typeof rawItem["notas"] === "string"
                    ? { notas: rawItem["notas"] }
                    : {})
                });
              }

              const tipoEntrega = (
                args["tipo_entrega"] === "RETIRO" ||
                args["tipo_entrega"] === "MOSTRADOR"
                  ? args["tipo_entrega"]
                  : "DELIVERY"
              ) as TipoEntregaPedido;

              let tarifaDeliveryGs = 0;
              let zonaDeliveryId: string | null = null;
              if (tipoEntrega === "DELIVERY") {
                const reqZona =
                  typeof args["zona_delivery_id"] === "string"
                    ? args["zona_delivery_id"]
                    : null;
                const matched = reqZona
                  ? sucursal.zonas_delivery.find((z) => z.id === reqZona)
                  : sucursal.zonas_delivery[0];
                if (matched) {
                  tarifaDeliveryGs = matched.costo_envio;
                  zonaDeliveryId = matched.id;
                }
              }

              const resumen = calcularResumenPedido({
                items: itemsForCalc,
                tipo_entrega: tipoEntrega,
                costo_envio_zona: tarifaDeliveryGs
              });

              if (tc.name === "calcularPedido") {
                return {
                  ok: true,
                  subtotal_gs: resumen.subtotal,
                  costo_delivery_gs: resumen.costo_delivery,
                  total_gs: resumen.total,
                  total_formateado: formatGuaranies(resumen.total)
                };
              }

              const createdOrder = await prisma.$transaction(async (tx) => {
                const lastOrder = await tx.pedido.findFirst({
                  where: {
                    organizacion_id: org.id,
                    sucursal_id: sucursal.id
                  },
                  orderBy: { numero_diario: "desc" },
                  select: { numero_diario: true }
                });
                const nextNum = (lastOrder?.numero_diario ?? 100) + 1;
                const metodoPago =
                  typeof args["metodo_pago"] === "string"
                    ? args["metodo_pago"]
                    : "EFECTIVO";

                return tx.pedido.create({
                  data: {
                    organizacion_id: org.id,
                    sucursal_id: sucursal.id,
                    cliente_id: cliente.id,
                    zona_delivery_id: zonaDeliveryId,
                    numero_diario: nextNum,
                    canal: "VOZ",
                    tipo_entrega: tipoEntrega,
                    estado: "NUEVO",
                    subtotal: resumen.subtotal,
                    costo_delivery: resumen.costo_delivery,
                    total: resumen.total,
                    ganancia_estimada: resumen.ganancia_estimada,
                    metodo_pago: metodoPago,
                    pagado: false,
                    con_factura_ruc: Boolean(args["con_factura_ruc"]),
                    notas_generales:
                      typeof args["notas_generales"] === "string"
                        ? args["notas_generales"]
                        : null,
                    items: {
                      create: resumen.items.map((item) => ({
                        organizacion_id: org.id,
                        sucursal_id: sucursal.id,
                        producto_id: item.producto_id,
                        cantidad: item.cantidad,
                        precio_unitario: item.precio_unitario,
                        costo_unitario: item.costo_unitario_snapshot,
                        costo_unitario_snapshot: item.costo_unitario_snapshot,
                        subtotal: item.subtotal,
                        notas: item.notas,
                        modificadores_json: item.modificadores_json
                      }))
                    }
                  }
                });
              });

              if (existingCall) {
                await prisma.llamadaVoz.update({
                  where: { id: existingCall.id },
                  data: { pedido_id: createdOrder.id }
                });
              }

              emitBranchRealtimeEvent({
                event: "pedido:nuevo",
                organizacionId: org.id,
                sucursalId: sucursal.id,
                data: {
                  pedidoId: createdOrder.id,
                  numeroDiario: createdOrder.numero_diario,
                  canal: "VOZ",
                  total: createdOrder.total
                }
              });

              return {
                ok: true,
                pedido_id: createdOrder.id,
                numero_diario: createdOrder.numero_diario,
                total_formateado: formatGuaranies(createdOrder.total),
                mensaje: `Pedido número ${createdOrder.numero_diario} registrado y enviado a Caja.`
              };
            };

            result =
              tc.name === "crearPedido"
                ? await withDistributedResourceLock(
                    env,
                    `lock:stock:${sucursal.id}`,
                    3500,
                    executeOrderLogic
                  )
                : await executeOrderLogic();
            break;
          }

          case "cancelarPedido": {
            const activeOrder = await prisma.pedido.findFirst({
              where: {
                organizacion_id: org.id,
                sucursal_id: sucursal.id,
                cliente_id: cliente.id,
                estado: { in: ["NUEVO", "EN_COCINA", "LISTO"] }
              },
              orderBy: { createdAt: "desc" }
            });

            if (!activeOrder) {
              result = {
                ok: false,
                mensaje: "No encontramos un pedido activo a tu nombre."
              };
              break;
            }

            const evalCancel = evaluarCancelacionPedido(
              {
                estado: activeOrder.estado,
                aceptado_at: activeOrder.aceptado_at,
                pagado: activeOrder.pagado,
                metodo_pago: activeOrder.metodo_pago
              },
              {
                permite_cancelacion_cliente:
                  sucursal.permite_cancelacion_cliente,
                minutos_limite_cancelacion: sucursal.minutos_limite_cancelacion
              },
              new Date()
            );

            if (evalCancel.permitido) {
              const motivo =
                typeof args["motivo"] === "string"
                  ? args["motivo"]
                  : "Cancelado por el cliente en llamada telefónica";

              await prisma.pedido.update({
                where: { id: activeOrder.id },
                data: {
                  estado: "CANCELADO",
                  motivo_cancelacion: motivo,
                  cancelado_por: "CLIENTE_IA",
                  cancelado_at: new Date(),
                  requiere_devolucion_pago: evalCancel.requiereDevolucion
                }
              });

              emitBranchRealtimeEvent({
                event: "pedido:cancelado_en_cocina",
                organizacionId: org.id,
                sucursalId: sucursal.id,
                data: {
                  pedidoId: activeOrder.id,
                  numeroDiario: activeOrder.numero_diario,
                  motivoCancelacion: motivo,
                  canceladoPor: "CLIENTE_IA",
                  estabaEnCocina: evalCancel.alertaCocina
                }
              });

              result = {
                ok: true,
                cancelado: true,
                mensaje: `Listo, cancelamos tu pedido número ${activeOrder.numero_diario}.`
              };
            } else {
              result = {
                ok: false,
                cancelado: false,
                requiere_humano: true,
                mensaje:
                  "El pedido superó el tiempo límite en cocina. Te comunico con un encargado del local."
              };
            }
            break;
          }

          case "consultarDisponibilidadReserva":
          case "crearReserva": {
            const cantPersonas = cantidadSegura(args["cantidad_personas"], 2, MAX_PERSONAS_RESERVA);
            const rawFecha =
              typeof args["fecha_hora_inicio"] === "string" &&
              args["fecha_hora_inicio"].trim()
                ? new Date(args["fecha_hora_inicio"])
                : new Date(Date.now() + 2 * 60 * 60 * 1000);
            const fechaInicio = Number.isNaN(rawFecha.getTime())
              ? new Date(Date.now() + 2 * 60 * 60 * 1000)
              : rawFecha;

            const runReserva = async (): Promise<Record<string, unknown>> => {
              const dayStart = new Date(
                fechaInicio.getTime() - 12 * 60 * 60 * 1000
              );
              const dayEnd = new Date(
                fechaInicio.getTime() + 12 * 60 * 60 * 1000
              );

              const existingReservas = await prisma.reserva.findMany({
                where: {
                  organizacion_id: org.id,
                  sucursal_id: sucursal.id,
                  fecha_hora_inicio: { gte: dayStart, lte: dayEnd }
                }
              });

              let externalBusy: BloqueOcupadoExternoInput[] = [];
              if (
                sucursal.google_calendar_conectado &&
                sucursal.google_calendar_token_enc
              ) {
                try {
                  const dec = decryptSecretAes256Gcm(
                    sucursal.google_calendar_token_enc,
                    env.ENCRYPTION_MASTER_KEY
                  );
                  const tokens = JSON.parse(dec) as GoogleCalendarStoredTokens;
                  const busy =
                    await deps.googleCalendarClient.getExternalBusySlots(
                      tokens,
                      sucursal.google_calendar_id ?? "primary",
                      dayStart,
                      dayEnd
                    );
                  externalBusy = busy.map((b) => ({
                    id: b.id,
                    titulo: b.titulo,
                    fecha_hora_inicio: b.fecha_hora_inicio,
                    fecha_hora_fin: b.fecha_hora_fin,
                    bloquea_local_completo: b.bloquea_local_completo
                  }));
                } catch {
                  externalBusy = [];
                }
              }

              const horariosCfg =
                (sucursal.horarios_reserva_json as HorariosReservaConfig | null) ??
                DEFAULT_HORARIOS_RESERVA;

              const disp = verificarDisponibilidadReserva(
                existingReservas.map((r) => ({
                  id: r.id,
                  fecha_hora_inicio: r.fecha_hora_inicio,
                  fecha_hora_fin: r.fecha_hora_fin,
                  cantidad_personas: r.cantidad_personas,
                  estado: r.estado
                })),
                externalBusy,
                {
                  fecha_hora_inicio: fechaInicio,
                  cantidad_personas: cantPersonas
                },
                {
                  acepta_reservas: sucursal.acepta_reservas,
                  capacidad_maxima_reservas: sucursal.capacidad_maxima_reservas,
                  duracion_reserva_min: sucursal.duracion_reserva_min,
                  horarios_reserva_json: horariosCfg,
                  zona_horaria: org.zona_horaria
                }
              );

              if (tc.name === "consultarDisponibilidadReserva") {
                return {
                  ok: true,
                  disponible: disp.disponible,
                  cupos_restantes: disp.cuposRestantesDespues,
                  mensaje: disp.disponible
                    ? `Tenemos lugar para ${cantPersonas} personas en ese horario.`
                    : disp.mensaje
                };
              }

              if (!disp.disponible) {
                return { ok: false, disponible: false, mensaje: disp.mensaje };
              }

              const nombreReserva =
                typeof args["nombre_cliente"] === "string" &&
                args["nombre_cliente"].trim()
                  ? args["nombre_cliente"].trim()
                  : cliente.nombre ?? "Cliente Telefónico";

              let googleEventId: string | null = null;
              if (
                sucursal.google_calendar_conectado &&
                sucursal.google_calendar_token_enc
              ) {
                try {
                  const dec = decryptSecretAes256Gcm(
                    sucursal.google_calendar_token_enc,
                    env.ENCRYPTION_MASTER_KEY
                  );
                  const tokens = JSON.parse(dec) as GoogleCalendarStoredTokens;
                  const syncRes =
                    await deps.googleCalendarClient.createCalendarEvent(
                      tokens,
                      sucursal.google_calendar_id ?? "primary",
                      {
                        reservaId: `voz_${Date.now()}`,
                        sucursalNombre: sucursal.nombre,
                        restauranteNombre: org.nombre,
                        nombreCliente: nombreReserva,
                        telefonoCliente: cliente.telefono,
                        cantidadPersonas: cantPersonas,
                        fechaHoraInicio: fechaInicio,
                        fechaHoraFin: disp.fechaHoraFin,
                        zonaOMesa:
                          typeof args["zona_o_mesa"] === "string"
                            ? args["zona_o_mesa"]
                            : "Salón Principal",
                        canal: "VOZ",
                        estado: "CONFIRMADA",
                        notas:
                          typeof args["notas"] === "string"
                            ? args["notas"]
                            : null,
                        timeZone: org.zona_horaria
                      }
                    );
                  if (syncRes.ok) googleEventId = syncRes.googleEventId;
                } catch {
                  googleEventId = null;
                }
              }

              const createdReserva = await prisma.reserva.create({
                data: {
                  organizacion_id: org.id,
                  sucursal_id: sucursal.id,
                  cliente_id: cliente.id,
                  nombre_cliente: nombreReserva,
                  telefono_cliente: cliente.telefono,
                  cantidad_personas: cantPersonas,
                  fecha_hora_inicio: fechaInicio,
                  fecha_hora_fin: disp.fechaHoraFin,
                  zona_o_mesa:
                    typeof args["zona_o_mesa"] === "string"
                      ? args["zona_o_mesa"]
                      : "Salón Principal",
                  canal: "VOZ",
                  estado: "CONFIRMADA",
                  notas:
                    typeof args["notas"] === "string" ? args["notas"] : null,
                  google_event_id: googleEventId
                }
              });

              if (existingCall) {
                await prisma.llamadaVoz.update({
                  where: { id: existingCall.id },
                  data: { reserva_id: createdReserva.id }
                });
              }

              return {
                ok: true,
                reserva_id: createdReserva.id,
                sincronizado_google_calendar: Boolean(googleEventId),
                mensaje: `Reserva confirmada a nombre de ${nombreReserva} para ${cantPersonas} personas.`
              };
            };

            result =
              tc.name === "crearReserva"
                ? await withDistributedResourceLock(
                    env,
                    getReservationLockRedisKey(sucursal.id, fechaInicio),
                    4000,
                    runReserva
                  )
                : await runReserva();
            break;
          }

          case "enviarMenuPdfPorWhatsapp": {
            if (!sucursal.puente_pdf_en_llamada) {
              result = {
                ok: false,
                mensaje: "El envío de PDF por WhatsApp está desactivado en esta sucursal."
              };
              break;
            }
            const envio = await enviarCartaGuardadaPorWhatsapp(deps.whatsappProvider, {
              organizacionId: org.id,
              organizacionNombre: org.nombre,
              sucursal,
              telefono: cliente.telefono
            });
            if (!envio.disponible) {
              result = {
                ok: false,
                mensaje:
                  "Esta sucursal no tiene una carta guardada para enviar. Contale al cliente las categorías principales."
              };
              break;
            }
            await appendPuenteAction({
              tipo: "PDF_ENVIADO",
              detalle: envio.etiqueta,
              timestamp: new Date().toISOString()
            });
            result = {
              ok: true,
              mensaje:
                envio.tipo === "FOTOS"
                  ? "Listo, te acabo de enviar las fotos de nuestra carta a tu WhatsApp."
                  : "Listo, te acabo de enviar nuestra carta en PDF a tu WhatsApp."
            };
            break;
          }

          case "solicitarUbicacionPorWhatsapp": {
            if (!sucursal.puente_gps_en_llamada) {
              result = {
                ok: false,
                mensaje: "La solicitud de pin GPS por WhatsApp está desactivada."
              };
              break;
            }
            await sendOrderOrReservationWhatsAppNotification({
              whatsappProvider: deps.whatsappProvider,
              organizacionId: org.id,
              sucursalId: sucursal.id,
              clienteId: cliente.id,
              telefonoCliente: cliente.telefono,
              rawMessage: `Hola, te escribimos desde ${org.nombre} (${sucursal.nombre}) mientras hablamos por teléfono. Por favor compartinos tu ubicación GPS por aquí para enviar tu delivery.`,
              categoriaNotificacion: "PUENTE_VOZ"
            });
            await appendPuenteAction({
              tipo: "GPS_SOLICITADO",
              detalle: "Solicitud de ubicación GPS enviada al WhatsApp",
              timestamp: new Date().toISOString()
            });
            result = {
              ok: true,
              mensaje: "Ya te envié un mensaje a tu WhatsApp para que nos pases tu ubicación."
            };
            break;
          }

          case "enviarResumenYAliasPorWhatsapp": {
            if (!sucursal.puente_resumen_alias_whatsapp) {
              result = {
                ok: false,
                mensaje: "El envío de resumen y alias por WhatsApp está desactivado."
              };
              break;
            }
            const resumenText =
              typeof args["resumen"] === "string"
                ? args["resumen"].trim()
                : "Confirmamos tu solicitud telefónica.";
            const aliasPart =
              args["incluir_alias"] !== false && sucursal.datos_transferencia
                ? `\nDatos para transferencia: ${sucursal.datos_transferencia}`
                : "";
            const nivelEmojis = (org.nivel_emojis ?? "NINGUNO") as NivelEmojisBot;
            const cleanBody = sanitizarRespuestaHumana(
              `${resumenText}${aliasPart}`,
              nivelEmojis
            );
            await sendOrderOrReservationWhatsAppNotification({
              whatsappProvider: deps.whatsappProvider,
              organizacionId: org.id,
              sucursalId: sucursal.id,
              clienteId: cliente.id,
              telefonoCliente: cliente.telefono,
              rawMessage: cleanBody,
              categoriaNotificacion: "PUENTE_VOZ"
            });
            await appendPuenteAction({
              tipo: "RESUMEN_ALIAS_ENVIADO",
              detalle: "Resumen confirmado y alias bancario enviados por WhatsApp",
              timestamp: new Date().toISOString()
            });
            result = {
              ok: true,
              mensaje: "Te envié el resumen y los datos de transferencia a tu WhatsApp."
            };
            break;
          }

          case "transferirAHumano": {
            const motivo =
              typeof args["motivo"] === "string"
                ? args["motivo"]
                : "transferido_emergencia";
            if (existingCall) {
              await prisma.llamadaVoz.update({
                where: { id: existingCall.id },
                data: {
                  estado: "DERIVADA_HUMANO",
                  motivo_fin: motivo
                }
              });
              emitBranchRealtimeEvent({
                event: "llamada:actualizada",
                organizacionId: org.id,
                sucursalId: sucursal.id,
                data: {
                  llamadaId: existingCall.id,
                  estado: "DERIVADA_HUMANO",
                  motivo
                }
              });
            }
            result = {
              ok: true,
              transferTo:
                sucursal.telefono_emergencia ?? sucursal.telefono_local ?? null,
              mensaje: "Te comunico ahora mismo con un encargado del local."
            };
            break;
          }

          default:
            result = { ok: false, error: "Herramienta no reconocida." };
        }

        results.push({ toolCallId: tc.id, name: tc.name, result });
      }

      return reply.code(200).send({
        status: "ok",
        results: results.map((r) => ({
          toolCallId: r.toolCallId,
          name: r.name,
          result: JSON.stringify(r.result)
        }))
      });
    }

    // ------------------------------------------------------------------------
    // EVENTO C: end-of-call-report (Idempotente: libera cupo, guarda audio/transcripción e incrementa cuota)
    // ------------------------------------------------------------------------
    if (
      parsed.eventType === "end-of-call-report" ||
      (parsed.eventType === "status-update" && parsed.status === "ended")
    ) {
      const remainingActive = await releaseActiveCallSlot(
        env,
        org.id,
        parsed.providerCallId
      );

      const existing = await prisma.llamadaVoz.findUnique({
        where: { provider_call_id: parsed.providerCallId }
      });

      // Idempotencia: si ya fue cerrada anteriormente, no volver a incrementar minutos
      if (existing?.finalizada_at) {
        return reply.code(200).send({
          status: "already_processed",
          llamadaId: existing.id,
          llamadasActivas: remainingActive
        });
      }

      const cliente = await prisma.cliente.upsert({
        where: {
          organizacion_id_telefono: {
            organizacion_id: org.id,
            telefono: existing?.telefono_origen ?? parsed.telefonoOrigen
          }
        },
        update: {},
        create: {
          organizacion_id: org.id,
          telefono: existing?.telefono_origen ?? parsed.telefonoOrigen
        }
      });

      const finalEstado =
        existing &&
        (existing.estado === "DERIVADA_HUMANO" ||
          existing.estado === "DESBORDADA_CONCURRENCIA" ||
          existing.estado === "RECHAZADA_CUOTA")
          ? existing.estado
          : parsed.endedReason?.toLowerCase().includes("fail")
            ? "FALLIDA"
            : "COMPLETADA";

      const duracionSeg = Math.max(0, parsed.durationSeconds);
      const minutosConsumidos = duracionSeg > 0 ? Math.ceil(duracionSeg / 60) : 0;

      const transcriptPlain = parsed.transcriptMessages
        .map((m) => `${m.rol}: ${m.texto}`)
        .join("\n");

      const conversacion = await prisma.conversacion.create({
        data: {
          organizacion_id: org.id,
          sucursal_id: sucursal.id,
          cliente_id: cliente.id,
          canal: "VOZ",
          transcripcion: transcriptPlain || null,
          audio_url: parsed.audioUrl,
          duracion_segundos: duracionSeg,
          resumen_ia: parsed.summary,
          sentimiento: parsed.sentiment ?? "NEUTRO",
          termino_en_pedido: Boolean(existing?.pedido_id),
          ultimo_mensaje_at: new Date()
        }
      });

      const updatedCall = await prisma.$transaction(async (tx) => {
        const savedCall = await tx.llamadaVoz.upsert({
          where: { provider_call_id: parsed.providerCallId },
          update: {
            estado: finalEstado,
            finalizada_at: new Date(),
            duracion_segundos: duracionSeg,
            audio_url: parsed.audioUrl,
            ...(parsed.transcriptMessages.length > 0
              ? {
                  transcripcion_json:
                    parsed.transcriptMessages as unknown as Prisma.InputJsonValue
                }
              : {}),
            resumen_ia: parsed.summary,
            sentimiento: parsed.sentiment ?? "NEUTRO",
            motivo_fin: parsed.endedReason ?? existing?.motivo_fin ?? "cliente_colgo",
            conversacion_id: conversacion.id,
            costo_usd_micros: costoLlamadaMicros(parsed.costUsd, duracionSeg)
          },
          create: {
            organizacion_id: org.id,
            sucursal_id: sucursal.id,
            cliente_id: cliente.id,
            conversacion_id: conversacion.id,
            provider_call_id: parsed.providerCallId,
            telefono_origen: cliente.telefono,
            telefono_destino: parsed.telefonoDestino ?? sucursal.telefono_voz_ia,
            estado: finalEstado,
            voz_utilizada_tipo: vozActiva.tipo,
            iniciada_at: new Date(Date.now() - duracionSeg * 1000),
            finalizada_at: new Date(),
            duracion_segundos: duracionSeg,
            audio_url: parsed.audioUrl,
            ...(parsed.transcriptMessages.length > 0
              ? {
                  transcripcion_json:
                    parsed.transcriptMessages as unknown as Prisma.InputJsonValue
                }
              : {}),
            resumen_ia: parsed.summary,
            sentimiento: parsed.sentiment ?? "NEUTRO",
            motivo_fin: parsed.endedReason ?? "cliente_colgo",
            costo_usd_micros: costoLlamadaMicros(parsed.costUsd, duracionSeg)
          }
        });

        if (minutosConsumidos > 0) {
          await tx.organizacion.update({
            where: { id: org.id },
            data: {
              minutos_voz_usados_mes: { increment: minutosConsumidos }
            }
          });
        }

        return savedCall;
      });

      emitBranchRealtimeEvent({
        event: "llamada:concurrencia",
        organizacionId: org.id,
        sucursalId: sucursal.id,
        data: {
          llamadasActivas: remainingActive,
          maxLlamadasSimultaneas: capacidades.maxLlamadasSimultaneas,
          llamadaId: updatedCall.id
        }
      });

      emitBranchRealtimeEvent({
        event: "llamada:actualizada",
        organizacionId: org.id,
        sucursalId: sucursal.id,
        data: {
          llamadaId: updatedCall.id,
          estado: updatedCall.estado,
          duracionSegundos: updatedCall.duracion_segundos
        }
      });

      return reply.code(200).send({
        status: "completed",
        llamadaId: updatedCall.id,
        minutosIncrementados: minutosConsumidos,
        llamadasActivas: remainingActive
      });
    }

    return reply.code(200).send({ status: "acknowledged" });
  };

  const voiceWebhookRouteOpts = {
    bodyLimit: 2 * 1024 * 1024,
    config: {
      rateLimit: {
        max: 120,
        timeWindow: "1 minute"
      }
    }
  };
  app.post("/api/webhooks/voz", voiceWebhookRouteOpts, handleVoiceWebhook);
  app.post("/webhooks/voz", voiceWebhookRouteOpts, handleVoiceWebhook);

  // ==========================================================================
  // 2. CENTRO DEDICADO DE BOTS IA (CHAT Y VOZ) PARA DUEÑO / ENCARGADO (/bots/*)
  // Bloqueo estricto 403 para PIN_CAJA y PIN_COCINA mediante requireTenantMember
  // ==========================================================================
  // Vinculación del WhatsApp de la sucursal por QR, desde el panel del dueño o encargado
  // (quien tiene el celular del local). Solo para una sucursal propia.
  const sucursalPropia = async (
    session: Parameters<typeof resolveTenantBranchForDashboard>[0],
    sucursalId: string
  ): Promise<boolean> => {
    const resolved = await resolveTenantBranchForDashboard(session, sucursalId);
    return resolved?.sucursalId === sucursalId;
  };

  app.post(
    "/bots/sucursales/:sucursalId/whatsapp/vincular",
    { preHandler: [requireTenantMember] },
    async (request, reply) => {
      const { sucursalId } = request.params as { sucursalId: string };
      const session = request.authSession;
      if (!session || !(await sucursalPropia(session, sucursalId))) {
        return reply.code(403).send({
          status: "error",
          code: "FORBIDDEN",
          message: "No tenés permisos para vincular el WhatsApp de esta sucursal."
        });
      }
      const whatsapp = await iniciarVinculacionWhatsapp(env, deps.whatsappProvider, {
        sucursalId,
        actorId: session.userId,
        ip: request.ip
      });
      if (!whatsapp) {
        return reply.code(404).send({ status: "error", code: "NOT_FOUND" });
      }
      return reply.send({ status: "ok", whatsapp });
    }
  );

  app.get(
    "/bots/sucursales/:sucursalId/whatsapp/vinculacion",
    { preHandler: [requireTenantMember] },
    async (request, reply) => {
      const { sucursalId } = request.params as { sucursalId: string };
      if (!request.authSession || !(await sucursalPropia(request.authSession, sucursalId))) {
        return reply.code(403).send({ status: "error", code: "FORBIDDEN" });
      }
      const whatsapp = await consultarVinculacionWhatsapp(deps.whatsappProvider, sucursalId);
      return reply.send({ status: "ok", whatsapp });
    }
  );

  app.get(
    "/bots/configuracion",
    { preHandler: [requireTenantMember] },
    async (request, reply) => {
      const query = request.query as { sucursalId?: string };
      const resolved = await resolveTenantBranchForDashboard(
        request.authSession,
        query.sucursalId
      );
      if (!resolved) {
        return reply.code(403).send({
          status: "error",
          code: "FORBIDDEN_BOTS_CONFIG",
          message: "No tenés permisos para configurar los bots de esta sucursal."
        });
      }

      const [
        sucursal,
        allBranches,
        globalVoiceCfg,
        productosCount,
        zonasCount,
        llamadasActivasAhora
      ] = await Promise.all([
        prisma.sucursal.findUnique({
          where: { id: resolved.sucursalId },
          include: { organizacion: { include: { voz_catalogo: true } } }
        }),
        prisma.sucursal.findMany({
          where: { organizacion_id: resolved.organizacionId },
          orderBy: [{ es_casa_matriz: "desc" }, { createdAt: "asc" }],
          select: { id: true, nombre: true, ciudad: true }
        }),
        getOrCreateGlobalVoiceConfig(),
        prisma.producto.count({
          where: {
            organizacion_id: resolved.organizacionId,
            sucursal_id: resolved.sucursalId,
            disponible: true
          }
        }),
        prisma.zonaDelivery.count({
          where: {
            organizacion_id: resolved.organizacionId,
            sucursal_id: resolved.sucursalId
          }
        }),
        countActiveCalls(env, resolved.organizacionId)
      ]);

      if (!sucursal) {
        return reply.code(404).send({ status: "error", code: "NOT_FOUND" });
      }

      const org = sucursal.organizacion;
      const capacidades = resolverCapacidadesPlan(org, globalVoiceCfg);
      const vozResuelta = resolverVozActiva(
        org,
        sucursal,
        globalVoiceCfg,
        env.VOXLY_DEFAULT_VOICE_ID
      );
      // Estado de WhatsApp verificado en vivo (mismo criterio que el dashboard).
      const whatsappLive = await refreshBranchWhatsAppStatus(
        deps.whatsappProvider,
        sucursal
      ).catch(() => null);

      const session = request.authSession;
      const sucursalesFiltradas =
        session?.rol === "ENCARGADO"
          ? allBranches.filter((b) => b.id === session.sucursalId)
          : allBranches;

      return reply.send({
        status: "ok",
        organizacion: {
          id: org.id,
          nombre: org.nombre,
          plan: org.plan,
          planEtiqueta: etiquetaPlan(org.plan),
          modoCanales: org.modo_canales
        },
        user: {
          email: session?.email ?? "",
          rol: session?.rol ?? "DUENO"
        },
        sucursales: sucursalesFiltradas,
        selectedSucursalId: sucursal.id,
        capacidades,
        llamadasActivasAhora,
        missingTelephonyKeys: deps.vapiClient.getMissingEnvKeys(),
        // ⚠️ SEGURIDAD: Jamás exponemos Voice IDs internos ni credenciales de /apis al dueño
        vozResumen: {
          tipo: vozResuelta.tipo,
          nombreVisible: vozResuelta.nombre,
          origen: vozResuelta.origen,
          usaVozPersonalizada: vozResuelta.tipo === "PERSONALIZADA_CLIENTE",
          vozCatalogoId: vozResuelta.vozCatalogoId,
          estilo: vozResuelta.estilo
        },
        puedeUsarAudioWhatsApp: puedeUsarAudioWhatsApp(capacidades),
        chatbotWhatsapp: {
          botWhatsappActivo: sucursal.bot_whatsapp_activo,
          whatsappConectado:
            whatsappLive?.whatsappConectado ?? sucursal.whatsapp_conectado,
          whatsappEstado: whatsappLive?.connectionStatus ?? null,
          whatsappError: whatsappLive?.errorMessage ?? null,
          whatsappNumero: sucursal.whatsapp_numero,
          nivelFormalidad: org.nivel_formalidad,
          nivelEmojis: org.nivel_emojis,
          nombreAsistente: org.nombre_asistente,
          saludoWhatsappPersonalizado: sucursal.saludo_whatsapp_personalizado,
          ritmoHumanoSeg: org.ritmo_humano_seg,
          modoAudioWhatsapp: org.modo_audio_whatsapp,
          notifWhatsappPedidos: sucursal.notif_whatsapp_pedidos,
          notifWhatsappReservas: sucursal.notif_whatsapp_reservas
        },
        botLlamadas: {
          botVozActivo: sucursal.bot_voz_activo,
          telefonoVozIa: sucursal.telefono_voz_ia,
          telefonoEmergencia: sucursal.telefono_emergencia,
          saludoVozPersonalizado: sucursal.saludo_voz_personalizado,
          despedidaVozPersonalizada: sucursal.despedida_voz_personalizada,
          politicaExcesoMinutos: org.politica_exceso_minutos,
          politicaDesbordeConcurrencia: org.politica_desborde_concurrencia,
          puentePdfEnLlamada: sucursal.puente_pdf_en_llamada,
          puenteGpsEnLlamada: sucursal.puente_gps_en_llamada,
          puenteResumenAliasWhatsapp: sucursal.puente_resumen_alias_whatsapp,
          asistenteVinculado: Boolean(sucursal.vapi_assistant_id)
        },
        conocimientoConectado: {
          productosActivosCount: productosCount,
          tieneMenuPdf: sucursalTieneCartaParaBot(sucursal),
          zonasDeliveryCount: zonasCount,
          aceptaDelivery: sucursal.acepta_delivery,
          aceptaRetiro: sucursal.acepta_retiro,
          emiteFacturaRuc: sucursal.emite_factura_ruc,
          tieneDatosTransferencia: Boolean(sucursal.datos_transferencia?.trim()),
          tieneHorariosAtencion: horariosAtencionConfigurados(sucursal.horarios_atencion_json),
          permiteCancelacionCliente: sucursal.permite_cancelacion_cliente,
          minutosLimiteCancelacion: sucursal.minutos_limite_cancelacion,
          aceptaReservas: sucursal.acepta_reservas,
          capacidadMaximaReservas: sucursal.capacidad_maxima_reservas,
          googleCalendarConectado: sucursal.google_calendar_conectado
        }
      });
    }
  );

  app.patch(
    "/bots/configuracion",
    { preHandler: [requireTenantMember] },
    async (request, reply) => {
      const parsed = UpdateBotsConfigSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({
          status: "error",
          code: "INVALID_BOTS_PAYLOAD",
          message:
            parsed.error.issues[0]?.message ?? "Datos de configuración inválidos."
        });
      }

      const d = parsed.data;
      const resolved = await resolveTenantBranchForDashboard(
        request.authSession,
        d.sucursal_id
      );
      if (!resolved) {
        return reply.code(403).send({ status: "error", code: "FORBIDDEN" });
      }

      const cambiaVoz =
        d.voz_catalogo_id !== undefined || d.estilo_voz !== undefined;
      if (cambiaVoz || d.modo_audio_whatsapp !== undefined) {
        const [orgPlan, globalCfgPlan] = await Promise.all([
          prisma.organizacion.findUnique({
            where: { id: resolved.organizacionId }
          }),
          getOrCreateGlobalVoiceConfig()
        ]);
        if (!orgPlan) {
          return reply.code(404).send({ status: "error", code: "NOT_FOUND" });
        }
        const capacidadesPlan = resolverCapacidadesPlan(orgPlan, globalCfgPlan);
        if (
          d.modo_audio_whatsapp !== undefined &&
          d.modo_audio_whatsapp !== "SOLO_TEXTO" &&
          !puedeUsarAudioWhatsApp(capacidadesPlan)
        ) {
          return reply.code(400).send({
            status: "error",
            code: "PLAN_SIN_AUDIOS",
            message: `Tu plan ${etiquetaPlan(orgPlan.plan)} no incluye respuestas con audio. Disponible desde el plan Plus.`
          });
        }
        if (cambiaVoz && !capacidadesPlan.puedeUsarVozTelefonica) {
          return reply.code(403).send({
            status: "error",
            code: "PLAN_SIN_VOZ",
            message: `Tu plan ${etiquetaPlan(orgPlan.plan)} no incluye voz. Disponible desde el plan Plus.`
          });
        }
        if (d.voz_catalogo_id !== undefined) {
          const vozElegida = await prisma.vozCatalogo.findUnique({
            where: { id: d.voz_catalogo_id }
          });
          const evaluacion = vozElegida
            ? evaluarVozCatalogoParaOrganizacion(
                vozElegida,
                orgPlan,
                globalCfgPlan
              )
            : { permitida: false, motivo: "La voz elegida no existe." };
          if (!evaluacion.permitida) {
            return reply.code(403).send({
              status: "error",
              code: "VOZ_NO_PERMITIDA",
              message: evaluacion.motivo
            });
          }
        }
      }

      await prisma.$transaction(async (tx) => {
        if (
          d.nivel_formalidad !== undefined ||
          d.nivel_emojis !== undefined ||
          d.nombre_asistente !== undefined ||
          d.ritmo_humano_seg !== undefined ||
          d.modo_audio_whatsapp !== undefined ||
          d.voz_catalogo_id !== undefined ||
          d.estilo_voz !== undefined
        ) {
          await tx.organizacion.update({
            where: { id: resolved.organizacionId },
            data: {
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
                : {}),
              ...(d.modo_audio_whatsapp !== undefined
                ? { modo_audio_whatsapp: d.modo_audio_whatsapp }
                : {}),
              ...(d.voz_catalogo_id !== undefined
                ? { voz_catalogo_id: d.voz_catalogo_id }
                : {}),
              ...(d.estilo_voz !== undefined ? { estilo_voz: d.estilo_voz } : {})
            }
          });
        }

        await tx.sucursal.update({
          where: { id: resolved.sucursalId },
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
            ...(d.telefono_emergencia !== undefined
              ? { telefono_emergencia: d.telefono_emergencia?.trim() || null }
              : {}),
            ...(d.puente_pdf_en_llamada !== undefined
              ? { puente_pdf_en_llamada: d.puente_pdf_en_llamada }
              : {}),
            ...(d.puente_gps_en_llamada !== undefined
              ? { puente_gps_en_llamada: d.puente_gps_en_llamada }
              : {}),
            ...(d.puente_resumen_alias_whatsapp !== undefined
              ? {
                  puente_resumen_alias_whatsapp:
                    d.puente_resumen_alias_whatsapp
                }
              : {})
          }
        });
      });

      if (cambiaVoz) {
        void resincronizarAsistentesOrganizacion(
          env,
          deps.vapiClient,
          resolved.organizacionId,
          request.log
        );
      }

      return reply.send({ status: "ok" });
    }
  );

  // Catálogo de voces visible para el restaurante (jamás expone Voice IDs internos)
  app.get(
    "/bots/voces",
    { preHandler: [requireTenantMember] },
    async (request, reply) => {
      const query = request.query as { sucursalId?: string };
      const resolved = await resolveTenantBranchForDashboard(
        request.authSession,
        query.sucursalId
      );
      if (!resolved) {
        return reply.code(403).send({ status: "error", code: "FORBIDDEN" });
      }
      const [org, globalCfg] = await Promise.all([
        prisma.organizacion.findUnique({
          where: { id: resolved.organizacionId },
          include: { voz_catalogo: true }
        }),
        getOrCreateGlobalVoiceConfig()
      ]);
      if (!org) {
        return reply.code(404).send({ status: "error", code: "NOT_FOUND" });
      }
      const voces = await prisma.vozCatalogo.findMany({
        where: {
          estado: { in: ["ACTIVA", "PROCESANDO"] },
          OR: [{ tipo: "OFICIAL" }, { organizacion_id: org.id }]
        },
        orderBy: [{ tipo: "asc" }, { orden: "asc" }, { createdAt: "asc" }]
      });
      const capacidades = resolverCapacidadesPlan(org, globalCfg);
      const vozActiva = resolverVozActiva(
        org,
        null,
        globalCfg,
        env.VOXLY_DEFAULT_VOICE_ID
      );
      return reply.send({
        status: "ok",
        plan: org.plan,
        planEtiqueta: etiquetaPlan(org.plan),
        puedeUsarVoz: capacidades.puedeUsarVozTelefonica,
        puedeUsarVozPropia:
          capacidades.puedeUsarVozPersonalizada || org.usa_voz_personalizada,
        estiloActual: normalizarEstiloVoz(org.estilo_voz),
        vozActualId: vozActiva.vozCatalogoId,
        voces: voces.map((v) => {
          const evaluacion = evaluarVozCatalogoParaOrganizacion(
            v,
            org,
            globalCfg
          );
          return {
            id: v.id,
            nombre: v.nombre,
            genero: v.genero,
            tipo: v.tipo,
            descripcion: v.descripcion,
            estado: v.estado,
            bloqueada: !evaluacion.permitida,
            motivoBloqueo: evaluacion.motivo,
            enUso:
              vozActiva.vozCatalogoId === v.id ||
              (vozActiva.vozCatalogoId === null &&
                vozActiva.voiceId === v.elevenlabs_voice_id)
          };
        })
      });
    }
  );

  // Vista previa segura de la voz activa para el Dueño (jamás expone Voice ID interno)
  app.post(
    "/bots/voz/preview",
    { preHandler: [requireTenantMember] },
    async (request, reply) => {
      const body = z
        .object({
          sucursal_id: z.string().uuid().optional(),
          sample_text: z.string().max(350).optional(),
          voz_catalogo_id: z.string().uuid().optional(),
          estilo: z.enum(["ALEGRE", "NORMAL", "SERIO"]).optional()
        })
        .safeParse(request.body ?? {});

      const resolved = await resolveTenantBranchForDashboard(
        request.authSession,
        body.success ? body.data.sucursal_id : null
      );
      if (!resolved) {
        return reply.code(403).send({ status: "error", code: "FORBIDDEN" });
      }

      const [sucursal, globalCfg] = await Promise.all([
        prisma.sucursal.findUnique({
          where: { id: resolved.sucursalId },
          include: { organizacion: { include: { voz_catalogo: true } } }
        }),
        getOrCreateGlobalVoiceConfig()
      ]);

      if (!sucursal) {
        return reply.code(404).send({ status: "error", code: "NOT_FOUND" });
      }

      const vozActual = resolverVozActiva(
        sucursal.organizacion,
        sucursal,
        globalCfg,
        env.VOXLY_DEFAULT_VOICE_ID
      );
      let voz = {
        voiceId: vozActual.voiceId,
        nombre: vozActual.nombre,
        tipo: vozActual.tipo as string
      };
      const vozCatalogoId = body.success ? body.data.voz_catalogo_id : undefined;
      if (vozCatalogoId) {
        // Se puede escuchar cualquier voz oficial activa (para elegir o para conocer otros planes)
        // y solo las voces propias de ESTA organización.
        const candidata = await prisma.vozCatalogo.findUnique({
          where: { id: vozCatalogoId }
        });
        const escuchable =
          candidata &&
          candidata.estado === "ACTIVA" &&
          (candidata.tipo === "OFICIAL" ||
            candidata.organizacion_id === sucursal.organizacion_id);
        if (!escuchable) {
          return reply.code(403).send({
            status: "error",
            code: "VOZ_NO_DISPONIBLE",
            message: "Esa voz no está disponible para tu restaurante."
          });
        }
        voz = {
          voiceId: candidata.elevenlabs_voice_id,
          nombre: candidata.nombre,
          tipo:
            candidata.tipo === "CLIENTE"
              ? "PERSONALIZADA_CLIENTE"
              : "PREDETERMINADA_VOXLY"
        };
      }
      const estiloPreview = normalizarEstiloVoz(
        (body.success ? body.data.estilo : undefined) ??
          sucursal.organizacion.estilo_voz
      );
      const ajustesPreview = ajustesPorEstiloVoz(estiloPreview, {
        estabilidad: globalCfg.voz_estabilidad,
        similitud: globalCfg.voz_similitud,
        velocidad: globalCfg.voz_velocidad
      });

      const sample =
        (body.success ? body.data.sample_text?.trim() : undefined) ||
        sucursal.saludo_voz_personalizado?.trim() ||
        `Hola, gracias por llamar a ${sucursal.organizacion.nombre}, sucursal ${sucursal.nombre}. Contame qué te gustaría pedir o reservar hoy.`;

      const preview = await deps.elevenLabsClient.createVoicePreview(
        voz.voiceId,
        sample,
        ajustesPreview
      );

      return reply.send({
        status: "ok",
        vozNombre: voz.nombre,
        vozTipo: voz.tipo,
        estilo: estiloPreview,
        audioBase64: preview.audioBase64,
        mimeType: preview.mimeType,
        usedElevenLabs: preview.usedElevenLabs,
        warningMessage: preview.warningMessage
      });
    }
  );

  // ==========================================================================
  // 3. MÓDULO DEDICADO: HISTORIAL DE LLAMADAS (`/llamadas`)
  // ==========================================================================
  app.get(
    "/llamadas",
    { preHandler: [requireTenantMember] },
    async (request, reply) => {
      const query = request.query as {
        sucursalId?: string;
        periodo?: "HOY" | "7D" | "30D";
        estado?:
          | "ALL"
          | "EN_CURSO"
          | "COMPLETADA"
          | "DERIVADA_HUMANO"
          | "FALLIDA"
          | "RECHAZADA_CUOTA"
          | "DESBORDADA_CONCURRENCIA";
        sentimiento?: "ALL" | "POSITIVO" | "NEUTRO" | "NEGATIVO";
        resultado?: "ALL" | "CON_PEDIDO" | "CON_RESERVA" | "SOLO_CONSULTA";
        q?: string;
      };

      const session = request.authSession;
      if (!session || !session.organizacionId) {
        return reply.code(403).send({ status: "error", code: "FORBIDDEN" });
      }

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
          return reply.code(403).send({ status: "error", code: "FORBIDDEN" });
        }
        targetSucursalId = session.sucursalId;
      } else if (query.sucursalId && query.sucursalId !== "ALL") {
        targetSucursalId = query.sucursalId;
      }

      const now = new Date();
      const periodo = query.periodo ?? "7D";
      const startDate = new Date(now);
      if (periodo === "HOY") {
        startDate.setHours(0, 0, 0, 0);
      } else if (periodo === "30D") {
        startDate.setDate(startDate.getDate() - 30);
      } else {
        startDate.setDate(startDate.getDate() - 7);
      }

      const [org, globalCfg, sucursales, llamadasActivasAhora, todasPeriodo] =
        await Promise.all([
          prisma.organizacion.findUnique({
            where: { id: session.organizacionId }
          }),
          getOrCreateGlobalVoiceConfig(),
          prisma.sucursal.findMany({
            where: { organizacion_id: session.organizacionId },
            orderBy: [{ es_casa_matriz: "desc" }, { createdAt: "asc" }],
            select: { id: true, nombre: true, ciudad: true }
          }),
          countActiveCalls(env, session.organizacionId),
          prisma.llamadaVoz.findMany({
            where: {
              organizacion_id: session.organizacionId,
              ...(targetSucursalId !== "ALL"
                ? { sucursal_id: targetSucursalId }
                : {}),
              iniciada_at: { gte: startDate }
            },
            include: {
              sucursal: { select: { id: true, nombre: true } },
              cliente: {
                select: { id: true, nombre: true, telefono: true }
              },
              pedido: {
                select: { id: true, numero_diario: true, total: true, estado: true }
              },
              reserva: {
                select: {
                  id: true,
                  cantidad_personas: true,
                  fecha_hora_inicio: true,
                  estado: true
                }
              }
            },
            orderBy: { iniciada_at: "desc" },
            take: 150
          })
        ]);

      if (!org) {
        return reply.code(404).send({ status: "error", code: "NOT_FOUND" });
      }

      const capacidades = resolverCapacidadesPlan(org, globalCfg);

      // Calcular los 5 mini-KPIs sobre el período de la sucursal
      const totalLlamadas = todasPeriodo.length;
      const conDuracion = todasPeriodo.filter((l) => l.duracion_segundos > 0);
      const duracionPromedioSeg =
        conDuracion.length > 0
          ? Math.round(
              conDuracion.reduce((acc, l) => acc + l.duracion_segundos, 0) /
                conDuracion.length
            )
          : 0;
      const conversionCount = todasPeriodo.filter(
        (l) => Boolean(l.pedido_id) || Boolean(l.reserva_id)
      ).length;
      const conversionPorcentaje =
        totalLlamadas > 0
          ? Math.round((conversionCount / totalLlamadas) * 100)
          : 0;
      const llamadasDesbordadas = todasPeriodo.filter(
        (l) => l.estado === "DESBORDADA_CONCURRENCIA"
      ).length;

      // Aplicar filtros de búsqueda/estado/sentimiento/resultado para el listado
      const qLower = (query.q ?? "").trim().toLowerCase();
      const filtered = todasPeriodo.filter((l) => {
        if (query.estado && query.estado !== "ALL" && l.estado !== query.estado) {
          return false;
        }
        if (
          query.sentimiento &&
          query.sentimiento !== "ALL" &&
          l.sentimiento !== query.sentimiento
        ) {
          return false;
        }
        if (query.resultado === "CON_PEDIDO" && !l.pedido_id) return false;
        if (query.resultado === "CON_RESERVA" && !l.reserva_id) return false;
        if (
          query.resultado === "SOLO_CONSULTA" &&
          (Boolean(l.pedido_id) || Boolean(l.reserva_id))
        ) {
          return false;
        }
        if (qLower) {
          const nombre = (l.cliente?.nombre ?? "").toLowerCase();
          const tel = l.telefono_origen.toLowerCase();
          const resumen = (l.resumen_ia ?? "").toLowerCase();
          if (
            !nombre.includes(qLower) &&
            !tel.includes(qLower) &&
            !resumen.includes(qLower)
          ) {
            return false;
          }
        }
        return true;
      });

      const sucursalesVisibles =
        session.rol === "ENCARGADO"
          ? sucursales.filter((s) => s.id === session.sucursalId)
          : sucursales;

      return reply.send({
        status: "ok",
        organizacion: {
          id: org.id,
          nombre: org.nombre,
          plan: org.plan
        },
        user: {
          email: session.email,
          rol: session.rol
        },
        sucursales: sucursalesVisibles,
        selectedSucursalId: targetSucursalId,
        concurrenciaEnVivo: {
          llamadasActivasAhora,
          maxLlamadasSimultaneas: capacidades.maxLlamadasSimultaneas
        },
        kpis: {
          totalLlamadas,
          duracionPromedioSeg,
          conversionCount,
          conversionPorcentaje,
          minutosUsadosMes: capacidades.minutosUsados,
          minutosIncluidosPlan: capacidades.minutosIncluidos,
          llamadasDesbordadas
        },
        llamadas: filtered.map((l) => ({
          id: l.id,
          providerCallId: l.provider_call_id,
          sucursalId: l.sucursal_id,
          sucursalNombre: l.sucursal.nombre,
          telefonoOrigen: l.telefono_origen,
          telefonoDestino: l.telefono_destino,
          clienteNombre: l.cliente?.nombre ?? "Cliente Telefónico",
          estado: l.estado,
          vozUtilizadaTipo: l.voz_utilizada_tipo,
          iniciadaAt: l.iniciada_at.toISOString(),
          finalizadaAt: l.finalizada_at?.toISOString() ?? null,
          duracionSegundos: l.duracion_segundos,
          audioUrl: l.audio_url,
          resumenIa: l.resumen_ia,
          sentimiento: l.sentimiento ?? "NEUTRO",
          motivoFin: l.motivo_fin,
          transcripcion: Array.isArray(l.transcripcion_json)
            ? l.transcripcion_json
            : [],
          accionesPuenteWhatsapp: Array.isArray(l.acciones_puente_whatsapp_json)
            ? l.acciones_puente_whatsapp_json
            : [],
          pedido: l.pedido
            ? {
                id: l.pedido.id,
                numeroDiario: l.pedido.numero_diario,
                totalGs: l.pedido.total,
                estado: l.pedido.estado
              }
            : null,
          reserva: l.reserva
            ? {
                id: l.reserva.id,
                cantidadPersonas: l.reserva.cantidad_personas,
                fechaHoraInicio: l.reserva.fecha_hora_inicio.toISOString(),
                estado: l.reserva.estado
              }
            : null
        }))
      });
    }
  );

  app.get(
    "/llamadas/:id",
    { preHandler: [requireTenantMember] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const session = request.authSession;
      if (!session || !session.organizacionId) {
        return reply.code(403).send({ status: "error", code: "FORBIDDEN" });
      }

      const call = await prisma.llamadaVoz.findFirst({
        where: {
          id,
          organizacion_id: session.organizacionId,
          ...(session.rol === "ENCARGADO" && session.sucursalId
            ? { sucursal_id: session.sucursalId }
            : {})
        },
        include: {
          sucursal: { select: { id: true, nombre: true } },
          cliente: { select: { id: true, nombre: true, telefono: true } },
          pedido: {
            select: { id: true, numero_diario: true, total: true, estado: true }
          },
          reserva: {
            select: {
              id: true,
              cantidad_personas: true,
              fecha_hora_inicio: true,
              estado: true
            }
          }
        }
      });

      if (!call) {
        return reply.code(404).send({ status: "error", code: "NOT_FOUND" });
      }

      return reply.send({
        status: "ok",
        llamada: {
          id: call.id,
          sucursalId: call.sucursal_id,
          sucursalNombre: call.sucursal.nombre,
          telefonoOrigen: call.telefono_origen,
          clienteNombre: call.cliente?.nombre ?? "Cliente Telefónico",
          estado: call.estado,
          vozUtilizadaTipo: call.voz_utilizada_tipo,
          iniciadaAt: call.iniciada_at.toISOString(),
          finalizadaAt: call.finalizada_at?.toISOString() ?? null,
          duracionSegundos: call.duracion_segundos,
          audioUrl: call.audio_url,
          resumenIa: call.resumen_ia,
          sentimiento: call.sentimiento ?? "NEUTRO",
          motivoFin: call.motivo_fin,
          transcripcion: Array.isArray(call.transcripcion_json)
            ? call.transcripcion_json
            : [],
          accionesPuenteWhatsapp: Array.isArray(
            call.acciones_puente_whatsapp_json
          )
            ? call.acciones_puente_whatsapp_json
            : [],
          pedido: call.pedido,
          reserva: call.reserva
        }
      });
    }
  );

  // Simulador controlado de llamada o desborde para pruebas en vivo desde /dashboard/llamadas
  app.post(
    "/llamadas/simular",
    { preHandler: [requireTenantMember] },
    async (request, reply) => {
      const parsed = z
        .object({
          sucursal_id: z.string().uuid().optional(),
          escenario: z
            .enum(["PEDIDO_CON_PUENTE", "DESBORDE_CONCURRENCIA"])
            .default("PEDIDO_CON_PUENTE")
        })
        .safeParse(request.body ?? {});

      const resolved = await resolveTenantBranchForDashboard(
        request.authSession,
        parsed.success ? parsed.data.sucursal_id : null
      );
      if (!resolved) {
        return reply.code(403).send({ status: "error", code: "FORBIDDEN" });
      }

      const scenario = parsed.success
        ? parsed.data.escenario
        : "PEDIDO_CON_PUENTE";
      const simCallId = `sim_voz_${Date.now()}`;

      if (scenario === "DESBORDE_CONCURRENCIA") {
        // Ocupamos temporalmente los slots del plan para probar el rechazo determinista
        const org = await prisma.organizacion.findUnique({
          where: { id: resolved.organizacionId }
        });
        const cfg = await getOrCreateGlobalVoiceConfig();
        const cap = org
          ? resolverCapacidadesPlan(org, cfg)
          : { maxLlamadasSimultaneas: 1 };
        const tempIds: string[] = [];
        const fillCount = Math.max(1, cap.maxLlamadasSimultaneas);
        for (let i = 0; i < fillCount; i++) {
          const tId = `temp_slot_${Date.now()}_${i}`;
          tempIds.push(tId);
          await acquireActiveCallSlot(env, resolved.organizacionId, tId);
        }

        const resp = await handleVoiceWebhook(
          {
            headers: { "x-vapi-secret": env.VAPI_WEBHOOK_SECRET },
            body: {
              sucursal_id: resolved.sucursalId,
              message: {
                type: "call-started",
                call: {
                  id: simCallId,
                  customer: { number: "+595981999444" },
                  metadata: { sucursalId: resolved.sucursalId }
                }
              }
            }
          },
          {
            code: () => ({ send: (p) => p })
          }
        );

        for (const tId of tempIds) {
          await releaseActiveCallSlot(env, resolved.organizacionId, tId);
        }

        return reply.code(200).send({
          status: "ok",
          escenario: scenario,
          resultado: resp
        });
      }

      // Escenario completo: call-started -> puente WhatsApp -> end-of-call-report
      await handleVoiceWebhook(
        {
          headers: { "x-vapi-secret": env.VAPI_WEBHOOK_SECRET },
          body: {
            sucursal_id: resolved.sucursalId,
            message: {
              type: "call-started",
              call: {
                id: simCallId,
                customer: { number: "+595981777888" },
                metadata: { sucursalId: resolved.sucursalId }
              }
            }
          }
        },
        { code: () => ({ send: (p) => p }) }
      );

      await handleVoiceWebhook(
        {
          headers: { "x-vapi-secret": env.VAPI_WEBHOOK_SECRET },
          body: {
            sucursal_id: resolved.sucursalId,
            message: {
              type: "tool-calls",
              call: {
                id: simCallId,
                customer: { number: "+595981777888" },
                metadata: { sucursalId: resolved.sucursalId }
              },
              toolCallList: [
                {
                  id: "tc_pdf_1",
                  function: {
                    name: "enviarMenuPdfPorWhatsapp",
                    arguments: "{}"
                  }
                },
                {
                  id: "tc_alias_1",
                  function: {
                    name: "enviarResumenYAliasPorWhatsapp",
                    arguments: JSON.stringify({
                      resumen:
                        "Resumen telefónico: 1 Ojo de Bife Premium 400g con envío a Santa Teresa.",
                      incluir_alias: true
                    })
                  }
                }
              ]
            }
          }
        },
        { code: () => ({ send: (p) => p }) }
      );

      await handleVoiceWebhook(
        {
          headers: { "x-vapi-secret": env.VAPI_WEBHOOK_SECRET },
          body: {
            sucursal_id: resolved.sucursalId,
            message: {
              type: "end-of-call-report",
              durationSeconds: 112,
              endedReason: "cliente_colgo",
              summary:
                "Cliente solicitó la carta por WhatsApp mientras consultaba precios de parrilla y recibió el resumen con alias bancario.",
              sentiment: "POSITIVO",
              call: {
                id: simCallId,
                customer: { number: "+595981777888" },
                metadata: { sucursalId: resolved.sucursalId }
              }
            },
            transcripcion_json: [
              {
                rol: "IA",
                texto:
                  "Hola, gracias por llamar a Casa Matriz Santa Teresa. ¿En qué te puedo ayudar hoy?",
                segundo: 1
              },
              {
                rol: "CLIENTE",
                texto:
                  "Buenas noches, ¿me podrías pasar la carta a mi WhatsApp para ver los cortes?",
                segundo: 8
              },
              {
                rol: "IA",
                texto:
                  "Con mucho gusto, ya te envié nuestra carta oficial en PDF a tu WhatsApp. También te pasé el alias bancario por si preferís transferir.",
                segundo: 19
              },
              {
                rol: "CLIENTE",
                texto: "Excelente, ya lo recibí. Muchísimas gracias.",
                segundo: 35
              }
            ]
          }
        },
        { code: () => ({ send: (p) => p }) }
      );

      return reply.code(200).send({
        status: "ok",
        escenario: scenario,
        providerCallId: simCallId
      });
    }
  );

  /**
   * POST /admin/simular-llamada (Fase 5 — Simulador Local de Llamadas y Concurrencia, SOLO SUPER_ADMIN)
   * Permite probar sin gastar saldo de Vapi los 3 escenarios completos contra el pipeline de Fase 4:
   * - LLAMADA_PEDIDO
   * - LLAMADA_RESERVA
   * - PRUEBA_CONCURRENCIA_DESBORDE
   */
  const { requireSuperAdmin } = createAuthMiddleware(env);
  app.post(
    "/admin/simular-llamada",
    { preHandler: [requireSuperAdmin] },
    async (request, reply) => {
      const parsed = z
        .object({
          sucursalId: z.string().uuid(),
          escenario: z.enum([
            "LLAMADA_PEDIDO",
            "LLAMADA_RESERVA",
            "PRUEBA_CONCURRENCIA_DESBORDE"
          ]),
          telefonoCliente: z.string().min(6).max(32).default("+595981777888")
        })
        .safeParse(request.body ?? {});

      if (!parsed.success) {
        return reply.code(400).send({
          status: "error",
          code: "INVALID_CALL_SIMULATOR_PAYLOAD",
          message:
            parsed.error.issues[0]?.message ??
            "Datos inválidos para simular la llamada."
        });
      }

      const { sucursalId, escenario, telefonoCliente } = parsed.data;
      const [sucursal, globalCfg] = await Promise.all([
        prisma.sucursal.findUnique({
          where: { id: sucursalId },
          include: {
            organizacion: { include: { voz_catalogo: true } },
            productos: {
              where: { disponible: true },
              orderBy: { createdAt: "asc" },
              take: 2
            }
          }
        }),
        getOrCreateGlobalVoiceConfig()
      ]);

      if (!sucursal) {
        return reply.code(404).send({
          status: "error",
          code: "BRANCH_NOT_FOUND",
          message: "Sucursal no encontrada."
        });
      }

      const org = sucursal.organizacion;
      const capacidades = resolverCapacidadesPlan(org, globalCfg);
      const vozResuelta = resolverVozActiva(
        org,
        sucursal,
        globalCfg,
        env.VOXLY_DEFAULT_VOICE_ID
      );
      const simCallId = `hq_sim_${escenario.toLowerCase()}_${Date.now()}`;

      if (escenario === "PRUEBA_CONCURRENCIA_DESBORDE") {
        const capToFill = Math.max(1, capacidades.maxLlamadasSimultaneas);
        const dummySlotIds: string[] = [];

        try {
          for (let i = 0; i < capToFill; i += 1) {
            const dummyId = `hq_slot_fill_${Date.now()}_${i}`;
            dummySlotIds.push(dummyId);
            await acquireActiveCallSlot(env, org.id, dummyId);
          }

          const activeBeforeOverflow = await countActiveCalls(env, org.id);
          const decision = evaluarAdmisionLlamada({
            capacidades,
            llamadasActivasActuales: activeBeforeOverflow,
            orgActiva: org.activo,
            sucursalActiva: sucursal.activo,
            botVozActivo: sucursal.bot_voz_activo,
            politicaExceso: org.politica_exceso_minutos as PoliticaExcesoMinutos,
            politicaDesborde:
              org.politica_desborde_concurrencia as PoliticaDesbordeConcurrencia
          });

          const savedOverflow = await prisma.llamadaVoz.create({
            data: {
              organizacion_id: org.id,
              sucursal_id: sucursal.id,
              provider_call_id: simCallId,
              telefono_origen: telefonoCliente,
              telefono_destino: sucursal.telefono_voz_ia,
              estado: "DESBORDADA_CONCURRENCIA",
              voz_utilizada_tipo: vozResuelta.tipo,
              iniciada_at: new Date(),
              finalizada_at: new Date(),
              duracion_segundos: 8,
              sentimiento: "NEUTRO",
              resumen_ia: `Prueba de estrés HQ: ${activeBeforeOverflow}/${capacidades.maxLlamadasSimultaneas} líneas ocupadas. Acción: ${decision.accion} (${sucursal.telefono_emergencia ?? "sin teléfono emergencia"}).`,
              motivo_fin: "desborde_concurrencia_simulado_hq",
              transcripcion_json: [
                {
                  rol: "IA",
                  texto:
                    "Todas nuestras líneas automáticas están ocupadas en este momento. Te transferimos con el local.",
                  segundo: 2
                }
              ]
            }
          });

          emitBranchRealtimeEvent({
            event: "llamada:actualizada",
            organizacionId: org.id,
            sucursalId: sucursal.id,
            data: {
              llamadaId: savedOverflow.id,
              estado: savedOverflow.estado
            }
          });

          return reply.send({
            status: "ok",
            escenario,
            llamadaId: savedOverflow.id,
            providerCallId: simCallId,
            estadoFinal: savedOverflow.estado,
            accionAdmision: decision.accion,
            telefonoDesvio: sucursal.telefono_emergencia,
            vozUtilizada:
              vozResuelta.tipo === "PERSONALIZADA_CLIENTE"
                ? "Voz Personalizada"
                : "Voz Oficial Voxly",
            detalle: `Se llenaron ${activeBeforeOverflow} slots concurrentes (límite efectivo: ${capacidades.maxLlamadasSimultaneas}) y la llamada adicional fue interceptada como DESBORDADA_CONCURRENCIA. Contadores de prueba liberados.`
          });
        } finally {
          for (const slotId of dummySlotIds) {
            await releaseActiveCallSlot(env, org.id, slotId);
          }
        }
      }

      // Escenarios LLAMADA_PEDIDO y LLAMADA_RESERVA contra el webhook real de Fase 4
      await handleVoiceWebhook(
        {
          headers: { "x-vapi-secret": env.VAPI_WEBHOOK_SECRET },
          body: {
            sucursal_id: sucursal.id,
            message: {
              type: "call-started",
              call: {
                id: simCallId,
                customer: { number: telefonoCliente },
                metadata: { sucursalId: sucursal.id }
              }
            }
          }
        },
        { code: () => ({ send: (p) => p }) }
      );

      if (escenario === "LLAMADA_PEDIDO") {
        const primerPlato = sucursal.productos[0];
        await handleVoiceWebhook(
          {
            headers: { "x-vapi-secret": env.VAPI_WEBHOOK_SECRET },
            body: {
              sucursal_id: sucursal.id,
              message: {
                type: "tool-calls",
                call: {
                  id: simCallId,
                  customer: { number: telefonoCliente },
                  metadata: { sucursalId: sucursal.id }
                },
                toolCallList: [
                  {
                    id: "tc_hq_order_1",
                    function: {
                      name: "crearPedido",
                      arguments: JSON.stringify({
                        nombre_cliente: "Cliente Prueba Voz HQ",
                        tipo_entrega: "DELIVERY",
                        direccion_entrega: "Av. Santa Teresa 2100",
                        metodo_pago: "TRANSFERENCIA",
                        items: [
                          {
                            producto_id: primerPlato?.id ?? "",
                            nombre: primerPlato?.nombre ?? "Hamburguesa Doble",
                            cantidad: 1
                          }
                        ]
                      })
                    }
                  },
                  {
                    id: "tc_hq_bridge_1",
                    function: {
                      name: "enviarResumenYAliasPorWhatsapp",
                      arguments: JSON.stringify({
                        resumen: `Pedido por Voz IA: 1x ${primerPlato?.nombre ?? "Plato del Menú"} con delivery.`,
                        incluir_alias: true
                      })
                    }
                  }
                ]
              }
            }
          },
          { code: () => ({ send: (p) => p }) }
        );

        await handleVoiceWebhook(
          {
            headers: { "x-vapi-secret": env.VAPI_WEBHOOK_SECRET },
            body: {
              sucursal_id: sucursal.id,
              message: {
                type: "end-of-call-report",
                durationSeconds: 118,
                endedReason: "cliente_colgo",
                summary: `Simulación HQ: pedido telefónico confirmado (${primerPlato?.nombre ?? "Plato del Menú"}) con puente WhatsApp de resumen y alias bancario.`,
                sentiment: "POSITIVO",
                call: {
                  id: simCallId,
                  customer: { number: telefonoCliente },
                  metadata: { sucursalId: sucursal.id }
                }
              },
              transcripcion_json: [
                {
                  rol: "IA",
                  texto: `Buenas noches, gracias por llamar a ${sucursal.nombre}. ¿Qué te gustaría pedir hoy?`,
                  segundo: 1
                },
                {
                  rol: "CLIENTE",
                  texto: `Quiero pedir 1 ${primerPlato?.nombre ?? "plato principal"} con delivery a Santa Teresa, pago por transferencia.`,
                  segundo: 10
                },
                {
                  rol: "IA",
                  texto:
                    "Perfecto, tu pedido ya ingresó a cocina y te envié el resumen junto con el alias bancario a tu WhatsApp.",
                  segundo: 22
                }
              ]
            }
          },
          { code: () => ({ send: (p) => p }) }
        );
      } else {
        // LLAMADA_RESERVA
        const reservaFecha = new Date(Date.now() + 3 * 60 * 60 * 1000);
        reservaFecha.setMinutes(0, 0, 0);
        await handleVoiceWebhook(
          {
            headers: { "x-vapi-secret": env.VAPI_WEBHOOK_SECRET },
            body: {
              sucursal_id: sucursal.id,
              message: {
                type: "tool-calls",
                call: {
                  id: simCallId,
                  customer: { number: telefonoCliente },
                  metadata: { sucursalId: sucursal.id }
                },
                toolCallList: [
                  {
                    id: "tc_hq_res_1",
                    function: {
                      name: "crearReserva",
                      arguments: JSON.stringify({
                        nombre_cliente: "Reserva Prueba Voz HQ",
                        cantidad_personas: 4,
                        fecha_hora_iso: reservaFecha.toISOString(),
                        zona_o_mesa: "Salón Principal"
                      })
                    }
                  }
                ]
              }
            }
          },
          { code: () => ({ send: (p) => p }) }
        );

        await handleVoiceWebhook(
          {
            headers: { "x-vapi-secret": env.VAPI_WEBHOOK_SECRET },
            body: {
              sucursal_id: sucursal.id,
              message: {
                type: "end-of-call-report",
                durationSeconds: 76,
                endedReason: "cliente_colgo",
                summary:
                  "Simulación HQ: mesa reservada para 4 personas en Salón Principal validada con lock distribuido.",
                sentiment: "POSITIVO",
                call: {
                  id: simCallId,
                  customer: { number: telefonoCliente },
                  metadata: { sucursalId: sucursal.id }
                }
              },
              transcripcion_json: [
                {
                  rol: "IA",
                  texto: `Hola, bienvenido a ${sucursal.nombre}. ¿En qué te ayudo?`,
                  segundo: 1
                },
                {
                  rol: "CLIENTE",
                  texto: "Quisiera reservar una mesa para 4 personas.",
                  segundo: 8
                },
                {
                  rol: "IA",
                  texto:
                    "Listo, quedó confirmada tu mesa para 4 personas en Salón Principal.",
                  segundo: 18
                }
              ]
            }
          },
          { code: () => ({ send: (p) => p }) }
        );
      }

      const persistedCall = await prisma.llamadaVoz.findUnique({
        where: { provider_call_id: simCallId }
      });

      return reply.send({
        status: "ok",
        escenario,
        llamadaId: persistedCall?.id ?? null,
        providerCallId: simCallId,
        estadoFinal: persistedCall?.estado ?? "COMPLETADA",
        accionAdmision: "PERMITIR",
        telefonoDesvio: null,
        vozUtilizada:
          vozResuelta.tipo === "PERSONALIZADA_CLIENTE"
            ? "Voz Personalizada"
            : "Voz Oficial Voxly",
        detalle:
          escenario === "LLAMADA_PEDIDO"
            ? "Llamada ejecutada: pedido real enviado a /caja (canal Voz IA), puente WhatsApp disparado y minutos registrados."
            : "Llamada ejecutada: reserva real registrada en /dashboard/reservas y conversación guardada."
      });
    }
  );

  // Asegurar que la matriz global esté disponible (export helper implícito)
  void normalizarMatrizPlanesVoz;
}
