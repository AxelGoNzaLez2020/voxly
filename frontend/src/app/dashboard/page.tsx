"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { formatGuaranies } from "@voxly/logica";
import { VoxlyLogo } from "../../components/VoxlyLogo";
import { API_BASE_URL } from "../../lib/session";

interface SucursalOption {
  readonly id: string;
  readonly nombre: string;
  readonly ciudad: string | null;
  readonly direccion: string | null;
  readonly telefonoLocal: string | null;
  readonly telefonoEmergencia: string | null;
  readonly esCasaMatriz: boolean;
  readonly activo: boolean;
  readonly evolutionInstance: string | null;
  readonly whatsappStatus: "CONECTADO" | "PENDIENTE_QR" | "DESCONECTADO";
}

interface DashboardSummaryData {
  readonly organizacion: {
    readonly id: string;
    readonly nombre: string;
    readonly slug: string;
    readonly rubro: string;
    readonly plan: string;
    readonly moneda: string;
    readonly zonaHoraria: string;
    readonly limiteMinutosVoz: number;
    readonly minutosVozUsadosMes: number;
    readonly activo: boolean;
  };
  readonly user: {
    readonly email: string;
    readonly nombre: string;
    readonly rol: "DUENO" | "ENCARGADO";
    readonly assignedSucursalId: string | null;
  };
  readonly branchSelector: {
    readonly canSelectAll: boolean;
    readonly canSwitchBranch: boolean;
    readonly selectedSucursalId: string;
    readonly selectedBranch: SucursalOption | null;
    readonly sucursales: readonly SucursalOption[];
  };
  readonly metrics: {
    readonly productosCount: number;
    readonly pedidosCount: number;
    readonly clientesCount: number;
  };
}

function ThemeSvgIcon({ isLight }: { readonly isLight: boolean }) {
  if (isLight) {
    return (
      <svg
        className="h-4 w-4 text-[#007BFF]"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        aria-hidden="true"
      >
        <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
      </svg>
    );
  }
  return (
    <svg
      className="h-4 w-4 text-[#007BFF]"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="4" />
      <line x1="12" y1="2" x2="12" y2="4" />
      <line x1="12" y1="20" x2="12" y2="22" />
      <line x1="4.93" y1="4.93" x2="6.34" y2="6.34" />
      <line x1="17.66" y1="17.66" x2="19.07" y2="19.07" />
      <line x1="2" y1="12" x2="4" y2="12" />
      <line x1="20" y1="12" x2="22" y2="12" />
      <line x1="4.93" y1="19.07" x2="6.34" y2="17.66" />
      <line x1="17.66" y1="6.34" x2="19.07" y2="4.93" />
    </svg>
  );
}

/**
 * Vista Base Autenticada /dashboard para Dueños y Encargados de Restaurantes.
 * Paleta unificada #007BFF, widgets animados a 60fps, sin paréntesis y con Modo Claro/Oscuro arriba a la derecha.
 */
export default function TenantDashboardPage() {
  const router = useRouter();
  const [data, setData] = useState<DashboardSummaryData | null>(null);
  const [selectedBranchId, setSelectedBranchId] = useState<string>("ALL");
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [isLightMode, setIsLightMode] = useState(true);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("voxly_theme");
      if (saved === "dark-bento") setIsLightMode(false);
    } catch {
      // Ignora
    }
  }, []);

  function toggleTheme() {
    setIsLightMode((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(
          "voxly_theme",
          next ? "hybrid-light" : "dark-bento"
        );
      } catch {
        // Ignora
      }
      return next;
    });
  }

  const loadDashboard = useCallback(
    async (branchIdToQuery: string) => {
      setFetchError(null);
      try {
        const res = await fetch(
          `${API_BASE_URL}/tenant/dashboard-summary?sucursalId=${encodeURIComponent(
            branchIdToQuery
          )}`,
          { credentials: "include" }
        );
        if (res.status === 401) {
          router.replace("/login");
          return;
        }
        if (res.status === 403) {
          router.replace("/login?error=suspended");
          return;
        }
        if (!res.ok) {
          setFetchError("No se pudo cargar la información del restaurante.");
          return;
        }
        const json = (await res.json()) as { dashboard: DashboardSummaryData };
        setData(json.dashboard);
        setSelectedBranchId(json.dashboard.branchSelector.selectedSucursalId);
      } catch {
        setFetchError(
          "Error de conexión con el servidor backend. Verifica que esté corriendo."
        );
      } finally {
        setLoading(false);
      }
    },
    [router]
  );

  useEffect(() => {
    void loadDashboard(selectedBranchId);
  }, [loadDashboard, selectedBranchId]);

  async function handleLogout() {
    try {
      await fetch(`${API_BASE_URL}/auth/logout`, {
        method: "POST",
        credentials: "include"
      });
    } finally {
      router.replace("/login");
    }
  }

  const activeBranch =
    data?.branchSelector.selectedBranch ??
    data?.branchSelector.sucursales[0] ??
    null;

  return (
    <div
      data-theme={isLightMode ? "hybrid-light" : "dark-bento"}
      className="flex min-h-[100dvh] flex-col bg-voxly-bg text-voxly-text transition-colors duration-200 lg:flex-row"
    >
      <aside className="flex w-full flex-col justify-between border-b border-white/10 bg-[#0B0F19] px-5 py-4 text-white lg:min-h-[100dvh] lg:w-72 lg:border-b-0 lg:border-r">
        <div>
          <div className="flex items-center justify-between lg:block">
            <VoxlyLogo variant="dark-bg" className="h-10 w-auto" />
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="rounded-xl border border-white/15 bg-[#111827] px-3 py-1.5 text-xs font-medium text-slate-300 lg:hidden"
            >
              Salir
            </button>
          </div>

          {data && (
            <div className="mt-6 rounded-2xl border border-white/10 bg-[#111827] p-4">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#007BFF]">
                  RESTAURANTE • {data.organizacion.plan}
                </span>
                <span className="rounded bg-[#007BFF]/20 px-2 py-0.5 text-[10px] font-bold text-[#007BFF]">
                  {data.user.rol}
                </span>
              </div>

              <p className="mt-1.5 truncate text-base font-bold text-white">
                {data.organizacion.nombre}
              </p>
              <p className="truncate text-xs text-slate-400">
                {data.user.email}
              </p>

              <div className="mt-4 border-t border-white/10 pt-3">
                <label className="block text-[11px] font-medium text-slate-400">
                  Sucursal Activa
                </label>

                {data.branchSelector.canSwitchBranch ? (
                  <select
                    value={selectedBranchId}
                    onChange={(e) => setSelectedBranchId(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-[#007BFF]/45 bg-[#0B0F19] px-3 py-2 text-xs font-semibold text-white focus:border-[#007BFF] focus:outline-none"
                  >
                    <option value="ALL">
                      Todas las sucursales • {data.branchSelector.sucursales.length}
                    </option>
                    {data.branchSelector.sucursales.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.nombre} • {s.ciudad ?? "Asunción"}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="mt-1.5 flex items-center justify-between rounded-xl border border-white/10 bg-[#0B0F19] px-3 py-2 text-xs">
                    <span className="font-semibold text-white">
                      {activeBranch?.nombre ?? "Casa Matriz"}
                    </span>
                    <span className="text-[10px] text-[#007BFF]">
                      {data.user.rol === "ENCARGADO" ? "Sucursal Fija" : "Única"}
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}

          <nav className="mt-6 hidden space-y-1.5 lg:block">
            <div className="flex items-center gap-3 rounded-xl bg-[#007BFF]/20 px-3.5 py-2.5 text-xs font-semibold text-[#007BFF] ring-1 ring-[#007BFF]/40">
              <span className="h-2 w-2 rounded-full bg-[#007BFF]" />
              <span>Resumen del Restaurante</span>
            </div>
            <div className="flex items-center justify-between rounded-xl px-3.5 py-2.5 text-xs text-slate-500">
              <span>Menú y Costos</span>
              <span className="rounded bg-white/5 px-1.5 py-0.5 text-[10px]">
                Fase 2
              </span>
            </div>
            <div className="flex items-center justify-between rounded-xl px-3.5 py-2.5 text-xs text-slate-500">
              <span>Caja y Cocina</span>
              <span className="rounded bg-white/5 px-1.5 py-0.5 text-[10px]">
                Fase 3
              </span>
            </div>
          </nav>
        </div>

        <div className="hidden border-t border-white/10 pt-4 lg:block">
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="w-full rounded-xl border border-white/15 bg-white/5 px-3.5 py-2.5 text-xs font-semibold text-slate-200 transition hover:border-[#007BFF]/50 hover:text-white"
          >
            Cerrar sesión
          </button>
        </div>
      </aside>

      <div className="flex flex-1 flex-col">
        <header className="sticky top-0 z-20 flex items-center justify-end border-b border-voxly-border bg-voxly-surface/95 px-5 py-3 shadow-sm sm:px-8">
          <button
            type="button"
            onClick={toggleTheme}
            className="inline-flex min-h-[36px] items-center gap-2 rounded-xl border border-voxly-border bg-voxly-elevated px-3.5 py-1.5 text-xs font-semibold text-voxly-text transition hover:border-[#007BFF]/50 active:scale-[0.98]"
          >
            <ThemeSvgIcon isLight={isLightMode} />
            <span>{isLightMode ? "Modo Oscuro" : "Modo Claro"}</span>
          </button>
        </header>

        <main className="flex-1 p-5 sm:p-8">
          <div className="mx-auto max-w-5xl">
            {fetchError && (
              <div className="voxly-widget mb-6 rounded-2xl border border-[#007BFF]/35 bg-[#007BFF]/10 p-4 text-xs text-voxly-text">
                {fetchError}
              </div>
            )}

            {loading || !data ? (
              <div className="flex min-h-[45vh] items-center justify-center">
                <div className="h-8 w-8 animate-spin rounded-full border-2 border-voxly-border border-t-[#007BFF]" />
              </div>
            ) : (
              <div key={selectedBranchId}>
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <span className="inline-flex items-center gap-2 rounded-full bg-[#007BFF]/15 px-3 py-1 text-xs font-semibold text-[#007BFF]">
                      {selectedBranchId === "ALL"
                        ? "Vista Consolidada Multi-Sucursal"
                        : `Sucursal: ${activeBranch?.nombre ?? "Casa Matriz"}`}
                    </span>
                    <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">
                      Bienvenido, {data.user.nombre.replace(/[()]/g, "")}
                    </h1>
                    <p className="mt-1 text-xs text-voxly-muted sm:text-sm">
                      Restaurante: <strong>{data.organizacion.nombre}</strong> •{" "}
                      <code>{data.organizacion.zonaHoraria}</code> •{" "}
                      <code>{data.organizacion.moneda}</code>
                    </p>
                  </div>

                  <div
                    className="voxly-widget rounded-2xl border border-voxly-border bg-voxly-surface px-4 py-3 shadow-sm"
                    style={{ animationDelay: "40ms" }}
                  >
                    <p className="text-[11px] text-voxly-muted">
                      WhatsApp •{" "}
                      {selectedBranchId === "ALL"
                        ? "Estado General"
                        : (activeBranch?.nombre ?? "Sucursal")}
                    </p>
                    <div className="mt-1 flex items-center gap-2">
                      <span className="h-2.5 w-2.5 rounded-full bg-[#007BFF]" />
                      <span className="text-sm font-bold text-[#007BFF]">
                        {activeBranch?.whatsappStatus ?? "DESCONECTADO"}
                      </span>
                    </div>
                  </div>
                </div>

                <section className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div
                    className="voxly-widget rounded-2xl border border-voxly-border bg-voxly-surface p-5 shadow-sm"
                    style={{ animationDelay: "0ms" }}
                  >
                    <p className="text-xs text-voxly-muted">
                      Platos y Productos en Carta
                    </p>
                    <p className="mt-2 text-2xl font-bold text-[#007BFF]">
                      {data.metrics.productosCount}
                    </p>
                    <p className="mt-1 text-xs text-voxly-muted">
                      Base: {formatGuaranies(0)}
                    </p>
                  </div>

                  <div
                    className="voxly-widget rounded-2xl border border-voxly-border bg-voxly-surface p-5 shadow-sm"
                    style={{ animationDelay: "60ms" }}
                  >
                    <p className="text-xs text-voxly-muted">Pedidos Operativos</p>
                    <p className="mt-2 text-2xl font-bold text-[#007BFF]">
                      {data.metrics.pedidosCount}
                    </p>
                    <p className="mt-1 text-xs text-voxly-muted">
                      Canales: VOZ y WHATSAPP
                    </p>
                  </div>

                  <div
                    className="voxly-widget rounded-2xl border border-voxly-border bg-voxly-surface p-5 shadow-sm"
                    style={{ animationDelay: "120ms" }}
                  >
                    <p className="text-xs text-voxly-muted">
                      Clientes del Restaurante
                    </p>
                    <p className="mt-2 text-2xl font-bold text-[#007BFF]">
                      {data.metrics.clientesCount}
                    </p>
                    <p className="mt-1 text-xs text-voxly-muted">
                      Memoria compartida entre sucursales
                    </p>
                  </div>
                </section>
              </div>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
