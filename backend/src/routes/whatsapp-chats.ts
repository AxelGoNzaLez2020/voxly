import crypto from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  calcularDelayHumano,
  calcularResumenPedido,
  construirSystemPromptWhatsApp,
  DEFAULT_HORARIOS_RESERVA,
  evaluarCancelacionPedido,
  formatGuaranies,
  puedeUsarAudioWhatsApp,
  resolverCapacidadesPlan,
  resolverVozActiva,
  sanitizarRespuestaHumana,
  verificarDisponibilidadReserva,
  type BloqueOcupadoExternoInput,
  type HorariosReservaConfig,
  type ModoAudioWhatsApp,
  type NivelEmojisBot,
  type NivelFormalidadBot,
  type TipoEntregaPedido,
  costoTurnoChatMicros
} from "@voxly/logica";
import { textoHorariosParaBot } from "@voxly/logica";
import { decryptSecretAes256Gcm } from "@voxly/logica/crypto";
import type {
  ElevenLabsClient,
  EvolutionWhatsAppProvider,
  GoogleCalendarClient,
  GoogleCalendarStoredTokens,
  OpenAIWhatsAppAgentClient,
  WhatsAppAgentMessage,
  WhatsAppAgentToolDefinition
} from "@voxly/apis";
import type { AppEnv } from "../config/env.js";
import {
  getOrCreateGlobalVoiceConfig,
  getReservationLockRedisKey,
  withDistributedResourceLock
} from "../lib/concurrency-locks.js";
import { getCachedBranchMenu } from "../lib/menu-cache.js";
import {
  cantidadSegura,
  MAX_PERSONAS_RESERVA,
  MAX_UNIDADES_POR_ITEM
} from "../lib/cantidad-segura.js";
import { esLinkDeMapasSeguro } from "../lib/link-mapas.js";
import { getPrismaClient } from "../lib/prisma.js";
import { emitBranchRealtimeEvent } from "../lib/realtime.js";
import { getRedisClient } from "../lib/redis.js";
import {
  createAuthMiddleware,
  type AuthenticatedSession
} from "../middleware/auth.js";
import { applyConnectionUpdateEvent } from "../lib/whatsapp-status.js";
import {
  fotosCartaDesdeJson,
  sucursalTieneCartaParaBot
} from "../lib/archivos-restaurante.js";
import { enviarCartaGuardadaPorWhatsapp } from "../lib/carta-bot-envio.js";

const DEBOUNCE_WINDOW_MS = 4200;
const PAUSE_TTL_SECONDS = 2 * 60 * 60; // 2 horas de auto-reactivación

interface PendingBurstItem {
  readonly tipo: "TEXTO" | "AUDIO" | "UBICACION";
  readonly texto: string;
}

interface PendingDebounceBucket {
  timer: NodeJS.Timeout;
  items: PendingBurstItem[];
  hadIncomingAudio: boolean;
}

const localDebounceTimers = new Map<string, PendingDebounceBucket>();
const localPauseMemory = new Map<string, number>(); // key -> expiresAtEpochMs

function getPauseRedisKey(sucursalId: string, telefono: string): string {
  return `bot:pause:${sucursalId}:${telefono}`;
}

function getDebounceRedisKey(sucursalId: string, telefono: string): string {
  return `debounce:${sucursalId}:${telefono}`;
}

function normalizePhoneFromJid(jidOrPhone: string): string {
  const withoutDomain = jidOrPhone.split("@")[0] ?? jidOrPhone;
  const digits = withoutDomain.replace(/[^0-9]/g, "");
  if (!digits) return "";
  return digits.startsWith("595") ? `+${digits}` : `+${digits}`;
}

async function isBotPausedForCustomer(
  env: AppEnv,
  sucursalId: string,
  telefono: string,
  dbPaused: boolean,
  dbPausedUntil: Date | null
): Promise<{ readonly paused: boolean; readonly pausedUntilIso: string | null }> {
  const nowMs = Date.now();
  const key = getPauseRedisKey(sucursalId, telefono);

  try {
    const redis = getRedisClient(env);
    if (redis.status === "ready") {
      const ttl = await redis.ttl(key);
      if (ttl > 0) {
        return {
          paused: true,
          pausedUntilIso: new Date(nowMs + ttl * 1000).toISOString()
        };
      }
    }
  } catch {
    // Fallback a memoria y BD
  }

  const memExp = localPauseMemory.get(key);
  if (memExp && memExp > nowMs) {
    return {
      paused: true,
      pausedUntilIso: new Date(memExp).toISOString()
    };
  }

  if (dbPaused) {
    if (!dbPausedUntil || dbPausedUntil.getTime() > nowMs) {
      return {
        paused: true,
        pausedUntilIso: dbPausedUntil ? dbPausedUntil.toISOString() : null
      };
    }
  }

  return { paused: false, pausedUntilIso: null };
}

async function setBotPauseState(
  env: AppEnv,
  conversacionId: string,
  sucursalId: string,
  telefono: string,
  paused: boolean
): Promise<{ readonly paused: boolean; readonly pausedUntil: Date | null }> {
  const prisma = getPrismaClient();
  const key = getPauseRedisKey(sucursalId, telefono);
  const pausedUntil = paused
    ? new Date(Date.now() + PAUSE_TTL_SECONDS * 1000)
    : null;

  await prisma.conversacion.update({
    where: { id: conversacionId },
    data: {
      bot_pausado: paused,
      bot_pausado_hasta: pausedUntil,
      ...(paused ? {} : { requiere_atencion_humana: false })
    }
  });

  if (paused && pausedUntil) {
    localPauseMemory.set(key, pausedUntil.getTime());
    try {
      const redis = getRedisClient(env);
      if (redis.status === "ready") {
        await redis.set(
          key,
          pausedUntil.toISOString(),
          "EX",
          PAUSE_TTL_SECONDS
        );
      }
    } catch {
      // Silencioso
    }
  } else {
    localPauseMemory.delete(key);
    try {
      const redis = getRedisClient(env);
      if (redis.status === "ready") {
        await redis.del(key);
      }
    } catch {
      // Silencioso
    }
  }

  return { paused, pausedUntil };
}

function getAgentToolsDefinition(): WhatsAppAgentToolDefinition[] {
  return [
    {
      name: "buscarCliente",
      description:
        "Trae historial, nombre, última dirección/GPS y RUC/Razón Social guardados del cliente en la organización.",
      parameters: {
        type: "object",
        properties: {},
        additionalProperties: false
      }
    },
    {
      name: "actualizarDatosCliente",
      description:
        "Guarda o actualiza el nombre, dirección escrita, RUC y Razón Social cuando el cliente los proporciona.",
      parameters: {
        type: "object",
        properties: {
          nombre: { type: "string" },
          ultima_direccion: { type: "string" },
          ruc: { type: "string" },
          razon_social: { type: "string" }
        },
        additionalProperties: false
      }
    },
    {
      name: "consultarMenu",
      description:
        "Lee en <5ms el menú vivo, precios en Gs., modificadores obligatorios/opcionales y stock real desde Redis.",
      parameters: {
        type: "object",
        properties: {
          categoria: { type: "string" }
        },
        additionalProperties: false
      }
    },
    {
      name: "enviarMenuPDF",
      description:
        "Envía al chat de WhatsApp del cliente la carta guardada de la sucursal (PDF o fotos). Usala cuando pida ver el menú o la carta.",
      parameters: {
        type: "object",
        properties: {},
        additionalProperties: false
      }
    },
    {
      name: "calcularPedido",
      description:
        "Calcula de forma determinista el subtotal, costo de delivery y total en Guaraníes usando /logica (jamás sumes dinero mentalmente).",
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
                modificador_ids: {
                  type: "array",
                  items: { type: "string" }
                },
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
        "Confirma e inserta el pedido validando stock real en BD y dispara la alarma en tiempo real en la Terminal de Caja (/caja).",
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
                modificador_ids: {
                  type: "array",
                  items: { type: "string" }
                },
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
        "Evalúa y procesa la cancelación del último pedido activo del cliente según las reglas deterministas de la sucursal.",
      parameters: {
        type: "object",
        properties: {
          motivo: { type: "string" }
        },
        required: ["motivo"]
      }
    },
    {
      name: "consultarDisponibilidadReserva",
      description:
        "Verifica disponibilidad de cupos de reserva en la sucursal cruzando horario, capacidad y bloqueos de Google Calendar.",
      parameters: {
        type: "object",
        properties: {
          fecha_hora_inicio: {
            type: "string",
            description: "Fecha y hora ISO 8601 (ej. 2026-11-30T20:30:00-03:00)"
          },
          cantidad_personas: { type: "number" }
        },
        required: ["cantidad_personas"]
      }
    },
    {
      name: "crearReserva",
      description:
        "Registra una reserva confirmada de mesa con canal WHATSAPP y sincroniza el evento en Google Calendar.",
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
      name: "derivarACajaHumano",
      description:
        "OBLIGATORIO cuando el cliente pregunta algo que NO está en el menú, zonas, horarios ni notas del local, o pide algo fuera de tu alcance (alergias específicas, descuentos especiales, reclamos, eventos privados, formas de pago no listadas, ubicación del delivery). Activa una alerta inmediata en la Terminal de Caja y pausa el bot para que una persona real tome el control. Después de llamarla, responde ÚNICAMENTE 'Un segundo, ya te confirmo.' o 'Un segundo, ya se lo confirmo.'.",
      parameters: {
        type: "object",
        properties: {
          motivo: {
            type: "string",
            description: "Motivo corto (ej. 'Consulta sobre pago con cheque / evento privado')"
          },
          resumen_consulta: {
            type: "string",
            description: "Resumen breve de lo que preguntó el cliente para el cajero"
          }
        },
        required: ["motivo", "resumen_consulta"]
      }
    },
    {
      name: "enviarUbicacionLocal",
      description:
        "Devuelve la dirección oficial y el enlace directo de Google Maps del restaurante para enviárselo al cliente cuando pregunta dónde queda el local.",
      parameters: {
        type: "object",
        properties: {}
      }
    }
  ];
}

function resolveTenantBranchAccess(
  session: AuthenticatedSession | undefined,
  requestedSucursalId?: string | null
): {
  readonly ok: boolean;
  readonly organizacionId: string;
  readonly sucursalId: string | null;
} {
  if (!session) {
    return { ok: false, organizacionId: "", sucursalId: null };
  }
  const orgId = session.tenantContext?.organizacionId ?? "";
  if (!orgId) {
    return { ok: false, organizacionId: "", sucursalId: null };
  }
  if (
    session.rol === "PIN_CAJA" ||
    session.rol === "PIN_COCINA" ||
    session.rol === "ENCARGADO"
  ) {
    const fixedSucursal =
      session.tenantContext?.sucursalId ?? session.sucursalId ?? null;
    if (!fixedSucursal) {
      return { ok: false, organizacionId: orgId, sucursalId: null };
    }
    return { ok: true, organizacionId: orgId, sucursalId: fixedSucursal };
  }
  return {
    ok: true,
    organizacionId: orgId,
    sucursalId:
      requestedSucursalId ??
      session.tenantContext?.sucursalId ??
      session.sucursalId ??
      null
  };
}

/**
 * Caja, Cocina y Encargado están atados a su sucursal: al buscar una conversación
 * por id se filtra también por esa sucursal (el dueño ve todas las de su organización).
 */
function filtroSucursalFija(
  session: AuthenticatedSession | undefined,
  access: { readonly sucursalId: string | null }
): { readonly sucursal_id?: string } {
  const rol = session?.rol;
  if ((rol === "PIN_CAJA" || rol === "PIN_COCINA" || rol === "ENCARGADO") && access.sucursalId) {
    return { sucursal_id: access.sucursalId };
  }
  return {};
}

export async function registerWhatsAppChatsRoutes(
  app: FastifyInstance,
  env: AppEnv,
  deps: {
    readonly whatsappProvider: EvolutionWhatsAppProvider;
    readonly whatsappAgentClient: OpenAIWhatsAppAgentClient;
    readonly elevenLabsClient: ElevenLabsClient;
    readonly googleCalendarClient: GoogleCalendarClient;
  }
): Promise<void> {
  const prisma = getPrismaClient();
  const { requireCajaAccess } = createAuthMiddleware(env);
  const requireAuthenticated = requireCajaAccess;

  /**
   * Ejecuta un turno consolidado de IA tras el debounce anti-ráfaga en Redis.
   */
  async function executeConsolidatedAiTurn(params: {
    readonly organizacionId: string;
    readonly sucursalId: string;
    readonly conversacionId: string;
    readonly clienteId: string;
    readonly telefonoCliente: string;
    readonly burstItems: readonly PendingBurstItem[];
    readonly hadIncomingAudio: boolean;
    readonly skipDelay?: boolean;
    /** Simulación desde el panel: responde y registra, pero nunca envía por WhatsApp. */
    readonly sinEnvioReal?: boolean;
  }): Promise<{
    readonly replied: boolean;
    readonly replyText: string;
    readonly replyType: "TEXTO" | "AUDIO";
    readonly invokedTools: readonly string[];
  }> {
    const sucursalDb = await prisma.sucursal.findFirst({
      where: {
        id: params.sucursalId,
        organizacion_id: params.organizacionId
      },
      include: {
        organizacion: {
          include: {
            voz_catalogo: true,
            sucursales: {
              where: { activo: true },
              select: { id: true, nombre: true, ciudad: true }
            }
          }
        },
        zonas_delivery: {
          orderBy: { costo_envio: "asc" }
        }
      }
    });
    // En simulación la sucursal se trata como desconectada: ningún envío sale a WhatsApp.
    const sucursal =
      sucursalDb && params.sinEnvioReal
        ? { ...sucursalDb, whatsapp_conectado: false }
        : sucursalDb;

    if (!sucursal || !sucursal.activo || !sucursal.organizacion.activo) {
      return {
        replied: false,
        replyText: "",
        replyType: "TEXTO",
        invokedTools: []
      };
    }

    const org = sucursal.organizacion;
    const cliente = await prisma.cliente.findUnique({
      where: { id: params.clienteId }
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

    const horariosTexto = textoHorariosParaBot(sucursal.horarios_atencion_json, {
      ahora: new Date(),
      zonaHoraria: org.zona_horaria
    });

    const systemPrompt = construirSystemPromptWhatsApp({
      organizacionNombre: org.nombre,
      sucursalNombre: sucursal.nombre,
      modoCanales: org.modo_canales,
      sucursalesDisponibles: org.sucursales,
      nivelFormalidad: (org.nivel_formalidad ??
        "PROFESIONAL_CERCANO") as NivelFormalidadBot,
      nivelEmojis: (org.nivel_emojis ?? "NINGUNO") as NivelEmojisBot,
      nombreAsistente: org.nombre_asistente,
      saludoWhatsappPersonalizado: sucursal.saludo_whatsapp_personalizado,
      direccionLocal: sucursal.direccion,
      ciudadLocal: sucursal.ciudad,
      ubicacionMapsUrl: sucursal.ubicacion_maps_url,
      tieneMenuPdf: sucursalTieneCartaParaBot(sucursal),
      aceptaDelivery: sucursal.acepta_delivery,
      aceptaRetiro: sucursal.acepta_retiro,
      emiteFacturaRuc: sucursal.emite_factura_ruc,
      datosTransferencia: sucursal.datos_transferencia,
      horariosAtencionTexto: horariosTexto,
      instruccionesExtraLocal: sucursal.instrucciones_extra_local,
      permiteCancelacionCliente: sucursal.permite_cancelacion_cliente,
      minutosLimiteCancelacion: sucursal.minutos_limite_cancelacion,
      aceptaReservas: sucursal.acepta_reservas,
      capacidadMaximaReservas: sucursal.capacidad_maxima_reservas,
      duracionReservaMin: sucursal.duracion_reserva_min,
      platosDisponibles,
      zonasDelivery: sucursal.zonas_delivery.map((z) => ({
        id: z.id,
        nombreZona: z.nombre_zona,
        costoEnvio: z.costo_envio
      })),
      cliente: cliente
        ? {
            telefono: cliente.telefono,
            nombre: cliente.nombre,
            ultimaDireccion: cliente.ultima_direccion,
            ultimaLat: cliente.ultima_lat,
            ultimaLng: cliente.ultima_lng,
            ruc: cliente.ruc,
            razonSocial: cliente.razon_social
          }
        : null
    });

    // Cargar últimos 12 mensajes de la conversación para contexto conversacional
    const recentDbMessages = await prisma.mensajeConversacion.findMany({
      where: {
        organizacion_id: org.id,
        sucursal_id: sucursal.id,
        conversacion_id: params.conversacionId
      },
      orderBy: { createdAt: "desc" },
      take: 12
    });

    const history: WhatsAppAgentMessage[] = recentDbMessages
      .reverse()
      .map((m) => ({
        role: m.direccion === "ENTRANTE" ? "user" : "assistant",
        content:
          m.transcripcion?.trim() ||
          m.contenido_texto?.trim() ||
          (m.tipo === "UBICACION"
            ? `[Cliente compartió ubicación GPS: ${m.lat ?? ""}, ${m.lng ?? ""}]`
            : "[Archivo adjunto]")
      }));

    if (history.length === 0 && params.burstItems.length > 0) {
      history.push({
        role: "user",
        content: params.burstItems.map((b) => b.texto).join("\n")
      });
    }

    // Ejecutor determinista de las 8 herramientas del bot
    const executeTool = async (
      toolName: string,
      args: Record<string, unknown>
    ): Promise<Record<string, unknown>> => {
      switch (toolName) {
        case "buscarCliente": {
          const c = await prisma.cliente.findUnique({
            where: { id: params.clienteId },
            include: {
              pedidos: {
                where: { sucursal_id: sucursal.id },
                orderBy: { createdAt: "desc" },
                take: 3
              }
            }
          });
          return {
            ok: true,
            cliente: c
              ? {
                  nombre: c.nombre,
                  telefono: c.telefono,
                  ultima_direccion: c.ultima_direccion,
                  ultima_lat: c.ultima_lat,
                  ultima_lng: c.ultima_lng,
                  ruc: c.ruc,
                  razon_social: c.razon_social,
                  ultimos_pedidos: c.pedidos.map((p) => ({
                    numero_diario: p.numero_diario,
                    total: formatGuaranies(p.total),
                    estado: p.estado
                  }))
                }
              : null
          };
        }

        case "actualizarDatosCliente": {
          const updated = await prisma.cliente.update({
            where: { id: params.clienteId },
            data: {
              ...(typeof args["nombre"] === "string" && args["nombre"].trim()
                ? { nombre: args["nombre"].trim() }
                : {}),
              ...(typeof args["ultima_direccion"] === "string" &&
              args["ultima_direccion"].trim()
                ? { ultima_direccion: args["ultima_direccion"].trim() }
                : {}),
              ...(typeof args["ruc"] === "string" && args["ruc"].trim()
                ? { ruc: args["ruc"].trim() }
                : {}),
              ...(typeof args["razon_social"] === "string" &&
              args["razon_social"].trim()
                ? { razon_social: args["razon_social"].trim() }
                : {})
            }
          });

          emitBranchRealtimeEvent({
            event: "chat:estado_actualizado",
            organizacionId: org.id,
            sucursalId: sucursal.id,
            data: {
              conversacionId: params.conversacionId,
              clienteId: updated.id
            }
          });

          return {
            ok: true,
            nombre: updated.nombre,
            ultima_direccion: updated.ultima_direccion,
            ruc: updated.ruc,
            razon_social: updated.razon_social
          };
        }

        case "consultarMenu": {
          const menu = await getCachedBranchMenu(env, sucursal.id);
          const platos =
            menu?.categorias.flatMap((c) =>
              c.productos.map((p) => ({
                id: p.id,
                categoria: c.nombre,
                nombre: p.nombre,
                descripcion: p.descripcion,
                precio_gs: p.precioVenta,
                precio_formateado: formatGuaranies(p.precioVenta),
                modificadores: p.modificadores.map((m) => ({
                  id: m.id,
                  nombre: m.nombre,
                  precio_extra_gs: m.precioExtra,
                  obligatorio: m.obligatorio
                }))
              }))
            ) ?? [];

          return {
            ok: true,
            sucursal: sucursal.nombre,
            modo_canales: org.modo_canales,
            sucursales_activas: org.sucursales,
            tiene_menu_pdf: sucursalTieneCartaParaBot(sucursal),
            platos
          };
        }

        case "enviarMenuPDF": {
          const envio = await enviarCartaGuardadaPorWhatsapp(deps.whatsappProvider, {
            organizacionId: org.id,
            organizacionNombre: org.nombre,
            sucursal,
            telefono: params.telefonoCliente
          });

          if (!envio.disponible) {
            return {
              ok: false,
              enviado: false,
              mensaje:
                "Esta sucursal no tiene una carta guardada para enviar. Contale al cliente las categorías principales o usá consultarMenu."
            };
          }

          const pdfMsg = await prisma.mensajeConversacion.create({
            data: {
              organizacion_id: org.id,
              sucursal_id: sucursal.id,
              conversacion_id: params.conversacionId,
              direccion: "SALIENTE_IA",
              tipo: "DOCUMENTO",
              contenido_texto: envio.etiqueta,
              media_url: envio.mediaUrl
            }
          });

          emitBranchRealtimeEvent({
            event: "chat:mensaje_nuevo",
            organizacionId: org.id,
            sucursalId: sucursal.id,
            data: {
              conversacionId: params.conversacionId,
              mensaje: {
                id: pdfMsg.id,
                direccion: pdfMsg.direccion,
                tipo: pdfMsg.tipo,
                contenidoTexto: pdfMsg.contenido_texto,
                transcripcion: null,
                mediaUrl: pdfMsg.media_url,
                lat: null,
                lng: null,
                createdAt: pdfMsg.createdAt.toISOString()
              }
            }
          });

          return {
            ok: true,
            enviado: true,
            formato: envio.tipo === "FOTOS" ? `${envio.cantidad} fotos de la carta` : "PDF",
            archivo: envio.etiqueta
          };
        }

        case "calcularPedido":
        case "crearPedido": {
          const rawItems = Array.isArray(args["items"])
            ? (args["items"] as Array<Record<string, unknown>>)
            : [];
          if (rawItems.length === 0) {
            return {
              ok: false,
              error: "Debés especificar al menos un producto para calcular."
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
            include: {
              modificadores: {
                where: { disponible: true }
              }
            }
          });

          const prodMap = new Map(dbProducts.map((p) => [p.id, p]));
          const itemsForCalc = [];

          for (const rawItem of rawItems) {
            const pId = String(rawItem["producto_id"] ?? "");
            const prod = prodMap.get(pId);
            if (!prod) {
              return {
                ok: false,
                error: `El producto ${pId} no está disponible en stock en este momento.`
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
            const requestedZonaId =
              typeof args["zona_delivery_id"] === "string"
                ? args["zona_delivery_id"]
                : null;
            const matchedZona = requestedZonaId
              ? sucursal.zonas_delivery.find((z) => z.id === requestedZonaId)
              : sucursal.zonas_delivery[0];
            if (matchedZona) {
              tarifaDeliveryGs = matchedZona.costo_envio;
              zonaDeliveryId = matchedZona.id;
            }
          }

          const resumen = calcularResumenPedido({
            items: itemsForCalc,
            tipo_entrega: tipoEntrega,
            costo_envio_zona: tarifaDeliveryGs
          });

          if (toolName === "calcularPedido") {
            return {
              ok: true,
              subtotal_gs: resumen.subtotal,
              subtotal_formateado: formatGuaranies(resumen.subtotal),
              costo_delivery_gs: resumen.costo_delivery,
              costo_delivery_formateado: formatGuaranies(
                resumen.costo_delivery
              ),
              total_gs: resumen.total,
              total_formateado: formatGuaranies(resumen.total)
            };
          }

          // crearPedido en PostgreSQL + emisión WebSocket a /caja
          const lastOrder = await prisma.pedido.findFirst({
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

          const createdOrder = await prisma.pedido.create({
            data: {
              organizacion_id: org.id,
              sucursal_id: sucursal.id,
              cliente_id: params.clienteId,
              zona_delivery_id: zonaDeliveryId,
              numero_diario: nextNum,
              canal: "WHATSAPP",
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

          await prisma.conversacion.update({
            where: { id: params.conversacionId },
            data: { termino_en_pedido: true }
          });

          emitBranchRealtimeEvent({
            event: "pedido:nuevo",
            organizacionId: org.id,
            sucursalId: sucursal.id,
            data: {
              pedidoId: createdOrder.id,
              numeroDiario: createdOrder.numero_diario,
              canal: "WHATSAPP",
              total: createdOrder.total
            }
          });

          return {
            ok: true,
            pedido_id: createdOrder.id,
            numero_diario: createdOrder.numero_diario,
            total_formateado: formatGuaranies(createdOrder.total),
            mensaje: `Pedido #${createdOrder.numero_diario} creado y enviado a Caja.`
          };
        }

        case "cancelarPedido": {
          const activeOrder = await prisma.pedido.findFirst({
            where: {
              organizacion_id: org.id,
              sucursal_id: sucursal.id,
              cliente_id: params.clienteId,
              estado: { in: ["NUEVO", "EN_COCINA", "LISTO"] }
            },
            orderBy: { createdAt: "desc" }
          });

          if (!activeOrder) {
            return {
              ok: false,
              mensaje:
                "No encontramos ningún pedido activo pendiente a tu nombre en este momento."
            };
          }

          const evalCancel = evaluarCancelacionPedido(
            {
              estado: activeOrder.estado,
              aceptado_at: activeOrder.aceptado_at,
              pagado: activeOrder.pagado,
              metodo_pago: activeOrder.metodo_pago
            },
            {
              permite_cancelacion_cliente: sucursal.permite_cancelacion_cliente,
              minutos_limite_cancelacion: sucursal.minutos_limite_cancelacion
            },
            new Date()
          );

          if (evalCancel.permitido) {
            const motivo =
              typeof args["motivo"] === "string"
                ? args["motivo"]
                : "Cancelado por el cliente vía WhatsApp";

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

            return {
              ok: true,
              cancelado: true,
              numero_diario: activeOrder.numero_diario,
              mensaje: `Listo, tu pedido #${activeOrder.numero_diario} fue cancelado sin inconvenientes.`
            };
          }

          // Si superó el límite de minutos: derivar a atención humana y alertar a /caja y /dashboard/chats
          await prisma.conversacion.update({
            where: { id: params.conversacionId },
            data: { requiere_atencion_humana: true }
          });

          emitBranchRealtimeEvent({
            event: "chat:alerta_humana",
            organizacionId: org.id,
            sucursalId: sucursal.id,
            data: {
              conversacionId: params.conversacionId,
              pedidoId: activeOrder.id,
              numeroDiario: activeOrder.numero_diario,
              motivo: evalCancel.motivoRechazo
            }
          });

          return {
            ok: false,
            cancelado: false,
            requiere_humano: true,
            mensaje: `Tu pedido #${activeOrder.numero_diario} ya lleva más de ${sucursal.minutos_limite_cancelacion} minutos en preparación. Ya dimos aviso prioritario a un encargado de caja para que se comunique con vos ahora mismo.`
          };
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

          const dayStart = new Date(fechaInicio.getTime() - 12 * 60 * 60 * 1000);
          const dayEnd = new Date(fechaInicio.getTime() + 12 * 60 * 60 * 1000);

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
              const busyList =
                await deps.googleCalendarClient.getExternalBusySlots(
                  tokens,
                  sucursal.google_calendar_id ?? "primary",
                  dayStart,
                  dayEnd
                );
              externalBusy = busyList.map((b) => ({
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

          const horariosConfig =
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
              horarios_reserva_json: horariosConfig,
              zona_horaria: org.zona_horaria
            }
          );

          if (toolName === "consultarDisponibilidadReserva") {
            return {
              ok: true,
              disponible: disp.disponible,
              cupos_restantes: disp.cuposRestantesDespues,
              mensaje: disp.disponible
                ? `Tenemos lugar disponible para ${cantPersonas} personas. ¿A nombre de quién confirmamos la reserva?`
                : disp.mensaje
            };
          }

          if (!disp.disponible) {
            return {
              ok: false,
              disponible: false,
              mensaje: disp.mensaje
            };
          }

          const nombreReserva =
            typeof args["nombre_cliente"] === "string" &&
            args["nombre_cliente"].trim()
              ? args["nombre_cliente"].trim()
              : cliente?.nombre ?? "Cliente WhatsApp";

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
                    reservaId: `wa_${Date.now()}`,
                    sucursalNombre: sucursal.nombre,
                    restauranteNombre: org.nombre,
                    nombreCliente: nombreReserva,
                    telefonoCliente: params.telefonoCliente,
                    cantidadPersonas: cantPersonas,
                    fechaHoraInicio: fechaInicio,
                    fechaHoraFin: disp.fechaHoraFin,
                    zonaOMesa:
                      typeof args["zona_o_mesa"] === "string"
                        ? args["zona_o_mesa"]
                        : "Salón Principal",
                    canal: "WHATSAPP",
                    estado: "CONFIRMADA",
                    notas:
                      typeof args["notas"] === "string" ? args["notas"] : null,
                    timeZone: org.zona_horaria
                  }
                );
              if (syncRes.ok) {
                googleEventId = syncRes.googleEventId;
              }
            } catch {
              googleEventId = null
            }
          }

          const createdReserva = await withDistributedResourceLock(
            env,
            getReservationLockRedisKey(sucursal.id, fechaInicio),
            4000,
            async () =>
              prisma.reserva.create({
                data: {
                  organizacion_id: org.id,
                  sucursal_id: sucursal.id,
                  cliente_id: params.clienteId,
                  nombre_cliente: nombreReserva,
                  telefono_cliente: params.telefonoCliente,
                  cantidad_personas: cantPersonas,
                  fecha_hora_inicio: fechaInicio,
                  fecha_hora_fin: disp.fechaHoraFin,
                  zona_o_mesa:
                    typeof args["zona_o_mesa"] === "string"
                      ? args["zona_o_mesa"]
                      : "Salón Principal",
                  canal: "WHATSAPP",
                  estado: "CONFIRMADA",
                  notas:
                    typeof args["notas"] === "string" ? args["notas"] : null,
                  google_event_id: googleEventId
                }
              })
          );

          return {
            ok: true,
            reserva_id: createdReserva.id,
            sincronizado_google_calendar: Boolean(googleEventId),
            mensaje: `Reserva confirmada a nombre de ${nombreReserva} para ${cantPersonas} personas.`
          };
        }

        case "derivarACajaHumano": {
          const motivo =
            typeof args["motivo"] === "string" && args["motivo"].trim()
              ? args["motivo"].trim()
              : "Consulta fuera del alcance del bot";
          const resumenConsulta =
            typeof args["resumen_consulta"] === "string" &&
            args["resumen_consulta"].trim()
              ? args["resumen_consulta"].trim()
              : params.burstItems.map((b) => b.texto).join(" ").slice(0, 220);

          await prisma.conversacion.update({
            where: { id: params.conversacionId },
            data: { requiere_atencion_humana: true }
          });

          await setBotPauseState(
            env,
            params.conversacionId,
            sucursal.id,
            params.telefonoCliente,
            true
          );

          emitBranchRealtimeEvent({
            event: "chat:alerta_humana",
            organizacionId: org.id,
            sucursalId: sucursal.id,
            data: {
              conversacionId: params.conversacionId,
              clienteNombre: cliente?.nombre ?? "Cliente WhatsApp",
              telefono: params.telefonoCliente,
              motivo,
              resumenConsulta
            }
          });

          return {
            ok: true,
            derivado_a_caja: true,
            bot_pausado: true,
            instruccion_final:
              'Responde ÚNICAMENTE con "Un segundo, ya te confirmo." (o "Un segundo, ya se lo confirmo." si usás trato formal) y no agregues nada más.'
          };
        }

        case "enviarUbicacionLocal": {
          const direccionTexto = [sucursal.direccion, sucursal.ciudad]
            .filter(Boolean)
            .join(", ");
          const mapsUrl = esLinkDeMapasSeguro(sucursal.ubicacion_maps_url?.trim() ?? "")
            ? (sucursal.ubicacion_maps_url ?? "").trim()
            : direccionTexto
              ? `https://maps.google.com/?q=${encodeURIComponent(
                  `${org.nombre} ${sucursal.nombre} ${direccionTexto}`
                )}`
              : "";
          if (!direccionTexto && !mapsUrl) {
            return {
              ok: false,
              mensaje:
                "La dirección aún no está cargada en la sucursal. Usa derivarACajaHumano."
            };
          }
          return {
            ok: true,
            direccion: direccionTexto || sucursal.nombre,
            google_maps_url: mapsUrl
          };
        }

        default:
          return { ok: false, error: "Herramienta no reconocida." };
      }
    };

    const agentRes = await deps.whatsappAgentClient.runWhatsAppAgent({
      systemPrompt,
      history,
      tools: getAgentToolsDefinition(),
      executeTool
    });

    const nivelEmojis = (org.nivel_emojis ?? "NINGUNO") as NivelEmojisBot;
    const cleanReplyText = sanitizarRespuestaHumana(
      agentRes.replyText,
      nivelEmojis
    );

    const modoAudio = (org.modo_audio_whatsapp ??
      "ESPEJO_AUDIO") as ModoAudioWhatsApp;
    const globalVoiceCfgTurno = await getOrCreateGlobalVoiceConfig();
    // Plan Start: el bot nunca responde con audios. Sin ElevenLabs real tampoco (evita mandar un tono).
    const planPermiteAudio = puedeUsarAudioWhatsApp(
      resolverCapacidadesPlan(org, globalVoiceCfgTurno)
    );
    const shouldReplyWithVoice =
      planPermiteAudio &&
      deps.elevenLabsClient.isConfigured() &&
      (modoAudio === "SIEMPRE_AUDIO" ||
        (modoAudio === "ESPEJO_AUDIO" && params.hadIncomingAudio));

    const delayInfo = calcularDelayHumano(
      cleanReplyText,
      org.ritmo_humano_seg ?? 3
    );

    if (sucursal.whatsapp_conectado && sucursal.evolution_instance) {
      await deps.whatsappProvider.sendPresence(
        sucursal.evolution_instance,
        params.telefonoCliente,
        shouldReplyWithVoice ? "recording" : "composing",
        delayInfo.delayMs
      );
    }

    if (!params.skipDelay) {
      await new Promise((resolve) =>
        setTimeout(resolve, Math.min(delayInfo.delayMs, 1800))
      );
    }

    let mediaUrl: string | null = null;
    let finalTipo: "TEXTO" | "AUDIO" = "TEXTO";

    if (shouldReplyWithVoice) {
      const resolvedVoice = resolverVozActiva(
        org,
        sucursal,
        globalVoiceCfgTurno,
        env.VOXLY_DEFAULT_VOICE_ID
      );
      const ttsRes = await deps.elevenLabsClient.textToSpeech(
        cleanReplyText,
        resolvedVoice.voiceId,
        resolvedVoice
      );
      // Solo se envía audio si ElevenLabs sintetizó de verdad (nunca el tono de respaldo).
      if (ttsRes.ok && ttsRes.usedElevenLabs) {
        finalTipo = "AUDIO";
        mediaUrl = ttsRes.audioBase64;
        if (sucursal.whatsapp_conectado && sucursal.evolution_instance) {
          await deps.whatsappProvider.sendAudioPTT(
            sucursal.evolution_instance,
            params.telefonoCliente,
            ttsRes.audioBuffer
          );
        }
      }
    }

    if (
      finalTipo === "TEXTO" &&
      sucursal.whatsapp_conectado &&
      sucursal.evolution_instance
    ) {
      await deps.whatsappProvider.sendText(
        sucursal.evolution_instance,
        params.telefonoCliente,
        cleanReplyText
      );
    }

    const savedAiMsg = await prisma.mensajeConversacion.create({
      data: {
        organizacion_id: org.id,
        sucursal_id: sucursal.id,
        conversacion_id: params.conversacionId,
        direccion: "SALIENTE_IA",
        tipo: finalTipo,
        contenido_texto: cleanReplyText,
        transcripcion: finalTipo === "AUDIO" ? cleanReplyText : null,
        media_url: mediaUrl,
        costo_usd_micros: costoTurnoChatMicros({
          promptTokens: agentRes.usage?.promptTokens ?? 0,
          completionTokens: agentRes.usage?.completionTokens ?? 0,
          caracteresAudio: finalTipo === "AUDIO" ? cleanReplyText.length : 0,
          audioEntrante: Boolean(params.hadIncomingAudio)
        })
      }
    });

    await prisma.conversacion.update({
      where: { id: params.conversacionId },
      data: { ultimo_mensaje_at: new Date() }
    });

    emitBranchRealtimeEvent({
      event: "chat:mensaje_nuevo",
      organizacionId: org.id,
      sucursalId: sucursal.id,
      data: {
        conversacionId: params.conversacionId,
        mensaje: {
          id: savedAiMsg.id,
          direccion: savedAiMsg.direccion,
          tipo: savedAiMsg.tipo,
          contenidoTexto: savedAiMsg.contenido_texto,
          transcripcion: savedAiMsg.transcripcion,
          mediaUrl: savedAiMsg.media_url,
          lat: null,
          lng: null,
          createdAt: savedAiMsg.createdAt.toISOString()
        }
      }
    });

    return {
      replied: true,
      replyText: cleanReplyText,
      replyType: finalTipo,
      invokedTools: agentRes.invokedTools
    };
  }

  /**
   * Handler unificado del Webhook Blindado (`POST /api/webhooks/whatsapp` y `POST /webhooks/whatsapp`).
   */
  /**
   * Cola por conversación: cada cliente se atiende en paralelo con los demás, pero los
   * turnos de UN mismo cliente se ejecutan en orden (sin respuestas duplicadas ni cruzadas).
   * Cualquier error queda registrado y jamás tumba el proceso (unhandled rejection).
   */
  const aiTurnChains = new Map<string, Promise<void>>();
  const scheduleAiTurn = (
    params: Parameters<typeof executeConsolidatedAiTurn>[0]
  ): void => {
    const key = params.conversacionId;
    const previous = aiTurnChains.get(key) ?? Promise.resolve();
    const next = previous
      .then(async () => {
        await executeConsolidatedAiTurn(params);
      })
      .catch((error: unknown) => {
        app.log.error(
          {
            conversacionId: params.conversacionId,
            sucursalId: params.sucursalId,
            err: error instanceof Error ? error.message : "desconocido"
          },
          "Fallo un turno de IA de WhatsApp (el resto de conversaciones sigue operando)"
        );
      });
    aiTurnChains.set(key, next);
    void next.finally(() => {
      if (aiTurnChains.get(key) === next) {
        aiTurnChains.delete(key);
      }
    });
  };

  const handleWhatsAppWebhook = async (
    request: {
      headers: Record<string, unknown>;
      query: unknown;
      body: unknown;
    },
    reply: {
      code: (statusCode: number) => { send: (payload: unknown) => unknown };
    },
    /**
     * true solo cuando lo llama el propio backend (simulador). Desde Internet nunca se
     * acepta elegir la sucursal por `sucursal_id` ni el modo sin envío: la sucursal sale
     * únicamente del nombre de la instancia de Evolution.
     */
    interno = false
  ) => {
    const headerSecret =
      (request.headers["x-voxly-webhook-secret"] as string | undefined) ??
      (request.headers["x-webhook-secret"] as string | undefined) ??
      (request.headers["apikey"] as string | undefined) ??
      ((request.query as { secret?: string } | undefined)?.secret ?? "");

    const allowedSecrets = [
      env.WHATSAPP_WEBHOOK_SECRET,
      env.EVOLUTION_WEBHOOK_SECRET,
      env.EVOLUTION_API_KEY
    ].filter((s): s is string => typeof s === "string" && s.length > 0);

    const secretMatched = allowedSecrets.some((expected) => {
      const a = Buffer.from(headerSecret, "utf8");
      const b = Buffer.from(expected, "utf8");
      return a.length === b.length && crypto.timingSafeEqual(a, b);
    });

    if (!secretMatched) {
      return reply.code(401).send({
        status: "error",
        code: "INVALID_WEBHOOK_SECRET",
        message: "Token de webhook no autorizado."
      });
    }

    const body = (request.body ?? {}) as Record<string, unknown>;
    const instanceName =
      typeof body["instance"] === "string"
        ? body["instance"]
        : typeof body["instanceName"] === "string"
          ? body["instanceName"]
          : "";
    const sucursalIdDirect =
      interno && typeof body["sucursal_id"] === "string" ? body["sucursal_id"] : null;
    const skipDebounce = interno && Boolean(body["skip_debounce"]);
    const sinEnvioReal = interno && body["simulacion_sin_envio"] === true;

    const dataObj =
      typeof body["data"] === "object" && body["data"] !== null
        ? (body["data"] as Record<string, unknown>)
        : body;

    // 0. Eventos de conexión (CONNECTION_UPDATE): actualizan el estado real al instante
    const eventName =
      typeof body["event"] === "string" ? body["event"].toLowerCase() : "";
    if (eventName === "connection.update" || eventName === "connection_update") {
      const rawState =
        typeof dataObj["state"] === "string" ? dataObj["state"] : "";
      const applied =
        instanceName && rawState
          ? await applyConnectionUpdateEvent(instanceName, rawState)
          : false;
      return reply.code(200).send({
        status: applied ? "connection_state_applied" : "ignored",
        reason: applied ? undefined : "connection_event_without_branch"
      });
    }

    const keyObj =
      typeof dataObj["key"] === "object" && dataObj["key"] !== null
        ? (dataObj["key"] as Record<string, unknown>)
        : {};

    const fromMe = Boolean(keyObj["fromMe"] ?? dataObj["fromMe"]);
    const remoteJid =
      typeof keyObj["remoteJid"] === "string"
        ? keyObj["remoteJid"]
        : typeof dataObj["remoteJid"] === "string"
          ? dataObj["remoteJid"]
          : "";
    const whatsappMsgId =
      typeof keyObj["id"] === "string"
        ? keyObj["id"]
        : typeof dataObj["whatsapp_msg_id"] === "string"
          ? dataObj["whatsapp_msg_id"]
          : null;

    // 1. Filtros anti-bucles: ignorar fromMe, grupos (@g.us) y broadcasts
    if (
      fromMe ||
      !remoteJid ||
      remoteJid.endsWith("@g.us") ||
      remoteJid.includes("broadcast")
    ) {
      return reply.code(200).send({
        status: "ignored",
        reason: "filtered_loop_or_group"
      });
    }

    // 2. Idempotencia obligatoria por whatsapp_msg_id
    if (whatsappMsgId) {
      const existingMsg = await prisma.mensajeConversacion.findUnique({
        where: { whatsapp_msg_id: whatsappMsgId }
      });
      if (existingMsg) {
        return reply.code(200).send({
          status: "ignored",
          reason: "duplicate_whatsapp_msg_id"
        });
      }
    }

    // 3. Resolución de Tenant + Kill Switch
    const sucursal = await prisma.sucursal.findFirst({
      where: sucursalIdDirect
        ? { id: sucursalIdDirect }
        : { evolution_instance: instanceName },
      include: { organizacion: true }
    });

    if (!sucursal || !sucursal.activo || !sucursal.organizacion.activo) {
      return reply.code(200).send({
        status: "ignored",
        reason: "tenant_or_branch_kill_switch_inactive"
      });
    }

    const telefono = normalizePhoneFromJid(remoteJid);
    if (!telefono) {
      return reply.code(200).send({
        status: "ignored",
        reason: "invalid_phone"
      });
    }

    const pushName =
      typeof dataObj["pushName"] === "string" && dataObj["pushName"].trim()
        ? dataObj["pushName"].trim()
        : null;

    // 4. Asegurar Cliente y Conversación aislados por organizacion_id y sucursal_id
    let cliente = await prisma.cliente.findUnique({
      where: {
        organizacion_id_telefono: {
          organizacion_id: sucursal.organizacion_id,
          telefono
        }
      }
    });

    if (!cliente) {
      cliente = await prisma.cliente.create({
        data: {
          organizacion_id: sucursal.organizacion_id,
          telefono,
          nombre: pushName
        }
      });
    } else if (!cliente.nombre && pushName) {
      cliente = await prisma.cliente.update({
        where: { id: cliente.id },
        data: { nombre: pushName }
      });
    }

    let conversacion = await prisma.conversacion.findFirst({
      where: {
        organizacion_id: sucursal.organizacion_id,
        sucursal_id: sucursal.id,
        cliente_id: cliente.id,
        canal: "WHATSAPP"
      },
      orderBy: { ultimo_mensaje_at: "desc" }
    });

    if (!conversacion) {
      conversacion = await prisma.conversacion.create({
        data: {
          organizacion_id: sucursal.organizacion_id,
          sucursal_id: sucursal.id,
          cliente_id: cliente.id,
          canal: "WHATSAPP",
          whatsapp_jid: remoteJid,
          ultimo_mensaje_at: new Date()
        }
      });
    }

    // 5. Pre-procesamiento Multimedia (Audio Whisper, Ubicación GPS o Texto)
    const msgContentObj =
      typeof dataObj["message"] === "object" && dataObj["message"] !== null
        ? (dataObj["message"] as Record<string, unknown>)
        : {};

    let tipoMensaje: "TEXTO" | "AUDIO" | "UBICACION" = "TEXTO";
    let contenidoTexto = "";
    let transcripcion: string | null = null;
    let mediaUrl: string | null = null;
    let lat: number | null = null;
    let lng: number | null = null;

    if (
      msgContentObj["locationMessage"] ||
      (typeof dataObj["lat"] === "number" && typeof dataObj["lng"] === "number")
    ) {
      tipoMensaje = "UBICACION";
      const loc =
        (msgContentObj["locationMessage"] as Record<string, unknown>) ?? dataObj;
      lat = Number(loc["degreesLatitude"] ?? loc["lat"] ?? -25.2865);
      lng = Number(loc["degreesLongitude"] ?? loc["lng"] ?? -57.5653);
      contenidoTexto = `[Cliente compartió su ubicación GPS: ${lat.toFixed(5)}, ${lng.toFixed(5)}]`;

      // Guardar inmediatamente en Cliente sin gastar tokens de LLM
      await prisma.cliente.update({
        where: { id: cliente.id },
        data: {
          ultima_lat: lat,
          ultima_lng: lng
        }
      });
    } else if (msgContentObj["audioMessage"] || dataObj["tipo"] === "AUDIO") {
      tipoMensaje = "AUDIO";
      const downloaded = await deps.whatsappProvider.downloadMedia(
        sucursal.evolution_instance ?? "local",
        dataObj
      );
      const audioBuf = downloaded.buffer ?? Buffer.from("simulated_voice");
      const whisperRes =
        await deps.whatsappAgentClient.transcribeWhatsAppAudio(
          audioBuf,
          downloaded.mimeType
        );
      const customSimulatedTranscript =
        typeof dataObj["transcripcion_simulada"] === "string" &&
        dataObj["transcripcion_simulada"].trim()
          ? dataObj["transcripcion_simulada"].trim()
          : null;
      transcripcion = customSimulatedTranscript ?? whisperRes.transcript;
      contenidoTexto = transcripcion;
      mediaUrl =
        typeof dataObj["media_url"] === "string" ? dataObj["media_url"] : null;
    } else {
      tipoMensaje = "TEXTO";
      const extendedText = msgContentObj["extendedTextMessage"] as
        | Record<string, unknown>
        | undefined;
      contenidoTexto =
        typeof msgContentObj["conversation"] === "string"
          ? msgContentObj["conversation"]
          : typeof extendedText?.["text"] === "string"
            ? (extendedText["text"] as string)
            : typeof dataObj["texto"] === "string"
              ? dataObj["texto"]
              : "";

      if (!contenidoTexto.trim()) {
        const mediaWithCaption = (msgContentObj["imageMessage"] ??
          msgContentObj["videoMessage"] ??
          msgContentObj["documentMessage"]) as
          | Record<string, unknown>
          | undefined;
        const caption =
          typeof mediaWithCaption?.["caption"] === "string"
            ? mediaWithCaption["caption"].trim()
            : "";
        contenidoTexto = caption
          ? `[El cliente envió un archivo con el texto: ${caption}]`
          : "[El cliente envió una imagen, sticker o archivo sin texto. Respondé con naturalidad y preguntale en qué lo podés ayudar.]";
      }
    }

    const savedIncoming = await prisma.mensajeConversacion.create({
      data: {
        organizacion_id: sucursal.organizacion_id,
        sucursal_id: sucursal.id,
        conversacion_id: conversacion.id,
        direccion: "ENTRANTE",
        tipo: tipoMensaje,
        contenido_texto: contenidoTexto,
        transcripcion,
        media_url: mediaUrl,
        lat,
        lng,
        whatsapp_msg_id: whatsappMsgId
      }
    });

    await prisma.conversacion.update({
      where: { id: conversacion.id },
      data: {
        whatsapp_jid: remoteJid,
        ultimo_mensaje_at: new Date()
      }
    });

    // Emitir burbuja entrante en vivo a /dashboard/chats
    emitBranchRealtimeEvent({
      event: "chat:mensaje_nuevo",
      organizacionId: sucursal.organizacion_id,
      sucursalId: sucursal.id,
      data: {
        conversacionId: conversacion.id,
        mensaje: {
          id: savedIncoming.id,
          direccion: savedIncoming.direccion,
          tipo: savedIncoming.tipo,
          contenidoTexto: savedIncoming.contenido_texto,
          transcripcion: savedIncoming.transcripcion,
          mediaUrl: savedIncoming.media_url,
          lat: savedIncoming.lat,
          lng: savedIncoming.lng,
          createdAt: savedIncoming.createdAt.toISOString()
        }
      }
    });

    // 6. Switch Maestro del Chatbot WhatsApp + Control de Pausa Humana (Takeover)
    if (!sucursal.bot_whatsapp_activo) {
      return reply.code(200).send({
        status: "saved_bot_whatsapp_disabled",
        botPaused: true,
        conversacionId: conversacion.id
      });
    }

    const pauseStatus = await isBotPausedForCustomer(
      env,
      sucursal.id,
      telefono,
      conversacion.bot_pausado,
      conversacion.bot_pausado_hasta
    );

    if (pauseStatus.paused) {
      return reply.code(200).send({
        status: "saved_human_takeover",
        botPaused: true,
        pausedUntil: pauseStatus.pausedUntilIso,
        conversacionId: conversacion.id
      });
    }

    // 7. Modo inmediato para simulador E2E o Debounce en Redis de 4-5 segundos
    const burstItem: PendingBurstItem = {
      tipo: tipoMensaje,
      texto: contenidoTexto
    };

    if (skipDebounce) {
      const turnRes = await executeConsolidatedAiTurn({
        organizacionId: sucursal.organizacion_id,
        sucursalId: sucursal.id,
        conversacionId: conversacion.id,
        clienteId: cliente.id,
        telefonoCliente: telefono,
        burstItems: [burstItem],
        hadIncomingAudio: tipoMensaje === "AUDIO",
        skipDelay: true,
        sinEnvioReal
      });

      return reply.code(200).send({
        status: "processed_immediate",
        conversacionId: conversacion.id,
        ...turnRes
      });
    }

    const debounceKey = getDebounceRedisKey(sucursal.id, telefono);
    try {
      const redis = getRedisClient(env);
      if (redis.status === "ready") {
        await redis.rpush(debounceKey, JSON.stringify(burstItem));
        await redis.expire(debounceKey, 15);
      }
    } catch {
      // Respaldo con bucket en memoria
    }

    const existingBucket = localDebounceTimers.get(debounceKey);
    if (existingBucket) {
      clearTimeout(existingBucket.timer);
      existingBucket.items.push(burstItem);
      if (tipoMensaje === "AUDIO") {
        existingBucket.hadIncomingAudio = true;
      }
      existingBucket.timer = setTimeout(() => {
        const snapshot = [...existingBucket.items];
        const hadAudio = existingBucket.hadIncomingAudio;
        localDebounceTimers.delete(debounceKey);
        scheduleAiTurn({
          organizacionId: sucursal.organizacion_id,
          sucursalId: sucursal.id,
          conversacionId: conversacion.id,
          clienteId: cliente.id,
          telefonoCliente: telefono,
          burstItems: snapshot,
          hadIncomingAudio: hadAudio
        });
      }, DEBOUNCE_WINDOW_MS);
    } else {
      const bucket: PendingDebounceBucket = {
        items: [burstItem],
        hadIncomingAudio: tipoMensaje === "AUDIO",
        timer: setTimeout(() => {
          const snapshot = [...bucket.items];
          const hadAudio = bucket.hadIncomingAudio;
          localDebounceTimers.delete(debounceKey);
          scheduleAiTurn({
            organizacionId: sucursal.organizacion_id,
            sucursalId: sucursal.id,
            conversacionId: conversacion.id,
            clienteId: cliente.id,
            telefonoCliente: telefono,
            burstItems: snapshot,
            hadIncomingAudio: hadAudio
          });
        }, DEBOUNCE_WINDOW_MS)
      };
      localDebounceTimers.set(debounceKey, bucket);
    }

    return reply.code(200).send({
      status: "queued_debounce",
      debounceWindowMs: DEBOUNCE_WINDOW_MS,
      conversacionId: conversacion.id
    });
  };

  // Todos los webhooks llegan desde la MISMA IP (el contenedor de Evolution API) y son
  // compartidos por todas las sucursales: un límite bajo descartaría mensajes reales en
  // horas pico. Se autentican por secreto en tiempo constante, así que el límite solo
  // frena abusos extremos.
  const waWebhookRouteOpts = {
    bodyLimit: 16 * 1024 * 1024,
    config: {
      rateLimit: {
        max: 3000,
        timeWindow: "1 minute"
      }
    }
  };
  app.post("/api/webhooks/whatsapp", waWebhookRouteOpts, handleWhatsAppWebhook);
  app.post("/webhooks/whatsapp", waWebhookRouteOpts, handleWhatsAppWebhook);

  /**
   * GET /chats/conversaciones
   * Lista las conversaciones de WhatsApp de la sucursal activa con filtros, preview y estado de pausa.
   */
  app.get(
    "/chats/conversaciones",
    { preHandler: [requireAuthenticated] },
    async (request, reply) => {
      const query = request.query as {
        sucursalId?: string;
        filtro?: "TODAS" | "IA_ACTIVA" | "PAUSADO" | "REQUIERE_HUMANO";
        q?: string;
      };
      const access = resolveTenantBranchAccess(
        request.authSession,
        query.sucursalId
      );
      if (!access.ok) {
        return reply.code(403).send({
          status: "error",
          code: "FORBIDDEN_TENANT",
          message: "Sin acceso a las conversaciones de esta sucursal."
        });
      }

      const sucursales = await prisma.sucursal.findMany({
        where: { organizacion_id: access.organizacionId, activo: true },
        orderBy: [{ es_casa_matriz: "desc" }, { createdAt: "asc" }]
      });
      const targetSucursalId = access.sucursalId ?? sucursales[0]?.id ?? "";

      const conversaciones = await prisma.conversacion.findMany({
        where: {
          organizacion_id: access.organizacionId,
          sucursal_id: targetSucursalId,
          canal: "WHATSAPP"
        },
        include: {
          cliente: true,
          mensajes: {
            orderBy: { createdAt: "desc" },
            take: 1
          }
        },
        orderBy: { ultimo_mensaje_at: "desc" },
        take: 80
      });

      const searchTerm = (query.q ?? "").trim().toLowerCase();
      const filtro = query.filtro ?? "TODAS";

      const items = [];
      for (const conv of conversaciones) {
        const pauseInfo = await isBotPausedForCustomer(
          env,
          conv.sucursal_id,
          conv.cliente.telefono,
          conv.bot_pausado,
          conv.bot_pausado_hasta
        );

        if (filtro === "IA_ACTIVA" && pauseInfo.paused) continue;
        if (filtro === "PAUSADO" && !pauseInfo.paused) continue;
        if (filtro === "REQUIERE_HUMANO" && !conv.requiere_atencion_humana) {
          continue;
        }

        const nombreCliente = conv.cliente.nombre ?? "Cliente WhatsApp";
        if (
          searchTerm &&
          !nombreCliente.toLowerCase().includes(searchTerm) &&
          !conv.cliente.telefono.toLowerCase().includes(searchTerm)
        ) {
          continue;
        }

        const lastMsg = conv.mensajes[0];
        items.push({
          id: conv.id,
          sucursalId: conv.sucursal_id,
          botPausado: pauseInfo.paused,
          botPausadoHasta: pauseInfo.pausedUntilIso,
          requiereAtencionHumana: conv.requiere_atencion_humana,
          terminoEnPedido: conv.termino_en_pedido,
          ultimoMensajeAt: conv.ultimo_mensaje_at.toISOString(),
          cliente: {
            id: conv.cliente.id,
            nombre: conv.cliente.nombre ?? "Cliente WhatsApp",
            telefono: conv.cliente.telefono,
            ultimaDireccion: conv.cliente.ultima_direccion,
            ultimaLat: conv.cliente.ultima_lat,
            ultimaLng: conv.cliente.ultima_lng,
            ruc: conv.cliente.ruc,
            razonSocial: conv.cliente.razon_social
          },
          ultimoMensaje: lastMsg
            ? {
                id: lastMsg.id,
                direccion: lastMsg.direccion,
                tipo: lastMsg.tipo,
                contenidoTexto:
                  lastMsg.contenido_texto ??
                  lastMsg.transcripcion ??
                  "Mensaje multimedia",
                createdAt: lastMsg.createdAt.toISOString()
              }
            : null
        });
      }

      return reply.code(200).send({
        status: "ok",
        selectedSucursalId: targetSucursalId,
        conversaciones: items
      });
    }
  );

  /**
   * GET /chats/conversaciones/:id
   * Devuelve todas las burbujas de una conversación + la Memoria del Cliente (GPS, RUC, Últimos Pedidos y Reservas).
   */
  app.get(
    "/chats/conversaciones/:id",
    { preHandler: [requireAuthenticated] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const access = resolveTenantBranchAccess(request.authSession, null);
      if (!access.ok) {
        return reply.code(403).send({
          status: "error",
          code: "FORBIDDEN",
          message: "Acceso denegado."
        });
      }

      const conv = await prisma.conversacion.findFirst({
        where: {
          id,
          organizacion_id: access.organizacionId,
          ...filtroSucursalFija(request.authSession, access)
        },
        include: {
          cliente: {
            include: {
              pedidos: {
                where: { organizacion_id: access.organizacionId },
                orderBy: { createdAt: "desc" },
                take: 6,
                include: {
                  items: {
                    include: { producto: { select: { nombre: true } } }
                  }
                }
              },
              reservas: {
                where: { organizacion_id: access.organizacionId },
                orderBy: { fecha_hora_inicio: "desc" },
                take: 5
              }
            }
          },
          mensajes: {
            orderBy: { createdAt: "asc" }
          }
        }
      });

      if (!conv) {
        return reply.code(404).send({
          status: "error",
          code: "CONVERSACION_NOT_FOUND",
          message: "Conversación no encontrada."
        });
      }

      const pauseInfo = await isBotPausedForCustomer(
        env,
        conv.sucursal_id,
        conv.cliente.telefono,
        conv.bot_pausado,
        conv.bot_pausado_hasta
      );

      return reply.code(200).send({
        status: "ok",
        conversacion: {
          id: conv.id,
          sucursalId: conv.sucursal_id,
          botPausado: pauseInfo.paused,
          botPausadoHasta: pauseInfo.pausedUntilIso,
          requiereAtencionHumana: conv.requiere_atencion_humana,
          terminoEnPedido: conv.termino_en_pedido,
          ultimoMensajeAt: conv.ultimo_mensaje_at.toISOString(),
          cliente: {
            id: conv.cliente.id,
            nombre: conv.cliente.nombre ?? "Cliente WhatsApp",
            telefono: conv.cliente.telefono,
            ultimaDireccion: conv.cliente.ultima_direccion,
            ultimaLat: conv.cliente.ultima_lat,
            ultimaLng: conv.cliente.ultima_lng,
            ruc: conv.cliente.ruc,
            razonSocial: conv.cliente.razon_social,
            ultimosPedidos: conv.cliente.pedidos.map((p) => ({
              id: p.id,
              numeroDiario: p.numero_diario,
              estado: p.estado,
              tipoEntrega: p.tipo_entrega,
              totalGs: p.total,
              metodoPago: p.metodo_pago,
              createdAt: p.createdAt.toISOString(),
              resumenItems: p.items
                .map((i) => `${i.cantidad}x ${i.producto.nombre}`)
                .join(", ")
            })),
            ultimasReservas: conv.cliente.reservas.map((r) => ({
              id: r.id,
              cantidadPersonas: r.cantidad_personas,
              fechaHoraInicio: r.fecha_hora_inicio.toISOString(),
              zonaOMesa: r.zona_o_mesa,
              estado: r.estado
            }))
          },
          mensajes: conv.mensajes.map((m) => ({
            id: m.id,
            direccion: m.direccion,
            tipo: m.tipo,
            contenidoTexto: m.contenido_texto,
            transcripcion: m.transcripcion,
            mediaUrl: m.media_url,
            lat: m.lat,
            lng: m.lng,
            createdAt: m.createdAt.toISOString()
          }))
        }
      });
    }
  );

  /**
   * PATCH /chats/conversaciones/:id/pausa
   * Activa o desactiva la pausa humana (Takeover) por 2 horas en Redis y PostgreSQL.
   */
  app.patch(
    "/chats/conversaciones/:id/pausa",
    { preHandler: [requireAuthenticated] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const body = z
        .object({ pausar: z.boolean() })
        .safeParse(request.body ?? {});

      if (!body.success) {
        return reply.code(400).send({
          status: "error",
          code: "INVALID_PAYLOAD",
          message: "Debe indicar el estado booleano 'pausar'."
        });
      }

      const access = resolveTenantBranchAccess(request.authSession, null);
      if (!access.ok) {
        return reply.code(403).send({
          status: "error",
          code: "FORBIDDEN",
          message: "Acceso denegado."
        });
      }

      const conv = await prisma.conversacion.findFirst({
        where: {
          id,
          organizacion_id: access.organizacionId,
          ...filtroSucursalFija(request.authSession, access)
        },
        include: { cliente: true }
      });

      if (!conv) {
        return reply.code(404).send({
          status: "error",
          code: "NOT_FOUND",
          message: "Conversación no encontrada."
        });
      }

      const updated = await setBotPauseState(
        env,
        conv.id,
        conv.sucursal_id,
        conv.cliente.telefono,
        body.data.pausar
      );

      emitBranchRealtimeEvent({
        event: "chat:estado_actualizado",
        organizacionId: conv.organizacion_id,
        sucursalId: conv.sucursal_id,
        data: {
          conversacionId: conv.id,
          botPausado: updated.paused,
          botPausadoHasta: updated.pausedUntil
            ? updated.pausedUntil.toISOString()
            : null
        }
      });

      return reply.code(200).send({
        status: "ok",
        botPausado: updated.paused,
        botPausadoHasta: updated.pausedUntil
          ? updated.pausedUntil.toISOString()
          : null
      });
    }
  );

  /**
   * POST /chats/conversaciones/:id/mensajes
   * Permite al operador humano escribir y enviar un mensaje directo al WhatsApp del cliente
   * (pausando automáticamente la IA por 2 horas si seguía activa).
   */
  app.post(
    "/chats/conversaciones/:id/mensajes",
    { preHandler: [requireAuthenticated] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsed = z
        .object({ texto: z.string().min(1).max(2000) })
        .safeParse(request.body ?? {});

      if (!parsed.success) {
        return reply.code(400).send({
          status: "error",
          code: "EMPTY_MESSAGE",
          message: "El mensaje no puede estar vacío."
        });
      }

      const access = resolveTenantBranchAccess(request.authSession, null);
      if (!access.ok) {
        return reply.code(403).send({
          status: "error",
          code: "FORBIDDEN",
          message: "Acceso denegado."
        });
      }

      const conv = await prisma.conversacion.findFirst({
        where: {
          id,
          organizacion_id: access.organizacionId,
          ...filtroSucursalFija(request.authSession, access)
        },
        include: {
          cliente: true,
          sucursal: true
        }
      });

      if (!conv) {
        return reply.code(404).send({
          status: "error",
          code: "NOT_FOUND",
          message: "Conversación no encontrada."
        });
      }

      // Al responder el humano, se pausa automáticamente la IA por 2 horas
      const pauseState = await setBotPauseState(
        env,
        conv.id,
        conv.sucursal_id,
        conv.cliente.telefono,
        true
      );

      if (conv.sucursal.whatsapp_conectado && conv.sucursal.evolution_instance) {
        await deps.whatsappProvider.sendText(
          conv.sucursal.evolution_instance,
          conv.cliente.telefono,
          parsed.data.texto.trim()
        );
      }

      const savedMsg = await prisma.mensajeConversacion.create({
        data: {
          organizacion_id: conv.organizacion_id,
          sucursal_id: conv.sucursal_id,
          conversacion_id: conv.id,
          direccion: "SALIENTE_HUMANO",
          tipo: "TEXTO",
          contenido_texto: parsed.data.texto.trim()
        }
      });

      await prisma.conversacion.update({
        where: { id: conv.id },
        data: {
          ultimo_mensaje_at: new Date(),
          requiere_atencion_humana: false
        }
      });

      emitBranchRealtimeEvent({
        event: "chat:mensaje_nuevo",
        organizacionId: conv.organizacion_id,
        sucursalId: conv.sucursal_id,
        data: {
          conversacionId: conv.id,
          mensaje: {
            id: savedMsg.id,
            direccion: savedMsg.direccion,
            tipo: savedMsg.tipo,
            contenidoTexto: savedMsg.contenido_texto,
            transcripcion: null,
            mediaUrl: null,
            lat: null,
            lng: null,
            createdAt: savedMsg.createdAt.toISOString()
          }
        }
      });

      return reply.code(201).send({
        status: "ok",
        botPausado: pauseState.paused,
        botPausadoHasta: pauseState.pausedUntil?.toISOString() ?? null,
        mensaje: {
          id: savedMsg.id,
          direccion: savedMsg.direccion,
          tipo: savedMsg.tipo,
          contenidoTexto: savedMsg.contenido_texto,
          createdAt: savedMsg.createdAt.toISOString()
        }
      });
    }
  );

  /**
   * POST /chats/simular-entrante
   * Permite probar en vivo el pipeline completo de WhatsApp IA (Texto, Audio Whisper + Respuesta ElevenLabs,
   * Ubicación GPS o Solicitud de PDF de Carta) directamente desde `/dashboard/chats`.
   */
  app.post(
    "/chats/simular-entrante",
    { preHandler: [requireAuthenticated] },
    async (request, reply) => {
      // Solo dueño, encargado o HQ: los terminales de Caja/Cocina no simulan conversaciones.
      const rolSim = request.authSession?.rol;
      if (rolSim !== "DUENO" && rolSim !== "ENCARGADO" && rolSim !== "SUPER_ADMIN") {
        return reply.code(403).send({
          status: "error",
          code: "FORBIDDEN",
          message: "Solo el dueño o el encargado pueden usar el simulador."
        });
      }
      const parsed = z
        .object({
          sucursal_id: z.string().uuid(),
          telefono: z.string().min(6).max(20).default("+595981777888"),
          nombre_cliente: z.string().max(80).optional(),
          tipo: z.enum(["TEXTO", "AUDIO", "UBICACION"]).default("TEXTO"),
          texto: z.string().max(2000).optional(),
          lat: z.number().optional(),
          lng: z.number().optional()
        })
        .safeParse(request.body ?? {});

      if (!parsed.success) {
        return reply.code(400).send({
          status: "error",
          code: "INVALID_SIMULATION_PAYLOAD",
          message: "Datos de simulación inválidos."
        });
      }

      const access = resolveTenantBranchAccess(
        request.authSession,
        parsed.data.sucursal_id
      );
      if (!access.ok || !access.sucursalId) {
        return reply.code(403).send({
          status: "error",
          code: "FORBIDDEN",
          message: "Sin acceso a esta sucursal."
        });
      }

      const jid = `${parsed.data.telefono.replace(/[^0-9]/g, "")}@s.whatsapp.net`;
      const simulatedBody = {
        sucursal_id: access.sucursalId,
        skip_debounce: true,
        // Simulación: el bot responde en el panel, pero no manda nada por WhatsApp.
        simulacion_sin_envio: true,
        data: {
          key: {
            remoteJid: jid,
            fromMe: false,
            id: `sim_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
          },
          pushName: parsed.data.nombre_cliente ?? "Roberto Giménez",
          tipo: parsed.data.tipo,
          texto: parsed.data.texto ?? "Hola, ¿me pasás la carta en PDF por favor?",
          transcripcion_simulada:
            parsed.data.tipo === "AUDIO"
              ? parsed.data.texto ||
                "Hola, quisiera ver la carta del local para pedir una hamburguesa doble con delivery."
              : undefined,
          lat: parsed.data.lat ?? -25.28219,
          lng: parsed.data.lng ?? -57.56312
        }
      };

      return handleWhatsAppWebhook(
        {
          headers: { "x-webhook-secret": env.WHATSAPP_WEBHOOK_SECRET },
          query: {},
          body: simulatedBody
        },
        reply,
        true
      );
    }
  );

  /**
   * POST /bot/simular-mensaje (Fase 5 — Simulador de Chat Real con Inspector Técnico)
   * Accesible para SUPER_ADMIN (cualquier sucursal), DUENO (sus sucursales) y ENCARGADO (su sucursal).
   * PIN_CAJA y PIN_COCINA reciben 403 Forbidden.
   */
  app.post(
    "/bot/simular-mensaje",
    { preHandler: [requireAuthenticated] },
    async (request, reply) => {
      const startedAtMs = Date.now();
      const session = request.authSession;
      if (
        !session ||
        session.rol === "PIN_CAJA" ||
        session.rol === "PIN_COCINA"
      ) {
        return reply.code(403).send({
          status: "error",
          code: "FORBIDDEN_TERMINAL_ROLE",
          message:
            "Los terminales de Caja y Cocina no tienen acceso al simulador del bot."
        });
      }

      const parsed = z
        .object({
          sucursalId: z.string().uuid(),
          telefonoPrueba: z.string().min(6).max(32).default("+595981999111"),
          mensaje: z.string().min(1).max(2000),
          tipo: z.enum(["TEXTO", "UBICACION"]).default("TEXTO"),
          lat: z.number().min(-90).max(90).optional(),
          lng: z.number().min(-180).max(180).optional(),
          modoReal: z.boolean().default(false),
          historialSandbox: z
            .array(
              z.object({
                role: z.enum(["user", "assistant"]),
                content: z.string().max(2000)
              })
            )
            .max(16)
            .optional()
        })
        .safeParse(request.body ?? {});

      if (!parsed.success) {
        return reply.code(400).send({
          status: "error",
          code: "INVALID_SIMULATOR_PAYLOAD",
          message:
            parsed.error.issues[0]?.message ??
            "Datos inválidos para el simulador de chat."
        });
      }

      const d = parsed.data;
      const sucursal = await prisma.sucursal.findUnique({
        where: { id: d.sucursalId },
        include: {
          organizacion: { include: { voz_catalogo: true } },
          zonas_delivery: { orderBy: { costo_envio: "asc" } }
        }
      });

      if (!sucursal) {
        return reply.code(404).send({
          status: "error",
          code: "BRANCH_NOT_FOUND",
          message: "Sucursal no encontrada."
        });
      }

      if (session.rol !== "SUPER_ADMIN") {
        if (session.organizacionId !== sucursal.organizacion_id) {
          return reply.code(403).send({
            status: "error",
            code: "FORBIDDEN_CROSS_TENANT",
            message: "No tienes acceso a esta organización."
          });
        }
        if (
          session.rol === "ENCARGADO" &&
          session.sucursalId !== sucursal.id
        ) {
          return reply.code(403).send({
            status: "error",
            code: "FORBIDDEN_CROSS_BRANCH",
            message: "Tu usuario solo puede probar el bot de su sucursal asignada."
          });
        }
      }

      const org = sucursal.organizacion;
      const globalVoiceCfg = await getOrCreateGlobalVoiceConfig();
      const resolvedVoice = resolverVozActiva(
        org,
        sucursal,
        globalVoiceCfg,
        env.VOXLY_DEFAULT_VOICE_ID
      );
      const vozResueltaLabel =
        resolvedVoice.tipo === "PERSONALIZADA_CLIENTE"
          ? "Voz Personalizada"
          : "Voz Oficial Voxly";

      if (!sucursal.bot_whatsapp_activo) {
        return reply.send({
          status: "ok",
          openaiConfigurado: true,
          avisoConfiguracion:
            "El switch 'Bot Encendido' de WhatsApp está apagado para esta sucursal. Actívalo en la pestaña Chatbot WhatsApp para volver a responder automáticamente.",
          respuesta:
            "[Bot WhatsApp apagado en esta sucursal — no se enviaría respuesta automática al cliente.]",
          adjuntoPdfUrl: null,
          audioPreviewBase64: null,
          modoReal: d.modoReal,
          inspector: {
            toolsEjecutadas: [],
            latenciaTotalMs: Date.now() - startedAtMs,
            emojisFiltrados: 0,
            vozResuelta: vozResueltaLabel
          }
        });
      }

      const isOpenAiConfigured =
        env.OPENAI_API_KEY.trim().length > 20 &&
        !env.OPENAI_API_KEY.includes("placeholder") &&
        !env.OPENAI_API_KEY.includes("REEMPLAZAR");

      if (!isOpenAiConfigured) {
        return reply.send({
          status: "ok",
          openaiConfigurado: false,
          avisoConfiguracion:
            "OPENAI_API_KEY no está configurada con una clave real en .env. Carga tu API key en el bloque 1 de .env y reinicia el backend para ejecutar respuestas reales con GPT y Tool Calling.",
          respuesta:
            "Simulador en espera: falta configurar OPENAI_API_KEY en el servidor para generar respuestas reales con inteligencia artificial.",
          adjuntoPdfUrl: null,
          audioPreviewBase64: null,
          modoReal: d.modoReal,
          inspector: {
            toolsEjecutadas: [],
            latenciaTotalMs: Date.now() - startedAtMs,
            emojisFiltrados: 0,
            vozResuelta: vozResueltaLabel
          }
        });
      }

      const telefonoClean = normalizePhoneFromJid(d.telefonoPrueba) || "+595981999111";

      // Cliente y conversación (si modoReal === true se persiste en BD y aparece en /dashboard/chats)
      let cliente = await prisma.cliente.findUnique({
        where: {
          organizacion_id_telefono: {
            organizacion_id: org.id,
            telefono: telefonoClean
          }
        }
      });

      if (!cliente && d.modoReal) {
        cliente = await prisma.cliente.create({
          data: {
            organizacion_id: org.id,
            telefono: telefonoClean,
            nombre: "Cliente Simulador"
          }
        });
      }

      if (cliente && d.tipo === "UBICACION" && d.lat !== undefined && d.lng !== undefined && d.modoReal) {
        cliente = await prisma.cliente.update({
          where: { id: cliente.id },
          data: { ultima_lat: d.lat, ultima_lng: d.lng }
        });
      }

      let conversacionId: string | null = null;
      if (d.modoReal && cliente) {
        const existingConv = await prisma.conversacion.findFirst({
          where: {
            organizacion_id: org.id,
            sucursal_id: sucursal.id,
            cliente_id: cliente.id,
            canal: "WHATSAPP"
          },
          orderBy: { ultimo_mensaje_at: "desc" }
        });

        const conv =
          existingConv ??
          (await prisma.conversacion.create({
            data: {
              organizacion_id: org.id,
              sucursal_id: sucursal.id,
              cliente_id: cliente.id,
              canal: "WHATSAPP",
              ultimo_mensaje_at: new Date()
            }
          }));
        conversacionId = conv.id;

        const savedIncoming = await prisma.mensajeConversacion.create({
          data: {
            organizacion_id: org.id,
            sucursal_id: sucursal.id,
            conversacion_id: conv.id,
            direccion: "ENTRANTE",
            tipo: d.tipo,
            contenido_texto: d.mensaje,
            lat: d.tipo === "UBICACION" ? (d.lat ?? -25.28219) : null,
            lng: d.tipo === "UBICACION" ? (d.lng ?? -57.56312) : null
          }
        });

        await prisma.conversacion.update({
          where: { id: conv.id },
          data: { ultimo_mensaje_at: savedIncoming.createdAt }
        });
      }

      const cachedMenu = await getCachedBranchMenu(env, sucursal.id);
      const platosDisponibles =
        cachedMenu?.categorias.flatMap((c) =>
          c.productos.map((p) => ({
            id: p.id,
            categoria: c.nombre,
            nombre: p.nombre,
            descripcion: p.descripcion,
            precioVenta: p.precioVenta,
            modificadores: p.modificadores
          }))
        ) ?? [];

      const horariosTexto = textoHorariosParaBot(sucursal.horarios_atencion_json, {
        ahora: new Date(),
        zonaHoraria: org.zona_horaria
      });

      const systemPrompt = construirSystemPromptWhatsApp({
        organizacionNombre: org.nombre,
        sucursalNombre: sucursal.nombre,
        nivelFormalidad: (org.nivel_formalidad ??
          "PROFESIONAL_CERCANO") as NivelFormalidadBot,
        nivelEmojis: (org.nivel_emojis ?? "NINGUNO") as NivelEmojisBot,
        nombreAsistente: org.nombre_asistente,
        saludoWhatsappPersonalizado: sucursal.saludo_whatsapp_personalizado,
        direccionLocal: sucursal.direccion,
        ciudadLocal: sucursal.ciudad,
        ubicacionMapsUrl: sucursal.ubicacion_maps_url,
        tieneMenuPdf: sucursalTieneCartaParaBot(sucursal),
        aceptaDelivery: sucursal.acepta_delivery,
        aceptaRetiro: sucursal.acepta_retiro,
        emiteFacturaRuc: sucursal.emite_factura_ruc,
        datosTransferencia: sucursal.datos_transferencia,
        horariosAtencionTexto: horariosTexto,
        instruccionesExtraLocal: sucursal.instrucciones_extra_local,
        permiteCancelacionCliente: sucursal.permite_cancelacion_cliente,
        minutosLimiteCancelacion: sucursal.minutos_limite_cancelacion,
        aceptaReservas: sucursal.acepta_reservas,
        capacidadMaximaReservas: sucursal.capacidad_maxima_reservas,
        duracionReservaMin: sucursal.duracion_reserva_min,
        platosDisponibles,
        zonasDelivery: sucursal.zonas_delivery.map((z) => ({
          id: z.id,
          nombreZona: z.nombre_zona,
          costoEnvio: z.costo_envio
        })),
        cliente: cliente
          ? {
              telefono: cliente.telefono,
              nombre: cliente.nombre,
              ultimaDireccion: cliente.ultima_direccion,
              ultimaLat: cliente.ultima_lat,
              ultimaLng: cliente.ultima_lng,
              ruc: cliente.ruc,
              razonSocial: cliente.razon_social
            }
          : {
              telefono: telefonoClean,
              nombre: "Cliente Simulador",
              ultimaDireccion: null,
              ultimaLat: d.lat ?? null,
              ultimaLng: d.lng ?? null,
              ruc: null,
              razonSocial: null
            }
      });

      const userTurnText =
        d.tipo === "UBICACION"
          ? `${d.mensaje} [Pin GPS recibido: lat ${d.lat ?? -25.28219}, lng ${d.lng ?? -57.56312}]`
          : d.mensaje;

      const history: WhatsAppAgentMessage[] = [
        ...(d.historialSandbox ?? []).map((m) => ({
          role: m.role,
          content: m.content
        })),
        { role: "user", content: userTurnText }
      ];

      const toolsEjecutadas: Array<{
        readonly nombre: string;
        readonly duracionMs: number;
        readonly resumenResultado: string;
      }> = [];
      let adjuntoPdfUrl: string | null = null;

      const executeSimulatorTool = async (
        toolName: string,
        args: Record<string, unknown>
      ): Promise<Record<string, unknown>> => {
        const t0 = Date.now();
        let result: Record<string, unknown> = { ok: false };
        let summary = "";

        try {
          switch (toolName) {
            case "buscarCliente": {
              result = {
                ok: true,
                cliente: cliente
                  ? {
                      nombre: cliente.nombre,
                      telefono: cliente.telefono,
                      ultima_direccion: cliente.ultima_direccion,
                      ruc: cliente.ruc,
                      razon_social: cliente.razon_social
                    }
                  : {
                      nombre: "Cliente Simulador",
                      telefono: telefonoClean,
                      ultima_direccion: null
                    }
              };
              summary = `Cliente consultado (${telefonoClean})`;
              break;
            }

            case "actualizarDatosCliente": {
              if (d.modoReal && cliente) {
                cliente = await prisma.cliente.update({
                  where: { id: cliente.id },
                  data: {
                    ...(typeof args["nombre"] === "string" && args["nombre"].trim()
                      ? { nombre: args["nombre"].trim() }
                      : {}),
                    ...(typeof args["ultima_direccion"] === "string" &&
                    args["ultima_direccion"].trim()
                      ? { ultima_direccion: args["ultima_direccion"].trim() }
                      : {}),
                    ...(typeof args["ruc"] === "string" && args["ruc"].trim()
                      ? { ruc: args["ruc"].trim() }
                      : {}),
                    ...(typeof args["razon_social"] === "string" &&
                    args["razon_social"].trim()
                      ? { razon_social: args["razon_social"].trim() }
                      : {})
                  }
                });
              }
              result = { ok: true, guardado: d.modoReal };
              summary = d.modoReal
                ? "Datos del cliente actualizados en BD"
                : "Actualización simulada en modo sandbox";
              break;
            }

            case "consultarMenu": {
              const query =
                typeof args["busqueda"] === "string"
                  ? args["busqueda"].trim().toLowerCase()
                  : "";
              const filtered = query
                ? platosDisponibles.filter(
                    (p) =>
                      p.nombre.toLowerCase().includes(query) ||
                      p.categoria.toLowerCase().includes(query) ||
                      (p.descripcion ?? "").toLowerCase().includes(query)
                  )
                : platosDisponibles;
              result = {
                ok: true,
                total: filtered.length,
                platos: filtered.slice(0, 15).map((p) => ({
                  id: p.id,
                  nombre: p.nombre,
                  categoria: p.categoria,
                  precio: formatGuaranies(p.precioVenta)
                }))
              };
              summary = `${filtered.length} platos consultados desde caché`;
              break;
            }

            case "enviarMenuPDF": {
              const fotosCarta = fotosCartaDesdeJson(sucursal.menu_fotos_json);
              if (sucursal.menu_pdf_url || fotosCarta.length > 0) {
                adjuntoPdfUrl =
                  sucursal.menu_pdf_url ??
                  `/operacion/menu-fotos/${sucursal.id}/${fotosCarta[0]?.archivo ?? ""}`;
                result = {
                  ok: true,
                  enviado: true,
                  pdf_disponible: true
                };
                summary = sucursal.menu_pdf_url
                  ? "Carta PDF adjuntada al chat"
                  : `Carta en fotos adjuntada al chat (${fotosCarta.length})`;
              } else {
                result = {
                  ok: false,
                  enviado: false,
                  mensaje: "Esta sucursal aún no tiene una carta guardada para el bot."
                };
                summary = "Sin carta guardada para el bot en esta sucursal";
              }
              break;
            }

            case "calcularPedido": {
              const rawItems = Array.isArray(args["items"]) ? args["items"] : [];
              const tipoEntrega = (
                typeof args["tipo_entrega"] === "string"
                  ? args["tipo_entrega"]
                  : "DELIVERY"
              ) as TipoEntregaPedido;
              const zonaName =
                typeof args["zona_delivery"] === "string"
                  ? args["zona_delivery"].toLowerCase()
                  : "";
              const zonaMatch = sucursal.zonas_delivery.find((z) =>
                z.nombre_zona.toLowerCase().includes(zonaName)
              );
              const costoDelivery =
                tipoEntrega === "DELIVERY" ? (zonaMatch?.costo_envio ?? 10000) : 0;

              const itemsCalc = rawItems.flatMap((raw) => {
                if (typeof raw !== "object" || raw === null) return [];
                const obj = raw as Record<string, unknown>;
                const pid = String(obj["producto_id"] ?? "");
                const pName = String(obj["nombre"] ?? "").toLowerCase();
                const prod =
                  platosDisponibles.find((p) => p.id === pid) ??
                  platosDisponibles.find((p) =>
                    p.nombre.toLowerCase().includes(pName)
                  );
                if (!prod) return [];
                return [
                  {
                    producto_id: prod.id,
                    nombre: prod.nombre,
                    cantidad: cantidadSegura(obj["cantidad"], 1, MAX_UNIDADES_POR_ITEM),
                    precio_venta: prod.precioVenta,
                    costo_insumo: 0,
                    modificadores: []
                  }
                ];
              });

              const resumen = calcularResumenPedido({
                tipo_entrega: tipoEntrega,
                costo_envio_zona: costoDelivery,
                items: itemsCalc
              });
              result = {
                ok: true,
                subtotal: formatGuaranies(resumen.subtotal),
                delivery: formatGuaranies(resumen.costo_delivery),
                total: formatGuaranies(resumen.total)
              };
              summary = `Total calculado: ${formatGuaranies(resumen.total)}`;
              break;
            }

            case "crearPedido": {
              const rawItems = Array.isArray(args["items"]) ? args["items"] : [];
              const tipoEntrega = (
                typeof args["tipo_entrega"] === "string"
                  ? args["tipo_entrega"]
                  : "DELIVERY"
              ) as TipoEntregaPedido;
              const metodoPago =
                args["metodo_pago"] === "EFECTIVO" ||
                args["metodo_pago"] === "TRANSFERENCIA" ||
                args["metodo_pago"] === "POS_TARJETA"
                  ? args["metodo_pago"]
                  : "EFECTIVO";

              const resolvedDbItems: Array<{
                productoId: string;
                nombre: string;
                cantidad: number;
                precioUnitario: number;
                costoUnitario: number;
              }> = [];

              for (const raw of rawItems) {
                if (typeof raw !== "object" || raw === null) continue;
                const obj = raw as Record<string, unknown>;
                const pid = String(obj["producto_id"] ?? "");
                const pName = String(obj["nombre"] ?? "").toLowerCase();
                const dbProd = await prisma.producto.findFirst({
                  where: {
                    organizacion_id: org.id,
                    sucursal_id: sucursal.id,
                    disponible: true,
                    ...(pid.length > 10
                      ? { id: pid }
                      : { nombre: { contains: pName, mode: "insensitive" } })
                  }
                });
                if (dbProd) {
                  resolvedDbItems.push({
                    productoId: dbProd.id,
                    nombre: dbProd.nombre,
                    cantidad: cantidadSegura(obj["cantidad"], 1, MAX_UNIDADES_POR_ITEM),
                    precioUnitario: dbProd.precio_venta,
                    costoUnitario: dbProd.costo_insumo
                  });
                }
              }

              if (resolvedDbItems.length === 0) {
                result = {
                  ok: false,
                  error: "No se encontraron productos válidos del menú."
                };
                summary = "Sin productos válidos para crear pedido";
                break;
              }

              const costoDeliv =
                tipoEntrega === "DELIVERY"
                  ? (sucursal.zonas_delivery[0]?.costo_envio ?? 10000)
                  : 0;
              const calc = calcularResumenPedido({
                tipo_entrega: tipoEntrega,
                costo_envio_zona: costoDeliv,
                items: resolvedDbItems.map((it) => ({
                  producto_id: it.productoId,
                  nombre: it.nombre,
                  cantidad: it.cantidad,
                  precio_venta: it.precioUnitario,
                  costo_insumo: it.costoUnitario,
                  modificadores: []
                }))
              });

              if (!d.modoReal || !cliente) {
                result = {
                  ok: true,
                  simulado: true,
                  numero_diario: 999,
                  total: formatGuaranies(calc.total),
                  mensaje:
                    "Pedido validado en modo sandbox (activa Modo Real para enviarlo a /caja)."
                };
                summary = `Pedido sandbox validado (${formatGuaranies(calc.total)})`;
                break;
              }

              const lastOrder = await prisma.pedido.findFirst({
                where: { sucursal_id: sucursal.id },
                orderBy: { numero_diario: "desc" }
              });
              const nextNum = (lastOrder?.numero_diario ?? 100) + 1;

              const createdOrder = await prisma.pedido.create({
                data: {
                  organizacion_id: org.id,
                  sucursal_id: sucursal.id,
                  cliente_id: cliente.id,
                  numero_diario: nextNum,
                  canal: "WHATSAPP",
                  tipo_entrega: tipoEntrega,
                  estado: "NUEVO",
                  subtotal: calc.subtotal,
                  costo_delivery: calc.costo_delivery,
                  total: calc.total,
                  ganancia_estimada: calc.ganancia_estimada,
                  metodo_pago: metodoPago,
                  pagado: false,
                  notas_generales:
                    typeof args["direccion_entrega"] === "string"
                      ? `Entrega: ${args["direccion_entrega"]}`
                      : "Creado desde Simulador de Chat",
                  items: {
                    create: calc.items.map((it) => ({
                      organizacion_id: org.id,
                      sucursal_id: sucursal.id,
                      producto_id: it.producto_id,
                      cantidad: it.cantidad,
                      precio_unitario: it.precio_unitario,
                      costo_unitario: it.costo_unitario_snapshot,
                      costo_unitario_snapshot: it.costo_unitario_snapshot,
                      modificadores_json: it.modificadores_json,
                      subtotal: it.subtotal,
                      notas: it.notas
                    }))
                  }
                }
              });

              emitBranchRealtimeEvent({
                event: "pedido:nuevo",
                organizacionId: org.id,
                sucursalId: sucursal.id,
                data: {
                  pedidoId: createdOrder.id,
                  numeroDiario: createdOrder.numero_diario,
                  canal: "WHATSAPP"
                }
              });

              result = {
                ok: true,
                pedido_id: createdOrder.id,
                numero_diario: createdOrder.numero_diario,
                total: formatGuaranies(createdOrder.total)
              };
              summary = `Pedido REAL #${createdOrder.numero_diario} enviado a /caja (${formatGuaranies(createdOrder.total)})`;
              break;
            }

            case "consultarDisponibilidadReserva": {
              const fechaIso =
                typeof args["fecha_hora_iso"] === "string"
                  ? args["fecha_hora_iso"]
                  : new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
              const cant = cantidadSegura(args["cantidad_personas"], 2, MAX_PERSONAS_RESERVA);
              const fechaInicio = new Date(fechaIso);
              const existingReservas = await prisma.reserva.findMany({
                where: {
                  organizacion_id: org.id,
                  sucursal_id: sucursal.id,
                  estado: { in: ["PENDIENTE", "CONFIRMADA", "SENTADA"] }
                }
              });
              const disp = verificarDisponibilidadReserva(
                existingReservas.map((r) => ({
                  id: r.id,
                  fecha_hora_inicio: r.fecha_hora_inicio,
                  fecha_hora_fin: r.fecha_hora_fin,
                  cantidad_personas: r.cantidad_personas,
                  estado: r.estado
                })),
                [] as BloqueOcupadoExternoInput[],
                {
                  fecha_hora_inicio: fechaInicio,
                  cantidad_personas: cant
                },
                {
                  acepta_reservas: sucursal.acepta_reservas,
                  capacidad_maxima_reservas: sucursal.capacidad_maxima_reservas,
                  duracion_reserva_min: sucursal.duracion_reserva_min,
                  horarios_reserva_json:
                    (sucursal.horarios_reserva_json as HorariosReservaConfig | null) ??
                    DEFAULT_HORARIOS_RESERVA,
                  zona_horaria: org.zona_horaria
                }
              );
              result = {
                ok: disp.disponible,
                disponible: disp.disponible,
                cupos_disponibles: disp.cuposRestantesDespues,
                mensaje: disp.mensaje
              };
              summary = disp.disponible
                ? `Cupo disponible (${disp.cuposRestantesDespues} lugares libres)`
                : `Sin cupo: ${disp.mensaje}`;
              break;
            }

            case "crearReserva": {
              const fechaIso =
                typeof args["fecha_hora_iso"] === "string"
                  ? args["fecha_hora_iso"]
                  : new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
              const cant = cantidadSegura(args["cantidad_personas"], 2, MAX_PERSONAS_RESERVA);
              const nombreRes =
                typeof args["nombre_cliente"] === "string" &&
                args["nombre_cliente"].trim()
                  ? args["nombre_cliente"].trim()
                  : cliente?.nombre ?? "Cliente Simulador";
              const fechaInicio = new Date(fechaIso);
              const fechaFin = new Date(
                fechaInicio.getTime() + sucursal.duracion_reserva_min * 60000
              );

              if (!d.modoReal) {
                result = {
                  ok: true,
                  simulado: true,
                  mensaje: `Reserva sandbox validada para ${nombreRes} (${cant} personas).`
                };
                summary = `Reserva sandbox validada (${cant} pers.)`;
                break;
              }

              const createdRes = await withDistributedResourceLock(
                env,
                getReservationLockRedisKey(sucursal.id, fechaInicio),
                4000,
                async () =>
                  prisma.reserva.create({
                    data: {
                      organizacion_id: org.id,
                      sucursal_id: sucursal.id,
                      cliente_id: cliente?.id ?? null,
                      nombre_cliente: nombreRes,
                      telefono_cliente: telefonoClean,
                      cantidad_personas: cant,
                      fecha_hora_inicio: fechaInicio,
                      fecha_hora_fin: fechaFin,
                      zona_o_mesa:
                        typeof args["zona_o_mesa"] === "string"
                          ? args["zona_o_mesa"]
                          : "Salón Principal",
                      canal: "WHATSAPP",
                      estado: "CONFIRMADA",
                      notas: "Creada desde Simulador de Chat en Vivo"
                    }
                  })
              );

              result = {
                ok: true,
                reserva_id: createdRes.id,
                mensaje: `Reserva confirmada para ${nombreRes} (${cant} personas).`
              };
              summary = `Reserva REAL creada (${cant} pers.)`;
              break;
            }

            case "derivarACajaHumano": {
              const motivo =
                typeof args["motivo"] === "string" && args["motivo"].trim()
                  ? args["motivo"].trim()
                  : "Consulta fuera del alcance del bot";
              const resumenConsulta =
                typeof args["resumen_consulta"] === "string" &&
                args["resumen_consulta"].trim()
                  ? args["resumen_consulta"].trim()
                  : d.mensaje.slice(0, 220);

              if (d.modoReal && conversacionId) {
                await prisma.conversacion.update({
                  where: { id: conversacionId },
                  data: { requiere_atencion_humana: true }
                });
                await setBotPauseState(
                  env,
                  conversacionId,
                  sucursal.id,
                  telefonoClean,
                  true
                );
              }

              // Disparar alerta en tiempo real a la Terminal de Caja (/caja)
              emitBranchRealtimeEvent({
                event: "chat:alerta_humana",
                organizacionId: org.id,
                sucursalId: sucursal.id,
                data: {
                  conversacionId: conversacionId ?? `sim_${Date.now()}`,
                  clienteNombre: cliente?.nombre ?? "Cliente Simulador",
                  telefono: telefonoClean,
                  motivo,
                  resumenConsulta,
                  esSimulacion: !d.modoReal
                }
              });

              result = {
                ok: true,
                derivado_a_caja: true,
                bot_pausado: true,
                instruccion_final:
                  'Responde ÚNICAMENTE con "Un segundo, ya te confirmo." (o "Un segundo, ya se lo confirmo." si usás trato formal) y no agregues nada más.'
              };
              summary = d.modoReal
                ? `Alerta REAL enviada a /caja y bot pausado: ${motivo}`
                : `Alerta disparada a /caja (sandbox): ${motivo}`;
              break;
            }

            case "enviarUbicacionLocal": {
              const direccionTexto = [sucursal.direccion, sucursal.ciudad]
                .filter(Boolean)
                .join(", ");
              const mapsUrl = esLinkDeMapasSeguro(sucursal.ubicacion_maps_url?.trim() ?? "")
                ? (sucursal.ubicacion_maps_url ?? "").trim()
                : direccionTexto
                  ? `https://maps.google.com/?q=${encodeURIComponent(
                      `${org.nombre} ${sucursal.nombre} ${direccionTexto}`
                    )}`
                  : "";
              if (!direccionTexto && !mapsUrl) {
                result = {
                  ok: false,
                  mensaje: "Dirección no configurada en esta sucursal."
                };
                summary = "Sin dirección configurada en la sucursal";
                break;
              }
              result = {
                ok: true,
                direccion: direccionTexto || sucursal.nombre,
                google_maps_url: mapsUrl
              };
              summary = `Ubicación del local enviada (${direccionTexto || "Google Maps"})`;
              break;
            }

            default: {
              result = { ok: false, error: "Herramienta no soportada en simulador." };
              summary = "Herramienta no reconocida";
            }
          }
        } catch (err) {
          result = {
            ok: false,
            error:
              err instanceof Error ? err.message : "Error ejecutando herramienta."
          };
          summary = "Error controlado en herramienta";
        }

        toolsEjecutadas.push({
          nombre: toolName,
          duracionMs: Date.now() - t0,
          resumenResultado: summary
        });
        return result;
      };

      const agentRes = await deps.whatsappAgentClient.runWhatsAppAgent({
        systemPrompt,
        history,
        tools: getAgentToolsDefinition(),
        executeTool: executeSimulatorTool
      });

      const emojiRegex = /\p{Extended_Pictographic}/gu;
      const emojisAntes = (agentRes.replyText.match(emojiRegex) ?? []).length;
      const nivelEmojis = (org.nivel_emojis ?? "NINGUNO") as NivelEmojisBot;
      const respuestaLimpia = sanitizarRespuestaHumana(
        agentRes.replyText,
        nivelEmojis
      );
      const emojisDespues = (respuestaLimpia.match(emojiRegex) ?? []).length;
      const emojisFiltrados = Math.max(0, emojisAntes - emojisDespues);

      // Audio de prueba opcional si modo_audio_whatsapp !== SOLO_TEXTO y ElevenLabs está configurado
      let audioPreviewBase64: string | null = null;
      if (
        (org.modo_audio_whatsapp ?? "ESPEJO_AUDIO") !== "SOLO_TEXTO" &&
        puedeUsarAudioWhatsApp(resolverCapacidadesPlan(org, globalVoiceCfg))
      ) {
        const preview = await deps.elevenLabsClient.createVoicePreview(
          resolvedVoice.voiceId,
          respuestaLimpia.slice(0, 280),
          resolvedVoice
        );
        if (preview.usedElevenLabs && preview.audioBase64) {
          audioPreviewBase64 = preview.audioBase64;
        }
      }

      if (d.modoReal && conversacionId) {
        await prisma.mensajeConversacion.create({
          data: {
            organizacion_id: org.id,
            sucursal_id: sucursal.id,
            conversacion_id: conversacionId,
            direccion: "SALIENTE_IA",
            tipo: "TEXTO",
            contenido_texto: respuestaLimpia
          }
        });
      }

      return reply.send({
        status: "ok",
        openaiConfigurado: true,
        avisoConfiguracion: null,
        respuesta: respuestaLimpia,
        adjuntoPdfUrl,
        audioPreviewBase64,
        modoReal: d.modoReal,
        inspector: {
          toolsEjecutadas,
          latenciaTotalMs: Date.now() - startedAtMs,
          emojisFiltrados,
          vozResuelta: vozResueltaLabel
        }
      });
    }
  );
}
