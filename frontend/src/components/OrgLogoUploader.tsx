"use client";

import React, { useState } from "react";
import { ChoiceDialog } from "./ChoiceDialog";
import { prepararImagenParaSubir } from "../lib/imagenes";
import { resolverUrlArchivo } from "../lib/panel-session";
import { API_BASE_URL } from "../lib/session";

export interface OrgLogoUploaderProps {
  readonly orgId: string;
  readonly orgNombre: string;
  readonly logoUrl: string | null | undefined;
  readonly onUpdated: () => void | Promise<void>;
}

/**
 * Carga del logo de un restaurante desde HQ (solo equipo Voxly).
 * El logo aparece en el menú lateral, Caja, Cocina, tickets y Reportes del restaurante.
 */
export function OrgLogoUploader({
  orgId,
  orgNombre,
  logoUrl,
  onUpdated
}: OrgLogoUploaderProps) {
  const [subiendo, setSubiendo] = useState(false);
  const [mensaje, setMensaje] = useState<{ tipo: "ok" | "error"; texto: string } | null>(
    null
  );
  const [confirmarQuitar, setConfirmarQuitar] = useState(false);
  const logoActual = resolverUrlArchivo(logoUrl);

  async function handleArchivo(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      setMensaje({ tipo: "error", texto: "Usá una imagen PNG, JPG o WebP." });
      return;
    }
    setSubiendo(true);
    setMensaje(null);
    try {
      // PNG conserva la transparencia del logo; 800 px alcanza para pantalla e impresión
      const preparada = await prepararImagenParaSubir(file, {
        maxLado: 800,
        formato: "png",
        maxBytesSinCambios: 1_500_000
      });
      const res = await fetch(
        `${API_BASE_URL}/admin/organizaciones/${encodeURIComponent(orgId)}/logo`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ archivo_base64: preparada.base64 })
        }
      );
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { message?: string };
        setMensaje({ tipo: "error", texto: err.message ?? "No se pudo subir el logo." });
        return;
      }
      setMensaje({ tipo: "ok", texto: `Logo de ${orgNombre} actualizado.` });
      await onUpdated();
    } catch {
      setMensaje({ tipo: "error", texto: "No se pudo abrir la imagen." });
    } finally {
      setSubiendo(false);
    }
  }

  async function handleQuitar() {
    setSubiendo(true);
    setMensaje(null);
    try {
      const res = await fetch(
        `${API_BASE_URL}/admin/organizaciones/${encodeURIComponent(orgId)}/logo`,
        { method: "DELETE", credentials: "include" }
      );
      if (!res.ok) {
        setMensaje({ tipo: "error", texto: "No se pudo quitar el logo." });
        return;
      }
      setMensaje({ tipo: "ok", texto: "Logo quitado." });
      await onUpdated();
    } catch {
      setMensaje({ tipo: "error", texto: "No se pudo quitar el logo." });
    } finally {
      setSubiendo(false);
      setConfirmarQuitar(false);
    }
  }

  return (
    <div>
      <p className="block text-xs font-bold text-voxly-text">Logo de la empresa</p>
      <p className="mt-0.5 text-[11px] text-voxly-muted">
        Solo lo carga el equipo Voxly. Aparece en el menú del restaurante, Caja,
        Cocina, tickets y Reportes. PNG, JPG o WebP de hasta 2 MB.
      </p>
      <div className="mt-2 flex items-center gap-3">
        <span className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-voxly-border bg-white p-1.5">
          {logoActual ? (
            <img
              src={logoActual}
              alt={`Logo de ${orgNombre}`}
              className="h-full w-full object-contain"
            />
          ) : (
            <svg
              className="h-6 w-6 text-slate-400"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect x="3" y="3" width="18" height="18" rx="2" />
              <circle cx="8.5" cy="8.5" r="1.5" />
              <polyline points="21 15 16 10 5 21" />
            </svg>
          )}
        </span>
        <div className="flex flex-wrap items-center gap-2">
          <label
            className={`inline-flex min-h-[38px] cursor-pointer items-center rounded-xl bg-[#007BFF] px-3.5 py-2 text-xs font-bold text-white transition hover:bg-[#0069D9] ${
              subiendo ? "pointer-events-none opacity-60" : ""
            }`}
          >
            {subiendo ? "Subiendo..." : logoActual ? "Cambiar logo" : "Subir logo"}
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="sr-only"
              disabled={subiendo}
              onChange={(e) => void handleArchivo(e)}
            />
          </label>
          {logoActual && (
            <button
              type="button"
              disabled={subiendo}
              onClick={() => setConfirmarQuitar(true)}
              className="rounded-xl px-3 py-2 text-xs font-semibold text-voxly-muted transition hover:text-rose-400 disabled:opacity-60"
            >
              Quitar
            </button>
          )}
        </div>
      </div>
      {mensaje && (
        <p
          className={`mt-2 text-[11px] font-semibold ${
            mensaje.tipo === "ok" ? "text-[#0D9488]" : "text-rose-400"
          }`}
        >
          {mensaje.texto}
        </p>
      )}

      <ChoiceDialog
        open={confirmarQuitar}
        icon="warning"
        title={`¿Quitar el logo de ${orgNombre}?`}
        message="Deja de aparecer en el panel, Caja, Cocina, tickets y Reportes de este restaurante."
        options={[{ id: "quitar", label: "Sí, quitar el logo", tone: "danger" }]}
        busy={subiendo}
        onSelect={() => void handleQuitar()}
        onClose={() => setConfirmarQuitar(false)}
      />
    </div>
  );
}
