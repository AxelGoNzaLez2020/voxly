import type { PlanCapacidadVozConfig } from "./voz-concurrencia.js";

/**
 * Facturación por uso de Voxly (en dólares).
 *
 * - Precios al cliente: centavos de dólar (Int). US$ 229 = 22900; US$ 0,05 = 5.
 * - Costos de proveedores: micro-dólares (Int). US$ 0,01 = 10 000. Hace falta
 *   esa precisión porque una respuesta del bot cuesta fracciones de centavo.
 */

export const MICROS_POR_CENTAVO = 10_000;

/**
 * Tarifas de los proveedores, para estimar el costo cuando el proveedor no lo
 * informa. Revisarlas si cambian los precios.
 */
export const COSTOS_PROVEEDORES = Object.freeze({
  /** gpt-4o-mini: US$ 0,15 por millón de tokens de entrada → 0,15 micro-dólares por token. */
  microsPorTokenEntrada: 0.15,
  /** gpt-4o-mini: US$ 0,60 por millón de tokens de salida. */
  microsPorTokenSalida: 0.6,
  /** ElevenLabs Flash: ~US$ 0,05 por 1.000 caracteres. */
  microsPorCaracterAudio: 50,
  /** Transcripción de un audio entrante de WhatsApp (~30 s a US$ 0,006/min). */
  microsPorAudioEntrante: 3_000,
  /** Minuto de llamada completo (Vapi + voz + IA + línea) si Vapi no informa el costo. */
  microsPorMinutoLlamada: 150_000,
  /**
   * Respuesta típica del bot (~2.500 tokens de entrada + ~200 de salida), para
   * mensajes viejos que no tienen el costo guardado.
   */
  microsPorRespuestaEstimada: 500
});

export interface UsoTurnoChat {
  readonly promptTokens: number;
  readonly completionTokens: number;
  /** Caracteres convertidos a audio (0 si respondió con texto). */
  readonly caracteresAudio: number;
  readonly audioEntrante: boolean;
}

/** Costo de una respuesta del bot de WhatsApp, en micro-dólares. */
export function costoTurnoChatMicros(uso: UsoTurnoChat): number {
  const c = COSTOS_PROVEEDORES;
  const total =
    Math.max(0, uso.promptTokens) * c.microsPorTokenEntrada +
    Math.max(0, uso.completionTokens) * c.microsPorTokenSalida +
    Math.max(0, uso.caracteresAudio) * c.microsPorCaracterAudio +
    (uso.audioEntrante ? c.microsPorAudioEntrante : 0);
  return Math.round(total);
}

/** Costo de una llamada: el que informa Vapi (en dólares) o una estimación por duración. */
export function costoLlamadaMicros(costoInformadoUsd: number | null, duracionSegundos: number): number {
  if (typeof costoInformadoUsd === "number" && Number.isFinite(costoInformadoUsd) && costoInformadoUsd >= 0) {
    return Math.round(costoInformadoUsd * 1_000_000);
  }
  return Math.round((Math.max(0, duracionSegundos) / 60) * COSTOS_PROVEEDORES.microsPorMinutoLlamada);
}

/** Minutos que se cobran de una llamada: se redondea hacia arriba cada llamada. */
export function minutosFacturablesLlamada(duracionSegundos: number): number {
  return duracionSegundos > 0 ? Math.ceil(duracionSegundos / 60) : 0;
}

/** "US$ 229", "US$ 0,05", "US$ 1.234,50" (formato de Paraguay). */
export function formatUsdCents(cents: number): string {
  const negativo = cents < 0;
  const abs = Math.abs(Math.round(cents));
  const enteros = Math.floor(abs / 100);
  const decimales = abs % 100;
  const conPuntos = String(enteros).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const texto = decimales === 0 ? conPuntos : `${conPuntos},${String(decimales).padStart(2, "0")}`;
  return `${negativo ? "-" : ""}US$ ${texto}`;
}

/** "2026-12" → "2026-11"; "2026-01" → "2025-12". */
export function periodoAnterior(periodo: string): string {
  const [y, m] = periodo.split("-").map(Number) as [number, number];
  const fecha = new Date(Date.UTC(y, m - 2, 1));
  return `${fecha.getUTCFullYear()}-${String(fecha.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** Monto de la cuota N (1..cuotas) de la instalación; la última absorbe el redondeo. */
export function montoCuotaInstalacionCents(totalCents: number, cuotas: number, numeroCuota: number): number {
  const n = Math.max(1, Math.round(cuotas));
  if (numeroCuota < 1 || numeroCuota > n || totalCents <= 0) return 0;
  const base = Math.floor(totalCents / n);
  return numeroCuota === n ? totalCents - base * (n - 1) : base;
}

export interface EntradaFacturaUso {
  readonly plan: PlanCapacidadVozConfig;
  /** Precio mensual pactado con el restaurante (puede diferir del de lista). */
  readonly precioMensualCents: number;
  /** Límite propio del restaurante; null usa el del plan. */
  readonly limiteConversaciones: number | null;
  /** Minutos incluidos ya resueltos (plan u override); 0 si no tiene voz. */
  readonly minutosIncluidos: number;
  readonly conversacionesUsadas: number;
  readonly minutosUsados: number;
  readonly sucursalesActivas: number;
  readonly lineasExtra: number;
  readonly costoProveedoresMicros: number;
}

export interface FacturaUso {
  readonly conversacionesIncluidas: number;
  readonly conversacionesExtra: number;
  readonly montoConversacionesExtraCents: number;
  readonly minutosIncluidos: number;
  readonly minutosExtra: number;
  readonly montoMinutosExtraCents: number;
  readonly sucursalesExtra: number;
  readonly montoSucursalesExtraCents: number;
  readonly lineasExtra: number;
  readonly montoLineasExtraCents: number;
  /** Mensualidad + todos los extras del mes (sin instalación ni IVA). */
  readonly totalCents: number;
  readonly costoCents: number;
  readonly gananciaCents: number;
  /** Ganancia / total, 0..100 (null si no hay ingreso). */
  readonly margenPorcentaje: number | null;
  readonly porcentajeConversaciones: number;
  readonly porcentajeMinutos: number;
}

function porcentaje(usado: number, incluido: number): number {
  if (incluido <= 0) return usado > 0 ? 100 : 0;
  return Math.round((usado / incluido) * 100);
}

export function calcularFacturaUso(e: EntradaFacturaUso): FacturaUso {
  const conversacionesIncluidas = Math.max(0, e.limiteConversaciones ?? e.plan.conversacionesIncluidas);
  const conversacionesExtra = Math.max(0, e.conversacionesUsadas - conversacionesIncluidas);
  const minutosExtra = e.minutosIncluidos > 0 ? Math.max(0, e.minutosUsados - e.minutosIncluidos) : 0;
  const sucursalesExtra = Math.max(0, e.sucursalesActivas - 1);
  const lineasExtra = Math.max(0, e.lineasExtra);

  const montoConversacionesExtraCents = conversacionesExtra * e.plan.precioConversacionExtraCents;
  const montoMinutosExtraCents = minutosExtra * e.plan.precioMinutoExtraCents;
  const montoSucursalesExtraCents = sucursalesExtra * e.plan.precioSucursalExtraCents;
  const montoLineasExtraCents = lineasExtra * e.plan.precioLineaExtraCents;

  const totalCents =
    Math.max(0, e.precioMensualCents) +
    montoConversacionesExtraCents +
    montoMinutosExtraCents +
    montoSucursalesExtraCents +
    montoLineasExtraCents;
  const costoCents = Math.round(Math.max(0, e.costoProveedoresMicros) / MICROS_POR_CENTAVO);
  const gananciaCents = totalCents - costoCents;

  return {
    conversacionesIncluidas,
    conversacionesExtra,
    montoConversacionesExtraCents,
    minutosIncluidos: e.minutosIncluidos,
    minutosExtra,
    montoMinutosExtraCents,
    sucursalesExtra,
    montoSucursalesExtraCents,
    lineasExtra,
    montoLineasExtraCents,
    totalCents,
    costoCents,
    gananciaCents,
    margenPorcentaje: totalCents > 0 ? Math.round((gananciaCents / totalCents) * 100) : null,
    porcentajeConversaciones: porcentaje(e.conversacionesUsadas, conversacionesIncluidas),
    porcentajeMinutos: porcentaje(e.minutosUsados, e.minutosIncluidos)
  };
}
