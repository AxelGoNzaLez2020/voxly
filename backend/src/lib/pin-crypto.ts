import crypto from "node:crypto";

const SCRYPT_KEYLEN = 32;
const PIN_REGEX = /^\d{4,6}$/;

/**
 * Hashea un PIN numérico (4 a 6 dígitos) utilizando scrypt (KDF resistente a fuerza bruta en memoria)
 * con sal criptográfica aleatoria de 16 bytes.
 */
export function hashOperationalPin(pin: string): string {
  const clean = pin.trim();
  if (!PIN_REGEX.test(clean)) {
    throw new Error("El PIN operativo debe contener entre 4 y 6 dígitos numéricos.");
  }

  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(clean, salt, SCRYPT_KEYLEN).toString("hex");
  return `scrypt_v1:${salt}:${derived}`;
}

/**
 * Verifica un PIN operativo en tiempo constante (timingSafeEqual).
 */
export function verifyOperationalPin(
  pin: string,
  storedHash: string | null | undefined
): boolean {
  if (!storedHash) return false;
  const clean = pin.trim();
  if (!PIN_REGEX.test(clean)) return false;

  const parts = storedHash.split(":");
  if (parts.length !== 3 || parts[0] !== "scrypt_v1") return false;

  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;

  try {
    const actualBuf = crypto.scryptSync(clean, salt, SCRYPT_KEYLEN);
    const expectedBuf = Buffer.from(expectedHex, "hex");
    if (actualBuf.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(actualBuf, expectedBuf);
  } catch {
    return false;
  }
}

interface PinAttemptBucket {
  count: number;
  resetAtMs: number;
}

const PIN_MAX_ATTEMPTS = 5;
const PIN_WINDOW_MS = 15 * 60 * 1000; // 15 minutos
const attemptBuckets = new Map<string, PinAttemptBucket>();

/**
 * Protección Anti-Fuerza Bruta para `/acceso-pin`:
 * Máximo 5 intentos fallidos por IP + código de sucursal cada 15 minutos.
 */
export function checkPinRateLimit(
  ip: string,
  codigoAcceso: string
): { readonly allowed: boolean; readonly remainingAttempts: number } {
  const key = `${ip}:${codigoAcceso.trim().toUpperCase()}`;
  const now = Date.now();
  const bucket = attemptBuckets.get(key);

  if (!bucket || now >= bucket.resetAtMs) {
    return { allowed: true, remainingAttempts: PIN_MAX_ATTEMPTS };
  }

  if (bucket.count >= PIN_MAX_ATTEMPTS) {
    return { allowed: false, remainingAttempts: 0 };
  }

  return {
    allowed: true,
    remainingAttempts: Math.max(0, PIN_MAX_ATTEMPTS - bucket.count)
  };
}

export function recordPinFailedAttempt(ip: string, codigoAcceso: string): void {
  const key = `${ip}:${codigoAcceso.trim().toUpperCase()}`;
  const now = Date.now();
  const bucket = attemptBuckets.get(key);

  if (!bucket || now >= bucket.resetAtMs) {
    attemptBuckets.set(key, {
      count: 1,
      resetAtMs: now + PIN_WINDOW_MS
    });
    return;
  }

  bucket.count += 1;
}

export function clearPinFailedAttempts(ip: string, codigoAcceso: string): void {
  const key = `${ip}:${codigoAcceso.trim().toUpperCase()}`;
  attemptBuckets.delete(key);
}
