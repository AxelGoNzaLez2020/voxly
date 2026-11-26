"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  TenantNavSidebar,
  type TenantNavBranchOption
} from "../../../components/TenantNavSidebar";
import { API_BASE_URL } from "../../../lib/session";

function PhoneCallSvgIcon() {
  return (
    <svg
      className="h-4 w-4 shrink-0 text-[#007BFF]"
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
}

function MailSvgIcon() {
  return (
    <svg
      className="h-4 w-4 shrink-0 text-[#007BFF]"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" />
      <polyline points="22,6 12,13 2,6" />
    </svg>
  );
}

function SoporteContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const sucursalIdQuery = searchParams.get("sucursalId") ?? "";

  const [orgName, setOrgName] = useState("Restaurante Voxly");
  const [orgPlan, setOrgPlan] = useState("PRO");
  const [userEmail, setUserEmail] = useState("");
  const [userRole, setUserRole] = useState("DUENO");
  const [sucursales, setSucursales] = useState<TenantNavBranchOption[]>([]);
  const [selectedSucursalId, setSelectedSucursalId] =
    useState<string>(sucursalIdQuery);

  const loadContext = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/tenant/dashboard-summary`, {
        credentials: "include"
      });
      if (res.status === 401) {
        router.replace("/login");
        return;
      }
      if (!res.ok) return;
      const json = (await res.json()) as {
        dashboard: {
          organizacion: { nombre: string; plan: string };
          user: { email: string; rol: string };
          branchSelector: {
            selectedSucursalId: string;
            sucursales: TenantNavBranchOption[];
          };
        };
      };
      setOrgName(json.dashboard.organizacion.nombre);
      setOrgPlan(json.dashboard.organizacion.plan);
      setUserEmail(json.dashboard.user.email);
      setUserRole(json.dashboard.user.rol);
      setSucursales(json.dashboard.branchSelector.sucursales);
      if (!selectedSucursalId) {
        setSelectedSucursalId(
          json.dashboard.branchSelector.selectedSucursalId
        );
      }
    } catch {
      // Silencioso
    }
  }, [router, selectedSucursalId]);

  useEffect(() => {
    void loadContext();
  }, [loadContext]);

  const whatsappDirectUrl = `https://wa.me/595994450320?text=${encodeURIComponent(
    `Hola Axel, te escribo desde el panel de ${orgName} en Voxly para solicitar asistencia técnica.`
  )}`;

  return (
    <TenantNavSidebar
      activePath="/dashboard/soporte"
      orgName={orgName}
      orgPlan={orgPlan}
      userEmail={userEmail}
      userRole={userRole}
      sucursales={sucursales}
      selectedSucursalId={selectedSucursalId}
      canSwitchBranch={sucursales.length > 1}
      onSelectSucursal={(id) => setSelectedSucursalId(id)}
    >
      <div className="space-y-6">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#007BFF]/15 px-3 py-1 text-xs font-bold text-[#007BFF]">
            Asistencia Directa • Ingeniería Voxly
          </span>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-voxly-text sm:text-3xl">
            Soporte Técnico
          </h1>
          <p className="mt-1 text-xs text-voxly-muted sm:text-sm">
            ¿Tienes algún problema con el sistema? Contáctanos para ayudarte.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Tarjeta Izquierda: Contacto Directo */}
          <section className="voxly-widget flex flex-col justify-between rounded-3xl border border-voxly-border bg-voxly-surface p-6 shadow-sm sm:p-7">
            <div>
              <h2 className="text-base font-bold text-voxly-text sm:text-lg">
                Contacto Directo
              </h2>
              <p className="mt-2 text-xs leading-relaxed text-voxly-muted sm:text-sm">
                Si experimentas alguna falla técnica, error de visualización o
                requieres asistencia con la configuración de sucursales, canales
                de WhatsApp, Voz o Google Calendar, puedes comunicarte
                directamente con el equipo de desarrollo a cargo de{" "}
                <strong className="font-semibold text-voxly-text">
                  TAEM (Technologies Automation Engineering Management)
                </strong>
                .
              </p>

              <div className="mt-6 space-y-3 border-y border-voxly-border py-5">
                <div className="flex items-center gap-3 rounded-2xl border border-voxly-border bg-voxly-elevated px-4 py-3.5">
                  <PhoneCallSvgIcon />
                  <div>
                    <p className="font-mono text-sm font-extrabold text-voxly-text">
                      +595 0994 450 320 — Axel Emanuel González Martínez
                    </p>
                    <p className="text-xs font-semibold text-[#007BFF]">
                      Soporte directo y WhatsApp en Paraguay
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-3 rounded-2xl border border-voxly-border bg-voxly-elevated px-4 py-3.5">
                  <MailSvgIcon />
                  <div>
                    <p className="font-mono text-xs font-bold text-voxly-text sm:text-sm">
                      contacto.taem@gmail.com
                    </p>
                    <p className="text-[11px] text-voxly-muted">
                      Canal oficial de soporte TAEM
                    </p>
                  </div>
                </div>
              </div>

              <p className="mt-4 text-xs leading-relaxed text-voxly-muted">
                * Horario de atención para soporte general: Lunes a Viernes, de
                08:00 a 18:00 hs. Las fallas críticas de operación pueden ser
                reportadas por WhatsApp 24/7.
              </p>
            </div>

            <div className="mt-6">
              <a
                href={whatsappDirectUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex min-h-[48px] w-full items-center justify-center rounded-2xl bg-[#007BFF] px-6 py-3 text-xs font-extrabold uppercase tracking-wider text-white shadow-md transition hover:bg-[#0069D9] active:scale-[0.98]"
              >
                Contactar Soporte Principal
              </a>
            </div>
          </section>

          {/* Tarjeta Derecha: Detalles del Sistema */}
          <section
            className="voxly-widget flex flex-col justify-between rounded-3xl border border-voxly-border bg-voxly-surface p-6 shadow-sm sm:p-7"
            style={{ animationDelay: "60ms" }}
          >
            <div>
              <h2 className="text-base font-bold text-voxly-text sm:text-lg">
                Detalles del Sistema
              </h2>

              <div className="mt-5 divide-y divide-voxly-border text-xs sm:text-sm">
                <div className="flex items-center justify-between py-3.5">
                  <span className="text-voxly-muted">
                    Versión del Software:
                  </span>
                  <span className="font-mono font-bold text-voxly-text">
                    v2.5.0 Estable
                  </span>
                </div>

                <div className="flex items-center justify-between py-3.5">
                  <span className="text-voxly-muted">Licencia:</span>
                  <span className="font-bold text-[#007BFF]">Activa</span>
                </div>

                <div className="flex items-center justify-between gap-4 py-3.5">
                  <span className="text-voxly-muted">Desarrollado por:</span>
                  <span className="text-right font-bold text-voxly-text">
                    TAEM (Technologies Automation Engineering Management)
                  </span>
                </div>

                <div className="flex items-center justify-between py-3.5">
                  <span className="text-voxly-muted">Teléfono Oficial:</span>
                  <span className="font-mono font-bold text-voxly-text">
                    0994 450 320
                  </span>
                </div>

                <div className="flex items-center justify-between py-3.5">
                  <span className="text-voxly-muted">
                    Última actualización:
                  </span>
                  <span className="font-mono font-bold text-voxly-text">
                    25/11/2026
                  </span>
                </div>
              </div>
            </div>

            <div className="mt-6 rounded-2xl border border-[#007BFF]/45 bg-[#007BFF]/10 p-4 text-center text-xs font-bold text-[#007BFF]">
              Tu sistema se encuentra en su versión más reciente y operando con
              normalidad.
            </div>
          </section>
        </div>
      </div>
    </TenantNavSidebar>
  );
}

export default function SoportePage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[100dvh] items-center justify-center bg-[#0B0F19] text-white">
          <div className="h-7 w-7 animate-spin rounded-full border-2 border-white/20 border-t-[#007BFF]" />
        </div>
      }
    >
      <SoporteContent />
    </Suspense>
  );
}
