import { NextResponse, type NextRequest } from "next/server";
import {
  decodeJwtPayloadForRouting,
  resolveDefaultRouteForRole
} from "./lib/session";

/**
 * Middleware de Protección de Rutas y Ruteo Invisible por Rol:
 * - SUPER_ADMIN -> /admin (con permiso de asistir onboarding en /dashboard/menu)
 * - DUENO / ENCARGADO -> /dashboard, /caja, /cocina
 * - PIN_CAJA -> exclusivamente /caja (bloqueado de /dashboard, /admin y /cocina)
 * - PIN_COCINA -> exclusivamente /cocina (bloqueado de /dashboard, /admin y /caja)
 * - Sin sesión -> /login o /acceso-pin
 */
export function middleware(request: NextRequest) {
  const { pathname, searchParams } = request.nextUrl;
  const sessionCookie = request.cookies.get("voxly_session")?.value;
  const session = decodeJwtPayloadForRouting(sessionCookie);

  if (pathname === "/") {
    if (!session) {
      return NextResponse.redirect(new URL("/login", request.url));
    }
    return NextResponse.redirect(
      new URL(resolveDefaultRouteForRole(session.rol), request.url)
    );
  }

  if (pathname.startsWith("/login")) {
    if (session && !searchParams.get("error")) {
      return NextResponse.redirect(
        new URL(resolveDefaultRouteForRole(session.rol), request.url)
      );
    }
    return NextResponse.next();
  }

  if (pathname.startsWith("/acceso-pin")) {
    return NextResponse.next();
  }

  // Protección estricta de /admin y sus 6 módulos (Exclusivo SUPER_ADMIN)
  if (pathname.startsWith("/admin")) {
    if (!session) {
      return NextResponse.redirect(new URL("/login", request.url));
    }
    if (session.rol !== "SUPER_ADMIN") {
      return NextResponse.redirect(
        new URL(resolveDefaultRouteForRole(session.rol), request.url)
      );
    }
    return NextResponse.next();
  }

  // Protección estricta de /dashboard y submódulos (Bloqueado para PIN_CAJA y PIN_COCINA)
  if (pathname.startsWith("/dashboard")) {
    if (!session) {
      return NextResponse.redirect(new URL("/login", request.url));
    }
    if (session.rol === "PIN_CAJA" || session.rol === "PIN_COCINA") {
      return NextResponse.redirect(
        new URL(resolveDefaultRouteForRole(session.rol), request.url)
      );
    }
    if (session.rol === "SUPER_ADMIN" && pathname === "/dashboard") {
      return NextResponse.redirect(new URL("/admin", request.url));
    }
    return NextResponse.next();
  }

  // Protección de /caja
  if (pathname.startsWith("/caja")) {
    if (!session) {
      return NextResponse.redirect(new URL("/acceso-pin?rol=CAJA", request.url));
    }
    if (session.rol === "PIN_COCINA") {
      return NextResponse.redirect(new URL("/cocina", request.url));
    }
    return NextResponse.next();
  }

  // Protección de /cocina
  if (pathname.startsWith("/cocina")) {
    if (!session) {
      return NextResponse.redirect(
        new URL("/acceso-pin?rol=COCINA", request.url)
      );
    }
    if (session.rol === "PIN_CAJA") {
      return NextResponse.redirect(new URL("/caja", request.url));
    }
    return NextResponse.next();
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/",
    "/login",
    "/acceso-pin",
    "/admin/:path*",
    "/dashboard/:path*",
    "/caja/:path*",
    "/cocina/:path*"
  ]
};
