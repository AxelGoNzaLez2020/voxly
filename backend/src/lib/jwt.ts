import crypto from "node:crypto";
import type { UserRole } from "@voxly/logica";

export const SESSION_COOKIE_NAME = "voxly_session" as const;

export interface SessionJwtPayload {
  readonly sub: string;
  readonly email: string;
  readonly nombre: string;
  readonly rol: UserRole;
  readonly organizacionId: string | null;
  readonly sucursalId: string | null;
  readonly iat: number;
  readonly exp: number;
}

function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === "string" ? Buffer.from(input, "utf8") : input;
  return buf
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

function base64UrlDecode(input: string): Buffer {
  const padded = input + "=".repeat((4 - (input.length % 4)) % 4);
  const base64 = padded.replace(/-/g, "+").replace(/_/g, "/");
  return Buffer.from(base64, "base64");
}

const VALID_ROLES = new Set<UserRole>([
  "SUPER_ADMIN",
  "DUENO",
  "ENCARGADO",
  "PIN_CAJA",
  "PIN_COCINA"
]);

/**
 * Firma un token JWT con HMAC-SHA256 usando el SESSION_SECRET del servidor.
 */
export function signSessionJwt(
  payload: Omit<SessionJwtPayload, "iat" | "exp">,
  secret: string,
  ttlSeconds = 60 * 60 * 12
): string {
  const nowSeconds = Math.floor(Date.now() / 1000);
  const fullPayload: SessionJwtPayload = {
    ...payload,
    iat: nowSeconds,
    exp: nowSeconds + ttlSeconds
  };

  const headerSegment = base64UrlEncode(
    JSON.stringify({ alg: "HS256", typ: "JWT" })
  );
  const payloadSegment = base64UrlEncode(JSON.stringify(fullPayload));
  const signingInput = `${headerSegment}.${payloadSegment}`;

  const signature = crypto
    .createHmac("sha256", secret)
    .update(signingInput)
    .digest();

  return `${signingInput}.${base64UrlEncode(signature)}`;
}

/**
 * Verifica criptográficamente un JWT con comparación de tiempo constante (timingSafeEqual).
 */
export function verifySessionJwt(
  token: string,
  secret: string
): SessionJwtPayload | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) {
      return null;
    }

    const [headerSeg, payloadSeg, sigSeg] = parts;
    if (!headerSeg || !payloadSeg || !sigSeg) {
      return null;
    }

    const signingInput = `${headerSeg}.${payloadSeg}`;
    const expectedSig = crypto
      .createHmac("sha256", secret)
      .update(signingInput)
      .digest();
    const actualSig = base64UrlDecode(sigSeg);

    if (
      expectedSig.length !== actualSig.length ||
      !crypto.timingSafeEqual(expectedSig, actualSig)
    ) {
      return null;
    }

    const decoded = JSON.parse(
      base64UrlDecode(payloadSeg).toString("utf8")
    ) as SessionJwtPayload;

    const nowSeconds = Math.floor(Date.now() / 1000);
    if (typeof decoded.exp !== "number" || decoded.exp <= nowSeconds) {
      return null;
    }

    if (
      typeof decoded.sub !== "string" ||
      typeof decoded.email !== "string" ||
      !VALID_ROLES.has(decoded.rol)
    ) {
      return null;
    }

    return decoded;
  } catch {
    return null;
  }
}

export function extractCookieValue(
  cookieHeader: string | undefined,
  cookieName: string = SESSION_COOKIE_NAME
): string | null {
  if (!cookieHeader) {
    return null;
  }

  const pairs = cookieHeader.split(";");
  for (const pair of pairs) {
    const eqIdx = pair.indexOf("=");
    if (eqIdx === -1) continue;
    const key = pair.slice(0, eqIdx).trim();
    const val = pair.slice(eqIdx + 1).trim();
    if (key === cookieName && val.length > 0) {
      return decodeURIComponent(val);
    }
  }
  return null;
}

export function serializeSessionCookie(
  token: string,
  isProduction: boolean,
  maxAgeSeconds = 60 * 60 * 12
): string {
  const attributes = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAgeSeconds}`
  ];

  if (isProduction) {
    attributes.push("Secure");
  }

  return attributes.join("; ");
}

export function serializeClearSessionCookie(isProduction: boolean): string {
  const attributes = [
    `${SESSION_COOKIE_NAME}=`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    "Max-Age=0"
  ];

  if (isProduction) {
    attributes.push("Secure");
  }

  return attributes.join("; ");
}
