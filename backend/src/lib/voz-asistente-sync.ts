import {
  construirSystemPromptVoz,
  resolverCapacidadesPlan,
  resolverVozActiva,
  type CapacidadesPlanResueltas,
  type NivelFormalidadBot,
  type VozActivaResuelta
} from "@voxly/logica";
import { textoHorariosParaBot } from "@voxly/logica";
import type {
  SyncVoiceAssistantResult,
  VapiTelephonyClient
} from "@voxly/apis";
import type { AppEnv } from "../config/env.js";
import { buildVoiceTelephonyTools } from "../routes/voz-llamadas.js";
import { getOrCreateGlobalVoiceConfig } from "./concurrency-locks.js";
import { getCachedBranchMenu } from "./menu-cache.js";
import { getPrismaClient } from "./prisma.js";
import { sucursalTieneCartaParaBot } from "./archivos-restaurante.js";

export interface SincronizacionAsistenteVoz {
  readonly organizacionId: string;
  readonly sync: SyncVoiceAssistantResult;
  readonly vozResuelta: VozActivaResuelta;
  readonly capacidades: CapacidadesPlanResueltas;
}

/**
 * Construye el prompt + voz (con estilo) de UNA sucursal y lo sincroniza con el asistente de Vapi.
 * Cada restaurante se presenta siempre con SU nombre (organización + sucursal) y su saludo configurado.
 */
export async function sincronizarAsistenteVozSucursal(
  env: AppEnv,
  vapiClient: VapiTelephonyClient,
  sucursalId: string
): Promise<SincronizacionAsistenteVoz | null> {
  const prisma = getPrismaClient();
  const [sucursal, globalCfg] = await Promise.all([
    prisma.sucursal.findUnique({
      where: { id: sucursalId },
      include: {
        organizacion: { include: { voz_catalogo: true } },
        zonas_delivery: { orderBy: { costo_envio: "asc" } }
      }
    }),
    getOrCreateGlobalVoiceConfig()
  ]);
  if (!sucursal) return null;

  const org = sucursal.organizacion;
  const capacidades = resolverCapacidadesPlan(org, globalCfg);
  const vozResuelta = resolverVozActiva(
    org,
    sucursal,
    globalCfg,
    env.VOXLY_DEFAULT_VOICE_ID
  );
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

  const systemPrompt = construirSystemPromptVoz({
    organizacionNombre: org.nombre,
    sucursalNombre: sucursal.nombre,
    nivelFormalidad: (org.nivel_formalidad ??
      "PROFESIONAL_CERCANO") as NivelFormalidadBot,
    estiloVoz: vozResuelta.estilo,
    nombreAsistente: org.nombre_asistente,
    saludoVozPersonalizado: sucursal.saludo_voz_personalizado,
    despedidaVozPersonalizada: sucursal.despedida_voz_personalizada,
    telefonoEmergencia: sucursal.telefono_emergencia,
    tieneMenuPdf: sucursalTieneCartaParaBot(sucursal),
    aceptaDelivery: sucursal.acepta_delivery,
    aceptaRetiro: sucursal.acepta_retiro,
    emiteFacturaRuc: sucursal.emite_factura_ruc,
    datosTransferencia: sucursal.datos_transferencia,
    horariosAtencionTexto: textoHorariosParaBot(sucursal.horarios_atencion_json),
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
  });

  const tools = buildVoiceTelephonyTools({
    puentePdf: sucursal.puente_pdf_en_llamada,
    puenteGps: sucursal.puente_gps_en_llamada,
    puenteResumen: sucursal.puente_resumen_alias_whatsapp
  });

  const webhookUrl = new URL(
    "/api/webhooks/voz",
    env.BACKEND_PUBLIC_URL
  ).toString();

  const sync = await vapiClient.syncAssistant({
    organizacion: { id: org.id, nombre: org.nombre },
    sucursal: {
      id: sucursal.id,
      nombre: sucursal.nombre,
      vapiAssistantId: sucursal.vapi_assistant_id,
      telefonoEmergencia: sucursal.telefono_emergencia,
      saludoVozPersonalizado: sucursal.saludo_voz_personalizado,
      despedidaVozPersonalizada: sucursal.despedida_voz_personalizada
    },
    voiceConfig: {
      voiceId: vozResuelta.voiceId,
      estabilidad: vozResuelta.estabilidad,
      similitud: vozResuelta.similitud,
      velocidad: vozResuelta.velocidad,
      expresividad: vozResuelta.expresividad
    },
    systemPrompt,
    webhookUrl,
    webhookSecret: env.VAPI_WEBHOOK_SECRET,
    tools
  });

  if (sync.synced && sync.assistantId) {
    await prisma.sucursal.update({
      where: { id: sucursal.id },
      data: { vapi_assistant_id: sync.assistantId }
    });
  }

  return { organizacionId: org.id, sync, vozResuelta, capacidades };
}

/**
 * Re-sincroniza (best-effort) todas las sucursales de una organización que ya tienen asistente
 * en Vapi, para que un cambio de voz o estilo se aplique también a asistentes estáticos.
 */
export async function resincronizarAsistentesOrganizacion(
  env: AppEnv,
  vapiClient: VapiTelephonyClient,
  organizacionId: string,
  log?: { warn: (obj: unknown, msg?: string) => void }
): Promise<void> {
  if (vapiClient.getMissingEnvKeys().length > 0) return;
  const prisma = getPrismaClient();
  const sucursales = await prisma.sucursal.findMany({
    where: { organizacion_id: organizacionId, vapi_assistant_id: { not: null } },
    select: { id: true }
  });
  for (const s of sucursales) {
    try {
      await sincronizarAsistenteVozSucursal(env, vapiClient, s.id);
    } catch (error) {
      log?.warn(
        {
          sucursalId: s.id,
          err: error instanceof Error ? error.message : "desconocido"
        },
        "No se pudo re-sincronizar el asistente de voz"
      );
    }
  }
}
