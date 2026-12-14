"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  formatGuaranies,
  type CeldaCalorHorario,
  type MatrizCalorHorariosResult
} from "@voxly/logica";
import { TenantNavSidebar } from "../../components/TenantNavSidebar";
import {
  KPI_TONE_HEX,
  LiveNowBar,
  OnboardingCard,
  Sparkline,
  TopDishesCard,
  TrendBadge,
  type KpiTone,
  type OnboardingDto,
  type PlatoMasVendidoDto
} from "../../components/DashboardInsights";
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
  readonly whatsappStatus: "CONECTADO" | "PENDIENTE_QR" | "DESCONECTADO" | "ERROR";
  readonly whatsappError?: string | null;
  readonly googleCalendarConectado?: boolean;
}

interface ReservaHoyItem {
  readonly id: string;
  readonly sucursalId: string;
  readonly sucursalNombre: string;
  readonly nombreCliente: string;
  readonly telefonoCliente: string;
  readonly cantidadPersonas: number;
  readonly fechaHoraInicio: string;
  readonly fechaHoraFin: string;
  readonly zonaOMesa: string;
  readonly canal: "VOZ" | "WHATSAPP" | "MANUAL";
  readonly estado:
    | "PENDIENTE"
    | "CONFIRMADA"
    | "SENTADA"
    | "COMPLETADA"
    | "CANCELADA"
    | "NO_SHOW";
  readonly sincronizadoGoogleCalendar: boolean;
}

interface TendenciaKpi {
  readonly previo: number;
  readonly variacionPct: number | null;
}

interface DashboardSummaryData {
  readonly periodoSeleccionado: "HOY" | "7D" | "30D";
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
  readonly executiveKpis: {
    readonly dineroRecaudado: {
      readonly totalFacturadoGs: number;
      readonly gananciaBrutaEstimadaGs: number | null;
      readonly vozGs: number;
      readonly whatsappGs: number;
      readonly manualGs: number;
      readonly vozPedidosCount: number;
      readonly whatsappPedidosCount: number;
      readonly manualPedidosCount: number;
    };
    readonly clientesAtendidos: {
      readonly clientesUnicosHoy: number;
      readonly clientesUnicosPeriodo: number;
      readonly llamadasIaCount: number;
      readonly mensajesWhatsappCount: number;
    };
    readonly duracionLlamadas: {
      readonly promedioSegundos: number;
      readonly minimoSegundos: number;
      readonly maximoSegundos: number;
      readonly totalLlamadasAtendidas: number;
      readonly tasaConversionPorcentaje: number;
      readonly minutosUsadosMes: number;
      readonly limiteMinutosMes: number;
    };
    readonly reservasHoy: {
      readonly confirmadasCount: number;
      readonly personasEsperadasHoy: number;
      readonly proximaReserva: {
        readonly id: string;
        readonly nombreCliente: string;
        readonly cantidadPersonas: number;
        readonly fechaHoraInicio: string;
        readonly zonaOMesa: string;
      } | null;
    };
  };
  readonly tendencias?: {
    readonly etiquetaComparacion: string;
    readonly dineroRecaudado: TendenciaKpi;
    readonly clientesAtendidos: TendenciaKpi;
    readonly llamadasIa: TendenciaKpi;
    readonly reservasHoy: TendenciaKpi;
  };
  readonly series?: {
    readonly dias: readonly {
      readonly fecha: string;
      readonly montoGs: number;
      readonly clientes: number;
      readonly llamadas: number;
    }[];
  };
  readonly platosMasVendidos?: readonly PlatoMasVendidoDto[];
  readonly onboarding?: OnboardingDto;
  readonly heatmapHorarios: MatrizCalorHorariosResult;
  readonly rendimientoLlamadas: {
    readonly distribucion: {
      readonly menosDe1Min: number;
      readonly entre1Y3Min: number;
      readonly entre3Y5Min: number;
      readonly masDe5Min: number;
    };
    readonly minimoSegundos: number;
    readonly maximoSegundos: number;
    readonly promedioSegundos: number;
    readonly comparativaCanales: {
      readonly vozIaIngresosGs: number;
      readonly whatsappIaIngresosGs: number;
      readonly manualIngresosGs: number;
    };
  };
  readonly proximasReservasHoy: readonly ReservaHoyItem[];
  readonly conciliacionRapidaHoy: {
    readonly efectivoGs: number;
    readonly transferenciaGs: number;
    readonly posTarjetaGs: number;
    readonly deliveryMotoboysGs: number;
    readonly promedioCocinaMin: number | null;
    readonly promedioDeliveryMin: number | null;
  };
}

function formatSecondsAsMinSec(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}m ${String(s).padStart(2, "0")}s`;
}

function KpiSvgIcon({
  type,
  tone = "blue"
}: {
  readonly type: "revenue" | "clients" | "phone" | "calendar";
  readonly tone?: KpiTone;
}) {
  return (
    <span style={{ color: KPI_TONE_HEX[tone] }} className="inline-flex">
      <KpiSvgGlyph type={type} />
    </span>
  );
}

function KpiSvgGlyph({
  type
}: {
  readonly type: "revenue" | "clients" | "phone" | "calendar";
}) {
  switch (type) {
    case "revenue":
      return (
        <svg
          className="h-4 w-4"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <line x1="12" y1="1" x2="12" y2="23" />
          <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
        </svg>
      );
    case "clients":
      return (
        <svg
          className="h-4 w-4"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
          <path d="M16 3.13a4 4 0 0 1 0 7.75" />
        </svg>
      );
    case "phone":
      return (
        <svg
          className="h-4 w-4"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
        </svg>
      );
    case "calendar":
    default:
      return (
        <svg
          className="h-4 w-4"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
          <line x1="16" y1="2" x2="16" y2="6" />
          <line x1="8" y1="2" x2="8" y2="6" />
          <line x1="3" y1="10" x2="21" y2="10" />
        </svg>
      );
  }
}

export default function TenantDashboardPage() {
  const router = useRouter();
  const [data, setData] = useState<DashboardSummaryData | null>(null);
  const [selectedBranchId, setSelectedBranchId] = useState<string>("ALL");
  const [periodo, setPeriodo] = useState<"HOY" | "7D" | "30D">("7D");
  const [heatmapLayer, setHeatmapLayer] = useState<
    "TODO" | "PEDIDOS" | "LLAMADAS" | "WHATSAPP"
  >("TODO");
  const [mobileDayIndex, setMobileDayIndex] = useState<number>(4); // Viernes por defecto
  const [activeHeatCell, setActiveHeatCell] =
    useState<CeldaCalorHorario | null>(null);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const loadDashboard = useCallback(
    async (branchIdToQuery: string, periodoToQuery: "HOY" | "7D" | "30D") => {
      setFetchError(null);
      try {
        const res = await fetch(
          `${API_BASE_URL}/tenant/dashboard-summary?sucursalId=${encodeURIComponent(
            branchIdToQuery
          )}&periodo=${encodeURIComponent(periodoToQuery)}`,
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
          setFetchError("No se pudo cargar el centro ejecutivo del restaurante.");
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
    void loadDashboard(selectedBranchId, periodo);
  }, [loadDashboard, periodo, selectedBranchId]);

  async function handleQuickReservaState(
    reservaId: string,
    nuevoEstado: "CONFIRMADA" | "SENTADA"
  ) {
    try {
      const res = await fetch(
        `${API_BASE_URL}/reservas/${encodeURIComponent(reservaId)}/estado`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ estado: nuevoEstado })
        }
      );
      if (res.ok) {
        await loadDashboard(selectedBranchId, periodo);
      }
    } catch {
      // Silencioso
    }
  }

  const activeBranch =
    data?.branchSelector.selectedBranch ??
    data?.branchSelector.sucursales[0] ??
    null;

  const branchQuery =
    selectedBranchId && selectedBranchId !== "ALL"
      ? `?sucursalId=${encodeURIComponent(selectedBranchId)}`
      : activeBranch
        ? `?sucursalId=${encodeURIComponent(activeBranch.id)}`
        : "";

  const cleanUserName = useMemo(() => {
    if (!data?.user.nombre) return "Director";
    return data.user.nombre
      .replace(/\([^)]*\)/g, "")
      .replace(/\s+/g, " ")
      .trim();
  }, [data?.user.nombre]);

  function getCellValueAndIntensity(cell: CeldaCalorHorario): {
    readonly count: number;
    readonly intensity: number;
  } {
    switch (heatmapLayer) {
      case "PEDIDOS":
        return { count: cell.pedidos, intensity: cell.intensidadPedidos };
      case "LLAMADAS":
        return { count: cell.llamadas, intensity: cell.intensidadLlamadas };
      case "WHATSAPP":
        return { count: cell.whatsapp, intensity: cell.intensidadWhatsapp };
      case "TODO":
      default:
        return { count: cell.todo, intensity: cell.intensidadTodo };
    }
  }

  function getCellColorStyle(intensity: number): React.CSSProperties {
    if (intensity <= 0) {
      return {
        backgroundColor: "rgba(148, 163, 184, 0.08)",
        borderColor: "rgba(148, 163, 184, 0.14)"
      };
    }
    if (intensity < 0.35) {
      return {
        backgroundColor: "rgba(0, 123, 255, 0.22)",
        borderColor: "rgba(0, 123, 255, 0.35)"
      };
    }
    if (intensity < 0.72) {
      return {
        backgroundColor: "rgba(0, 123, 255, 0.58)",
        borderColor: "rgba(0, 123, 255, 0.78)"
      };
    }
    return {
      background:
        "linear-gradient(135deg, rgba(0,123,255,0.92) 0%, rgba(44,234,163,0.92) 100%)",
      borderColor: "#2CEAA3"
    };
  }

  const periodLabel =
    periodo === "HOY"
      ? "Hoy"
      : periodo === "30D"
        ? "Últimos 30 días"
        : "Últimos 7 días";

  return (
    <TenantNavSidebar
      activePath="/dashboard"
      orgName={data?.organizacion.nombre ?? ""}
      orgPlan={data?.organizacion.plan ?? "PRO"}
      userEmail={data?.user.email ?? ""}
      userRole={data?.user.rol ?? "DUENO"}
      sucursales={data?.branchSelector.sucursales ?? []}
      selectedSucursalId={selectedBranchId}
      allowAllBranches={data?.branchSelector.canSelectAll ?? false}
      canSwitchBranch={data?.branchSelector.canSwitchBranch ?? false}
      onSelectSucursal={(id) => setSelectedBranchId(id)}
    >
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
        <div key={`${selectedBranchId}-${periodo}`} className="space-y-6">
          {/* ================================================================
              CABECERA EJECUTIVA + FILTRO DE PERÍODO (HOY | 7 DÍAS | 30 DÍAS)
              ================================================================ */}
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div>
              <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
                Bienvenido, {cleanUserName}
              </h1>
              <p className="mt-1 text-xs text-voxly-muted sm:text-sm">
                Restaurante <strong>{data.organizacion.nombre}</strong> • Zona
                horaria <code>{data.organizacion.zonaHoraria}</code> • Moneda{" "}
                <code>{data.organizacion.moneda}</code>
              </p>
            </div>

            {/* Selector de Período Ejecutivo */}
            <div className="inline-flex self-start rounded-2xl border border-voxly-border bg-voxly-surface p-1 shadow-sm sm:self-center">
              {(
                [
                  { id: "HOY", label: "Hoy" },
                  { id: "7D", label: "7 días" },
                  { id: "30D", label: "30 días" }
                ] as const
              ).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPeriodo(p.id)}
                  className={`min-h-[38px] rounded-xl px-4 py-1.5 text-xs font-bold transition ${
                    periodo === p.id
                      ? "bg-[#007BFF] text-white shadow-sm"
                      : "text-voxly-muted hover:text-voxly-text"
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          {/* ================================================================
              0. EN VIVO AHORA + GUÍA PARA CLIENTES NUEVOS
              ================================================================ */}
          <LiveNowBar sucursalId={selectedBranchId} />

          {data.onboarding && data.user.rol === "DUENO" && (
            <OnboardingCard
              onboarding={data.onboarding}
              organizacionId={data.organizacion.id}
              branchQuery={branchQuery}
            />
          )}

          {/* ================================================================
              1. FILA SUPERIOR — 4 KPI CARDS EJECUTIVAS
              ================================================================ */}
          <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {/* Card 1: Dinero Recaudado en Pedidos */}
            <article
              className="voxly-widget flex flex-col justify-between rounded-2xl border border-voxly-border bg-voxly-surface p-5 shadow-sm"
              style={{ animationDelay: "0ms" }}
            >
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-voxly-muted">
                    Dinero Recaudado • {periodLabel}
                  </span>
                  <span
                    className="flex h-8 w-8 items-center justify-center rounded-xl"
                    style={{ backgroundColor: `${KPI_TONE_HEX.mint}1A` }}
                  >
                    <KpiSvgIcon type="revenue" tone="mint" />
                  </span>
                </div>
                <p
                  className="mt-2 font-mono text-2xl font-bold"
                  style={{ color: KPI_TONE_HEX.mint }}
                >
                  {formatGuaranies(
                    data.executiveKpis.dineroRecaudado.totalFacturadoGs
                  )}
                </p>
                {data.executiveKpis.dineroRecaudado.gananciaBrutaEstimadaGs !==
                  null && (
                  <p className="mt-1 text-xs text-voxly-muted">
                    Ganancia Bruta Estimada:{" "}
                    <strong className="font-mono text-voxly-text">
                      {formatGuaranies(
                        data.executiveKpis.dineroRecaudado
                          .gananciaBrutaEstimadaGs
                      )}
                    </strong>
                  </p>
                )}
                <div className="mt-2">
                  <TrendBadge
                    variacionPct={data.tendencias?.dineroRecaudado.variacionPct}
                    actual={data.executiveKpis.dineroRecaudado.totalFacturadoGs}
                    etiqueta={data.tendencias?.etiquetaComparacion}
                  />
                </div>
                {data.series && (
                  <div className="mt-2">
                    <Sparkline
                      valores={data.series.dias.map((d) => d.montoGs)}
                      color={KPI_TONE_HEX.mint}
                      ariaLabel="Facturación por día"
                    />
                  </div>
                )}
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-voxly-border pt-3 text-[11px]">
                <span className="rounded-lg bg-[#007BFF]/15 px-2 py-0.5 font-semibold text-[#007BFF]">
                  Voz:{" "}
                  {formatGuaranies(data.executiveKpis.dineroRecaudado.vozGs)}
                </span>
                <span className="rounded-lg bg-voxly-elevated px-2 py-0.5 font-semibold text-voxly-text">
                  WA:{" "}
                  {formatGuaranies(
                    data.executiveKpis.dineroRecaudado.whatsappGs
                  )}
                </span>
                {data.executiveKpis.dineroRecaudado.manualGs > 0 && (
                  <span className="rounded-lg bg-voxly-elevated px-2 py-0.5 font-medium text-voxly-muted">
                    Manual:{" "}
                    {formatGuaranies(
                      data.executiveKpis.dineroRecaudado.manualGs
                    )}
                  </span>
                )}
              </div>
            </article>

            {/* Card 2: Clientes Atendidos */}
            <article
              className="voxly-widget flex flex-col justify-between rounded-2xl border border-voxly-border bg-voxly-surface p-5 shadow-sm"
              style={{ animationDelay: "50ms" }}
            >
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-voxly-muted">
                    Clientes Atendidos • {periodLabel}
                  </span>
                  <span
                    className="flex h-8 w-8 items-center justify-center rounded-xl"
                    style={{ backgroundColor: `${KPI_TONE_HEX.blue}1A` }}
                  >
                    <KpiSvgIcon type="clients" tone="blue" />
                  </span>
                </div>
                <p
                  className="mt-2 font-mono text-2xl font-bold"
                  style={{ color: KPI_TONE_HEX.blue }}
                >
                  {data.executiveKpis.clientesAtendidos.clientesUnicosPeriodo}
                  <span className="ml-2 font-sans text-xs font-normal text-voxly-muted">
                    clientes únicos
                  </span>
                </p>
                <p className="mt-1 text-xs text-voxly-muted">
                  Atendidos hoy:{" "}
                  <strong className="font-mono text-voxly-text">
                    {data.executiveKpis.clientesAtendidos.clientesUnicosHoy}
                  </strong>
                </p>
                <div className="mt-2">
                  <TrendBadge
                    variacionPct={data.tendencias?.clientesAtendidos.variacionPct}
                    actual={
                      data.executiveKpis.clientesAtendidos.clientesUnicosPeriodo
                    }
                    etiqueta={data.tendencias?.etiquetaComparacion}
                  />
                </div>
                {data.series && (
                  <div className="mt-2">
                    <Sparkline
                      valores={data.series.dias.map((d) => d.clientes)}
                      color={KPI_TONE_HEX.blue}
                      ariaLabel="Clientes únicos por día"
                    />
                  </div>
                )}
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-voxly-border pt-3 text-[11px]">
                <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#007BFF]/15 px-2.5 py-1 font-bold text-[#007BFF]">
                  <span>Llamadas IA:</span>
                  <span className="font-mono">
                    {data.executiveKpis.clientesAtendidos.llamadasIaCount}
                  </span>
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-voxly-border bg-voxly-elevated px-2.5 py-1 font-bold text-voxly-text">
                  <span>Mensajes WhatsApp:</span>
                  <span className="font-mono">
                    {data.executiveKpis.clientesAtendidos.mensajesWhatsappCount}
                  </span>
                </span>
              </div>
            </article>

            {/* Card 3: Duración Promedio de Llamadas */}
            <article
              className="voxly-widget flex flex-col justify-between rounded-2xl border border-voxly-border bg-voxly-surface p-5 shadow-sm"
              style={{ animationDelay: "100ms" }}
            >
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-voxly-muted">
                    Duración Promedio Llamadas
                  </span>
                  <span
                    className="flex h-8 w-8 items-center justify-center rounded-xl"
                    style={{ backgroundColor: `${KPI_TONE_HEX.turquoise}1A` }}
                  >
                    <KpiSvgIcon type="phone" tone="turquoise" />
                  </span>
                </div>
                <p
                  className="mt-2 font-mono text-2xl font-bold"
                  style={{ color: KPI_TONE_HEX.turquoise }}
                >
                  {formatSecondsAsMinSec(
                    data.executiveKpis.duracionLlamadas.promedioSegundos
                  )}
                </p>
                <p className="mt-1 text-xs text-voxly-muted">
                  {data.executiveKpis.duracionLlamadas.totalLlamadasAtendidas}{" "}
                  llamadas • Conversión a pedido:{" "}
                  <strong className="font-mono text-voxly-text">
                    {
                      data.executiveKpis.duracionLlamadas
                        .tasaConversionPorcentaje
                    }
                    %
                  </strong>
                </p>
                <div className="mt-2">
                  <TrendBadge
                    variacionPct={data.tendencias?.llamadasIa.variacionPct}
                    actual={data.executiveKpis.clientesAtendidos.llamadasIaCount}
                    etiqueta={data.tendencias ? "en llamadas" : undefined}
                  />
                </div>
                {data.series && (
                  <div className="mt-2">
                    <Sparkline
                      valores={data.series.dias.map((d) => d.llamadas)}
                      color={KPI_TONE_HEX.turquoise}
                      ariaLabel="Llamadas de voz por día"
                    />
                  </div>
                )}
              </div>

              <div className="mt-4 border-t border-voxly-border pt-3">
                <div className="flex items-center justify-between text-[11px] text-voxly-muted">
                  <span>Cuota mensual de voz</span>
                  <span className="font-mono font-bold text-voxly-text">
                    {data.executiveKpis.duracionLlamadas.minutosUsadosMes} /{" "}
                    {data.executiveKpis.duracionLlamadas.limiteMinutosMes} min
                  </span>
                </div>
                <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-voxly-elevated">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      backgroundColor: KPI_TONE_HEX.turquoise,
                      width: `${Math.min(
                        100,
                        Math.round(
                          (data.executiveKpis.duracionLlamadas
                            .minutosUsadosMes /
                            Math.max(
                              1,
                              data.executiveKpis.duracionLlamadas
                                .limiteMinutosMes
                            )) *
                            100
                        )
                      )}%`
                    }}
                  />
                </div>
              </div>
            </article>

            {/* Card 4: Reservas de Hoy */}
            <article
              className="voxly-widget flex flex-col justify-between rounded-2xl border border-voxly-border bg-voxly-surface p-5 shadow-sm"
              style={{ animationDelay: "150ms" }}
            >
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-voxly-muted">
                    Reservas de Hoy
                  </span>
                  <span
                    className="flex h-8 w-8 items-center justify-center rounded-xl"
                    style={{ backgroundColor: `${KPI_TONE_HEX.blue}1A` }}
                  >
                    <KpiSvgIcon type="calendar" tone="blue" />
                  </span>
                </div>
                <p
                  className="mt-2 font-mono text-2xl font-bold"
                  style={{ color: KPI_TONE_HEX.blue }}
                >
                  {data.executiveKpis.reservasHoy.confirmadasCount}
                  <span className="ml-2 font-sans text-xs font-normal text-voxly-muted">
                    mesas •{" "}
                    {data.executiveKpis.reservasHoy.personasEsperadasHoy}{" "}
                    personas
                  </span>
                </p>
                <p className="mt-1 truncate text-xs text-voxly-muted">
                  {data.executiveKpis.reservasHoy.proximaReserva ? (
                    <>
                      Próxima:{" "}
                      <strong className="text-voxly-text">
                        {new Date(
                          data.executiveKpis.reservasHoy.proximaReserva.fechaHoraInicio
                        ).toLocaleTimeString("es-PY", {
                          hour: "2-digit",
                          minute: "2-digit"
                        })}{" "}
                        ·{" "}
                        {
                          data.executiveKpis.reservasHoy.proximaReserva
                            .nombreCliente
                        }
                      </strong>
                    </>
                  ) : (
                    "Sin reservas pendientes para hoy"
                  )}
                </p>
                <div className="mt-2">
                  <TrendBadge
                    variacionPct={data.tendencias?.reservasHoy.variacionPct}
                    actual={data.executiveKpis.reservasHoy.confirmadasCount}
                    etiqueta={data.tendencias ? "vs. ayer" : undefined}
                  />
                </div>
              </div>

              <div className="mt-4 border-t border-voxly-border pt-3">
                <Link
                  href={`/dashboard/reservas${branchQuery}`}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-[#007BFF] hover:underline"
                >
                  <span>Abrir Calendario y Google Calendar</span>
                </Link>
              </div>
            </article>
          </section>

          {/* ================================================================
              2. BLOQUE PRINCIPAL — DETECTOR DE CALOR DE HORARIOS PICO (HEATMAP)
              ================================================================ */}
          <section
            className="voxly-widget rounded-3xl border border-voxly-border bg-voxly-surface p-5 shadow-sm sm:p-6"
            style={{ animationDelay: "180ms" }}
          >
            <div className="flex flex-col justify-between gap-4 border-b border-voxly-border pb-4 lg:flex-row lg:items-center">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base font-bold text-voxly-text sm:text-lg">
                    Detector de Calor de Horarios Pico
                  </h2>
                  {data.heatmapHorarios.picoMaximo && (
                    <span className="rounded-full bg-[#007BFF]/15 px-3 py-0.5 text-[11px] font-bold text-[#007BFF]">
                      Pico: {data.heatmapHorarios.picoMaximo.diaNombre}{" "}
                      {data.heatmapHorarios.picoMaximo.franjaEtiqueta} ·{" "}
                      {data.heatmapHorarios.picoMaximo.totalEventos}{" "}
                      interacciones
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs text-voxly-muted">
                  Toca o pasa el cursor sobre cualquier franja horaria para ver
                  el desglose exacto de pedidos, llamadas y mensajes de WhatsApp
                </p>
              </div>

              {/* Selector de capa en 1 toque */}
              <div className="inline-flex flex-wrap gap-1 rounded-2xl border border-voxly-border bg-voxly-elevated p-1">
                {(
                  [
                    { id: "TODO", label: "Todo" },
                    { id: "PEDIDOS", label: "Pedidos" },
                    { id: "LLAMADAS", label: "Llamadas" },
                    { id: "WHATSAPP", label: "WhatsApp" }
                  ] as const
                ).map((layer) => (
                  <button
                    key={layer.id}
                    type="button"
                    onClick={() => setHeatmapLayer(layer.id)}
                    className={`min-h-[36px] rounded-xl px-3.5 py-1.5 text-xs font-bold transition ${
                      heatmapLayer === layer.id
                        ? "bg-[#007BFF] text-white shadow-sm"
                        : "text-voxly-muted hover:text-voxly-text"
                    }`}
                  >
                    {layer.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Banner interactivo del bloque horario seleccionado o bajo el cursor */}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#007BFF]/30 bg-[#007BFF]/10 px-4 py-2.5 text-xs">
              {activeHeatCell ? (
                <p className="font-semibold text-voxly-text">
                  <strong className="text-[#007BFF]">
                    {activeHeatCell.diaNombre} {activeHeatCell.franjaEtiqueta}
                  </strong>{" "}
                  · {activeHeatCell.pedidos} pedidos · {activeHeatCell.llamadas}{" "}
                  llamadas · {activeHeatCell.whatsapp} mensajes
                </p>
              ) : data.heatmapHorarios.picoMaximo ? (
                <p className="font-medium text-voxly-text">
                  Mayor demanda detectada:{" "}
                  <strong className="text-[#007BFF]">
                    {data.heatmapHorarios.picoMaximo.diaNombre}{" "}
                    {data.heatmapHorarios.picoMaximo.franjaEtiqueta}
                  </strong>{" "}
                  · {data.heatmapHorarios.picoMaximo.pedidos} pedidos ·{" "}
                  {data.heatmapHorarios.picoMaximo.llamadas} llamadas ·{" "}
                  {data.heatmapHorarios.picoMaximo.whatsapp} mensajes
                </p>
              ) : (
                <p className="text-voxly-muted">
                  Selecciona una celda para inspeccionar el tráfico por hora.
                </p>
              )}

              <div className="flex items-center gap-2 text-[11px] text-voxly-muted">
                <span>Baja</span>
                <span className="h-3 w-3 rounded bg-slate-400/20" />
                <span className="h-3 w-3 rounded bg-[#007BFF]/30" />
                <span className="h-3 w-3 rounded bg-[#007BFF]/75" />
                <span className="h-3 w-3 rounded bg-[#2CEAA3]" />
                <span>Hora Pico</span>
              </div>
            </div>

            {/* A) VISTA MOBILE-FIRST (375px): Selector de Día Lun-Dom + Barras Horarias Claras */}
            <div className="mt-4 md:hidden">
              <div className="flex gap-1.5 overflow-x-auto pb-2">
                {data.heatmapHorarios.dias.map((d) => (
                  <button
                    key={d.indice}
                    type="button"
                    onClick={() => setMobileDayIndex(d.indice)}
                    className={`min-h-[40px] shrink-0 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                      mobileDayIndex === d.indice
                        ? "bg-[#007BFF] text-white"
                        : "border border-voxly-border bg-voxly-elevated text-voxly-muted"
                    }`}
                  >
                    {d.corto}
                  </button>
                ))}
              </div>

              <div className="mt-3 space-y-2">
                {data.heatmapHorarios.celdas
                  .filter((c) => c.diaIndice === mobileDayIndex)
                  .map((cell) => {
                    const { count, intensity } = getCellValueAndIntensity(cell);
                    return (
                      <button
                        key={`${cell.diaIndice}-${cell.hora}`}
                        type="button"
                        onClick={() => setActiveHeatCell(cell)}
                        className="flex w-full items-center justify-between gap-3 rounded-xl border border-voxly-border bg-voxly-elevated px-3.5 py-2.5 text-left text-xs"
                      >
                        <span className="w-24 shrink-0 font-mono font-bold text-voxly-text">
                          {cell.franjaEtiqueta}
                        </span>
                        <div className="h-3 flex-1 overflow-hidden rounded-full bg-voxly-surface">
                          <div
                            className="h-full rounded-full transition-all duration-300"
                            style={{
                              width: `${Math.max(
                                count > 0 ? 12 : 0,
                                Math.round(intensity * 100)
                              )}%`,
                              ...getCellColorStyle(intensity)
                            }}
                          />
                        </div>
                        <span className="w-16 shrink-0 text-right font-mono font-bold text-[#007BFF]">
                          {count} act.
                        </span>
                      </button>
                    );
                  })}
              </div>
            </div>

            {/* B) VISTA DESKTOP / TABLET: Matriz Completa 7 Días × 14 Franjas Horarias */}
            <div className="mt-5 hidden overflow-x-auto md:block">
              <table className="w-full min-w-[760px] border-separate border-spacing-1.5 text-center text-xs">
                <thead>
                  <tr>
                    <th className="w-20 py-1.5 text-left text-[11px] font-bold uppercase tracking-wider text-voxly-muted">
                      Día / Hora
                    </th>
                    {data.heatmapHorarios.horas.map((h) => (
                      <th
                        key={h}
                        className="py-1.5 font-mono text-[11px] font-bold text-voxly-muted"
                      >
                        {String(h).padStart(2, "0")}h
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.heatmapHorarios.dias.map((dia) => (
                    <tr key={dia.indice}>
                      <td className="py-1.5 pr-2 text-left text-xs font-bold text-voxly-text">
                        {dia.nombre}
                      </td>
                      {data.heatmapHorarios.horas.map((hora) => {
                        const cell = data.heatmapHorarios.celdas.find(
                          (c) => c.diaIndice === dia.indice && c.hora === hora
                        );
                        if (!cell) return <td key={hora} />;
                        const { count, intensity } =
                          getCellValueAndIntensity(cell);
                        const isSelected =
                          activeHeatCell?.diaIndice === cell.diaIndice &&
                          activeHeatCell?.hora === cell.hora;

                        return (
                          <td key={hora} className="p-0">
                            <button
                              type="button"
                              onMouseEnter={() => setActiveHeatCell(cell)}
                              onClick={() => setActiveHeatCell(cell)}
                              style={getCellColorStyle(intensity)}
                              className={`flex h-10 w-full items-center justify-center rounded-xl border font-mono text-xs font-bold transition hover:scale-105 ${
                                isSelected ? "ring-2 ring-[#007BFF]" : ""
                              } ${
                                intensity >= 0.35
                                  ? "text-white"
                                  : "text-voxly-muted"
                              }`}
                              title={`${cell.diaNombre} ${cell.franjaEtiqueta} · ${cell.pedidos} pedidos · ${cell.llamadas} llamadas · ${cell.whatsapp} mensajes`}
                            >
                              {count > 0 ? count : "·"}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* ================================================================
              3. FILA ANALÍTICA — LLAMADAS IA + RESERVAS DE HOY + CONCILIACIÓN RÁPIDA
              ================================================================ */}
          <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Tarjeta 1: Rendimiento de Llamadas IA */}
            <article
              className="voxly-widget flex flex-col justify-between rounded-2xl border border-voxly-border bg-voxly-surface p-6 shadow-sm"
              style={{ animationDelay: "220ms" }}
            >
              <div>
                <h2 className="text-base font-bold text-voxly-text">
                  Rendimiento de Llamadas IA
                </h2>
                <p className="mt-1 text-xs text-voxly-muted">
                  Distribución real de duración telefónica y comparativa de
                  ingresos por canal automatizado
                </p>

                <div className="mt-4 grid grid-cols-3 gap-2 rounded-2xl border border-voxly-border bg-voxly-elevated p-3 text-center">
                  <div>
                    <span className="block text-[10px] font-semibold uppercase text-voxly-muted">
                      Mínima
                    </span>
                    <span className="mt-0.5 block font-mono text-xs font-bold text-voxly-text">
                      {formatSecondsAsMinSec(
                        data.rendimientoLlamadas.minimoSegundos
                      )}
                    </span>
                  </div>
                  <div className="border-x border-voxly-border">
                    <span className="block text-[10px] font-semibold uppercase text-[#007BFF]">
                      Promedio
                    </span>
                    <span className="mt-0.5 block font-mono text-xs font-bold text-[#007BFF]">
                      {formatSecondsAsMinSec(
                        data.rendimientoLlamadas.promedioSegundos
                      )}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] font-semibold uppercase text-voxly-muted">
                      Máxima
                    </span>
                    <span className="mt-0.5 block font-mono text-xs font-bold text-voxly-text">
                      {formatSecondsAsMinSec(
                        data.rendimientoLlamadas.maximoSegundos
                      )}
                    </span>
                  </div>
                </div>

                <div className="mt-4 space-y-2.5 text-xs">
                  {(
                    [
                      {
                        label: "Menos de 1 min",
                        count:
                          data.rendimientoLlamadas.distribucion.menosDe1Min
                      },
                      {
                        label: "Entre 1 y 3 min",
                        count:
                          data.rendimientoLlamadas.distribucion.entre1Y3Min
                      },
                      {
                        label: "Entre 3 y 5 min",
                        count:
                          data.rendimientoLlamadas.distribucion.entre3Y5Min
                      },
                      {
                        label: "Más de 5 min",
                        count: data.rendimientoLlamadas.distribucion.masDe5Min
                      }
                    ] as const
                  ).map((row) => {
                    const totalCalls = Math.max(
                      1,
                      data.executiveKpis.duracionLlamadas.totalLlamadasAtendidas
                    );
                    const pct = Math.round((row.count / totalCalls) * 100);
                    return (
                      <div key={row.label}>
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-voxly-muted">{row.label}</span>
                          <span className="font-mono font-bold text-voxly-text">
                            {row.count} llamadas · {pct}%
                          </span>
                        </div>
                        <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-voxly-elevated">
                          <div
                            className="h-full rounded-full bg-[#007BFF]"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="mt-5 border-t border-voxly-border pt-4">
                <p className="text-[11px] font-bold uppercase tracking-wider text-voxly-muted">
                  Comparativa de Ingresos IA
                </p>
                <div className="mt-2 grid grid-cols-2 gap-2.5">
                  <div className="rounded-xl border border-voxly-border bg-voxly-elevated p-3">
                    <span className="text-[11px] text-voxly-muted">
                      Voz IA
                    </span>
                    <p className="mt-0.5 font-mono text-xs font-bold text-[#007BFF]">
                      {formatGuaranies(
                        data.rendimientoLlamadas.comparativaCanales
                          .vozIaIngresosGs
                      )}
                    </p>
                  </div>
                  <div className="rounded-xl border border-voxly-border bg-voxly-elevated p-3">
                    <span className="text-[11px] text-voxly-muted">
                      WhatsApp IA
                    </span>
                    <p className="mt-0.5 font-mono text-xs font-bold text-[#007BFF]">
                      {formatGuaranies(
                        data.rendimientoLlamadas.comparativaCanales
                          .whatsappIaIngresosGs
                      )}
                    </p>
                  </div>
                </div>
              </div>
            </article>

            {/* Tarjeta nueva: Platos más vendidos (solo platos del menú) */}
            <TopDishesCard
              platos={data.platosMasVendidos ?? []}
              periodLabel={periodLabel}
              menuHref={`/dashboard/menu${branchQuery}`}
            />

            {/* Tarjeta 2: Próximas Reservas de Hoy */}
            <article
              className="voxly-widget flex flex-col justify-between rounded-2xl border border-voxly-border bg-voxly-surface p-6 shadow-sm"
              style={{ animationDelay: "260ms" }}
            >
              <div>
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-base font-bold text-voxly-text">
                      Próximas Reservas de Hoy
                    </h2>
                    <p className="mt-0.5 text-xs text-voxly-muted">
                      Agenda en vivo sincronizada con Google Calendar
                    </p>
                  </div>
                  <Link
                    href={`/dashboard/reservas${
                      branchQuery ? `${branchQuery}&nueva=1` : "?nueva=1"
                    }`}
                    className="inline-flex min-h-[36px] items-center rounded-xl bg-[#007BFF] px-3 py-1.5 text-xs font-bold text-white transition hover:bg-[#0069D9]"
                  >
                    + Nueva Reserva
                  </Link>
                </div>

                {data.proximasReservasHoy.length === 0 ? (
                  <div className="mt-6 rounded-2xl border border-voxly-border bg-voxly-elevated p-5 text-center text-xs text-voxly-muted">
                    No hay reservas registradas para hoy en esta vista.
                  </div>
                ) : (
                  <div className="mt-4 space-y-2.5">
                    {data.proximasReservasHoy.slice(0, 4).map((res) => (
                      <div
                        key={res.id}
                        className="rounded-2xl border border-voxly-border bg-voxly-elevated p-3.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono text-xs font-extrabold text-[#007BFF]">
                                {new Date(
                                  res.fechaHoraInicio
                                ).toLocaleTimeString("es-PY", {
                                  hour: "2-digit",
                                  minute: "2-digit"
                                })}
                              </span>
                              <span className="text-xs font-bold text-voxly-text">
                                {res.nombreCliente}
                              </span>
                              <span className="rounded bg-[#007BFF]/15 px-2 py-0.5 font-mono text-[10px] font-bold text-[#007BFF]">
                                {res.cantidadPersonas} pers.
                              </span>
                            </div>
                            <p className="mt-1 text-[11px] text-voxly-muted">
                              {res.zonaOMesa} • Canal {res.canal}
                              {res.sincronizadoGoogleCalendar
                                ? " • Google Calendar"
                                : ""}
                            </p>
                          </div>

                          <span className="rounded-full border border-voxly-border bg-voxly-surface px-2.5 py-0.5 text-[10px] font-bold text-voxly-text">
                            {res.estado}
                          </span>
                        </div>

                        {(res.estado === "PENDIENTE" ||
                          res.estado === "CONFIRMADA") && (
                          <div className="mt-2.5 flex items-center gap-2 border-t border-voxly-border pt-2">
                            {res.estado === "PENDIENTE" && (
                              <button
                                type="button"
                                onClick={() =>
                                  void handleQuickReservaState(
                                    res.id,
                                    "CONFIRMADA"
                                  )
                                }
                                className="min-h-[34px] flex-1 rounded-xl bg-[#007BFF] px-2.5 py-1 text-[11px] font-bold text-white"
                              >
                                Confirmar
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                void handleQuickReservaState(res.id, "SENTADA")
                              }
                              className="min-h-[34px] flex-1 rounded-xl border border-[#007BFF]/45 bg-[#007BFF]/15 px-2.5 py-1 text-[11px] font-bold text-[#007BFF] hover:bg-[#007BFF] hover:text-white"
                            >
                              Sentar Mesa
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="mt-4 border-t border-voxly-border pt-3">
                <Link
                  href={`/dashboard/reservas${branchQuery}`}
                  className="text-xs font-bold text-[#007BFF] hover:underline"
                >
                  Ver agenda completa Día, Semana y Mes
                </Link>
              </div>
            </article>

            {/* Tarjeta 3: Conciliación Rápida del Día */}
            <article
              className="voxly-widget flex flex-col justify-between rounded-2xl border border-voxly-border bg-voxly-surface p-6 shadow-sm"
              style={{ animationDelay: "300ms" }}
            >
              <div>
                <h2 className="text-base font-bold text-voxly-text">
                  Conciliación Rápida del Día
                </h2>
                <p className="mt-1 text-xs text-voxly-muted">
                  Resumen automático de pedidos digitales de hoy para cruce con
                  tu POS y liquidación de deliverys
                </p>

                <div className="mt-4 space-y-2.5">
                  <div className="flex items-center justify-between rounded-xl border border-voxly-border bg-voxly-elevated px-3.5 py-2.5 text-xs">
                    <span className="font-semibold text-voxly-text">
                      Efectivo en Pedidos Digitales
                    </span>
                    <span className="font-mono font-bold text-[#007BFF]">
                      {formatGuaranies(data.conciliacionRapidaHoy.efectivoGs)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between rounded-xl border border-voxly-border bg-voxly-elevated px-3.5 py-2.5 text-xs">
                    <span className="font-semibold text-voxly-text">
                      Transferencia y QR
                    </span>
                    <span className="font-mono font-bold text-[#007BFF]">
                      {formatGuaranies(
                        data.conciliacionRapidaHoy.transferenciaGs
                      )}
                    </span>
                  </div>

                  <div className="flex items-center justify-between rounded-xl border border-voxly-border bg-voxly-elevated px-3.5 py-2.5 text-xs">
                    <span className="font-semibold text-voxly-text">
                      POS y Tarjeta
                    </span>
                    <span className="font-mono font-bold text-[#007BFF]">
                      {formatGuaranies(data.conciliacionRapidaHoy.posTarjetaGs)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between rounded-xl border border-[#007BFF]/35 bg-[#007BFF]/10 px-3.5 py-2.5 text-xs">
                    <span className="font-bold text-voxly-text">
                      Envíos para Liquidar a Deliverys
                    </span>
                    <span className="font-mono font-bold text-[#007BFF]">
                      {formatGuaranies(
                        data.conciliacionRapidaHoy.deliveryMotoboysGs
                      )}
                    </span>
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-2.5 border-t border-voxly-border pt-4">
                  <div className="rounded-xl border border-voxly-border bg-voxly-elevated p-3">
                    <span className="text-[11px] text-voxly-muted">
                      Tiempo Prom. Cocina
                    </span>
                    <p
                      className={`mt-0.5 font-mono text-sm font-bold ${
                        data.conciliacionRapidaHoy.promedioCocinaMin === null
                          ? "text-voxly-muted"
                          : "text-[#007BFF]"
                      }`}
                    >
                      {data.conciliacionRapidaHoy.promedioCocinaMin === null
                        ? "Sin datos"
                        : `${String(data.conciliacionRapidaHoy.promedioCocinaMin).replace(".", ",")} min`}
                    </p>
                  </div>
                  <div className="rounded-xl border border-voxly-border bg-voxly-elevated p-3">
                    <span className="text-[11px] text-voxly-muted">
                      Tiempo Prom. Delivery
                    </span>
                    <p
                      className={`mt-0.5 font-mono text-sm font-bold ${
                        data.conciliacionRapidaHoy.promedioDeliveryMin === null
                          ? "text-voxly-muted"
                          : "text-[#007BFF]"
                      }`}
                    >
                      {data.conciliacionRapidaHoy.promedioDeliveryMin === null
                        ? "Sin datos"
                        : `${String(data.conciliacionRapidaHoy.promedioDeliveryMin).replace(".", ",")} min`}
                    </p>
                  </div>
                </div>
              </div>

              <div className="mt-4 border-t border-voxly-border pt-3">
                <Link
                  href={`/dashboard/reportes${branchQuery}`}
                  className="text-xs font-bold text-[#007BFF] hover:underline"
                >
                  Abrir Reportes y Conciliación Completa
                </Link>
              </div>
            </article>
          </section>
        </div>
      )}
    </TenantNavSidebar>
  );
}
