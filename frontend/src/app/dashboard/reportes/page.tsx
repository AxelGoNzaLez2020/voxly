"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { formatGuaranies } from "@voxly/logica";
import { TenantNavSidebar } from "../../../components/TenantNavSidebar";
import { API_BASE_URL } from "../../../lib/session";

interface ReportesPayload {
  readonly filters: {
    readonly preset: string;
    readonly from: string;
    readonly to: string;
    readonly sucursalId: string;
    readonly canViewAllBranches: boolean;
    readonly showGrossProfit: boolean;
  };
  readonly sucursales: readonly {
    readonly id: string;
    readonly nombre: string;
    readonly ciudad: string | null;
  }[];
  readonly kpis: {
    readonly ventasTotalesGs: number;
    readonly subtotalComidaGs: number;
    readonly totalDeliveryRecaudadoGs: number;
    readonly gananciaBrutaRealGs: number | null;
    readonly margenPorcentaje: number | null;
    readonly pedidosEntregadosCount: number;
    readonly pedidosCanceladosCount: number;
    readonly tasaCancelacionPorcentaje: number;
    readonly ticketPromedioGs: number;
    readonly ahorroRetornoIa: {
      readonly whatsappCount: number;
      readonly whatsappGs: number;
      readonly vozCount: number;
      readonly vozGs: number;
      readonly manualCount: number;
      readonly manualGs: number;
    };
  };
  readonly cierreCaja: {
    readonly porMetodoPago: Record<
      string,
      { readonly count: number; readonly totalGs: number }
    >;
    readonly totalDeliveryParaMotoboysGs: number;
    readonly facturacionRuc: {
      readonly conRucCount: number;
      readonly conRucGs: number;
      readonly sinRucCount: number;
      readonly sinRucGs: number;
    };
  };
  readonly rankingProductos: readonly {
    readonly nombre: string;
    readonly unidades: number;
    readonly ingresosGs: number;
    readonly margenGs: number | null;
  }[];
  readonly rendimientoOperativo: {
    readonly promedioAceptacionMinutos: number;
    readonly promedioCocinaMinutos: number;
  };
  readonly listadoVentas: readonly {
    readonly id: string;
    readonly numeroDiario: number;
    readonly sucursalNombre: string;
    readonly createdAt: string;
    readonly canal: string;
    readonly tipoEntrega: string;
    readonly estado: string;
    readonly clienteNombre: string;
    readonly rucFactura: string | null;
    readonly razonSocial: string | null;
    readonly metodoPago: string;
    readonly subtotalGs: number;
    readonly costoDeliveryGs: number;
    readonly totalGs: number;
    readonly gananciaEstimadaGs: number | null;
  }[];
  readonly auditoriaCancelaciones: readonly {
    readonly id: string;
    readonly numeroDiario: number;
    readonly sucursalNombre: string;
    readonly canceladoAt: string;
    readonly canceladoPor: string;
    readonly motivoCancelacion: string;
    readonly totalGs: number;
    readonly requiereDevolucionPago: boolean;
  }[];
}

function DownloadSvgIcon() {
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
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="7 10 12 15 17 10" />
      <line x1="12" y1="15" x2="12" y2="3" />
    </svg>
  );
}

function PrintSvgIcon() {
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
      <polyline points="6 9 6 2 18 2 18 9" />
      <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
      <rect x="6" y="14" width="12" height="8" />
    </svg>
  );
}

function ReportesContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const sucursalIdQuery = searchParams.get("sucursalId") ?? "ALL";

  const [selectedSucursalId, setSelectedSucursalId] =
    useState<string>(sucursalIdQuery);
  const [preset, setPreset] = useState<"HOY" | "AYER" | "7D" | "MES" | "CUSTOM">(
    "HOY"
  );
  const [customFrom, setCustomFrom] = useState<string>("");
  const [customTo, setCustomTo] = useState<string>("");
  const [canalFilter, setCanalFilter] = useState<string>("ALL");
  const [metodoPagoFilter, setMetodoPagoFilter] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState<string>("");

  const [report, setReport] = useState<ReportesPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadReportes = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const params = new URLSearchParams();
      params.set("sucursalId", selectedSucursalId || "ALL");
      params.set("preset", preset);
      if (preset === "CUSTOM" && customFrom) params.set("from", customFrom);
      if (preset === "CUSTOM" && customTo) params.set("to", customTo);
      if (canalFilter !== "ALL") params.set("canal", canalFilter);
      if (metodoPagoFilter !== "ALL")
        params.set("metodoPago", metodoPagoFilter);

      const res = await fetch(
        `${API_BASE_URL}/operacion/reportes?${params.toString()}`,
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
        setErrorMsg("No se pudo generar el reporte de ventas.");
        return;
      }

      const data = (await res.json()) as { reportes: ReportesPayload };
      setReport(data.reportes);
      setSelectedSucursalId(data.reportes.filters.sucursalId);
    } catch {
      setErrorMsg("Error de red al consultar reportes de ventas.");
    } finally {
      setLoading(false);
    }
  }, [
    canalFilter,
    customFrom,
    customTo,
    metodoPagoFilter,
    preset,
    router,
    selectedSucursalId
  ]);

  useEffect(() => {
    void loadReportes();
  }, [loadReportes]);

  function handleExportCsv() {
    if (!report) return;
    const headers = [
      "Pedido #",
      "Sucursal",
      "Fecha y Hora",
      "Canal",
      "Entrega",
      "Estado",
      "Cliente",
      "RUC",
      "Razon Social",
      "Metodo de Pago",
      "Subtotal Comida (Gs.)",
      "Delivery (Gs.)",
      "Total Cobrado (Gs.)",
      ...(report.filters.showGrossProfit ? ["Ganancia Estimada (Gs.)"] : [])
    ];

    const rows = filteredVentas.map((v) => [
      `#${v.numeroDiario}`,
      v.sucursalNombre,
      new Date(v.createdAt).toLocaleString("es-PY"),
      v.canal,
      v.tipoEntrega,
      v.estado,
      v.clienteNombre,
      v.rucFactura ?? "SIN RUC",
      v.razonSocial ?? "",
      v.metodoPago,
      String(v.subtotalGs),
      String(v.costoDeliveryGs),
      String(v.totalGs),
      ...(report.filters.showGrossProfit
        ? [String(v.gananciaEstimadaGs ?? 0)]
        : [])
    ]);

    const csvLines = [headers, ...rows].map((row) =>
      row
        .map((cell) => `"${String(cell ?? "").replace(/"/g, '""')}"`)
        .join(";")
    );

    // BOM UTF-8 (\uFEFF) para que Microsoft Excel en Windows reconozca tildes y Gs.
    const csvContent = "\uFEFF" + csvLines.join("\r\n");
    const blob = new Blob([csvContent], {
      type: "text/csv;charset=utf-8;"
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `voxly_cierre_ventas_${preset.toLowerCase()}_${new Date()
      .toISOString()
      .slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  const filteredVentas = (report?.listadoVentas ?? []).filter((v) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      String(v.numeroDiario).includes(q) ||
      v.clienteNombre.toLowerCase().includes(q) ||
      (v.rucFactura ?? "").toLowerCase().includes(q) ||
      (v.razonSocial ?? "").toLowerCase().includes(q)
    );
  });

  return (
    <TenantNavSidebar
      activePath="/dashboard/reportes"
      sucursales={report?.sucursales ?? []}
      selectedSucursalId={selectedSucursalId}
      allowAllBranches={report?.filters.canViewAllBranches ?? false}
      canSwitchBranch={report?.filters.canViewAllBranches ?? false}
      onSelectSucursal={(id) => setSelectedSucursalId(id)}
    >
      <div className="space-y-6">
        {/* Encabezado y Botones de Exportación CSV / Impresión PDF */}
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#007BFF]/15 px-3 py-1 text-xs font-bold text-[#007BFF]">
              Conciliación Digital • Costo Snapshot Congelado
            </span>
            <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">
              Reportes y Conciliación
            </h1>
            <p className="mt-1 text-xs text-voxly-muted">
              Resumen automático de solo lectura para rendir cuentas con
              deliverys y cruzar lo vendido por la IA contra tu sistema POS
              local.
            </p>
          </div>

          <div className="no-print flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={!report}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#007BFF] px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-[#0069D9] active:scale-[0.98] disabled:opacity-50"
            >
              <DownloadSvgIcon />
              <span>Exportar CSV Excel</span>
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-voxly-border bg-voxly-surface px-4 py-2 text-xs font-semibold text-voxly-text transition hover:border-[#007BFF]"
            >
              <PrintSvgIcon />
              <span>Imprimir o Guardar PDF</span>
            </button>
          </div>
        </div>

        {/* Barra de Filtros: Presets de Fecha + Canal + Método de Pago */}
        <section className="no-print voxly-widget rounded-2xl border border-voxly-border bg-voxly-surface p-4 shadow-sm">
          <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: "HOY", label: "Hoy" },
                  { id: "AYER", label: "Ayer" },
                  { id: "7D", label: "Últimos 7 días" },
                  { id: "MES", label: "Este Mes" },
                  { id: "CUSTOM", label: "Rango Personalizado" }
                ] as const
              ).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPreset(p.id)}
                  className={`rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                    preset === p.id
                      ? "bg-[#007BFF] text-white"
                      : "border border-voxly-border bg-voxly-elevated text-voxly-muted hover:text-voxly-text"
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <select
                value={canalFilter}
                onChange={(e) => setCanalFilter(e.target.value)}
                className="rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-2 text-xs font-semibold text-voxly-text"
              >
                <option value="ALL">Todos los canales</option>
                <option value="WHATSAPP">Canal WhatsApp IA</option>
                <option value="VOZ">Canal Voz IA</option>
                <option value="MANUAL">Canal Manual (Mostrador)</option>
              </select>

              <select
                value={metodoPagoFilter}
                onChange={(e) => setMetodoPagoFilter(e.target.value)}
                className="rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-2 text-xs font-semibold text-voxly-text"
              >
                <option value="ALL">Todos los métodos de pago</option>
                <option value="EFECTIVO">Efectivo</option>
                <option value="TRANSFERENCIA">Transferencia</option>
                <option value="POS_TARJETA">POS / Tarjeta</option>
                <option value="QR">Pago QR</option>
              </select>
            </div>
          </div>

          {preset === "CUSTOM" && (
            <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-voxly-border pt-3">
              <div>
                <label className="block text-[11px] text-voxly-muted">
                  Desde
                </label>
                <input
                  type="date"
                  value={customFrom}
                  onChange={(e) => setCustomFrom(e.target.value)}
                  className="mt-1 rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-1.5 text-xs text-voxly-text"
                />
              </div>
              <div>
                <label className="block text-[11px] text-voxly-muted">
                  Hasta
                </label>
                <input
                  type="date"
                  value={customTo}
                  onChange={(e) => setCustomTo(e.target.value)}
                  className="mt-1 rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-1.5 text-xs text-voxly-text"
                />
              </div>
            </div>
          )}
        </section>

        {errorMsg && (
          <div className="rounded-2xl border border-rose-500/40 bg-rose-500/10 p-4 text-xs font-semibold text-rose-400">
            {errorMsg}
          </div>
        )}

        {loading || !report ? (
          <div className="flex min-h-[40vh] items-center justify-center">
            <div className="h-8 w-8 animate-spin rounded-full border-2 border-voxly-border border-t-[#007BFF]" />
          </div>
        ) : (
          <>
            {/* 1. Tarjetas KPI Superiores */}
            <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
              <div className="voxly-widget rounded-2xl border border-voxly-border bg-voxly-surface p-5 shadow-sm">
                <p className="text-xs font-medium text-voxly-muted">
                  Ventas Totales en Gs.
                </p>
                <p className="mt-2 font-mono text-xl font-bold text-[#007BFF]">
                  {formatGuaranies(report.kpis.ventasTotalesGs)}
                </p>
                <p className="mt-1 text-[11px] text-voxly-muted">
                  Comida: {formatGuaranies(report.kpis.subtotalComidaGs)}
                </p>
              </div>

              {report.filters.showGrossProfit && (
                <div className="voxly-widget rounded-2xl border border-voxly-border bg-voxly-surface p-5 shadow-sm">
                  <p className="text-xs font-medium text-voxly-muted">
                    Ganancia Bruta Real
                  </p>
                  <p className="mt-2 font-mono text-xl font-bold text-[#007BFF]">
                    {formatGuaranies(report.kpis.gananciaBrutaRealGs ?? 0)}
                  </p>
                  <p className="mt-1 text-[11px] text-voxly-muted">
                    Margen sobre comida: {report.kpis.margenPorcentaje ?? 0}%
                  </p>
                </div>
              )}

              <div className="voxly-widget rounded-2xl border border-voxly-border bg-voxly-surface p-5 shadow-sm">
                <p className="text-xs font-medium text-voxly-muted">
                  Entregados vs. Cancelados
                </p>
                <p className="mt-2 font-mono text-xl font-bold text-voxly-text">
                  <span className="text-[#007BFF]">
                    {report.kpis.pedidosEntregadosCount}
                  </span>{" "}
                  / {report.kpis.pedidosCanceladosCount}
                </p>
                <p className="mt-1 text-[11px] text-voxly-muted">
                  Tasa cancelación: {report.kpis.tasaCancelacionPorcentaje}%
                </p>
              </div>

              <div className="voxly-widget rounded-2xl border border-voxly-border bg-voxly-surface p-5 shadow-sm">
                <p className="text-xs font-medium text-voxly-muted">
                  Ticket Promedio
                </p>
                <p className="mt-2 font-mono text-xl font-bold text-[#007BFF]">
                  {formatGuaranies(report.kpis.ticketPromedioGs)}
                </p>
                <p className="mt-1 text-[11px] text-voxly-muted">
                  Por pedido efectivo
                </p>
              </div>

              <div className="voxly-widget rounded-2xl border border-voxly-border bg-voxly-surface p-5 shadow-sm">
                <p className="text-xs font-medium text-voxly-muted">
                  Retorno IA WhatsApp y Voz
                </p>
                <p className="mt-2 font-mono text-xl font-bold text-[#007BFF]">
                  {formatGuaranies(
                    report.kpis.ahorroRetornoIa.whatsappGs +
                      report.kpis.ahorroRetornoIa.vozGs
                  )}
                </p>
                <p className="mt-1 text-[11px] text-voxly-muted">
                  WA: {report.kpis.ahorroRetornoIa.whatsappCount} • Voz:{" "}
                  {report.kpis.ahorroRetornoIa.vozCount} • Manual:{" "}
                  {report.kpis.ahorroRetornoIa.manualCount}
                </p>
              </div>
            </section>

            {/* 2. Conciliación de Pedidos Digitales Voxly + Rendimiento Operativo */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
              <section className="voxly-widget rounded-2xl border border-voxly-border bg-voxly-surface p-6 shadow-sm lg:col-span-2">
                <h2 className="text-base font-bold text-voxly-text">
                  Conciliación de Pedidos Digitales Voxly
                </h2>
                <p className="mt-1 text-xs text-voxly-muted">
                  Resumen automático de solo lectura para rendir cuentas rápido
                  con los deliverys y cruzar lo vendido por la IA contra tu
                  sistema POS local como control antifraude, sin exigir apertura
                  ni cierre manual de billetes.
                </p>

                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {(
                    [
                      { key: "EFECTIVO", label: "Efectivo Cobrado" },
                      {
                        key: "TRANSFERENCIA",
                        label: "Transferencia Bancaria y SIPAP"
                      },
                      { key: "POS_TARJETA", label: "POS y Tarjeta" },
                      { key: "QR", label: "Pago QR" }
                    ] as const
                  ).map((m) => {
                    const row = report.cierreCaja.porMetodoPago[m.key] ?? {
                      count: 0,
                      totalGs: 0
                    };
                    return (
                      <div
                        key={m.key}
                        className="flex items-center justify-between rounded-xl border border-voxly-border bg-voxly-elevated p-4"
                      >
                        <div>
                          <p className="text-xs font-bold text-voxly-text">
                            {m.label}
                          </p>
                          <p className="text-[11px] text-voxly-muted">
                            {row.count} pedidos conciliados
                          </p>
                        </div>
                        <p className="font-mono text-sm font-bold text-[#007BFF]">
                          {formatGuaranies(row.totalGs)}
                        </p>
                      </div>
                    );
                  })}
                </div>

                <div className="mt-4 grid grid-cols-1 gap-3 border-t border-voxly-border pt-4 sm:grid-cols-2">
                  <div className="rounded-xl border border-[#007BFF]/35 bg-[#007BFF]/10 p-3.5">
                    <p className="text-xs font-semibold text-voxly-text">
                      Recaudación por Delivery para Liquidar a Deliverys
                    </p>
                    <p className="mt-1 font-mono text-base font-bold text-[#007BFF]">
                      {formatGuaranies(
                        report.cierreCaja.totalDeliveryParaMotoboysGs
                      )}
                    </p>
                  </div>

                  <div className="rounded-xl border border-voxly-border bg-voxly-elevated p-3.5">
                    <p className="text-xs font-semibold text-voxly-text">
                      Facturación Con RUC vs. Sin RUC
                    </p>
                    <p className="mt-1 text-xs text-voxly-muted">
                      Con RUC:{" "}
                      <strong className="font-mono text-voxly-text">
                        {report.cierreCaja.facturacionRuc.conRucCount} ·{" "}
                        {formatGuaranies(
                          report.cierreCaja.facturacionRuc.conRucGs
                        )}
                      </strong>{" "}
                      • Sin RUC:{" "}
                      <strong className="font-mono text-voxly-text">
                        {report.cierreCaja.facturacionRuc.sinRucCount}
                      </strong>
                    </p>
                  </div>
                </div>
              </section>

              {/* Rendimiento Operativo Real en Minutos */}
              <section className="voxly-widget rounded-2xl border border-voxly-border bg-voxly-surface p-6 shadow-sm">
                <h2 className="text-base font-bold text-voxly-text">
                  Rendimiento Operativo Real
                </h2>
                <p className="mt-1 text-xs text-voxly-muted">
                  Tiempos reales medidos entre recepción, aceptación en Caja y
                  despacho en Cocina KDS.
                </p>

                <div className="mt-5 space-y-4">
                  <div className="rounded-2xl border border-voxly-border bg-voxly-elevated p-4">
                    <p className="text-xs text-voxly-muted">
                      Tiempo Promedio de Aceptación en Caja
                    </p>
                    <p className="mt-1.5 font-mono text-2xl font-bold text-[#007BFF]">
                      {report.rendimientoOperativo.promedioAceptacionMinutos}{" "}
                      min
                    </p>
                    <p className="mt-1 text-[11px] text-voxly-muted">
                      Desde <code>createdAt</code> hasta{" "}
                      <code>aceptado_cocina_at</code>
                    </p>
                  </div>

                  <div className="rounded-2xl border border-voxly-border bg-voxly-elevated p-4">
                    <p className="text-xs text-voxly-muted">
                      Tiempo Promedio de Preparación en Cocina
                    </p>
                    <p className="mt-1.5 font-mono text-2xl font-bold text-[#007BFF]">
                      {report.rendimientoOperativo.promedioCocinaMinutos} min
                    </p>
                    <p className="mt-1 text-[11px] text-voxly-muted">
                      Desde <code>aceptado_cocina_at</code> hasta{" "}
                      <code>listo_at</code>
                    </p>
                  </div>
                </div>
              </section>
            </div>

            {/* 3. Ranking Top 5 Productos Más Vendidos y Margen */}
            <section className="voxly-widget rounded-2xl border border-voxly-border bg-voxly-surface p-6 shadow-sm">
              <h2 className="text-base font-bold text-voxly-text">
                Ranking de Platos Más Vendidos y Margen
              </h2>
              <p className="mt-1 text-xs text-voxly-muted">
                Calculado usando el <code>costo_unitario_snapshot</code>{" "}
                congelado al momento exacto de cada venta.
              </p>

              {report.rankingProductos.length === 0 ? (
                <p className="mt-4 text-xs text-voxly-muted">
                  No hay platos vendidos en el período seleccionado.
                </p>
              ) : (
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-voxly-border text-[11px] font-bold uppercase tracking-wider text-voxly-muted">
                        <th className="py-2.5 pr-4">#</th>
                        <th className="py-2.5 pr-4">Plato / Producto</th>
                        <th className="py-2.5 pr-4">Unidades Vendidas</th>
                        <th className="py-2.5 pr-4">Ingresos Generados</th>
                        {report.filters.showGrossProfit && (
                          <th className="py-2.5">Margen Bruto</th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-voxly-border">
                      {report.rankingProductos.map((item, idx) => (
                        <tr key={item.nombre}>
                          <td className="py-3 pr-4 font-mono font-bold text-[#007BFF]">
                            0{idx + 1}
                          </td>
                          <td className="py-3 pr-4 font-bold text-voxly-text">
                            {item.nombre}
                          </td>
                          <td className="py-3 pr-4 font-mono text-voxly-text">
                            {item.unidades} u.
                          </td>
                          <td className="py-3 pr-4 font-mono font-bold text-[#007BFF]">
                            {formatGuaranies(item.ingresosGs)}
                          </td>
                          {report.filters.showGrossProfit && (
                            <td className="py-3 font-mono font-bold text-[#007BFF]">
                              {formatGuaranies(item.margenGs ?? 0)}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* 4. Listado Detallado de Ventas del Período */}
            <section className="voxly-widget rounded-2xl border border-voxly-border bg-voxly-surface p-6 shadow-sm">
              <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                <div>
                  <h2 className="text-base font-bold text-voxly-text">
                    Listado Detallado de Ventas ({filteredVentas.length})
                  </h2>
                  <p className="text-xs text-voxly-muted">
                    Historial auditable con cliente, RUC, canal y método de pago
                  </p>
                </div>

                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar por # pedido, cliente o RUC..."
                  className="no-print w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3.5 py-2 text-xs text-voxly-text sm:w-64"
                />
              </div>

              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[780px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-voxly-border text-[11px] font-bold uppercase tracking-wider text-voxly-muted">
                      <th className="py-2.5 pr-3">Pedido</th>
                      <th className="py-2.5 pr-3">Sucursal</th>
                      <th className="py-2.5 pr-3">Cliente / RUC</th>
                      <th className="py-2.5 pr-3">Canal / Entrega</th>
                      <th className="py-2.5 pr-3">Pago</th>
                      <th className="py-2.5 pr-3">Total Cobrado</th>
                      {report.filters.showGrossProfit && (
                        <th className="py-2.5">Ganancia</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-voxly-border">
                    {filteredVentas.map((v) => (
                      <tr key={v.id}>
                        <td className="py-3 pr-3 font-mono font-bold text-[#007BFF]">
                          #{v.numeroDiario}
                          <span className="block text-[10px] font-normal text-voxly-muted">
                            {new Date(v.createdAt).toLocaleTimeString("es-PY", {
                              hour: "2-digit",
                              minute: "2-digit"
                            })}
                          </span>
                        </td>
                        <td className="py-3 pr-3 text-voxly-text">
                          {v.sucursalNombre}
                        </td>
                        <td className="py-3 pr-3">
                          <span className="font-semibold text-voxly-text">
                            {v.clienteNombre}
                          </span>
                          <span className="block font-mono text-[11px] text-voxly-muted">
                            {v.rucFactura
                              ? `RUC: ${v.rucFactura}`
                              : "Sin RUC"}
                          </span>
                        </td>
                        <td className="py-3 pr-3">
                          <span className="rounded bg-[#007BFF]/15 px-2 py-0.5 text-[10px] font-bold text-[#007BFF]">
                            {v.canal}
                          </span>{" "}
                          <span className="text-[11px] text-voxly-muted">
                            • {v.tipoEntrega}
                          </span>
                        </td>
                        <td className="py-3 pr-3 font-semibold text-voxly-text">
                          {v.metodoPago}
                        </td>
                        <td className="py-3 pr-3 font-mono font-bold text-voxly-text">
                          {formatGuaranies(v.totalGs)}
                        </td>
                        {report.filters.showGrossProfit && (
                          <td className="py-3 font-mono font-bold text-[#007BFF]">
                            {formatGuaranies(v.gananciaEstimadaGs ?? 0)}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            {/* 5. Auditoría de Cancelaciones */}
            <section className="voxly-widget rounded-2xl border border-voxly-border bg-voxly-surface p-6 shadow-sm">
              <h2 className="text-base font-bold text-voxly-text">
                Auditoría de Cancelaciones (
                {report.auditoriaCancelaciones.length})
              </h2>
              <p className="mt-1 text-xs text-voxly-muted">
                Registro transparente de quién canceló cada pedido (CLIENTE_IA o
                LOCAL), motivo y si requería devolución de dinero.
              </p>

              {report.auditoriaCancelaciones.length === 0 ? (
                <p className="mt-3 text-xs text-voxly-muted">
                  Sin pedidos cancelados en este período.
                </p>
              ) : (
                <div className="mt-4 space-y-2.5">
                  {report.auditoriaCancelaciones.map((c) => (
                    <div
                      key={c.id}
                      className="flex flex-col justify-between gap-2 rounded-xl border border-rose-500/30 bg-rose-500/5 p-3.5 sm:flex-row sm:items-center"
                    >
                      <div>
                        <p className="text-xs font-bold text-voxly-text">
                          Pedido #{c.numeroDiario} • {c.sucursalNombre} •
                          Cancelado por{" "}
                          <span className="text-rose-400">
                            {c.canceladoPor}
                          </span>
                        </p>
                        <p className="mt-0.5 text-xs text-voxly-muted">
                          Motivo: {c.motivoCancelacion}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="font-mono text-xs font-bold text-voxly-text">
                          {formatGuaranies(c.totalGs)}
                        </p>
                        {c.requiereDevolucionPago && (
                          <span className="inline-block rounded bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-400">
                            Requiere Devolución de Pago
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </TenantNavSidebar>
  );
}

export default function ReportesPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[100dvh] items-center justify-center bg-[#0B0F19] text-white">
          <div className="h-7 w-7 animate-spin rounded-full border-2 border-white/20 border-t-[#007BFF]" />
        </div>
      }
    >
      <ReportesContent />
    </Suspense>
  );
}
