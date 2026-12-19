"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { VoxlyLogo } from "./VoxlyLogo";
import { API_BASE_URL } from "../lib/session";
import { formatPlanLabel, formatRoleLabel } from "../lib/formatters";
import { PulpiGuia } from "./pulpi/PulpiGuia";
import {
  limpiarSesionPanel,
  resolverUrlArchivo,
  usePanelSession
} from "../lib/panel-session";

export interface TenantNavBranchOption {
  readonly id: string;
  readonly nombre: string;
  readonly ciudad?: string | null;
  readonly codigoAcceso?: string | null;
}

interface TenantNavSidebarProps {
  readonly activePath?: string;
  readonly orgName?: string;
  readonly orgPlan?: string;
  readonly userEmail?: string;
  readonly userRole?: string;
  readonly sucursales?: readonly TenantNavBranchOption[];
  readonly selectedSucursalId?: string;
  readonly allowAllBranches?: boolean;
  readonly canSwitchBranch?: boolean;
  readonly onSelectSucursal?: (id: string) => void;
  readonly headerActions?: React.ReactNode;
  readonly children: React.ReactNode;
}

export function NavSvgIcon({
  name,
  className = "h-4 w-4"
}: {
  readonly name:
    | "dashboard"
    | "chats"
    | "calls"
    | "bots"
    | "menu"
    | "reservas"
    | "reports"
    | "config"
    | "terms"
    | "support"
    | "caja"
    | "cocina"
    | "sun"
    | "moon"
    | "logout"
    | "hq";
  readonly className?: string;
}) {
  switch (name) {
    case "calls":
      return (
        <svg
          className={className}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
          <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
          <line x1="12" y1="19" x2="12" y2="23" />
          <line x1="8" y1="23" x2="16" y2="23" />
        </svg>
      );
    case "bots":
      return (
        <svg
          className={className}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <rect x="3" y="8" width="18" height="12" rx="3" />
          <path d="M12 2v6" />
          <circle cx="9" cy="14" r="1.2" fill="currentColor" />
          <circle cx="15" cy="14" r="1.2" fill="currentColor" />
          <path d="M9 17.5h6" />
        </svg>
      );
    case "chats":
      return (
        <svg
          className={className}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
        </svg>
      );
    case "dashboard":
      return (
        <svg
          className={className}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <rect x="3" y="3" width="7" height="7" rx="1.5" />
          <rect x="14" y="3" width="7" height="7" rx="1.5" />
          <rect x="14" y="14" width="7" height="7" rx="1.5" />
          <rect x="3" y="14" width="7" height="7" rx="1.5" />
        </svg>
      );
    case "menu":
      return (
        <svg
          className={className}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
          <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
          <line x1="8" y1="7" x2="16" y2="7" />
          <line x1="8" y1="11" x2="14" y2="11" />
        </svg>
      );
    case "reservas":
      return (
        <svg
          className={className}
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
    case "reports":
      return (
        <svg
          className={className}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <line x1="18" y1="20" x2="18" y2="10" />
          <line x1="12" y1="20" x2="12" y2="4" />
          <line x1="6" y1="20" x2="6" y2="14" />
        </svg>
      );
    case "config":
      return (
        <svg
          className={className}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
          <path d="M7 11V7a5 5 0 0 1 10 0v4" />
        </svg>
      );
    case "terms":
      return (
        <svg
          className={className}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <polyline points="14 2 14 8 20 8" />
          <line x1="16" y1="13" x2="8" y2="13" />
          <line x1="16" y1="17" x2="8" y2="17" />
        </svg>
      );
    case "support":
      return (
        <svg
          className={className}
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
    case "caja":
      return (
        <svg
          className={className}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <rect x="2" y="4" width="20" height="16" rx="2" />
          <line x1="6" y1="8" x2="18" y2="8" />
          <line x1="6" y1="12" x2="10" y2="12" />
          <line x1="14" y1="12" x2="18" y2="12" />
          <line x1="6" y1="16" x2="18" y2="16" />
        </svg>
      );
    case "cocina":
      return (
        <svg
          className={className}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="9" />
          <polyline points="12 7 12 12 15 15" />
        </svg>
      );
    case "moon":
      return (
        <svg
          className={className}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
        </svg>
      );
    case "sun":
      return (
        <svg
          className={className}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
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
    case "hq":
      return (
        <svg
          className={className}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
        </svg>
      );
    case "logout":
    default:
      return (
        <svg
          className={className}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
          <polyline points="16 17 21 12 16 7" />
          <line x1="21" y1="12" x2="9" y2="12" />
        </svg>
      );
  }
}

export function TenantNavSidebar({
  activePath,
  orgName = "",
  orgPlan = "",
  userEmail = "",
  userRole = "",
  sucursales = [],
  selectedSucursalId = "",
  allowAllBranches = false,
  canSwitchBranch = true,
  onSelectSucursal,
  headerActions,
  children
}: TenantNavSidebarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const currentPath = activePath ?? pathname;
  const [isLightMode, setIsLightMode] = useState(true);
  const sesion = usePanelSession();
  // La sesión real manda; las props de cada pantalla quedan como respaldo mientras carga.
  const nombreRestaurante = sesion?.organizacion?.nombre || orgName;
  const planRestaurante = sesion?.organizacion?.plan || orgPlan;
  const rolUsuario = sesion?.rol || userRole;
  const emailUsuario = sesion?.email || userEmail;
  const logoRestaurante = resolverUrlArchivo(sesion?.organizacion?.logoUrl);
  const [logoConError, setLogoConError] = useState(false);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("voxly_theme");
      if (saved === "dark-bento") setIsLightMode(false);
    } catch {
      // Ignora
    }
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = isLightMode
      ? "hybrid-light"
      : "dark-bento";
  }, [isLightMode]);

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

  async function handleLogout() {
    limpiarSesionPanel();
    try {
      await fetch(`${API_BASE_URL}/auth/logout`, {
        method: "POST",
        credentials: "include"
      });
    } finally {
      router.replace("/login");
    }
  }

  const branchQuerySuffix =
    selectedSucursalId && selectedSucursalId !== "ALL"
      ? `?sucursalId=${encodeURIComponent(selectedSucursalId)}`
      : "";

  const navItems = [
    {
      href: "/dashboard",
      match: "/dashboard",
      exact: true,
      label: "Resumen del Restaurante",
      icon: "dashboard" as const
    },
    {
      href: `/dashboard/chats${branchQuerySuffix}`,
      match: "/dashboard/chats",
      exact: false,
      label: "Monitoreo de Chats",
      icon: "chats" as const
    },
    {
      href: `/dashboard/llamadas${branchQuerySuffix}`,
      match: "/dashboard/llamadas",
      exact: false,
      label: "Historial de Llamadas",
      icon: "calls" as const
    },
    {
      href: `/dashboard/bots${branchQuerySuffix}`,
      match: "/dashboard/bots",
      exact: false,
      label: "Bots IA",
      icon: "bots" as const
    },
    {
      href: `/dashboard/menu${branchQuerySuffix}`,
      match: "/dashboard/menu",
      exact: false,
      label: "Catálogo e Importador IA",
      icon: "menu" as const
    },
    {
      href: `/dashboard/reservas${branchQuerySuffix}`,
      match: "/dashboard/reservas",
      exact: false,
      label: "Reservas y Calendario",
      icon: "reservas" as const
    },
    {
      href: `/dashboard/reportes${branchQuerySuffix}`,
      match: "/dashboard/reportes",
      exact: false,
      label: "Reportes y Conciliación",
      icon: "reports" as const
    },
    {
      href: `/dashboard/configuracion${branchQuerySuffix}`,
      match: "/dashboard/configuracion",
      exact: false,
      label: "Configuración y PINs",
      icon: "config" as const
    },
    {
      href: `/dashboard/terminos${branchQuerySuffix}`,
      match: "/dashboard/terminos",
      exact: false,
      label: "Términos de Uso",
      icon: "terms" as const
    },
    {
      href: `/dashboard/soporte${branchQuerySuffix}`,
      match: "/dashboard/soporte",
      exact: false,
      label: "Soporte Técnico",
      icon: "support" as const
    }
  ];

  const activeBranchObj =
    sucursales.find((s) => s.id === selectedSucursalId) ?? sucursales[0];

  return (
    <div
      data-theme={isLightMode ? "hybrid-light" : "dark-bento"}
      className="flex min-h-[100dvh] flex-col bg-voxly-bg text-voxly-text transition-colors duration-200 lg:flex-row"
    >
      {/* Sidebar fijo oscuro de alto contraste (acompaña el scroll en escritorio) */}
      <aside className="no-print voxly-sidebar-scroll flex w-full flex-col justify-between border-b border-white/10 bg-[#0B0F19] px-5 py-4 text-white lg:sticky lg:top-0 lg:h-[100dvh] lg:w-72 lg:shrink-0 lg:overflow-y-auto lg:border-b-0 lg:border-r">
        <div>
          <div className="flex items-center justify-between">
            <VoxlyLogo variant="dark-bg" className="h-9 w-auto" />
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-[#111827] px-3 py-1.5 text-xs font-semibold text-slate-300 lg:hidden"
            >
              <NavSvgIcon name="logout" className="h-3.5 w-3.5" />
              <span>Salir</span>
            </button>
          </div>

          {/* Tarjeta de Restaurante y Selector de Sucursal */}
          <div className="mt-5 rounded-2xl border border-white/10 bg-[#111827] p-4">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#007BFF]">
                {planRestaurante
                  ? `Restaurante • ${formatPlanLabel(planRestaurante)}`
                  : "Restaurante"}
              </span>
              {rolUsuario && (
                <span className="rounded bg-[#007BFF]/20 px-2 py-0.5 text-[10px] font-bold text-[#007BFF]">
                  {formatRoleLabel(rolUsuario)}
                </span>
              )}
            </div>

            <div className="mt-2 flex items-center gap-3">
              {logoRestaurante && !logoConError && (
                <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white p-1 ring-1 ring-white/15">
                  <img
                    src={logoRestaurante}
                    alt={`Logo de ${nombreRestaurante}`}
                    className="h-full w-full object-contain"
                    onError={() => setLogoConError(true)}
                  />
                </span>
              )}
              <div className="min-w-0">
                {nombreRestaurante ? (
                  <p className="truncate text-sm font-bold text-white">
                    {nombreRestaurante}
                  </p>
                ) : (
                  <span className="block h-4 w-36 animate-pulse rounded bg-white/10" />
                )}
                {emailUsuario && (
                  <p className="truncate text-[11px] text-slate-400">
                    {emailUsuario}
                  </p>
                )}
              </div>
            </div>

            {sucursales.length > 0 && (
              <div className="mt-3.5 border-t border-white/10 pt-3">
                <label className="block text-[11px] font-medium text-slate-400">
                  Sucursal Operativa
                </label>
                {canSwitchBranch && onSelectSucursal ? (
                  <select
                    value={selectedSucursalId}
                    onChange={(e) => onSelectSucursal(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-[#007BFF]/45 bg-[#0B0F19] px-3 py-2 text-xs font-semibold text-white focus:border-[#007BFF] focus:outline-none"
                  >
                    {allowAllBranches && (
                      <option value="ALL">
                        Todas las sucursales • {sucursales.length}
                      </option>
                    )}
                    {sucursales.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.nombre}
                        {s.ciudad ? ` • ${s.ciudad}` : ""}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="mt-1.5 flex items-center justify-between rounded-xl border border-white/10 bg-[#0B0F19] px-3 py-2 text-xs">
                    <span className="truncate font-semibold text-white">
                      {activeBranchObj?.nombre ?? "Sucursal"}
                    </span>
                    <span className="ml-2 shrink-0 text-[10px] font-bold text-[#007BFF]">
                      Fija
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Navegación Principal */}
          <nav className="mt-5 flex gap-1.5 overflow-x-auto pb-1 lg:flex-col lg:space-y-1.5 lg:overflow-visible lg:pb-0">
            {userRole === "SUPER_ADMIN" && (
              <Link
                href="/admin"
                className="flex shrink-0 items-center gap-2.5 rounded-xl border border-[#007BFF]/40 bg-[#007BFF]/10 px-3.5 py-2.5 text-xs font-bold text-[#007BFF] transition hover:bg-[#007BFF] hover:text-white"
              >
                <NavSvgIcon name="hq" className="h-4 w-4 shrink-0" />
                <span>Volver al HQ /admin</span>
              </Link>
            )}

            {navItems.map((item) => {
              const isActive = item.exact
                ? currentPath === item.match
                : currentPath.startsWith(item.match);
              return (
                <Link
                  key={item.match}
                  href={item.href}
                  data-tour={`nav-${item.icon}`}
                  className={`flex shrink-0 items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-xs font-semibold transition ${
                    isActive
                      ? "bg-[#007BFF] text-white shadow-sm"
                      : "text-slate-300 hover:bg-white/5 hover:text-white"
                  }`}
                >
                  <NavSvgIcon name={item.icon} className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </Link>
              );
            })}

            <div className="hidden pt-3 lg:block">
              <p className="px-3 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Terminales en Tiempo Real
              </p>
            </div>

            <Link
              href={`/caja${branchQuerySuffix}`}
              data-tour="terminal"
              className="flex shrink-0 items-center justify-between rounded-xl border border-white/10 bg-[#111827] px-3.5 py-2.5 text-xs font-semibold text-slate-200 transition hover:border-[#007BFF]/60 hover:text-white"
            >
              <span className="flex items-center gap-2.5">
                <NavSvgIcon
                  name="caja"
                  className="h-4 w-4 shrink-0 text-[#007BFF]"
                />
                <span>Terminal Caja</span>
              </span>
              <span className="rounded bg-[#007BFF]/20 px-1.5 py-0.5 text-[10px] font-bold text-[#007BFF]">
                LIVE
              </span>
            </Link>

            <Link
              href={`/cocina${branchQuerySuffix}`}
              data-tour="terminal"
              className="flex shrink-0 items-center justify-between rounded-xl border border-white/10 bg-[#111827] px-3.5 py-2.5 text-xs font-semibold text-slate-200 transition hover:border-[#007BFF]/60 hover:text-white"
            >
              <span className="flex items-center gap-2.5">
                <NavSvgIcon
                  name="cocina"
                  className="h-4 w-4 shrink-0 text-[#007BFF]"
                />
                <span>Monitor Cocina KDS</span>
              </span>
              <span className="rounded bg-[#007BFF]/20 px-1.5 py-0.5 text-[10px] font-bold text-[#007BFF]">
                KDS
              </span>
            </Link>
          </nav>
        </div>

        <div className="hidden border-t border-white/10 pt-4 lg:block">
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3.5 py-2.5 text-xs font-semibold text-slate-200 transition hover:border-[#007BFF]/50 hover:text-white"
          >
            <NavSvgIcon name="logout" className="h-4 w-4" />
            <span>Cerrar sesión</span>
          </button>
        </div>
      </aside>

      {/* Área Principal con Topbar y Toggle de Tema Claro / Oscuro */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b border-voxly-border bg-voxly-surface/95 px-5 py-3 shadow-sm sm:px-8">
          <div className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-[#007BFF]" />
            <span className="text-xs font-semibold text-voxly-muted">
              {[
                nombreRestaurante,
                selectedSucursalId === "ALL"
                  ? "Todas las sucursales"
                  : activeBranchObj?.nombre
              ]
                .filter(Boolean)
                .join(" • ")}
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            {headerActions}
            <button
              type="button"
              onClick={toggleTheme}
              className="inline-flex min-h-[36px] items-center gap-2 rounded-xl border border-voxly-border bg-voxly-elevated px-3.5 py-1.5 text-xs font-semibold text-voxly-text transition hover:border-[#007BFF]/50 active:scale-[0.98]"
            >
              <NavSvgIcon
                name={isLightMode ? "moon" : "sun"}
                className="h-4 w-4 text-[#007BFF]"
              />
              <span>{isLightMode ? "Modo Oscuro" : "Modo Claro"}</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-5 sm:p-8">
          <div className="voxly-pagina-entra mx-auto max-w-6xl">{children}</div>
        </main>
      </div>

      <PulpiGuia
        sucursalId={selectedSucursalId}
        consultaSucursal={branchQuerySuffix}
      />
    </div>
  );
}
