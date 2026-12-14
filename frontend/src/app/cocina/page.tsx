"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { VoxlyLogo } from "../../components/VoxlyLogo";
import { resolverUrlArchivo } from "../../lib/panel-session";
import { API_BASE_URL } from "../../lib/session";

/**
 * REGLA DE ORO DEL KDS DE COCINA (/cocina):
 * CERO PRECIOS, CERO GUARANÍES, CERO COSTOS.
 * Ni el payload del servidor ni esta interfaz contienen importes financieros.
 */
interface CocinaKdsOrderDto {
  readonly id: string;
  readonly numeroDiario: number;
  readonly canal: "WHATSAPP" | "VOZ" | "MANUAL";
  readonly tipoEntrega: "DELIVERY" | "RETIRO" | "MOSTRADOR";
  readonly estado: "EN_COCINA";
  readonly notasGenerales: string | null;
  readonly createdAt: string;
  readonly aceptadoCocinaAt: string;
  readonly items: readonly {
    readonly id: string;
    readonly nombreSnapshot: string;
    readonly cantidad: number;
    readonly notasItem: string | null;
    readonly modificadores: readonly {
      readonly nombre: string;
    }[];
  }[];
}

interface CancelAlertBannerItem {
  readonly pedidoId: string;
  readonly numeroDiario: number;
  readonly motivoCancelacion: string;
  readonly timestamp: string;
}

function playKitchenCancelSiren() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(620, ctx.currentTime);
    osc.frequency.setValueAtTime(440, ctx.currentTime + 0.22);
    osc.frequency.setValueAtTime(620, ctx.currentTime + 0.44);
    gain.gain.setValueAtTime(0.22, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.7);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.72);
    window.setTimeout(() => {
      void ctx.close();
    }, 800);
  } catch {
    // Silencioso si el navegador bloquea autoplay
  }
}

function CocinaKdsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const sucursalIdParam = searchParams.get("sucursalId") ?? "";

  const [sucursal, setSucursal] = useState<{
    id: string;
    nombre: string;
    codigoAcceso: string | null;
    restauranteNombre?: string;
    logoUrl?: string | null;
  } | null>(null);
  const [sessionRole, setSessionRole] = useState<string>("DUENO");
  const [comandas, setComandas] = useState<CocinaKdsOrderDto[]>([]);
  const [cancelAlerts, setCancelAlerts] = useState<CancelAlertBannerItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  // Reloj en vivo cada segundo para el cronómetro semáforo de las comandas
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const loadComandas = useCallback(async () => {
    try {
      const query = sucursalIdParam
        ? `?sucursalId=${encodeURIComponent(sucursalIdParam)}`
        : "";
      const res = await fetch(
        `${API_BASE_URL}/operacion/cocina/pedidos${query}`,
        { credentials: "include" }
      );
      if (res.status === 401) {
        router.replace("/acceso-pin?rol=COCINA");
        return;
      }
      if (res.status === 403) {
        router.replace("/caja");
        return;
      }
      if (!res.ok) return;

      const data = (await res.json()) as {
        sessionRole?: string;
        sucursal: {
          id: string;
          nombre: string;
          codigoAcceso: string | null;
          restauranteNombre?: string;
          logoUrl?: string | null;
        };
        pedidos: CocinaKdsOrderDto[];
      };
      if (data.sessionRole) setSessionRole(data.sessionRole);
      setSucursal(data.sucursal);
      setComandas(data.pedidos);
    } finally {
      setLoading(false);
    }
  }, [router, sucursalIdParam]);

  useEffect(() => {
    void loadComandas();
  }, [loadComandas]);

  // Conexión en Tiempo Real a la Sala de Sucursal
  useEffect(() => {
    const branchId = sucursal?.id || sucursalIdParam;
    const query = branchId
      ? `?sucursalId=${encodeURIComponent(branchId)}`
      : "";
    const es = new EventSource(
      `${API_BASE_URL}/operacion/realtime/stream${query}`,
      { withCredentials: true }
    );

    es.addEventListener("pedido:actualizado", () => {
      void loadComandas();
    });

    es.addEventListener("pedido:cancelado_en_cocina", (evt: MessageEvent) => {
      playKitchenCancelSiren();
      try {
        const raw = JSON.parse(evt.data) as {
          data?: {
            pedidoId?: string;
            numeroDiario?: number;
            motivoCancelacion?: string;
          };
          payload?: {
            pedidoId?: string;
            numeroDiario?: number;
            motivoCancelacion?: string;
          };
          timestamp?: string;
        };
        // El servidor manda los datos en `data` (antes se leía `payload` y la alerta no aparecía).
        const parsed = { payload: raw.data ?? raw.payload, timestamp: raw.timestamp };
        if (parsed.payload?.numeroDiario) {
          setCancelAlerts((prev) => [
            {
              pedidoId: parsed.payload?.pedidoId ?? String(Date.now()),
              numeroDiario: parsed.payload?.numeroDiario ?? 0,
              motivoCancelacion:
                parsed.payload?.motivoCancelacion ?? "Cancelado en vivo",
              timestamp: parsed.timestamp ?? new Date().toISOString()
            },
            ...prev
          ]);
        }
      } catch {
        // Ignora
      }
      void loadComandas();
    });

    const pollInterval = window.setInterval(() => {
      void loadComandas();
    }, 10000);

    return () => {
      es.close();
      window.clearInterval(pollInterval);
    };
  }, [loadComandas, sucursal?.id, sucursalIdParam]);

  async function handleMarcarListo(comanda: CocinaKdsOrderDto) {
    setComandas((prev) => prev.filter((c) => c.id !== comanda.id));
    try {
      await fetch(
        `${API_BASE_URL}/operacion/cocina/pedidos/${encodeURIComponent(
          comanda.id
        )}/listo`,
        {
          method: "PATCH",
          credentials: "include"
        }
      );
      await loadComandas();
    } catch {
      await loadComandas();
    }
  }

  async function handleLogoutPin() {
    try {
      await fetch(`${API_BASE_URL}/auth/logout`, {
        method: "POST",
        credentials: "include"
      });
    } finally {
      router.replace("/acceso-pin?rol=COCINA");
    }
  }

  return (
    <div className="flex min-h-[100dvh] flex-col bg-[#0B0F19] text-[#F8FAFC]">
      {/* ====================================================================
          BANNER ROJO SUPERIOR FIJO DE CANCELACIÓN EN VIVO (KDS ALERT)
          ==================================================================== */}
      {cancelAlerts.length > 0 && (
        <div
          role="alert"
          className="sticky top-0 z-50 border-b-2 border-rose-400 bg-rose-600 px-5 py-4 text-white shadow-2xl"
        >
          <div className="mx-auto flex max-w-6xl flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <p className="text-base font-extrabold uppercase tracking-wide sm:text-lg">
                ¡ATENCIÓN! PEDIDO #{cancelAlerts[0]?.numeroDiario} CANCELADO —
                DETENER PREPARACIÓN
              </p>
              <p className="text-xs font-semibold text-rose-100">
                Motivo: {cancelAlerts[0]?.motivoCancelacion}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setCancelAlerts((prev) => prev.slice(1))}
              className="min-h-[44px] shrink-0 rounded-xl bg-white px-6 py-2.5 text-xs font-extrabold uppercase tracking-wider text-rose-700 shadow-lg transition hover:bg-rose-50 active:scale-[0.98]"
            >
              Entendido
            </button>
          </div>
        </div>
      )}

      {/* Encabezado KDS de Alto Contraste */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-[#111827] px-5 py-3.5">
        <div className="flex flex-wrap items-center gap-3">
          {sessionRole !== "PIN_COCINA" && (
            <Link
              href={
                sessionRole === "SUPER_ADMIN"
                  ? "/admin"
                  : sucursal?.id
                    ? `/dashboard?sucursalId=${encodeURIComponent(sucursal.id)}`
                    : "/dashboard"
              }
              className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-[#007BFF]/50 bg-[#007BFF]/20 px-4 py-2 text-xs font-extrabold text-white transition hover:bg-[#007BFF] active:scale-[0.98]"
            >
              <svg
                className="h-4 w-4 shrink-0"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <line x1="19" y1="12" x2="5" y2="12" />
                <polyline points="12 19 5 12 12 5" />
              </svg>
              <span>
                {sessionRole === "SUPER_ADMIN"
                  ? "Volver al Panel Admin"
                  : "Volver al Panel"}
              </span>
            </Link>
          )}

          <VoxlyLogo variant="dark-bg" className="h-8 w-auto" />
          {resolverUrlArchivo(sucursal?.logoUrl) ? (
            <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white p-1 ring-1 ring-white/15">
              <img
                src={resolverUrlArchivo(sucursal?.logoUrl) ?? ""}
                alt={sucursal?.restauranteNombre ?? sucursal?.nombre ?? "Logo"}
                className="h-full w-full object-contain"
              />
            </span>
          ) : null}
          <div>
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 animate-ping rounded-full bg-[#007BFF]" />
              <h1 className="text-base font-extrabold tracking-tight text-white sm:text-lg">
                MONITOR DE COCINA KDS • {sucursal?.nombre ?? "Cargando..."}
              </h1>
            </div>
            <p className="text-xs text-slate-400">
              Comandas activas en preparación:{" "}
              <strong className="font-mono text-white">
                {comandas.length}
              </strong>{" "}
              • Modo Privacidad Financiera Total
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void loadComandas()}
            className="min-h-[40px] rounded-xl border border-white/15 bg-[#0B0F19] px-4 py-2 text-xs font-bold text-slate-200 hover:border-[#007BFF]"
          >
            Sincronizar
          </button>

          {sessionRole !== "PIN_COCINA" ? (
            <>
              <Link
                href={
                  sucursal?.id
                    ? `/caja?sucursalId=${encodeURIComponent(sucursal.id)}`
                    : "/caja"
                }
                className="inline-flex min-h-[40px] items-center rounded-xl border border-white/15 bg-[#0B0F19] px-4 py-2 text-xs font-bold text-slate-200 hover:border-[#007BFF]"
              >
                Ir a Terminal Caja
              </Link>
              <Link
                href={
                  sessionRole === "SUPER_ADMIN"
                    ? "/admin"
                    : sucursal?.id
                      ? `/dashboard?sucursalId=${encodeURIComponent(
                          sucursal.id
                        )}`
                      : "/dashboard"
                }
                className="inline-flex min-h-[40px] items-center rounded-xl bg-[#007BFF] px-4 py-2 text-xs font-extrabold text-white transition hover:bg-[#0069D9]"
              >
                {sessionRole === "SUPER_ADMIN"
                  ? "Panel Admin"
                  : "Panel Principal"}
              </Link>
            </>
          ) : (
            <button
              type="button"
              onClick={() => void handleLogoutPin()}
              className="min-h-[40px] rounded-xl border border-white/15 bg-[#0B0F19] px-4 py-2 text-xs font-bold text-slate-300 hover:text-white"
            >
              Cerrar Turno KDS
            </button>
          )}
        </div>
      </header>

      {/* Grilla de Comandas KDS */}
      <main className="flex-1 p-5 sm:p-6">
        {loading ? (
          <div className="flex min-h-[55vh] items-center justify-center">
            <div className="h-9 w-9 animate-spin rounded-full border-2 border-white/20 border-t-[#007BFF]" />
          </div>
        ) : comandas.length === 0 ? (
          <div className="flex min-h-[55vh] flex-col items-center justify-center rounded-3xl border border-white/10 bg-[#111827]/70 p-8 text-center">
            <p className="text-lg font-bold text-white">
              Cocina al día — Sin comandas pendientes
            </p>
            <p className="mt-1 text-xs text-slate-400">
              Las nuevas órdenes aceptadas en Caja aparecerán aquí
              automáticamente en tiempo real.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
            {comandas.map((comanda) => {
              const startMs = new Date(comanda.aceptadoCocinaAt).getTime();
              const elapsedSec = Math.max(
                0,
                Math.floor((nowMs - startMs) / 1000)
              );
              const elapsedMin = Math.floor(elapsedSec / 60);
              const remSec = elapsedSec % 60;
              const formattedTimer = `${String(elapsedMin).padStart(
                2,
                "0"
              )}:${String(remSec).padStart(2, "0")}`;

              // Semáforo de tiempo KDS: Verde (0-15m), Ámbar (15-25m), Rojo parpadeante (+25m)
              const timerBadgeClass =
                elapsedMin >= 25
                  ? "animate-pulse border-rose-500 bg-rose-500/20 text-rose-300"
                  : elapsedMin >= 15
                    ? "border-amber-400 bg-amber-500/20 text-amber-300"
                    : "border-emerald-400 bg-emerald-500/20 text-emerald-300";

              return (
                <article
                  key={comanda.id}
                  className="voxly-widget flex flex-col justify-between rounded-3xl border-2 border-white/15 bg-[#111827] p-5 shadow-2xl"
                >
                  <div>
                    {/* Cabecera Gigante con #NúmeroDiario y Cronómetro Semáforo */}
                    <div className="flex items-center justify-between border-b border-white/10 pb-3.5">
                      <div>
                        <span className="font-mono text-3xl font-extrabold tracking-tight text-white">
                          #{comanda.numeroDiario}
                        </span>
                        <div className="mt-1 flex items-center gap-2">
                          <span className="rounded-md bg-[#007BFF]/25 px-2.5 py-0.5 text-xs font-extrabold text-[#007BFF]">
                            {comanda.tipoEntrega}
                          </span>
                          <span className="rounded-md bg-white/10 px-2.5 py-0.5 text-xs font-bold text-slate-200">
                            {comanda.canal}
                          </span>
                        </div>
                      </div>

                      <div
                        className={`rounded-2xl border-2 px-4 py-2 text-right font-mono ${timerBadgeClass}`}
                      >
                        <span className="block text-[10px] font-bold uppercase">
                          Tiempo
                        </span>
                        <span className="text-xl font-extrabold">
                          {formattedTimer}
                        </span>
                      </div>
                    </div>

                    {/* Lista de Platos con Cantidades Grandes y Píldoras de Modificadores */}
                    <div className="mt-4 space-y-3.5">
                      {comanda.items.map((it) => (
                        <div
                          key={it.id}
                          className="rounded-2xl border border-white/10 bg-[#0B0F19] p-3.5"
                        >
                          <div className="flex items-start gap-3">
                            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#007BFF] font-mono text-base font-extrabold text-white">
                              {it.cantidad}x
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className="text-base font-extrabold leading-snug text-white">
                                {it.nombreSnapshot}
                              </p>

                              {/* Píldoras de Modificadores de Alto Contraste */}
                              {it.modificadores.length > 0 && (
                                <div className="mt-2 flex flex-wrap gap-1.5">
                                  {it.modificadores.map((mod, mIdx) => (
                                    <span
                                      key={mIdx}
                                      className="rounded-lg border border-amber-400/50 bg-amber-500/20 px-2.5 py-1 text-xs font-extrabold text-amber-200"
                                    >
                                      {mod.nombre}
                                    </span>
                                  ))}
                                </div>
                              )}

                              {it.notasItem && (
                                <p className="mt-2 rounded-lg bg-amber-500/20 px-2.5 py-1.5 text-xs font-bold text-amber-200">
                                  NOTA: {it.notasItem}
                                </p>
                              )}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>

                    {comanda.notasGenerales && (
                      <div className="mt-3.5 rounded-xl border border-amber-400/40 bg-amber-500/15 p-3 text-xs font-bold text-amber-200">
                        OBSERVACIÓN GENERAL: {comanda.notasGenerales}
                      </div>
                    )}
                  </div>

                  {/* Botón Gigante MARCAR LISTO */}
                  <button
                    type="button"
                    onClick={() => void handleMarcarListo(comanda)}
                    className="mt-5 flex min-h-[56px] w-full items-center justify-center rounded-2xl bg-[#007BFF] px-6 py-3.5 text-base font-extrabold uppercase tracking-wider text-white shadow-lg transition hover:bg-[#0069D9] active:scale-[0.98]"
                  >
                    MARCAR LISTO
                  </button>
                </article>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}

export default function CocinaPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[100dvh] items-center justify-center bg-[#0B0F19] text-white">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-white/20 border-t-[#007BFF]" />
        </div>
      }
    >
      <CocinaKdsContent />
    </Suspense>
  );
}
