"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { formatGuaranies } from "@voxly/logica";
import {
  NavSvgIcon,
  TenantNavSidebar
} from "../../components/TenantNavSidebar";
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

export default function TenantDashboardPage() {
  const router = useRouter();
  const [data, setData] = useState<DashboardSummaryData | null>(null);
  const [selectedBranchId, setSelectedBranchId] = useState<string>("ALL");
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);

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

  return (
    <TenantNavSidebar
      activePath="/dashboard"
      orgName={data?.organizacion.nombre ?? "Restaurante"}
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
        <div key={selectedBranchId} className="space-y-8">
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

          {/* KPIs Rápidos */}
          <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div
              className="voxly-widget rounded-2xl border border-voxly-border bg-voxly-surface p-5 shadow-sm"
              style={{ animationDelay: "0ms" }}
            >
              <p className="text-xs text-voxly-muted">
                Platos y Productos en Carta
              </p>
              <p className="mt-2 font-mono text-2xl font-bold text-[#007BFF]">
                {data.metrics.productosCount}
              </p>
              <p className="mt-1 text-xs text-voxly-muted">
                Caché en vivo Redis activo
              </p>
            </div>

            <div
              className="voxly-widget rounded-2xl border border-voxly-border bg-voxly-surface p-5 shadow-sm"
              style={{ animationDelay: "60ms" }}
            >
              <p className="text-xs text-voxly-muted">Pedidos Operativos</p>
              <p className="mt-2 font-mono text-2xl font-bold text-[#007BFF]">
                {data.metrics.pedidosCount}
              </p>
              <p className="mt-1 text-xs text-voxly-muted">
                Canales: VOZ, WHATSAPP y MANUAL
              </p>
            </div>

            <div
              className="voxly-widget rounded-2xl border border-voxly-border bg-voxly-surface p-5 shadow-sm"
              style={{ animationDelay: "120ms" }}
            >
              <p className="text-xs text-voxly-muted">
                Clientes del Restaurante
              </p>
              <p className="mt-2 font-mono text-2xl font-bold text-[#007BFF]">
                {data.metrics.clientesCount}
              </p>
              <p className="mt-1 text-xs text-voxly-muted">
                Base format: {formatGuaranies(45000)}
              </p>
            </div>
          </section>

          {/* Módulos Operativos Fase 2 */}
          <section className="space-y-3">
            <h2 className="text-xs font-bold uppercase tracking-wider text-voxly-muted">
              Módulos Operativos del Restaurante
            </h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <Link
                href={`/dashboard/menu${branchQuery}`}
                className="voxly-widget group rounded-2xl border border-voxly-border bg-voxly-surface p-5 shadow-sm transition hover:border-[#007BFF]"
                style={{ animationDelay: "140ms" }}
              >
                <div className="flex items-center justify-between">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#007BFF]/15 text-[#007BFF]">
                    <NavSvgIcon name="menu" className="h-5 w-5" />
                  </span>
                  <span className="rounded-full bg-[#007BFF]/15 px-2.5 py-0.5 text-[10px] font-bold text-[#007BFF]">
                    IA + REDIS
                  </span>
                </div>
                <h3 className="mt-4 text-base font-bold text-voxly-text group-hover:text-[#007BFF]">
                  Catálogo e Importador IA
                </h3>
                <p className="mt-1 text-xs text-voxly-muted">
                  Sube tu carta en PDF, foto o CSV, edita costos de insumo,
                  modificadores y activa/desactiva stock con 1 toque.
                </p>
              </Link>

              <Link
                href={`/dashboard/reportes${branchQuery}`}
                className="voxly-widget group rounded-2xl border border-voxly-border bg-voxly-surface p-5 shadow-sm transition hover:border-[#007BFF]"
                style={{ animationDelay: "180ms" }}
              >
                <div className="flex items-center justify-between">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#007BFF]/15 text-[#007BFF]">
                    <NavSvgIcon name="reports" className="h-5 w-5" />
                  </span>
                  <span className="rounded-full bg-[#007BFF]/15 px-2.5 py-0.5 text-[10px] font-bold text-[#007BFF]">
                    CIERRE + CSV
                  </span>
                </div>
                <h3 className="mt-4 text-base font-bold text-voxly-text group-hover:text-[#007BFF]">
                  Reportes de Ventas y Cierre
                </h3>
                <p className="mt-1 text-xs text-voxly-muted">
                  Arqueo por método de pago, ganancia bruta real, ranking de
                  platos, tiempos de cocina y exportación Excel/PDF.
                </p>
              </Link>

              <Link
                href={`/dashboard/configuracion${branchQuery}`}
                className="voxly-widget group rounded-2xl border border-voxly-border bg-voxly-surface p-5 shadow-sm transition hover:border-[#007BFF]"
                style={{ animationDelay: "220ms" }}
              >
                <div className="flex items-center justify-between">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#007BFF]/15 text-[#007BFF]">
                    <NavSvgIcon name="config" className="h-5 w-5" />
                  </span>
                  <span className="rounded-full bg-[#007BFF]/15 px-2.5 py-0.5 text-[10px] font-bold text-[#007BFF]">
                    PIN + ZONAS
                  </span>
                </div>
                <h3 className="mt-4 text-base font-bold text-voxly-text group-hover:text-[#007BFF]">
                  Configuración y PINs
                </h3>
                <p className="mt-1 text-xs text-voxly-muted">
                  Genera PINs de 4 dígitos para Caja y Cocina, copia el enlace
                  directo del local y administra zonas de delivery.
                </p>
              </Link>

              <Link
                href={`/caja${branchQuery}`}
                className="voxly-widget group rounded-2xl border border-voxly-border bg-voxly-surface p-5 shadow-sm transition hover:border-[#007BFF]"
                style={{ animationDelay: "260ms" }}
              >
                <div className="flex items-center justify-between">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#007BFF]/15 text-[#007BFF]">
                    <NavSvgIcon name="caja" className="h-5 w-5" />
                  </span>
                  <span className="rounded-full bg-[#007BFF]/15 px-2.5 py-0.5 text-[10px] font-bold text-[#007BFF]">
                    TIEMPO REAL
                  </span>
                </div>
                <h3 className="mt-4 text-base font-bold text-voxly-text group-hover:text-[#007BFF]">
                  Terminal de Caja
                </h3>
                <p className="mt-1 text-xs text-voxly-muted">
                  Kanban en vivo con alarma sonora, impresión térmica 80mm,
                  copia de RUC en 1 clic, envío a Motoboy y pedidos manuales.
                </p>
              </Link>

              <Link
                href={`/cocina${branchQuery}`}
                className="voxly-widget group rounded-2xl border border-voxly-border bg-voxly-surface p-5 shadow-sm transition hover:border-[#007BFF]"
                style={{ animationDelay: "300ms" }}
              >
                <div className="flex items-center justify-between">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#007BFF]/15 text-[#007BFF]">
                    <NavSvgIcon name="cocina" className="h-5 w-5" />
                  </span>
                  <span className="rounded-full bg-[#007BFF]/15 px-2.5 py-0.5 text-[10px] font-bold text-[#007BFF]">
                    KDS CERO PRECIOS
                  </span>
                </div>
                <h3 className="mt-4 text-base font-bold text-voxly-text group-hover:text-[#007BFF]">
                  Monitor de Cocina KDS
                </h3>
                <p className="mt-1 text-xs text-voxly-muted">
                  Comandas de alto contraste con cronómetro semáforo, alertas de
                  cancelación en vivo y privacidad financiera total.
                </p>
              </Link>
            </div>
          </section>
        </div>
      )}
    </TenantNavSidebar>
  );
}
