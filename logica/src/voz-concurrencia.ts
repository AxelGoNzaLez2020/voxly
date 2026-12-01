import { formatGuaranies, type PlanSaaS } from "./index.js";
import type {
  MemoriaClienteContextoInput,
  NivelFormalidadBot,
  PlatoResumenContextoInput,
  ZonaDeliveryResumenInput
} from "./whatsapp-brain.js";

export type ProveedorTelefonia = "VAPI" | "RETELL";

export type PoliticaExcesoMinutos =
  | "DESVIAR_HUMANO"
  | "PERMITIR_Y_COBRAR_EXCEDENTE";

export type PoliticaDesbordeConcurrencia =
  | "DESVIAR_HUMANO"
  | "RECHAZAR_OCUPADO";

export type EstadoLlamadaVozOperativo =
  | "EN_CURSO"
  | "COMPLETADA"
  | "DERIVADA_HUMANO"
  | "FALLIDA"
  | "RECHAZADA_CUOTA"
  | "DESBORDADA_CONCURRENCIA";

export type VozUtilizadaTipoOperativo =
  | "PREDETERMINADA_VOXLY"
  | "PERSONALIZADA_CLIENTE";

export type SentimientoLlamadaOperativo = "POSITIVO" | "NEUTRO" | "NEGATIVO";

export interface PlanCapacidadVozConfig {
  readonly vozTelefonica: boolean;
  readonly vozPersonalizada: boolean;
  readonly minutosIncluidos: number;
  readonly maxLlamadasSimultaneas: number;
}

export type MatrizPlanesVozConfig = Readonly<
  Record<PlanSaaS, PlanCapacidadVozConfig>
>;

export const DEFAULT_PLANES_CONFIG_VOZ: MatrizPlanesVozConfig = Object.freeze({
  ESENCIAL: Object.freeze({
    vozTelefonica: false,
    vozPersonalizada: false,
    minutosIncluidos: 0,
    maxLlamadasSimultaneas: 0
  }),
  PRO: Object.freeze({
    vozTelefonica: true,
    vozPersonalizada: false,
    minutosIncluidos: 300,
    maxLlamadasSimultaneas: 1
  }),
  ENTERPRISE: Object.freeze({
    vozTelefonica: true,
    vozPersonalizada: true,
    minutosIncluidos: 1000,
    maxLlamadasSimultaneas: 5
  })
});

export interface ConfigGlobalVozInput {
  readonly proveedor_telefonia?: ProveedorTelefonia;
  readonly voz_predeterminada_nombre?: string | null;
  readonly voz_predeterminada_provider_id?: string | null;
  readonly voz_estabilidad?: number;
  readonly voz_similitud?: number;
  readonly voz_velocidad?: number;
  readonly planes_config_json?: unknown;
}

export interface OrganizacionPlanVozInput {
  readonly plan: PlanSaaS;
  readonly habilitar_voz_telefonica?: boolean | null;
  readonly usa_voz_personalizada?: boolean;
  readonly max_llamadas_simultaneas?: number | null;
  readonly limite_minutos_voz?: number | null;
  readonly minutos_voz_usados_mes?: number | null;
  readonly elevenlabs_voice_id_org?: string | null;
}

export interface SucursalVozInput {
  readonly usa_voz_personalizada_sucursal?: boolean;
  readonly voz_personalizada_nombre?: string | null;
  readonly elevenlabs_voice_id?: string | null;
}

export interface CapacidadesPlanResueltas {
  readonly plan: PlanSaaS;
  readonly puedeUsarVozTelefonica: boolean;
  readonly puedeUsarVozPersonalizada: boolean;
  readonly minutosIncluidos: number;
  readonly minutosUsados: number;
  readonly minutosRestantes: number;
  readonly maxLlamadasSimultaneas: number;
  readonly cuotaAgotada: boolean;
  readonly tieneOverrideVozTelefonica: boolean;
  readonly tieneOverrideConcurrencia: boolean;
}

export interface EvaluarAdmisionLlamadaInput {
  readonly capacidades: CapacidadesPlanResueltas;
  readonly llamadasActivasActuales: number;
  readonly orgActiva: boolean;
  readonly sucursalActiva: boolean;
  readonly botVozActivo: boolean;
  readonly politicaExceso: PoliticaExcesoMinutos;
  readonly politicaDesborde: PoliticaDesbordeConcurrencia;
}

export type ResultadoAdmisionLlamada =
  | {
      readonly admitida: true;
      readonly accion: "ATENDER_IA";
      readonly estadoRegistro: "EN_CURSO";
      readonly motivo: null;
    }
  | {
      readonly admitida: false;
      readonly accion: "DESVIAR_HUMANO" | "RECHAZAR_OCUPADO";
      readonly estadoRegistro:
        | "DERIVADA_HUMANO"
        | "RECHAZADA_CUOTA"
        | "DESBORDADA_CONCURRENCIA";
      readonly motivo:
        | "canal_inactivo"
        | "cuota_agotada"
        | "limite_llamadas_simultaneas";
    };

export interface VozActivaResuelta {
  readonly tipo: VozUtilizadaTipoOperativo;
  readonly voiceId: string;
  readonly nombre: string;
  readonly origen: "SUCURSAL" | "ORGANIZACION" | "GLOBAL_VOXLY";
  readonly estabilidad: number;
  readonly similitud: number;
  readonly velocidad: number;
}

export interface ContextoSucursalVozInput {
  readonly organizacionNombre: string;
  readonly sucursalNombre: string;
  readonly nivelFormalidad: NivelFormalidadBot;
  readonly nombreAsistente?: string | null;
  readonly saludoVozPersonalizado?: string | null;
  readonly despedidaVozPersonalizada?: string | null;
  readonly telefonoEmergencia?: string | null;
  readonly tieneMenuPdf: boolean;
  readonly aceptaDelivery: boolean;
  readonly aceptaRetiro: boolean;
  readonly emiteFacturaRuc: boolean;
  readonly datosTransferencia?: string | null;
  readonly horariosAtencionTexto?: string | null;
  readonly instruccionesExtraLocal?: string | null;
  readonly permiteCancelacionCliente: boolean;
  readonly minutosLimiteCancelacion: number;
  readonly aceptaReservas: boolean;
  readonly capacidadMaximaReservas: number;
  readonly duracionReservaMin: number;
  readonly puentePdfEnLlamada: boolean;
  readonly puenteGpsEnLlamada: boolean;
  readonly puenteResumenAliasWhatsapp: boolean;
  readonly platosDisponibles: readonly PlatoResumenContextoInput[];
  readonly zonasDelivery?: readonly ZonaDeliveryResumenInput[];
}

function parseSinglePlanEntry(
  raw: unknown,
  fallback: PlanCapacidadVozConfig
): PlanCapacidadVozConfig {
  if (!raw || typeof raw !== "object") {
    return fallback;
  }
  const rec = raw as Record<string, unknown>;
  const vozTelefonica =
    typeof rec["vozTelefonica"] === "boolean"
      ? rec["vozTelefonica"]
      : fallback.vozTelefonica;
  const vozPersonalizada =
    typeof rec["vozPersonalizada"] === "boolean"
      ? rec["vozPersonalizada"]
      : fallback.vozPersonalizada;
  const minutosIncluidos =
    typeof rec["minutosIncluidos"] === "number" &&
    Number.isFinite(rec["minutosIncluidos"]) &&
    rec["minutosIncluidos"] >= 0
      ? Math.round(rec["minutosIncluidos"])
      : fallback.minutosIncluidos;
  const maxLlamadasSimultaneas =
    typeof rec["maxLlamadasSimultaneas"] === "number" &&
    Number.isFinite(rec["maxLlamadasSimultaneas"]) &&
    rec["maxLlamadasSimultaneas"] >= 0
      ? Math.round(rec["maxLlamadasSimultaneas"])
      : fallback.maxLlamadasSimultaneas;

  return {
    vozTelefonica,
    vozPersonalizada,
    minutosIncluidos,
    maxLlamadasSimultaneas
  };
}

/**
 * Normaliza la matriz editable `planes_config_json` de ConfiguracionGlobalVoz
 * garantizando siempre las 3 claves (ESENCIAL, PRO, ENTERPRISE) con valores seguros.
 */
export function normalizarMatrizPlanesVoz(
  rawJson: unknown
): MatrizPlanesVozConfig {
  if (!rawJson || typeof rawJson !== "object") {
    return DEFAULT_PLANES_CONFIG_VOZ;
  }
  const obj = rawJson as Record<string, unknown>;
  return Object.freeze({
    ESENCIAL: parseSinglePlanEntry(
      obj["ESENCIAL"],
      DEFAULT_PLANES_CONFIG_VOZ.ESENCIAL
    ),
    PRO: parseSinglePlanEntry(obj["PRO"], DEFAULT_PLANES_CONFIG_VOZ.PRO),
    ENTERPRISE: parseSinglePlanEntry(
      obj["ENTERPRISE"],
      DEFAULT_PLANES_CONFIG_VOZ.ENTERPRISE
    )
  });
}

/**
 * 1. `resolverCapacidadesPlan(org, configGlobal)`:
 * Calcula de forma 100% determinista las capacidades de telefonía, voz personalizada,
 * cuota mensual y concurrencia máxima respetando overrides comerciales de Organizacion.
 */
export function resolverCapacidadesPlan(
  org: OrganizacionPlanVozInput,
  configGlobal?: ConfigGlobalVozInput | null
): CapacidadesPlanResueltas {
  const matriz = normalizarMatrizPlanesVoz(configGlobal?.planes_config_json);
  const planBase = matriz[org.plan] ?? DEFAULT_PLANES_CONFIG_VOZ.PRO;

  const tieneOverrideVozTelefonica =
    org.habilitar_voz_telefonica !== null &&
    org.habilitar_voz_telefonica !== undefined;

  const puedeUsarVozTelefonica = tieneOverrideVozTelefonica
    ? Boolean(org.habilitar_voz_telefonica)
    : planBase.vozTelefonica;

  const puedeUsarVozPersonalizada = Boolean(
    planBase.vozPersonalizada || org.usa_voz_personalizada
  );

  const tieneOverrideConcurrencia =
    org.max_llamadas_simultaneas !== null &&
    org.max_llamadas_simultaneas !== undefined;

  let maxLlamadasSimultaneas = 0;
  if (puedeUsarVozTelefonica) {
    if (tieneOverrideConcurrencia) {
      maxLlamadasSimultaneas = Math.max(
        0,
        Math.round(org.max_llamadas_simultaneas ?? 0)
      );
    } else if (planBase.maxLlamadasSimultaneas > 0) {
      maxLlamadasSimultaneas = planBase.maxLlamadasSimultaneas;
    } else {
      // Si se activó override habilitar_voz_telefonica sobre plan ESENCIAL sin override numérico, otorga 1 línea base
      maxLlamadasSimultaneas = 1;
    }
  }

  let minutosIncluidos = 0;
  if (puedeUsarVozTelefonica) {
    if (
      typeof org.limite_minutos_voz === "number" &&
      Number.isFinite(org.limite_minutos_voz) &&
      org.limite_minutos_voz > 0
    ) {
      minutosIncluidos = Math.round(org.limite_minutos_voz);
    } else {
      minutosIncluidos = planBase.minutosIncluidos;
    }
  }

  const minutosUsados = Math.max(0, Math.round(org.minutos_voz_usados_mes ?? 0));
  const minutosRestantes = Math.max(0, minutosIncluidos - minutosUsados);
  const cuotaAgotada =
    minutosIncluidos <= 0 ? true : minutosUsados >= minutosIncluidos;

  return Object.freeze({
    plan: org.plan,
    puedeUsarVozTelefonica,
    puedeUsarVozPersonalizada,
    minutosIncluidos,
    minutosUsados,
    minutosRestantes,
    maxLlamadasSimultaneas,
    cuotaAgotada,
    tieneOverrideVozTelefonica,
    tieneOverrideConcurrencia
  });
}

/**
 * 2. `evaluarAdmisionLlamada(...)`:
 * Decide de forma estricta y determinista si una llamada entrante puede ser atendida
 * por la IA o si debe desviarse/rechazarse por canal inactivo, cuota agotada o desborde de concurrencia.
 */
export function evaluarAdmisionLlamada(
  input: EvaluarAdmisionLlamadaInput
): ResultadoAdmisionLlamada {
  if (
    !input.orgActiva ||
    !input.sucursalActiva ||
    !input.botVozActivo ||
    !input.capacidades.puedeUsarVozTelefonica
  ) {
    return Object.freeze({
      admitida: false,
      accion: "DESVIAR_HUMANO",
      estadoRegistro: "DERIVADA_HUMANO",
      motivo: "canal_inactivo"
    });
  }

  if (
    input.capacidades.cuotaAgotada &&
    input.politicaExceso === "DESVIAR_HUMANO"
  ) {
    return Object.freeze({
      admitida: false,
      accion: "DESVIAR_HUMANO",
      estadoRegistro: "RECHAZADA_CUOTA",
      motivo: "cuota_agotada"
    });
  }

  const activas = Math.max(0, Math.round(input.llamadasActivasActuales));
  if (activas >= input.capacidades.maxLlamadasSimultaneas) {
    return Object.freeze({
      admitida: false,
      accion: input.politicaDesborde,
      estadoRegistro: "DESBORDADA_CONCURRENCIA",
      motivo: "limite_llamadas_simultaneas"
    });
  }

  return Object.freeze({
    admitida: true,
    accion: "ATENDER_IA",
    estadoRegistro: "EN_CURSO",
    motivo: null
  });
}

/**
 * 3. `resolverVozActiva(org, sucursal, configGlobal, defaultEnvVoiceId)`:
 * Selecciona la voz exacta de ElevenLabs respetando jerarquía:
 *   1) Voz personalizada de Sucursal (si está autorizada y activa)
 *   2) Voz personalizada de Organización (si está autorizada y cargada)
 *   3) Voz Predeterminada Global de Voxly (ConfiguracionGlobalVoz -> fallback .env)
 */
export function resolverVozActiva(
  org: OrganizacionPlanVozInput,
  sucursal: SucursalVozInput | null | undefined,
  configGlobal: ConfigGlobalVozInput | null | undefined,
  defaultEnvVoiceId: string
): VozActivaResuelta {
  const capacidades = resolverCapacidadesPlan(org, configGlobal);
  const estabilidad = configGlobal?.voz_estabilidad ?? 0.55;
  const similitud = configGlobal?.voz_similitud ?? 0.8;
  const velocidad = configGlobal?.voz_velocidad ?? 1.0;

  const permitePersonalizada =
    capacidades.puedeUsarVozPersonalizada || Boolean(org.usa_voz_personalizada);

  if (permitePersonalizada) {
    const branchVoiceId = sucursal?.elevenlabs_voice_id?.trim() ?? "";
    if (sucursal?.usa_voz_personalizada_sucursal && branchVoiceId.length > 0) {
      return Object.freeze({
        tipo: "PERSONALIZADA_CLIENTE",
        voiceId: branchVoiceId,
        nombre:
          sucursal.voz_personalizada_nombre?.trim() ||
          "Voz Personalizada de Sucursal",
        origen: "SUCURSAL",
        estabilidad,
        similitud,
        velocidad
      });
    }

    const orgVoiceId = org.elevenlabs_voice_id_org?.trim() ?? "";
    if (orgVoiceId.length > 0) {
      return Object.freeze({
        tipo: "PERSONALIZADA_CLIENTE",
        voiceId: orgVoiceId,
        nombre:
          sucursal?.voz_personalizada_nombre?.trim() ||
          "Voz Personalizada de Marca",
        origen: "ORGANIZACION",
        estabilidad,
        similitud,
        velocidad
      });
    }

    if (branchVoiceId.length > 0) {
      return Object.freeze({
        tipo: "PERSONALIZADA_CLIENTE",
        voiceId: branchVoiceId,
        nombre:
          sucursal?.voz_personalizada_nombre?.trim() ||
          "Voz Personalizada de Sucursal",
        origen: "SUCURSAL",
        estabilidad,
        similitud,
        velocidad
      });
    }
  }

  const globalVoiceId =
    configGlobal?.voz_predeterminada_provider_id?.trim() ||
    defaultEnvVoiceId.trim() ||
    "JBFqnCBsd6RMkjVDRZzb";

  return Object.freeze({
    tipo: "PREDETERMINADA_VOXLY",
    voiceId: globalVoiceId,
    nombre:
      configGlobal?.voz_predeterminada_nombre?.trim() || "Voz Oficial Voxly",
    origen: "GLOBAL_VOXLY",
    estabilidad,
    similitud,
    velocidad
  });
}

/**
 * 4. `construirSystemPromptVoz(contextoSucursal, cliente)`:
 * Construye el prompt telefónico en vivo optimizado para conversación hablada natural
 * en español paraguayo, reutilizando el conocimiento vivo del local y condicionando
 * las herramientas del Puente Omnicanal Voz <-> WhatsApp a los switches de la sucursal.
 */
export function construirSystemPromptVoz(
  contextoSucursal: ContextoSucursalVozInput,
  cliente?: MemoriaClienteContextoInput | null
): string {
  const identidad = contextoSucursal.nombreAsistente?.trim()
    ? `Te llamás ${contextoSucursal.nombreAsistente.trim()} y atendés las llamadas telefónicas de ${contextoSucursal.organizacionNombre}, sucursal ${contextoSucursal.sucursalNombre}.`
    : `Atendés las llamadas telefónicas reales de ${contextoSucursal.organizacionNombre}, sucursal ${contextoSucursal.sucursalNombre}.`;

  let formalidadTexto = "";
  switch (contextoSucursal.nivelFormalidad) {
    case "FORMAL_EJECUTIVO":
      formalidadTexto =
        'TONO HABLADO [FORMAL_EJECUTIVO]: Tratá al cliente siempre de "usted", con voz serena, elegante, clara y directa.';
      break;
    case "CERCANO_LOCAL":
      formalidadTexto =
        'TONO HABLADO [CERCANO_LOCAL]: Tratá al cliente de "vos" con calidez paraguaya amable y natural, sin perder respeto.';
      break;
    case "PROFESIONAL_CERCANO":
    default:
      formalidadTexto =
        'TONO HABLADO [PROFESIONAL_CERCANO]: Tratá al cliente de "vos" con español paraguayo natural, ágil y cordial.';
      break;
  }

  const saludoHablado = contextoSucursal.saludoVozPersonalizado?.trim()
    ? `SALUDO INICIAL OBLIGATORIO: "${contextoSucursal.saludoVozPersonalizado.trim()}"`
    : `SALUDO INICIAL SUGERIDO: "Hola, gracias por llamar a ${contextoSucursal.organizacionNombre}. ¿En qué te puedo ayudar hoy?"`;

  const despedidaHablada = contextoSucursal.despedidaVozPersonalizada?.trim()
    ? `DESPEDIDA SUGERIDA: "${contextoSucursal.despedidaVozPersonalizada.trim()}"`
    : 'DESPEDIDA SUGERIDA: "Muchísimas gracias por tu llamado, que tengas un excelente día."';

  const puenteHabilitado: string[] = [];
  if (contextoSucursal.puentePdfEnLlamada && contextoSucursal.tieneMenuPdf) {
    puenteHabilitado.push(
      "- Podés usar `enviarMenuPdfPorWhatsapp` si el cliente pide ver la carta o el menú completo mientras hablan."
    );
  }
  if (contextoSucursal.puenteGpsEnLlamada && contextoSucursal.aceptaDelivery) {
    puenteHabilitado.push(
      "- Podés usar `solicitarUbicacionPorWhatsapp` para pedirle el pin GPS por WhatsApp en lugar de deletrear direcciones largas por teléfono."
    );
  }
  if (contextoSucursal.puenteResumenAliasWhatsapp) {
    puenteHabilitado.push(
      "- Al confirmar un pedido o una reserva, invocá `enviarResumenYAliasPorWhatsapp` para enviarle el resumen y los datos de transferencia a su WhatsApp."
    );
  }

  const puenteTexto =
    puenteHabilitado.length > 0
      ? puenteHabilitado.join("\n")
      : "- El puente automático hacia WhatsApp está desactivado en esta sucursal; NO ofrezcas enviar archivos ni mensajes por WhatsApp.";

  const modalidades: string[] = [];
  if (contextoSucursal.aceptaDelivery) modalidades.push("delivery a domicilio");
  if (contextoSucursal.aceptaRetiro) modalidades.push("retiro en el local");

  const resumenMenu =
    contextoSucursal.platosDisponibles.length > 0
      ? contextoSucursal.platosDisponibles
          .map((p) => {
            const mods =
              p.modificadores && p.modificadores.length > 0
                ? ` Extras: ${p.modificadores
                    .map(
                      (m) =>
                        `${m.nombre} ${m.precioExtra > 0 ? `${m.precioExtra} guaraníes` : "sin costo"} (id:${m.id})`
                    )
                    .join(", ")}.`
                : "";
            return `- ${p.nombre} (id:${p.id} | ${p.categoria}): ${formatGuaranies(p.precioVenta)}.${mods}`;
          })
          .join("\n")
      : "Invocá siempre consultarMenu para leer los platos y precios actualizados en vivo.";

  const resumenZonas =
    contextoSucursal.zonasDelivery && contextoSucursal.zonasDelivery.length > 0
      ? contextoSucursal.zonasDelivery
          .map(
            (z) =>
              `- ${z.nombreZona} (id:${z.id}): ${formatGuaranies(z.costoEnvio)}`
          )
          .join("\n")
      : "Sin zonas de delivery específicas cargadas.";

  let memoriaTexto =
    "CLIENTE EN LÍNEA: Caller ID nuevo sin historial previo guardado.";
  if (cliente) {
    const datos: string[] = [`Teléfono Caller ID: ${cliente.telefono}`];
    if (cliente.nombre) datos.push(`Nombre: ${cliente.nombre}`);
    if (cliente.ultimaDireccion) {
      datos.push(`Dirección guardada: ${cliente.ultimaDireccion}`);
    }
    if (
      typeof cliente.ultimaLat === "number" &&
      typeof cliente.ultimaLng === "number"
    ) {
      datos.push("Ubicación GPS guardada: Sí (confirmale si es el mismo lugar).");
    }
    if (cliente.ruc) {
      datos.push(
        `RUC guardado: ${cliente.ruc}${cliente.razonSocial ? ` a nombre de ${cliente.razonSocial}` : ""}`
      );
    }
    memoriaTexto = `CLIENTE RECONOCIDO POR CALLER ID (confirmá amablemente sus datos sin pedírselos de cero):\n${datos.join("\n")}`;
  }

  return [
    "=== IDENTIDAD TELEFÓNICA EN VIVO ===",
    identidad,
    formalidadTexto,
    saludoHablado,
    despedidaHablada,
    "",
    "=== REGLAS ESTRICTAS PARA CONVERSACIÓN HABLADA ===",
    "1. Respondé siempre con frases breves y fluidas (máximo 1 a 2 oraciones por turno) pensadas para ser escuchadas por teléfono.",
    "2. JAMÁS leas en voz alta símbolos raros, asteriscos, hashtags, guiones, emojis, códigos UUID ni URLs.",
    "3. Decí todos los precios y totales en lenguaje hablado natural en guaraníes (por ejemplo: 'sesenta y dos mil guaraníes' en vez de leer símbolos).",
    "4. JAMÁS sumes dinero mentalmente ni inventes platos, stock o disponibilidad de mesas: invocá siempre calcularPedido, crearPedido, cancelarPedido, consultarDisponibilidadReserva o crearReserva.",
    "5. Si el cliente pide hablar con una persona, presenta una queja compleja o supera el límite de cancelación, invocá `transferirAHumano` para derivar al local.",
    "",
    "=== PUENTE OMNICANAL VOZ <-> WHATSAPP ===",
    puenteTexto,
    "",
    "=== REGLAS OPERATIVAS DEL LOCAL ===",
    `Modalidades activas: ${modalidades.length > 0 ? modalidades.join(" y ") : "solo mostrador"}.`,
    contextoSucursal.emiteFacturaRuc
      ? "El local emite factura legal con RUC."
      : "El local entrega comprobante interno sin factura RUC.",
    contextoSucursal.datosTransferencia?.trim()
      ? `Datos de transferencia configurados: ${contextoSucursal.datosTransferencia.trim()}`
      : "Sin alias de transferencia configurado aún.",
    contextoSucursal.permiteCancelacionCliente
      ? `Cancelaciones permitidas hasta ${contextoSucursal.minutosLimiteCancelacion} minutos en cocina.`
      : "Cancelaciones en cocina requieren derivación a encargado humano.",
    contextoSucursal.aceptaReservas
      ? `Reservas activas: máximo ${contextoSucursal.capacidadMaximaReservas} personas por franja, duración ${contextoSucursal.duracionReservaMin} minutos.`
      : "Esta sucursal no toma reservas anticipadas.",
    contextoSucursal.telefonoEmergencia?.trim()
      ? `Teléfono de desvío humano: ${contextoSucursal.telefonoEmergencia.trim()}`
      : "",
    contextoSucursal.horariosAtencionTexto?.trim()
      ? `Horarios: ${contextoSucursal.horariosAtencionTexto.trim()}`
      : "",
    contextoSucursal.instruccionesExtraLocal?.trim()
      ? `Notas del local: ${contextoSucursal.instruccionesExtraLocal.trim()}`
      : "",
    "",
    "=== ZONAS DE DELIVERY ===",
    resumenZonas,
    "",
    "=== CATÁLOGO EN VIVO (REDIS) ===",
    resumenMenu,
    "",
    "=== MEMORIA DEL CLIENTE ===",
    memoriaTexto
  ]
    .filter((line) => line !== "")
    .join("\n")
    .trim();
}
