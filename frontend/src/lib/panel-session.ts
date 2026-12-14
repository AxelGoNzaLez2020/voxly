"use client";

import { useEffect, useState } from "react";
import { API_BASE_URL } from "./session";

/**
 * Datos de la sesión que muestran el menú lateral, Caja y Cocina (nombre del restaurante,
 * plan, rol y logo). Se piden una vez a /auth/me y quedan en memoria mientras se navega.
 */
export interface PanelSessionInfo {
  readonly email: string;
  readonly nombre: string;
  readonly rol: string;
  readonly organizacion: {
    readonly id: string;
    readonly nombre: string;
    readonly plan: string;
    readonly logoUrl: string | null;
  } | null;
}

let cache: PanelSessionInfo | null = null;
let enCurso: Promise<PanelSessionInfo | null> | null = null;

/** Convierte rutas del backend (`/public/logos/...`) en URLs servidas por el proxy `/api`. */
export function resolverUrlArchivo(url: string | null | undefined): string | null {
  if (!url) return null;
  const limpia = url.trim();
  if (!limpia) return null;
  if (limpia.startsWith("/api/")) return limpia;
  if (limpia.startsWith("/")) return `${API_BASE_URL}${limpia}`;
  if (/^https?:\/\//i.test(limpia) || limpia.startsWith("data:image/")) return limpia;
  return null;
}

async function cargarSesionPanel(): Promise<PanelSessionInfo | null> {
  try {
    const res = await fetch(`${API_BASE_URL}/auth/me`, { credentials: "include" });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      user?: {
        email?: string;
        nombre?: string;
        rol?: string;
        organizacion?: {
          id: string;
          nombre: string;
          plan: string;
          logoUrl?: string | null;
        } | null;
      };
    };
    const u = data.user;
    if (!u) return null;
    return {
      email: u.email ?? "",
      nombre: u.nombre ?? "",
      rol: u.rol ?? "",
      organizacion: u.organizacion
        ? {
            id: u.organizacion.id,
            nombre: u.organizacion.nombre,
            plan: u.organizacion.plan,
            logoUrl: u.organizacion.logoUrl ?? null
          }
        : null
    };
  } catch {
    return null;
  }
}

/** Borra los datos guardados (al cerrar sesión). */
export function limpiarSesionPanel(): void {
  cache = null;
  enCurso = null;
}

export function usePanelSession(): PanelSessionInfo | null {
  const [info, setInfo] = useState<PanelSessionInfo | null>(cache);

  useEffect(() => {
    let activo = true;
    if (!enCurso) {
      enCurso = cargarSesionPanel().finally(() => {
        enCurso = null;
      });
    }
    void enCurso.then((resultado) => {
      if (!resultado) return;
      cache = resultado;
      if (activo) setInfo(resultado);
    });
    return () => {
      activo = false;
    };
  }, []);

  return info;
}
