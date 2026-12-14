/**
 * `state` firmado para flujos OAuth de una sucursal (Google Calendar).
 * Ata la vuelta del proveedor a la sucursal Y al usuario que inició el flujo,
 * con vencimiento corto: nadie puede vincular su cuenta a una sucursal ajena
 * inventando el `state`.
 */
import crypto from "node:crypto";

const VIGENCIA_MS = 15 * 60 * 1000;

export interface EstadoOAuthSucursal {
  readonly sucursalId: string;
  readonly userId: string;
  readonly exp: number;
  readonly nonce: string;
}

function firmar(datos: string, secreto: string): string {
  return crypto.createHmac("sha256", secreto).update(datos).digest("base64url");
}

export function firmarEstadoOAuth(
  datos: { readonly sucursalId: string; readonly userId: string },
  secreto: string,
  ahoraMs: number = Date.now()
): string {
  const payload: EstadoOAuthSucursal = {
    sucursalId: datos.sucursalId,
    userId: datos.userId,
    exp: ahoraMs + VIGENCIA_MS,
    nonce: crypto.randomBytes(12).toString("base64url")
  };
  const cuerpo = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${cuerpo}.${firmar(cuerpo, secreto)}`;
}

/** Devuelve el contenido si la firma es válida y no venció; si no, null. */
export function verificarEstadoOAuth(
  token: string,
  secreto: string,
  ahoraMs: number = Date.now()
): EstadoOAuthSucursal | null {
  if (typeof token !== "string" || token.length > 1024) return null;
  const partes = token.split(".");
  if (partes.length !== 2) return null;
  const [cuerpo, firma] = partes as [string, string];
  const esperada = Buffer.from(firmar(cuerpo, secreto));
  const recibida = Buffer.from(firma);
  if (esperada.length !== recibida.length || !crypto.timingSafeEqual(esperada, recibida)) {
    return null;
  }
  try {
    const datos = JSON.parse(Buffer.from(cuerpo, "base64url").toString("utf8")) as Partial<EstadoOAuthSucursal>;
    if (
      typeof datos.sucursalId !== "string" ||
      typeof datos.userId !== "string" ||
      typeof datos.exp !== "number" ||
      !Number.isFinite(datos.exp) ||
      datos.exp < ahoraMs
    ) {
      return null;
    }
    return {
      sucursalId: datos.sucursalId,
      userId: datos.userId,
      exp: datos.exp,
      nonce: String(datos.nonce ?? "")
    };
  } catch {
    return null;
  }
}
