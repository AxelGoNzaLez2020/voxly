"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { API_BASE_URL } from "../lib/session";

type EstadoConexion = "CONECTADO" | "PENDIENTE_QR" | "DESCONECTADO" | "ERROR";

interface RespuestaVinculacion {
  readonly whatsapp?: {
    readonly connectionStatus: EstadoConexion;
    readonly qrBase64: string | null;
    readonly errorMessage?: string | null;
  };
  readonly message?: string;
}

interface VincularWhatsappModalProps {
  readonly sucursalId: string;
  readonly sucursalNombre: string;
  readonly numero: string | null;
  readonly onClose: () => void;
  /** Se llama una vez cuando WhatsApp confirma la vinculación. */
  readonly onConectado: () => void;
}

const INTERVALO_VERIFICACION_MS = 4000;

/** Muestra el QR del WhatsApp de la sucursal y detecta solo cuando se escanea. */
export function VincularWhatsappModal({
  sucursalId,
  sucursalNombre,
  numero,
  onClose,
  onConectado
}: VincularWhatsappModalProps) {
  const [estado, setEstado] = useState<EstadoConexion>("PENDIENTE_QR");
  const [qr, setQr] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);
  const avisado = useRef(false);

  const aplicar = useCallback(
    (json: RespuestaVinculacion) => {
      const w = json.whatsapp;
      if (!w) return;
      setEstado(w.connectionStatus);
      if (w.qrBase64) setQr(w.qrBase64);
      setError(w.connectionStatus === "ERROR" ? (w.errorMessage ?? "No se pudo generar el QR.") : null);
      if (w.connectionStatus === "CONECTADO" && !avisado.current) {
        avisado.current = true;
        onConectado();
      }
    },
    [onConectado]
  );

  const iniciar = useCallback(async () => {
    setCargando(true);
    setError(null);
    try {
      const res = await fetch(
        `${API_BASE_URL}/bots/sucursales/${encodeURIComponent(sucursalId)}/whatsapp/vincular`,
        { method: "POST", credentials: "include" }
      );
      const json = (await res.json().catch(() => ({}))) as RespuestaVinculacion;
      if (!res.ok) {
        setEstado("ERROR");
        setError(json.message ?? "No se pudo iniciar la vinculación.");
        return;
      }
      aplicar(json);
    } catch {
      setEstado("ERROR");
      setError("No se pudo contactar con el servidor.");
    } finally {
      setCargando(false);
    }
  }, [sucursalId, aplicar]);

  useEffect(() => {
    void iniciar();
  }, [iniciar]);

  // Mientras falte escanear: verifica el estado y renueva el QR (vence cada ~40 s).
  useEffect(() => {
    if (cargando || estado === "CONECTADO" || estado === "ERROR") return;
    const id = window.setInterval(async () => {
      try {
        const res = await fetch(
          `${API_BASE_URL}/bots/sucursales/${encodeURIComponent(sucursalId)}/whatsapp/vinculacion`,
          { credentials: "include" }
        );
        if (res.ok) aplicar((await res.json()) as RespuestaVinculacion);
      } catch {
        // Un fallo de red puntual no corta la espera; se reintenta en el próximo ciclo.
      }
    }, INTERVALO_VERIFICACION_MS);
    return () => window.clearInterval(id);
  }, [cargando, estado, sucursalId, aplicar]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="vincular-wa-titulo"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-voxly-border bg-voxly-surface p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="vincular-wa-titulo" className="text-base font-bold text-voxly-text">
              {estado === "CONECTADO" ? "WhatsApp conectado" : "Escanear el QR de WhatsApp"}
            </h2>
            <p className="mt-0.5 text-xs text-voxly-muted">
              {sucursalNombre}
              {numero ? ` · ${numero}` : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="rounded-lg p-1.5 text-voxly-muted hover:bg-voxly-elevated hover:text-voxly-text"
          >
            <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        {estado === "CONECTADO" ? (
          <div className="mt-6 flex flex-col items-center text-center">
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-[#2CEAA3]/15 text-[#2CEAA3]">
              <svg className="h-7 w-7" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
                <path d="M5 12.5l4.5 4.5L19 7.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
            <p className="mt-3 text-sm font-semibold text-voxly-text">El bot ya puede responder en este WhatsApp.</p>
            <button
              type="button"
              onClick={onClose}
              className="mt-5 min-h-[44px] rounded-xl bg-[#007BFF] px-5 text-xs font-bold text-white hover:bg-[#0069D9]"
            >
              Listo
            </button>
          </div>
        ) : (
          <div className="mt-5 grid grid-cols-1 gap-5 sm:grid-cols-[auto_1fr] sm:items-center">
            <div className="flex justify-center">
              {estado === "ERROR" ? (
                <div className="flex h-56 w-56 items-center justify-center rounded-2xl border border-red-500/40 bg-red-500/10 p-4 text-center text-xs text-red-400">
                  {error}
                </div>
              ) : cargando || !qr ? (
                <div className="flex h-56 w-56 items-center justify-center rounded-2xl border border-voxly-border bg-voxly-elevated">
                  <div className="h-8 w-8 animate-spin rounded-full border-2 border-voxly-border border-t-[#007BFF]" />
                </div>
              ) : (
                <div className="rounded-2xl border border-voxly-border bg-white p-3">
                  <img src={qr} alt="Código QR para vincular WhatsApp" className="h-52 w-52 object-contain" />
                </div>
              )}
            </div>

            <div className="space-y-3 text-xs text-voxly-muted">
              <ol className="list-decimal space-y-1.5 pl-4">
                <li>Abrí WhatsApp en el celular del local.</li>
                <li>
                  Tocá <strong className="text-voxly-text">Dispositivos vinculados</strong> y después{" "}
                  <strong className="text-voxly-text">Vincular un dispositivo</strong>.
                </li>
                <li>Apuntá la cámara a este código.</li>
              </ol>
              {estado === "ERROR" ? (
                <button
                  type="button"
                  onClick={() => void iniciar()}
                  className="min-h-[40px] rounded-xl border border-[#007BFF]/45 bg-[#007BFF]/10 px-4 text-xs font-bold text-[#007BFF] hover:bg-[#007BFF] hover:text-white"
                >
                  Reintentar
                </button>
              ) : (
                <p className="flex items-center gap-2 text-[11px]">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#007BFF]" />
                  Esperando el escaneo. Se detecta solo.
                </p>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
