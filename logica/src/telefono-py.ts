/**
 * Teléfonos de Paraguay (+595).
 *
 * - Celular: 9 dígitos después del +595, empieza con 9 (ej. 981 123 456).
 * - Línea fija: 8 o 9 dígitos después del +595, con el código de ciudad
 *   sin el 0 (ej. Asunción 21 234 5678, Ciudad del Este 61 512 345).
 */

export const PREFIJO_PARAGUAY = "+595";
export const MAX_DIGITOS_TELEFONO_PY = 9;

export type TipoTelefonoPY = "CELULAR" | "FIJO";

/**
 * Deja solo los dígitos locales (lo que va después del +595), sin el 0
 * inicial. Acepta lo que la gente suele pegar: "0981 123 456",
 * "+595 981-123-456", "595981123456".
 */
export function digitosLocalesTelefonoPY(entrada: string): string {
  const conMas = entrada.trim().startsWith("+");
  let digitos = entrada.replace(/\D/g, "");
  if (digitos.startsWith("595") && (conMas || digitos.length > MAX_DIGITOS_TELEFONO_PY)) {
    digitos = digitos.slice(3);
  }
  digitos = digitos.replace(/^0+/, "");
  return digitos.slice(0, MAX_DIGITOS_TELEFONO_PY);
}

export function tipoTelefonoPY(digitosLocales: string): TipoTelefonoPY | null {
  if (!digitosLocales) return null;
  return digitosLocales.startsWith("9") ? "CELULAR" : "FIJO";
}

/** Cuántos dígitos le faltan para estar completo (0 si ya está). */
export function digitosFaltantesTelefonoPY(digitosLocales: string): number {
  const tipo = tipoTelefonoPY(digitosLocales);
  const necesarios = tipo === "FIJO" ? 8 : MAX_DIGITOS_TELEFONO_PY;
  return Math.max(0, necesarios - digitosLocales.length);
}

export function esTelefonoPYValido(digitosLocales: string): boolean {
  if (!/^[1-9]\d*$/.test(digitosLocales)) return false;
  if (digitosLocales.startsWith("9")) {
    return /^9[1-9]\d{7}$/.test(digitosLocales);
  }
  return digitosLocales.length === 8 || digitosLocales.length === 9;
}

/** "981123456" → "981 123 456"; "212345678" → "21 234 5678". Para mostrar mientras se escribe. */
export function formatearDigitosTelefonoPY(digitosLocales: string): string {
  const d = digitosLocales;
  if (!d) return "";
  if (d.startsWith("9")) {
    return [d.slice(0, 3), d.slice(3, 6), d.slice(6, 9)].filter(Boolean).join(" ");
  }
  return [d.slice(0, 2), d.slice(2, 5), d.slice(5, 9)].filter(Boolean).join(" ");
}

/** Devuelve el número completo "+595981123456", o null si no es válido. */
export function normalizarTelefonoPY(entrada: string): string | null {
  const limpio = entrada.trim().replace(/[\s()-]/g, "");
  // Con "+" adelante tiene que ser +595 (no un número de otro país).
  if (limpio.startsWith("+") && !limpio.startsWith(PREFIJO_PARAGUAY)) return null;
  const digitos = digitosLocalesTelefonoPY(entrada);
  return esTelefonoPYValido(digitos) ? `${PREFIJO_PARAGUAY}${digitos}` : null;
}
