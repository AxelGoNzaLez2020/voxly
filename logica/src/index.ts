/**
 * @voxly/logica
 * Paquete puro y determinista de lógica de negocio (Fase 0).
 * PROHIBIDO importar clientes HTTP, React, Prisma o /apis aquí.
 */

export type TenantRubro =
  | "RESTAURANTE"
  | "HOTEL"
  | "LAVADERO"
  | "CLINICA"
  | "COMERCIO_MINORISTA";

export type CurrencyCode = "PYG" | "USD" | "BRL" | "ARS";

export const DEFAULT_PARAGUAY_TIMEZONE = "America/Asuncion" as const;
export const DEFAULT_PARAGUAY_CURRENCY: CurrencyCode = "PYG";
export const DEFAULT_PARAGUAY_LOCALE = "es-PY" as const;

/**
 * Contexto inmutable y verificado en servidor para aislar cada operación Multi-Tenant.
 * `restauranteId` jamás proviene del body del cliente; se inyecta desde la sesión verificada.
 */
export interface TenantContext {
  readonly restauranteId: string;
  readonly slug: string;
  readonly rubro: TenantRubro;
  readonly timezone: string;
  readonly currency: CurrencyCode;
  readonly locale: string;
}

export interface FormatGuaraniesOptions {
  /** Si es true (por defecto), antepone el prefijo "Gs. " */
  readonly includeSymbol?: boolean;
}

/**
 * Formatea de manera 100% determinista un monto numérico en Guaraníes Paraguayos (PYG).
 * No depende de la implementación de ICU del sistema operativo para evitar variaciones
 * de espacios no separables (NBSP) entre distintos servidores Linux/Windows.
 *
 * Ejemplos:
 * - formatGuaranies(150000) -> "Gs. 150.000"
 * - formatGuaranies(0) -> "Gs. 0"
 * - formatGuaranies(-25500) -> "-Gs. 25.500"
 * - formatGuaranies(150000, { includeSymbol: false }) -> "150.000"
 */
export function formatGuaranies(
  amount: number | bigint,
  options?: FormatGuaraniesOptions
): string {
  const includeSymbol = options?.includeSymbol ?? true;

  let roundedInteger: bigint;

  if (typeof amount === "bigint") {
    roundedInteger = amount;
  } else {
    if (!Number.isFinite(amount)) {
      throw new RangeError(
        "El monto en Guaraníes debe ser un número finito válido."
      );
    }
    roundedInteger = BigInt(Math.round(amount));
  }

  const isNegative = roundedInteger < 0n;
  const absoluteValue = isNegative ? -roundedInteger : roundedInteger;

  const formattedDigits = absoluteValue
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ".");

  const prefix = includeSymbol ? "Gs. " : "";
  return isNegative
    ? `-${prefix}${formattedDigits}`
    : `${prefix}${formattedDigits}`;
}

/**
 * Construye un TenantContext validado con los valores base de Paraguay (`America/Asuncion`, `PYG`)
 * si no se especifican otros, permitiendo escalar a otros rubros y países en futuras fases.
 */
export function createTenantContext(input: {
  readonly restauranteId: string;
  readonly slug: string;
  readonly rubro?: TenantRubro;
  readonly timezone?: string;
  readonly currency?: CurrencyCode;
  readonly locale?: string;
}): TenantContext {
  const trimmedId = input.restauranteId.trim();
  const trimmedSlug = input.slug.trim();

  if (trimmedId.length === 0) {
    throw new Error(
      "VIOLACIÓN ZERO-TRUST: restauranteId no puede estar vacío en TenantContext."
    );
  }

  if (trimmedSlug.length === 0) {
    throw new Error("El slug del tenant no puede estar vacío en TenantContext.");
  }

  return Object.freeze({
    restauranteId: trimmedId,
    slug: trimmedSlug,
    rubro: input.rubro ?? "RESTAURANTE",
    timezone: input.timezone ?? DEFAULT_PARAGUAY_TIMEZONE,
    currency: input.currency ?? DEFAULT_PARAGUAY_CURRENCY,
    locale: input.locale ?? DEFAULT_PARAGUAY_LOCALE
  });
}
