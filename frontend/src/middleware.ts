import { NextResponse, type NextRequest } from "next/server";
import { decodeJwtPayloadForRouting } from "./lib/session";

/**
 * Middleware de Protección de Rutas y Ruteo Invisible por Rol (Opción A):
 * - SUPER_ADMIN -> /admin
 * - DUENO / ENCARGADO -> /dashboard
 * - Sin sesión -> /login
 */
export function middleware(request: NextRequest) {
  const { pathname, searchParams } = request.nextUrl;
  const sessionCookie = request.cookies.get("voxly_session")?.value;
  const session = decodeJwtPayloadForRouting(sessionCookie);

  if (pathname === "/") {
    if (!session) {
      return NextResponse.redirect(new URL("/login", request.url));
    }
    const target = session.rol === "SUPER_ADMIN" ? "/admin" : "/dashboard";
    return NextResponse.redirect(new URL(target, request.url));
  }

  if (pathname.startsWith("/login")) {
    if (session && !searchParams.get("error")) {
      const target = session.rol === "SUPER_ADMIN" ? "/admin" : "/dashboard";
      return NextResponse.redirect(new URL(target, request.url));
    }
    return NextResponse.next();
  }

  // Protección estricta de /admin y sus 6 módulos (Exclusivo SUPER_ADMIN)
  if (pathname.startsWith("/admin")) {
    if (!session) {
      return NextResponse.redirect(new URL("/login", request.url));
    }
    if (session.rol !== "SUPER_ADMIN") {
      return NextResponse.redirect(new URL("/dashboard", request.url));
    }
    return NextResponse.next();
  }

  // Protección estricta de /dashboard (Exclusivo DUENO y ENCARGADO)
  if (pathname.startsWith("/dashboard")) {
    if (!session) {
      return NextResponse.redirect(new URL("/login", request.url));
    }
    if (session.rol === "SUPER_ADMIN") {
      return NextResponse.redirect(new URL("/admin", request.url));
    }
    return NextResponse.next();
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/", "/login", "/admin/:path*", "/dashboard/:path*"]
};
