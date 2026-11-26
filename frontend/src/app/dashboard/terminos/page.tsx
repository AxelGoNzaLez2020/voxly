"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  TenantNavSidebar,
  type TenantNavBranchOption
} from "../../../components/TenantNavSidebar";
import { API_BASE_URL } from "../../../lib/session";

function TerminosContent() {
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

  return (
    <TenantNavSidebar
      activePath="/dashboard/terminos"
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
            Marco Legal y Operativo • Voxly
          </span>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-voxly-text sm:text-3xl">
            Términos de Uso
          </h1>
          <p className="mt-1 text-xs text-voxly-muted sm:text-sm">
            Condiciones y términos de servicio del sistema.
          </p>
        </div>

        <section className="voxly-widget rounded-3xl border border-voxly-border bg-voxly-surface p-6 shadow-sm sm:p-8">
          <div className="space-y-7">
            <div>
              <h2 className="text-base font-bold text-voxly-text sm:text-lg">
                1. Aceptación de los Términos
              </h2>
              <p className="mt-2 text-xs leading-relaxed text-voxly-muted sm:text-sm">
                Al acceder y utilizar esta plataforma omnicanal para
                restaurantes, usted acepta estar sujeto a estos Términos de Uso.
                Este software ha sido desarrollado y diseñado exclusivamente por{" "}
                <strong className="font-semibold text-voxly-text">
                  TAEM (Technologies Automation Engineering Management)
                </strong>{" "}
                para la automatización de pedidos por Voz y WhatsApp con
                Inteligencia Artificial, gestión de comandas en tiempo real,
                reservas de mesas y conciliación financiera gastronómica.
              </p>
            </div>

            <div>
              <h2 className="text-base font-bold text-voxly-text sm:text-lg">
                2. Uso y Privacidad de la Información
              </h2>
              <p className="mt-2 text-xs leading-relaxed text-voxly-muted sm:text-sm">
                Los datos ingresados, incluyendo pero no limitado a: información
                de clientes, números telefónicos, RUC para facturación, catálogo
                de platos, costos de insumo, pedidos, reservas y estadísticas
                financieras, son propiedad estricta del restaurante titular de
                la cuenta. Cada sucursal opera bajo aislamiento criptográfico y
                está determinantemente prohibida la exportación, duplicación o
                divulgación de información confidencial sin la autorización
                previa de los propietarios del establecimiento.
              </p>
            </div>

            <div>
              <h2 className="text-base font-bold text-voxly-text sm:text-lg">
                3. Responsabilidades del Usuario
              </h2>
              <p className="mt-2 text-xs leading-relaxed text-voxly-muted sm:text-sm">
                El usuario se compromete a realizar un uso ético, profesional y
                laboral del sistema, resguardando los accesos de Google OAuth y
                los PINs individuales asignados al personal operativo de Caja y
                Cocina. Cualquier manipulación indebida, intento de fraude o
                alteración no autorizada de los registros operativos será
                responsabilidad directa de la cuenta o terminal que ejecutó la
                acción.
              </p>
            </div>

            <div>
              <h2 className="text-base font-bold text-voxly-text sm:text-lg">
                4. Propiedad Intelectual
              </h2>
              <p className="mt-2 text-xs leading-relaxed text-voxly-muted sm:text-sm">
                Todo el código fuente, diseño, arquitectura multi-sucursal de
                base de datos, motores deterministas e interfaz gráfica de esta
                plataforma son propiedad intelectual exclusiva de{" "}
                <strong className="font-semibold text-voxly-text">
                  TAEM (Technologies Automation Engineering Management)
                </strong>
                . Queda prohibida la reproducción parcial o total del software,
                ingeniería inversa o comercialización a terceros sin un acuerdo
                legal expreso.
              </p>
            </div>

            <div>
              <h2 className="text-base font-bold text-voxly-text sm:text-lg">
                5. Actualizaciones y Soporte
              </h2>
              <p className="mt-2 text-xs leading-relaxed text-voxly-muted sm:text-sm">
                La dirección de ingeniería se reserva el derecho de implementar
                actualizaciones de seguridad, realizar mantenimiento preventivo
                o incorporar mejoras funcionales en el sistema para garantizar
                la máxima estabilidad y velocidad de respuesta. En caso de
                experimentar anomalías o requerir asistencia, diríjase al
                apartado de{" "}
                <Link
                  href="/dashboard/soporte"
                  className="font-bold text-[#007BFF] hover:underline"
                >
                  Soporte Técnico
                </Link>
                .
              </p>
            </div>
          </div>

          <footer className="mt-8 border-t border-voxly-border pt-6 text-center text-xs text-voxly-muted">
            <p>
              Desarrollado y diseñado con pasión por{" "}
              <strong className="font-bold text-voxly-text">
                TAEM (Technologies Automation Engineering Management)
              </strong>
            </p>
            <p className="mt-1">
              © 2026 Voxly. Todos los derechos reservados.
            </p>
          </footer>
        </section>
      </div>
    </TenantNavSidebar>
  );
}

export default function TerminosPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[100dvh] items-center justify-center bg-[#0B0F19] text-white">
          <div className="h-7 w-7 animate-spin rounded-full border-2 border-white/20 border-t-[#007BFF]" />
        </div>
      }
    >
      <TerminosContent />
    </Suspense>
  );
}
