import { formatGuaranies } from "@voxly/logica";

const ASUNCION_TZ = "America/Asuncion";

/* ============================================================================
   DICCIONARIO CENTRALIZADO DE ETIQUETAS EN ESPAÑOL (FUENTE ÚNICA DE VERDAD)
   Los enums de PostgreSQL/Prisma no llevan tildes ni ñ; la UI SIEMPRE traduce
   cada valor usando estos helpers para mantener ortografía impecable.
   ============================================================================ */

export const ROLE_LABELS: Readonly<Record<string, string>> = {
  SUPER_ADMIN: "Super Admin",
  DUENO: "Dueño",
  ENCARGADO: "Encargado",
  PIN_CAJA: "Caja",
  PIN_COCINA: "Cocina",
  CAJA: "Caja",
  COCINA: "Cocina"
};

export const ORDER_STATUS_LABELS: Readonly<Record<string, string>> = {
  NUEVO: "Nuevo",
  EN_COCINA: "En cocina",
  LISTO: "Listo",
  EN_CAMINO: "En camino",
  ENTREGADO: "Entregado",
  CANCELADO: "Cancelado"
};

export const CALL_STATUS_LABELS: Readonly<Record<string, string>> = {
  EN_CURSO: "En curso",
  COMPLETADA: "Completada",
  DERIVADA_HUMANO: "Derivada a humano",
  FALLIDA: "Fallida",
  RECHAZADA_CUOTA: "Rechazada por cuota",
  DESBORDADA_CONCURRENCIA: "Desbordada por cupo"
};

export const RESERVATION_STATUS_LABELS: Readonly<Record<string, string>> = {
  PENDIENTE: "Pendiente",
  CONFIRMADA: "Confirmada",
  SENTADA: "Sentada",
  COMPLETADA: "Completada",
  CANCELADA: "Cancelada",
  NO_SHOW: "No se presentó"
};

export const CHANNEL_LABELS: Readonly<Record<string, string>> = {
  VOZ: "Voz IA",
  WHATSAPP: "WhatsApp",
  MANUAL: "Manual"
};

/** Nombres comerciales de los planes (el enum interno ESENCIAL/PRO/ENTERPRISE no cambia). */
export const PLAN_LABELS: Readonly<Record<string, string>> = {
  ESENCIAL: "Start",
  PRO: "Plus",
  ENTERPRISE: "Signature"
};

export const FORMALITY_LABELS: Readonly<Record<string, string>> = {
  FORMAL_EJECUTIVO: "Formal / Ejecutivo",
  PROFESIONAL_CERCANO: "Profesional cercano",
  CERCANO_LOCAL: "Cercano local"
};

export const AUDIO_MODE_LABELS: Readonly<Record<string, string>> = {
  SOLO_TEXTO: "Solo texto",
  ESPEJO_AUDIO: "Espejo de audio",
  SIEMPRE_AUDIO: "Siempre audio"
};

export const VOICE_TYPE_LABELS: Readonly<Record<string, string>> = {
  PREDETERMINADA_VOXLY: "Voz Oficial Voxly",
  PERSONALIZADA_CLIENTE: "Voz Personalizada"
};

export const DELIVERY_TYPE_LABELS: Readonly<Record<string, string>> = {
  DELIVERY: "Delivery",
  RETIRO: "Retiro en local",
  MOSTRADOR: "Mostrador"
};

export const PAYMENT_METHOD_LABELS: Readonly<Record<string, string>> = {
  EFECTIVO: "Efectivo",
  TRANSFERENCIA: "Transferencia",
  POS_TARJETA: "POS / Tarjeta",
  TARJETA: "Tarjeta",
  PENDIENTE: "Pendiente",
  OTRO: "Otro"
};

export const PAYMENT_STATE_LABELS: Readonly<Record<string, string>> = {
  AL_DIA: "Al día",
  PENDIENTE: "Pendiente",
  PAGADO: "Pagado",
  VENCIDO: "Vencido",
  ANULADO: "Anulado",
  RECHAZADO: "Rechazado"
};

export const PAYMENT_CONCEPT_LABELS: Readonly<Record<string, string>> = {
  SETUP_INICIAL: "Instalación",
  MENSUALIDAD: "Mensualidad",
  SUCURSAL_EXTRA: "Sucursal extra",
  LINEA_EXTRA: "Línea de llamada extra",
  EXCEDENTE_CHAT: "Excedente de chat",
  EXCEDENTE_MINUTOS: "Excedente de minutos",
  VOZ_PERSONALIZADA: "Voz personalizada"
};

export const SENTIMENT_LABELS: Readonly<Record<string, string>> = {
  POSITIVO: "Positivo",
  NEUTRO: "Neutro",
  NEGATIVO: "Negativo"
};

export const CHANNEL_MODE_LABELS: Readonly<Record<string, string>> = {
  POR_SUCURSAL: "Por sucursal",
  CENTRALIZADO: "Centralizado"
};

export const OVERFLOW_POLICY_LABELS: Readonly<Record<string, string>> = {
  DESVIAR_HUMANO: "Desviar a humano",
  RECHAZAR_OCUPADO: "Informar línea ocupada",
  PERMITIR_Y_COBRAR_EXCEDENTE: "Permitir y cobrar excedente"
};

function fallbackHumanize(value: string | null | undefined): string {
  if (!value) return "—";
  const cleaned = value.trim();
  if (!cleaned) return "—";
  const words = cleaned.replace(/_/g, " ").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function formatRoleLabel(role: string | null | undefined): string {
  if (!role) return "—";
  return ROLE_LABELS[role] ?? fallbackHumanize(role);
}

export function formatOrderStatusLabel(status: string | null | undefined): string {
  if (!status) return "—";
  return ORDER_STATUS_LABELS[status] ?? fallbackHumanize(status);
}

export function formatCallStatusLabel(status: string | null | undefined): string {
  if (!status) return "—";
  return CALL_STATUS_LABELS[status] ?? fallbackHumanize(status);
}

export function formatReservationStatusLabel(
  status: string | null | undefined
): string {
  if (!status) return "—";
  return RESERVATION_STATUS_LABELS[status] ?? fallbackHumanize(status);
}

export function formatChannelLabel(channel: string | null | undefined): string {
  if (!channel) return "—";
  return CHANNEL_LABELS[channel] ?? fallbackHumanize(channel);
}

export function formatPlanLabel(plan: string | null | undefined): string {
  if (!plan) return "—";
  return PLAN_LABELS[plan] ?? fallbackHumanize(plan);
}

export function formatFormalityLabel(level: string | null | undefined): string {
  if (!level) return "—";
  return FORMALITY_LABELS[level] ?? fallbackHumanize(level);
}

export function formatAudioModeLabel(mode: string | null | undefined): string {
  if (!mode) return "—";
  return AUDIO_MODE_LABELS[mode] ?? fallbackHumanize(mode);
}

export function formatVoiceTypeLabel(
  voiceType: string | null | undefined
): string {
  if (!voiceType) return "—";
  return VOICE_TYPE_LABELS[voiceType] ?? fallbackHumanize(voiceType);
}

export function formatDeliveryTypeLabel(
  deliveryType: string | null | undefined
): string {
  if (!deliveryType) return "—";
  return DELIVERY_TYPE_LABELS[deliveryType] ?? fallbackHumanize(deliveryType);
}

export function formatPaymentMethodLabel(
  method: string | null | undefined
): string {
  if (!method) return "—";
  return PAYMENT_METHOD_LABELS[method] ?? fallbackHumanize(method);
}

export function formatPaymentStateLabel(
  state: string | null | undefined
): string {
  if (!state) return "—";
  return PAYMENT_STATE_LABELS[state] ?? fallbackHumanize(state);
}

export function formatPaymentConceptLabel(
  concept: string | null | undefined
): string {
  if (!concept) return "—";
  return PAYMENT_CONCEPT_LABELS[concept] ?? fallbackHumanize(concept);
}

export function formatSentimentLabel(
  sentiment: string | null | undefined
): string {
  if (!sentiment) return "—";
  return SENTIMENT_LABELS[sentiment] ?? fallbackHumanize(sentiment);
}

export function formatChannelModeLabel(mode: string | null | undefined): string {
  if (!mode) return "—";
  return CHANNEL_MODE_LABELS[mode] ?? fallbackHumanize(mode);
}

export function formatOverflowPolicyLabel(
  policy: string | null | undefined
): string {
  if (!policy) return "—";
  return OVERFLOW_POLICY_LABELS[policy] ?? fallbackHumanize(policy);
}

/**
 * Formatea montos enteros en Guaraníes paraguayos (`Gs. 45.000`).
 */
export function formatGs(amount: number | null | undefined): string {
  if (typeof amount !== "number" || !Number.isFinite(amount)) {
    return "Gs. 0";
  }
  return formatGuaranies(amount);
}

/**
 * Formatea una fecha/hora ISO siempre en la zona horaria oficial America/Asuncion.
 */
export function formatDateTimePy(
  iso: string | Date | null | undefined,
  options?: { readonly includeSeconds?: boolean }
): string {
  if (!iso) return "—";
  const date = iso instanceof Date ? iso : new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";

  return new Intl.DateTimeFormat("es-PY", {
    timeZone: ASUNCION_TZ,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    ...(options?.includeSeconds ? { second: "2-digit" } : {}),
    hour12: false
  }).format(date);
}

/**
 * Formatea solo la hora en America/Asuncion (`19:45`).
 */
export function formatTimePy(iso: string | Date | null | undefined): string {
  if (!iso) return "—";
  const date = iso instanceof Date ? iso : new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";

  return new Intl.DateTimeFormat("es-PY", {
    timeZone: ASUNCION_TZ,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  }).format(date);
}

/**
 * Formatea solo la fecha en America/Asuncion (`01/12/2026`).
 */
export function formatDatePy(iso: string | Date | null | undefined): string {
  if (!iso) return "—";
  const date = iso instanceof Date ? iso : new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";

  return new Intl.DateTimeFormat("es-PY", {
    timeZone: ASUNCION_TZ,
    day: "2-digit",
    month: "2-digit",
    year: "numeric"
  }).format(date);
}

/**
 * Convierte segundos en duración humana legible (`1m 42s`, `45s`, `1h 05m`).
 */
export function formatDurationReadable(
  seconds: number | null | undefined
): string {
  if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds <= 0) {
    return "0s";
  }
  const total = Math.round(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;

  if (hours > 0) {
    return `${hours}h ${String(minutes).padStart(2, "0")}m`;
  }
  if (minutes > 0) {
    return `${minutes}m ${String(secs).padStart(2, "0")}s`;
  }
  return `${secs}s`;
}
