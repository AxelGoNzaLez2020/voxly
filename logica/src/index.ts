/**
 * @voxly/logica
 * Paquete puro, isomórfico y determinista de lógica de negocio y localización Multi-Sucursal.
 * 100% compatible con navegador (/frontend) y servidor (/backend).
 * Para cifrado AES-256-GCM en servidor, usar el subpath `@voxly/logica/crypto`.
 * PROHIBIDO importar clientes HTTP, React, Prisma, node:crypto o /apis aquí.
 */

/**
 * Devuelve una máscara segura (`••••••••9f3a`) a partir de un payload cifrado v1:iv:tag:cipher
 * sin desencriptar ni requerir `node:crypto`.
 */
export function maskEncryptedSecret(
  encryptedPayload: string | null | undefined
): string | null {
  if (!encryptedPayload) {
    return null;
  }
  const parts = encryptedPayload.split(":");
  const cipherPart = parts[3];
  if (!cipherPart || cipherPart.length < 4) {
    return "••••••••";
  }
  return `••••••••${cipherPart.slice(-4)}`;
}

export type TenantRubro =
  | "GASTRONOMIA"
  | "RESTAURANTE"
  | "HOTEL"
  | "LAVADERO"
  | "CLINICA"
  | "COMERCIO_MINORISTA"
  | "OTRO";

export type UserRole = "SUPER_ADMIN" | "DUENO" | "ENCARGADO";

export type PlanSaaS = "ESENCIAL" | "PRO" | "ENTERPRISE";

export type ModoCanales = "POR_SUCURSAL" | "CENTRALIZADO";

export type CurrencyCode = "PYG" | "USD" | "BRL" | "ARS";

export const DEFAULT_PARAGUAY_TIMEZONE = "America/Asuncion" as const;
export const DEFAULT_PARAGUAY_CURRENCY: CurrencyCode = "PYG";
export const DEFAULT_PARAGUAY_LOCALE = "es-PY" as const;

/**
 * Contexto inmutable y verificado en servidor para aislar cada operación Multi-Tenant / Multi-Sucursal.
 * `organizacionId` y `sucursalId` jamás provienen del body del cliente; se inyectan desde la cookie JWT verificada.
 */
export interface TenantContext {
  readonly organizacionId: string;
  /** Alias retrocompatible con reglas de restaurante_id */
  readonly restauranteId: string;
  readonly sucursalId: string | null;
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
 * Normaliza un correo electrónico de forma determinista (trim + lowercase)
 * para comparaciones seguras en la Lista Blanca Google OAuth.
 */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * Genera un slug URL-safe determinista a partir del nombre comercial de la Organización.
 */
export function slugifyTenantName(nombre: string): string {
  const cleaned = nombre
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

  return cleaned.length > 0 ? cleaned : "org-voxly";
}

/**
 * Calcula el porcentaje de uso de minutos de voz y su nivel de alerta ("NORMAL" | "ALERTA_80" | "LIMITE_100").
 */
export function calculateVoiceQuotaStatus(
  usedMinutes: number,
  limitMinutes: number
): {
  readonly percentage: number;
  readonly level: "NORMAL" | "ALERTA_80" | "LIMITE_100";
} {
  const safeLimit = Math.max(limitMinutes, 1);
  const safeUsed = Math.max(usedMinutes, 0);
  const pct = Math.min(Math.round((safeUsed / safeLimit) * 100), 999);

  if (pct >= 100) {
    return { percentage: pct, level: "LIMITE_100" };
  }
  if (pct >= 80) {
    return { percentage: pct, level: "ALERTA_80" };
  }
  return { percentage: pct, level: "NORMAL" };
}

/**
 * Formatea de manera 100% determinista un monto numérico en Guaraníes Paraguayos (PYG).
 * No depende de la implementación de ICU del sistema operativo para evitar variaciones
 * de espacios no separables (NBSP) entre distintos servidores Linux/Windows.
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
 * Construye un TenantContext validado Multi-Sucursal con los valores base de Paraguay (`America/Asuncion`, `PYG`).
 */
export function createTenantContext(input: {
  readonly organizacionId?: string;
  readonly restauranteId?: string;
  readonly sucursalId?: string | null;
  readonly slug: string;
  readonly rubro?: TenantRubro;
  readonly timezone?: string;
  readonly currency?: CurrencyCode;
  readonly locale?: string;
}): TenantContext {
  const rawOrgId = (input.organizacionId ?? input.restauranteId ?? "").trim();
  const trimmedSlug = input.slug.trim();

  if (rawOrgId.length === 0) {
    throw new Error(
      "VIOLACIÓN ZERO-TRUST: organizacionId / restauranteId no puede estar vacío en TenantContext."
    );
  }

  if (trimmedSlug.length === 0) {
    throw new Error("El slug del tenant no puede estar vacío en TenantContext.");
  }

  return Object.freeze({
    organizacionId: rawOrgId,
    restauranteId: rawOrgId,
    sucursalId: input.sucursalId ?? null,
    slug: trimmedSlug,
    rubro: input.rubro ?? "GASTRONOMIA",
    timezone: input.timezone ?? DEFAULT_PARAGUAY_TIMEZONE,
    currency: input.currency ?? DEFAULT_PARAGUAY_CURRENCY,
    locale: input.locale ?? DEFAULT_PARAGUAY_LOCALE
  });
}
