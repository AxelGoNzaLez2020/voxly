/**
 * Base URL same-origin (`/api`) proxyeada por Next.js hacia `/backend`.
 * Garantiza cookies HttpOnly 1st-party y evita errores de CORS o bloqueos de extensiones.
 */
export const API_BASE_URL = "/api";

export type ClientUserRole =
  | "SUPER_ADMIN"
  | "DUENO"
  | "ENCARGADO"
  | "PIN_CAJA"
  | "PIN_COCINA";

export interface DecodedClientJwt {
  readonly sub: string;
  readonly email: string;
  readonly nombre: string;
  readonly rol: ClientUserRole;
  readonly organizacionId: string | null;
  readonly sucursalId: string | null;
  readonly exp: number;
}

/**
 * Resolves the default home route for any authenticated role.
 */
export function resolveDefaultRouteForRole(rol: ClientUserRole): string {
  switch (rol) {
    case "SUPER_ADMIN":
      return "/admin";
    case "PIN_CAJA":
      return "/caja";
    case "PIN_COCINA":
      return "/cocina";
    case "DUENO":
    case "ENCARGADO":
    default:
      return "/dashboard";
  }
}

/**
 * Decodifica el segmento de payload de un JWT en el Edge Middleware de Next.js
 * para enrutamiento invisible por rol (SUPER_ADMIN -> /admin, DUENO/ENCARGADO -> /dashboard,
 * PIN_CAJA -> /caja, PIN_COCINA -> /cocina).
 */
export function decodeJwtPayloadForRouting(
  token: string | undefined | null
): DecodedClientJwt | null {
  if (!token) return null;
  try {
    const parts = token.split(".");
    if (parts.length !== 3 || !parts[1]) return null;

    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    const json = atob(padded);
    const data = JSON.parse(json) as DecodedClientJwt;

    const nowSec = Math.floor(Date.now() / 1000);
    if (typeof data.exp !== "number" || data.exp <= nowSec) {
      return null;
    }

    if (
      data.rol !== "SUPER_ADMIN" &&
      data.rol !== "DUENO" &&
      data.rol !== "ENCARGADO" &&
      data.rol !== "PIN_CAJA" &&
      data.rol !== "PIN_COCINA"
    ) {
      return null;
    }

    return data;
  } catch {
    return null;
  }
}
