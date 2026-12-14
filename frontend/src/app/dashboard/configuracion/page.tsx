"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { formatGuaranies } from "@voxly/logica";
import { GuaraniesAmountInput } from "../../../components/GuaraniesAmountInput";
import { TenantNavSidebar } from "../../../components/TenantNavSidebar";
import { resolverUrlArchivo } from "../../../lib/panel-session";
import { API_BASE_URL } from "../../../lib/session";
import {
  formatAudioModeLabel,
  formatFormalityLabel
} from "../../../lib/formatters";

interface ZonaDeliveryDto {
  readonly id: string;
  readonly nombre: string;
  readonly tarifaGs: number;
  readonly activa: boolean;
}

interface EmpleadoPinDto {
  readonly id: string;
  readonly nombre: string;
  readonly cargo: string | null;
  readonly puesto: "CAJA" | "COCINA" | "AMBOS";
  readonly activo: boolean;
  readonly ultimoAccesoAt: string | null;
  readonly createdAt: string;
}

interface ConfiguracionSucursalData {
  readonly id: string;
  readonly nombre: string;
  readonly ciudad: string | null;
  readonly direccion: string | null;
  readonly ubicacionMapsUrl?: string | null;
  readonly telefonoLocal: string | null;
  readonly telefonoEmergencia: string | null;
  readonly whatsappNumero?: string | null;
  readonly whatsappConectado?: boolean;
  readonly restauranteNombre?: string;
  readonly logoUrl?: string | null;
  readonly usaVozPersonalizada?: boolean;
  readonly modoAudioWhatsapp?: string;
  readonly nivelFormalidad?: string;
  readonly nivelEmojis?: string;
  readonly nombreAsistente?: string | null;
  readonly codigoAcceso: string;
  readonly permiteCancelacionCliente: boolean;
  readonly minutosLimiteCancelacion: number;
  readonly aceptaDelivery?: boolean;
  readonly aceptaRetiro?: boolean;
  readonly emiteFacturaRuc?: boolean;
  readonly datosTransferencia?: string | null;
  readonly horariosAtencionJson?: unknown;
  readonly instruccionesExtraLocal?: string | null;
  readonly menuPdfUrl?: string | null;
  readonly aceptaReservas?: boolean;
  readonly productosActivosCount?: number;
  readonly hasPinCaja: boolean;
  readonly hasPinCocina: boolean;
  readonly empleadosPin: readonly EmpleadoPinDto[];
  readonly zonasDelivery: readonly ZonaDeliveryDto[];
}

interface BranchListItem {
  readonly id: string;
  readonly nombre: string;
  readonly ciudad: string | null;
  readonly codigoAcceso: string | null;
}

function KeySvgIcon() {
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
      <path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4" />
    </svg>
  );
}

function CopyLinkSvgIcon() {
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
      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
    </svg>
  );
}

function UserBadgeSvgIcon() {
  return (
    <svg
      className="h-4 w-4 text-[#007BFF]"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
      <circle cx="8.5" cy="7" r="4" />
      <polyline points="17 11 19 13 23 9" />
    </svg>
  );
}

function ConfiguracionContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const sucursalIdQuery = searchParams.get("sucursalId") ?? "";

  const [selectedSucursalId, setSelectedSucursalId] =
    useState<string>(sucursalIdQuery);
  const [config, setConfig] = useState<ConfiguracionSucursalData | null>(null);
  const [sucursales, setSucursales] = useState<BranchListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Formulario de Reglas y Código de Acceso
  const [codigoAccesoInput, setCodigoAccesoInput] = useState("");
  const [permiteCancelacion, setPermiteCancelacion] = useState(true);
  const [minutosLimite, setMinutosLimite] = useState(5);
  const [telefonoEmergencia, setTelefonoEmergencia] = useState("");

  // Fase 3: Datos del Local que Alimentan a tu Asistente IA
  const [aceptaDelivery, setAceptaDelivery] = useState(true);
  const [aceptaRetiro, setAceptaRetiro] = useState(true);
  const [emiteFacturaRuc, setEmiteFacturaRuc] = useState(true);
  const [datosTransferencia, setDatosTransferencia] = useState("");
  const [horariosAtencionTexto, setHorariosAtencionTexto] = useState(
    "Lunes a Domingo: 11:30 a 15:30 y 18:30 a 23:45"
  );
  const [instruccionesExtraLocal, setInstruccionesExtraLocal] = useState("");
  const [direccionLocal, setDireccionLocal] = useState("");
  const [ciudadLocal, setCiudadLocal] = useState("");
  const [ubicacionMapsUrl, setUbicacionMapsUrl] = useState("");

  // Formulario de Nuevo Empleado con PIN Individual
  const [empNombre, setEmpNombre] = useState("");
  const [empCargo, setEmpCargo] = useState("");
  const [empPuesto, setEmpPuesto] = useState<"CAJA" | "COCINA" | "AMBOS">(
    "CAJA"
  );
  const [empCustomPin, setEmpCustomPin] = useState("");

  // Generación / Cambio de PIN General de Puesto
  const [customPinCaja, setCustomPinCaja] = useState("");
  const [customPinCocina, setCustomPinCocina] = useState("");
  const [oneTimePinReveal, setOneTimePinReveal] = useState<{
    titulo: string;
    pinPlain: string;
    codigoAcceso: string;
  } | null>(null);

  // Nueva Zona de Delivery
  const [nuevaZonaNombre, setNuevaZonaNombre] = useState("");
  const [nuevaZonaTarifa, setNuevaZonaTarifa] = useState(10000);

  const loadConfig = useCallback(
    async (branchId?: string) => {
      setErrorMessage(null);
      try {
        const query = branchId
          ? `?sucursalId=${encodeURIComponent(branchId)}`
          : "";
        const res = await fetch(
          `${API_BASE_URL}/operacion/configuracion${query}`,
          {
            credentials: "include"
          }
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
          setErrorMessage(
            "No se pudo cargar la configuración operativa de la sucursal."
          );
          return;
        }

        const data = (await res.json()) as {
          configuracion: ConfiguracionSucursalData;
          sucursales: BranchListItem[];
        };
        setConfig(data.configuracion);
        setSucursales(data.sucursales);
        setSelectedSucursalId(data.configuracion.id);
        setCodigoAccesoInput(data.configuracion.codigoAcceso);
        setPermiteCancelacion(data.configuracion.permiteCancelacionCliente);
        setMinutosLimite(data.configuracion.minutosLimiteCancelacion);
        setTelefonoEmergencia(data.configuracion.telefonoEmergencia ?? "");
        setAceptaDelivery(data.configuracion.aceptaDelivery ?? true);
        setAceptaRetiro(data.configuracion.aceptaRetiro ?? true);
        setEmiteFacturaRuc(data.configuracion.emiteFacturaRuc ?? true);
        setDatosTransferencia(data.configuracion.datosTransferencia ?? "");
        if (data.configuracion.horariosAtencionJson) {
          const extractReadableSchedule = (val: unknown): string => {
            if (typeof val === "string") {
              const trimmed = val.trim();
              if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
                try {
                  return extractReadableSchedule(JSON.parse(trimmed));
                } catch {
                  return trimmed;
                }
              }
              return trimmed;
            }
            if (val && typeof val === "object") {
              const obj = val as Record<string, unknown>;
              if (typeof obj["resumen"] === "string") {
                return extractReadableSchedule(obj["resumen"]);
              }
              const parts: string[] = [];
              if (typeof obj["dias"] === "string") parts.push(obj["dias"]);
              if (typeof obj["almuerzo"] === "string") {
                parts.push(`Almuerzo: ${obj["almuerzo"]}`);
              }
              if (typeof obj["cena"] === "string") {
                parts.push(`Cena: ${obj["cena"]}`);
              }
              if (parts.length > 0) return parts.join(" • ");
            }
            return "Lunes a Domingo • Almuerzo: 11:30 a 15:30 • Cena: 18:30 a 23:45";
          };
          setHorariosAtencionTexto(
            extractReadableSchedule(data.configuracion.horariosAtencionJson)
          );
        }
        setInstruccionesExtraLocal(
          data.configuracion.instruccionesExtraLocal ?? ""
        );
        setDireccionLocal(data.configuracion.direccion ?? "");
        setCiudadLocal(data.configuracion.ciudad ?? "");
        setUbicacionMapsUrl(data.configuracion.ubicacionMapsUrl ?? "");
      } catch {
        setErrorMessage("Error de red al obtener la configuración.");
      } finally {
        setLoading(false);
      }
    },
    [router]
  );

  useEffect(() => {
    void loadConfig(selectedSucursalId || sucursalIdQuery || undefined);
  }, [loadConfig, selectedSucursalId, sucursalIdQuery]);

  async function handleCreateEmpleadoPin(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedSucursalId || !empNombre.trim()) return;
    setErrorMessage(null);
    setStatusMessage(null);

    if (empCustomPin.trim() && !/^\d{4}$/.test(empCustomPin.trim())) {
      setErrorMessage("El PIN del empleado debe tener exactamente 4 dígitos.");
      return;
    }

    try {
      const res = await fetch(
        `${API_BASE_URL}/operacion/configuracion/empleados-pin`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            sucursal_id: selectedSucursalId,
            nombre: empNombre.trim(),
            cargo: empCargo.trim() || null,
            puesto: empPuesto,
            pin: empCustomPin.trim() || undefined
          })
        }
      );

      const payload = (await res.json()) as {
        status?: string;
        message?: string;
        empleado?: { nombre: string; puesto: string };
        pinPlainOneTime?: string;
        codigoAcceso?: string;
      };

      if (!res.ok) {
        setErrorMessage(
          payload.message ?? "No se pudo registrar el PIN del empleado."
        );
        return;
      }

      setOneTimePinReveal({
        titulo: `PIN Individual asignado a ${
          payload.empleado?.nombre ?? empNombre
        } • ${payload.empleado?.puesto ?? empPuesto}`,
        pinPlain: payload.pinPlainOneTime ?? "----",
        codigoAcceso: payload.codigoAcceso ?? config?.codigoAcceso ?? "LOCAL-01"
      });
      setEmpNombre("");
      setEmpCargo("");
      setEmpCustomPin("");
      await loadConfig(selectedSucursalId);
    } catch {
      setErrorMessage("Error de red al registrar el empleado.");
    }
  }

  async function handleToggleEmpleadoActivo(emp: EmpleadoPinDto) {
    setErrorMessage(null);
    try {
      const nextActivo = !emp.activo;
      const res = await fetch(
        `${API_BASE_URL}/operacion/configuracion/empleados-pin/${encodeURIComponent(
          emp.id
        )}/estado`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ activo: nextActivo })
        }
      );
      if (res.ok) {
        setStatusMessage(
          nextActivo
            ? `PIN de ${emp.nombre} reactivado para operar.`
            : `Baja aplicada: el PIN individual de ${emp.nombre} quedó 100% inutilizado de inmediato.`
        );
        await loadConfig(selectedSucursalId);
      }
    } catch {
      setErrorMessage("No se pudo cambiar el estado del empleado.");
    }
  }

  async function handleRegenerarEmpleadoPin(emp: EmpleadoPinDto) {
    setErrorMessage(null);
    try {
      const res = await fetch(
        `${API_BASE_URL}/operacion/configuracion/empleados-pin/${encodeURIComponent(
          emp.id
        )}/regenerar-pin`,
        {
          method: "POST",
          credentials: "include"
        }
      );
      if (res.ok) {
        const data = (await res.json()) as {
          empleadoNombre: string;
          puesto: string;
          pinPlainOneTime: string;
          codigoAcceso: string;
        };
        setOneTimePinReveal({
          titulo: `Nuevo PIN Individual para ${data.empleadoNombre} • ${data.puesto}`,
          pinPlain: data.pinPlainOneTime,
          codigoAcceso: data.codigoAcceso
        });
        await loadConfig(selectedSucursalId);
      }
    } catch {
      setErrorMessage("No se pudo regenerar el PIN del empleado.");
    }
  }

  async function handleDeleteEmpleadoPin(emp: EmpleadoPinDto) {
    try {
      const res = await fetch(
        `${API_BASE_URL}/operacion/configuracion/empleados-pin/${encodeURIComponent(
          emp.id
        )}`,
        {
          method: "DELETE",
          credentials: "include"
        }
      );
      if (res.ok) {
        setStatusMessage(`Registro de ${emp.nombre} eliminado.`);
        await loadConfig(selectedSucursalId);
      }
    } catch {
      setErrorMessage("No se pudo eliminar el registro del empleado.");
    }
  }

  async function handleSaveRules(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedSucursalId) return;
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const res = await fetch(
        `${API_BASE_URL}/operacion/configuracion/reglas`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            sucursal_id: selectedSucursalId,
            codigo_acceso: codigoAccesoInput.trim().toUpperCase(),
            permite_cancelacion_cliente: permiteCancelacion,
            minutos_limite_cancelacion: minutosLimite,
            telefono_emergencia: telefonoEmergencia.trim() || null,
            acepta_delivery: aceptaDelivery,
            acepta_retiro: aceptaRetiro,
            emite_factura_ruc: emiteFacturaRuc,
            datos_transferencia: datosTransferencia.trim() || null,
            horarios_atencion_json: {
              resumen: horariosAtencionTexto.trim()
            },
            instrucciones_extra_local: instruccionesExtraLocal.trim() || null,
            direccion: direccionLocal.trim() || null,
            ciudad: ciudadLocal.trim() || null,
            ubicacion_maps_url: ubicacionMapsUrl.trim() || null
          })
        }
      );

      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as {
          message?: string;
        };
        setErrorMessage(err.message ?? "No se pudieron guardar las reglas.");
        return;
      }

      setStatusMessage(
        "Reglas operativas y código de acceso actualizados correctamente."
      );
      await loadConfig(selectedSucursalId);
    } catch {
      setErrorMessage("Error de conexión al guardar reglas.");
    }
  }

  async function handleGeneratePin(
    rolOperativo: "CAJA" | "COCINA",
    customPinValue?: string
  ) {
    if (!selectedSucursalId) return;
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const cleanCustom = customPinValue?.trim();
      if (cleanCustom && !/^\d{4}$/.test(cleanCustom)) {
        setErrorMessage(
          "El PIN personalizado debe tener exactamente 4 dígitos."
        );
        return;
      }

      const res = await fetch(`${API_BASE_URL}/operacion/configuracion/pins`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          sucursal_id: selectedSucursalId,
          rol_operativo: rolOperativo,
          pin: cleanCustom || undefined
        })
      });

      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as {
          message?: string;
        };
        setErrorMessage(err.message ?? "No se pudo generar el PIN.");
        return;
      }

      const data = (await res.json()) as {
        rolOperativo: "CAJA" | "COCINA";
        pinPlainOneTime: string;
        codigoAcceso: string;
      };

      setOneTimePinReveal({
        titulo: `PIN General de ${data.rolOperativo}`,
        pinPlain: data.pinPlainOneTime,
        codigoAcceso: data.codigoAcceso
      });
      setCustomPinCaja("");
      setCustomPinCocina("");
      await loadConfig(selectedSucursalId);
    } catch {
      setErrorMessage("Error de red al generar el PIN.");
    }
  }

  async function handleCopyDirectLink() {
    if (!config) return;
    const url = `${window.location.origin}/acceso-pin?local=${encodeURIComponent(
      config.codigoAcceso
    )}`;
    try {
      await navigator.clipboard.writeText(url);
      setStatusMessage(`Enlace directo copiado al portapapeles: ${url}`);
    } catch {
      setStatusMessage(`Enlace directo de sucursal: ${url}`);
    }
  }

  async function handleCreateZona(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedSucursalId || !nuevaZonaNombre.trim()) return;
    setErrorMessage(null);
    try {
      const res = await fetch(`${API_BASE_URL}/operacion/configuracion/zonas`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          sucursal_id: selectedSucursalId,
          nombre: nuevaZonaNombre.trim(),
          tarifa_gs: nuevaZonaTarifa,
          activa: true
        })
      });

      if (!res.ok) {
        setErrorMessage("No se pudo crear la zona de delivery.");
        return;
      }

      setNuevaZonaNombre("");
      setStatusMessage("Zona de delivery agregada.");
      await loadConfig(selectedSucursalId);
    } catch {
      setErrorMessage("Error de red al crear zona de delivery.");
    }
  }

  async function handleDeleteZona(zonaId: string) {
    try {
      const res = await fetch(
        `${API_BASE_URL}/operacion/configuracion/zonas/${encodeURIComponent(
          zonaId
        )}`,
        {
          method: "DELETE",
          credentials: "include"
        }
      );
      if (res.ok) {
        setStatusMessage("Zona de delivery eliminada.");
        await loadConfig(selectedSucursalId);
      }
    } catch {
      setErrorMessage("No se pudo eliminar la zona.");
    }
  }

  return (
    <TenantNavSidebar
      activePath="/dashboard/configuracion"
      sucursales={sucursales}
      selectedSucursalId={selectedSucursalId}
      canSwitchBranch={sucursales.length > 1}
      onSelectSucursal={(id) => setSelectedSucursalId(id)}
    >
      <div className="space-y-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
              Configuración Operativa y PINs
            </h1>
            <p className="mt-1 text-xs text-voxly-muted">
              Asigna un PIN único a cada empleado de Caja o Cocina, revoca su
              acceso en 1 clic si sale del restaurante y gestiona zonas de
              delivery.
            </p>
          </div>

          {config && (
            <button
              type="button"
              onClick={() => void handleCopyDirectLink()}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#007BFF] px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-[#0069D9] active:scale-[0.98]"
            >
              <CopyLinkSvgIcon />
              <span>
                Copiar enlace de terminal /acceso-pin?local=
                {config.codigoAcceso}
              </span>
            </button>
          )}
        </div>

        {statusMessage && (
          <div className="voxly-widget rounded-2xl border border-[#007BFF]/40 bg-[#007BFF]/10 px-4 py-3 text-xs font-semibold text-[#007BFF]">
            {statusMessage}
          </div>
        )}

        {errorMessage && (
          <div
            role="alert"
            className="voxly-widget rounded-2xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs font-semibold text-rose-400"
          >
            {errorMessage}
          </div>
        )}

        {/* Modal / Alerta de PIN Generado (Se muestra una única vez en texto plano) */}
        {oneTimePinReveal && (
          <div
            role="alert"
            className="voxly-widget rounded-3xl border-2 border-[#007BFF] bg-voxly-surface p-6 shadow-xl"
          >
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
              <div>
                <span className="rounded-full bg-[#007BFF] px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-white">
                  Visualización Única de Seguridad
                </span>
                <h2 className="mt-2 text-lg font-bold text-voxly-text">
                  {oneTimePinReveal.titulo} • Local{" "}
                  <code>{oneTimePinReveal.codigoAcceso}</code>
                </h2>
                <p className="mt-1 text-xs text-voxly-muted">
                  Entrégaselo al empleado ahora. En PostgreSQL solo se almacena
                  el hash criptográfico irreversible y puedes darle de baja en
                  cualquier momento.
                </p>
              </div>

              <div className="flex items-center gap-4">
                <div className="rounded-2xl border border-[#007BFF] bg-[#007BFF]/15 px-6 py-3 font-mono text-3xl font-bold tracking-widest text-[#007BFF]">
                  {oneTimePinReveal.pinPlain}
                </div>
                <button
                  type="button"
                  onClick={() => setOneTimePinReveal(null)}
                  className="rounded-xl bg-[#007BFF] px-4 py-2.5 text-xs font-bold text-white"
                >
                  Entendido
                </button>
              </div>
            </div>
          </div>
        )}

        {loading || !config ? (
          <div className="flex min-h-[35vh] items-center justify-center">
            <div className="h-8 w-8 animate-spin rounded-full border-2 border-voxly-border border-t-[#007BFF]" />
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* ================================================================
                0. CEREBRO VIVO: DATOS DEL LOCAL QUE ALIMENTAN A TU ASISTENTE IA (FASE 3)
                ================================================================ */}
            <section className="voxly-widget rounded-2xl border border-[#007BFF]/45 bg-voxly-surface p-6 shadow-sm lg:col-span-2">
              <div className="flex flex-col justify-between gap-4 border-b border-voxly-border pb-4 sm:flex-row sm:items-center">
                <div className="flex items-center gap-3">
                  {resolverUrlArchivo(config.logoUrl) ? (
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white p-1 ring-1 ring-voxly-border">
                      <img
                        src={resolverUrlArchivo(config.logoUrl) ?? ""}
                        alt={config.restauranteNombre ?? "Logo"}
                        className="h-full w-full object-contain"
                      />
                    </span>
                  ) : null}
                  <div>
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-[#2CEAA3]/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#2CEAA3]">
                      Cerebro Vivo en Tiempo Real • WhatsApp IA
                    </span>
                    <h2 className="mt-1 text-base font-bold text-voxly-text sm:text-lg">
                      Datos del Local que Alimentan a tu Asistente IA
                    </h2>
                    <p className="text-xs text-voxly-muted">
                      Todo lo que actualices aquí (alias bancario, horarios,
                      modalidades y notas) se inyecta al instante en las
                      respuestas del bot sin intervención técnica.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <span className="rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-1.5 font-bold text-voxly-text">
                    Tono:{" "}
                    {formatFormalityLabel(
                      config.nivelFormalidad ?? "PROFESIONAL_CERCANO"
                    )}
                  </span>
                  <span className="rounded-xl border border-[#2CEAA3]/40 bg-[#2CEAA3]/10 px-3 py-1.5 font-bold text-[#2CEAA3]">
                    Emojis:{" "}
                    {(config.nivelEmojis ?? "NINGUNO") === "NINGUNO"
                      ? "Cero emojis"
                      : "Mínimo"}
                  </span>
                  <span className="rounded-xl border border-[#007BFF]/40 bg-[#007BFF]/10 px-3 py-1.5 font-bold text-[#007BFF]">
                    Audio:{" "}
                    {formatAudioModeLabel(
                      config.modoAudioWhatsapp ?? "ESPEJO_AUDIO"
                    )}
                  </span>
                </div>
              </div>

              {/* Indicadores Visuales de Fuentes Conectadas */}
              <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
                <div className="rounded-xl border border-voxly-border bg-voxly-elevated p-3">
                  <p className="text-[10px] font-bold uppercase text-voxly-muted">
                    Menú Redis + Extras
                  </p>
                  <p className="mt-1 text-xs font-extrabold text-[#2CEAA3]">
                    {(config.productosActivosCount ?? 0) > 0
                      ? `${config.productosActivosCount} platos activos`
                      : "Pendiente cargar"}
                  </p>
                </div>

                <div className="rounded-xl border border-voxly-border bg-voxly-elevated p-3">
                  <p className="text-[10px] font-bold uppercase text-voxly-muted">
                    Carta PDF Oficial
                  </p>
                  <p className="mt-1 text-xs font-extrabold text-[#007BFF]">
                    {config.menuPdfUrl ? "PDF Listo" : "Sin PDF aún"}
                  </p>
                </div>

                <div className="rounded-xl border border-voxly-border bg-voxly-elevated p-3">
                  <p className="text-[10px] font-bold uppercase text-voxly-muted">
                    Zonas de Delivery
                  </p>
                  <p className="mt-1 text-xs font-extrabold text-[#2CEAA3]">
                    {config.zonasDelivery.length} zonas activas
                  </p>
                </div>

                <div className="rounded-xl border border-voxly-border bg-voxly-elevated p-3">
                  <p className="text-[10px] font-bold uppercase text-voxly-muted">
                    Alias Bancario
                  </p>
                  <p className="mt-1 text-xs font-extrabold text-[#007BFF]">
                    {datosTransferencia.trim()
                      ? "Configurado"
                      : "Pendiente cargar"}
                  </p>
                </div>

                <div className="rounded-xl border border-voxly-border bg-voxly-elevated p-3">
                  <p className="text-[10px] font-bold uppercase text-voxly-muted">
                    Reservas y Cupos
                  </p>
                  <p className="mt-1 text-xs font-extrabold text-[#2CEAA3]">
                    {config.aceptaReservas !== false
                      ? "Habilitadas"
                      : "Desactivadas"}
                  </p>
                </div>

                <div className="rounded-xl border border-voxly-border bg-voxly-elevated p-3">
                  <p className="text-[10px] font-bold uppercase text-voxly-muted">
                    Cancelación IA
                  </p>
                  <p className="mt-1 text-xs font-extrabold text-[#007BFF]">
                    {permiteCancelacion
                      ? `Hasta ${minutosLimite} min`
                      : "Solo Encargado"}
                  </p>
                </div>
              </div>

              <form
                onSubmit={(e) => void handleSaveRules(e)}
                className="mt-5 space-y-4"
              >
                {/* Switches de Modalidades Operativas */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <label className="flex cursor-pointer items-center justify-between rounded-2xl border border-voxly-border bg-voxly-elevated p-3.5">
                    <div>
                      <span className="block text-xs font-bold text-voxly-text">
                        Acepta Delivery
                      </span>
                      <span className="text-[11px] text-voxly-muted">
                        Habilita envíos y cálculo por zona
                      </span>
                    </div>
                    <input
                      type="checkbox"
                      checked={aceptaDelivery}
                      onChange={(e) => setAceptaDelivery(e.target.checked)}
                      className="h-4 w-4 accent-[#007BFF]"
                    />
                  </label>

                  <label className="flex cursor-pointer items-center justify-between rounded-2xl border border-voxly-border bg-voxly-elevated p-3.5">
                    <div>
                      <span className="block text-xs font-bold text-voxly-text">
                        Acepta Retiro en Local
                      </span>
                      <span className="text-[11px] text-voxly-muted">
                        Pick-up sin costo de envío
                      </span>
                    </div>
                    <input
                      type="checkbox"
                      checked={aceptaRetiro}
                      onChange={(e) => setAceptaRetiro(e.target.checked)}
                      className="h-4 w-4 accent-[#007BFF]"
                    />
                  </label>

                  <label className="flex cursor-pointer items-center justify-between rounded-2xl border border-voxly-border bg-voxly-elevated p-3.5">
                    <div>
                      <span className="block text-xs font-bold text-voxly-text">
                        Emite Factura con RUC
                      </span>
                      <span className="text-[11px] text-voxly-muted">
                        El bot solicita o confirma RUC
                      </span>
                    </div>
                    <input
                      type="checkbox"
                      checked={emiteFacturaRuc}
                      onChange={(e) => setEmiteFacturaRuc(e.target.checked)}
                      className="h-4 w-4 accent-[#007BFF]"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div>
                    <label className="block text-xs font-semibold text-voxly-text">
                      Datos de Transferencia / Alias Bancario Oficial
                    </label>
                    <textarea
                      rows={2}
                      value={datosTransferencia}
                      onChange={(e) => setDatosTransferencia(e.target.value)}
                      placeholder="Ej. Banco Itaú • Alias: CABRERA.PY • Titular: Gastronomía S.A. • RUC: 80094512-1"
                      className="mt-1 w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3.5 py-2.5 text-xs text-voxly-text"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-voxly-text">
                      Horarios de Atención y Toma de Pedidos
                    </label>
                    <textarea
                      rows={2}
                      value={horariosAtencionTexto}
                      onChange={(e) => setHorariosAtencionTexto(e.target.value)}
                      placeholder="Ej. Lunes a Domingo de 11:30 a 15:30 y de 18:30 a 23:45 hs"
                      className="mt-1 w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3.5 py-2.5 text-xs text-voxly-text"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-voxly-text">
                      Notas e Instrucciones Extra del Local para el Bot
                    </label>
                    <textarea
                      rows={2}
                      value={instruccionesExtraLocal}
                      onChange={(e) =>
                        setInstruccionesExtraLocal(e.target.value)
                      }
                      placeholder="Ej. Tiempo estimado de delivery 35 min. Contamos con estacionamiento propio sin costo."
                      className="mt-1 w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3.5 py-2.5 text-xs text-voxly-text"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-voxly-text">
                      Dirección Exacta del Local (para que la IA la comparta)
                    </label>
                    <input
                      type="text"
                      value={direccionLocal}
                      onChange={(e) => setDireccionLocal(e.target.value)}
                      placeholder="Ej. Av. Santa Teresa esq. Aviadores del Chaco 1450"
                      className="mt-1 min-h-[42px] w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3.5 py-2 text-xs text-voxly-text"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-voxly-text">
                      Ciudad / Barrio
                    </label>
                    <input
                      type="text"
                      value={ciudadLocal}
                      onChange={(e) => setCiudadLocal(e.target.value)}
                      placeholder="Ej. Asunción"
                      className="mt-1 min-h-[42px] w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3.5 py-2 text-xs text-voxly-text"
                    />
                  </div>

                  <div className="md:col-span-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="block text-xs font-semibold text-voxly-text">
                        Enlace de Google Maps o Pin GPS Oficial del Local
                      </label>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            if (
                              typeof navigator === "undefined" ||
                              !navigator.geolocation
                            ) {
                              setErrorMessage(
                                "Tu navegador no soporta geolocalización; pega el enlace de Google Maps manualmente."
                              );
                              return;
                            }
                            navigator.geolocation.getCurrentPosition(
                              (pos) => {
                                const lat = pos.coords.latitude.toFixed(6);
                                const lng = pos.coords.longitude.toFixed(6);
                                setUbicacionMapsUrl(
                                  `https://maps.google.com/?q=${lat},${lng}`
                                );
                                setStatusMessage(
                                  "Coordenadas GPS capturadas. Pulsa Guardar Datos Vivos para aplicarlas a la IA."
                                );
                              },
                              () => {
                                setErrorMessage(
                                  "No se pudo obtener permiso de ubicación. Pega el enlace de Google Maps manualmente."
                                );
                              }
                            );
                          }}
                          className="min-h-[32px] rounded-lg border border-[#007BFF]/45 bg-[#007BFF]/10 px-2.5 py-1 text-[11px] font-bold text-[#007BFF] transition hover:bg-[#007BFF] hover:text-white"
                        >
                          Usar GPS actual
                        </button>
                        {ubicacionMapsUrl.trim() && (
                          <a
                            href={ubicacionMapsUrl.trim()}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="min-h-[32px] rounded-lg border border-voxly-border bg-voxly-elevated px-2.5 py-1 text-[11px] font-bold text-voxly-text hover:border-[#007BFF]"
                          >
                            Probar enlace
                          </a>
                        )}
                      </div>
                    </div>
                    <input
                      type="text"
                      value={ubicacionMapsUrl}
                      onChange={(e) => setUbicacionMapsUrl(e.target.value)}
                      placeholder="https://maps.app.goo.gl/... o https://maps.google.com/?q=-25.28219,-57.56312"
                      className="mt-1 min-h-[42px] w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3.5 py-2 font-mono text-xs text-voxly-text"
                    />
                    <p className="mt-1 text-[11px] text-voxly-muted">
                      Si un cliente pregunta dónde queda tu local, la IA
                      compartirá la dirección exacta junto con este enlace de
                      Google Maps.
                    </p>
                  </div>

                  <div className="flex items-center gap-3 rounded-xl border border-voxly-border bg-voxly-elevated px-3.5 py-3">
                    {resolverUrlArchivo(config.logoUrl) ? (
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white p-1 ring-1 ring-voxly-border">
                        <img
                          src={resolverUrlArchivo(config.logoUrl) ?? ""}
                          alt={config.restauranteNombre ?? "Logo"}
                          className="h-full w-full object-contain"
                        />
                      </span>
                    ) : null}
                    <div>
                      <p className="text-xs font-semibold text-voxly-text">
                        Logo del restaurante
                      </p>
                      <p className="text-[11px] text-voxly-muted">
                        {resolverUrlArchivo(config.logoUrl)
                          ? "Aparece en el menú, Caja, Cocina, tickets y reportes. Para cambiarlo, escribinos a Soporte Técnico."
                          : "Todavía no tiene logo. Envialo por Soporte Técnico y el equipo de Voxly lo carga por vos."}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    className="min-h-[42px] rounded-xl bg-[#007BFF] px-5 py-2.5 text-xs font-extrabold text-white shadow-sm transition hover:bg-[#0069D9]"
                  >
                    Guardar Datos Vivos del Asistente IA
                  </button>
                </div>
              </form>
            </section>

            {/* ================================================================
                1. PERSONAL OPERATIVO CON PIN INDIVIDUAL (ALTA Y BAJA INSTANTÁNEA)
                ================================================================ */}
            <section className="voxly-widget rounded-2xl border border-voxly-border bg-voxly-surface p-6 shadow-sm lg:col-span-2">
              <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#007BFF]/15">
                    <UserBadgeSvgIcon />
                  </span>
                  <div>
                    <h2 className="text-base font-bold text-voxly-text">
                      Personal Operativo con PIN Individual •{" "}
                      {config.empleadosPin?.length ?? 0} registrados
                    </h2>
                    <p className="text-xs text-voxly-muted">
                      Cada empleado ingresa con su propio PIN de 4 dígitos. Si
                      sale o es despedido, dale de baja en 1 clic para
                      inutilizar su PIN al instante.
                    </p>
                  </div>
                </div>
                <span className="self-start rounded-xl bg-[#007BFF]/15 px-3 py-1.5 font-mono text-xs font-bold text-[#007BFF] sm:self-center">
                  Código Local: {config.codigoAcceso}
                </span>
              </div>

              {/* Formulario de Alta de Empleado con PIN Propio */}
              <form
                onSubmit={(e) => void handleCreateEmpleadoPin(e)}
                className="mt-5 grid grid-cols-1 gap-3 rounded-2xl border border-voxly-border bg-voxly-elevated p-4 sm:grid-cols-2 lg:grid-cols-5"
              >
                <div>
                  <label className="block text-[11px] font-semibold text-voxly-text">
                    Nombre y Apellido
                  </label>
                  <input
                    type="text"
                    required
                    value={empNombre}
                    onChange={(e) => setEmpNombre(e.target.value)}
                    placeholder="Ej. Lucas Benítez"
                    className="mt-1 w-full rounded-xl border border-voxly-border bg-voxly-surface px-3 py-2 text-xs text-voxly-text"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-voxly-text">
                    Cargo / Turno
                  </label>
                  <input
                    type="text"
                    value={empCargo}
                    onChange={(e) => setEmpCargo(e.target.value)}
                    placeholder="Ej. Cajero Turno Noche"
                    className="mt-1 w-full rounded-xl border border-voxly-border bg-voxly-surface px-3 py-2 text-xs text-voxly-text"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-voxly-text">
                    Terminal Autorizada
                  </label>
                  <select
                    value={empPuesto}
                    onChange={(e) =>
                      setEmpPuesto(
                        e.target.value as "CAJA" | "COCINA" | "AMBOS"
                      )
                    }
                    className="mt-1 w-full rounded-xl border border-voxly-border bg-voxly-surface px-3 py-2 text-xs font-semibold text-voxly-text"
                  >
                    <option value="CAJA">Solo Terminal Caja</option>
                    <option value="COCINA">Solo Monitor Cocina KDS</option>
                    <option value="AMBOS">Caja y Cocina KDS</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-voxly-text">
                    PIN 4 dígitos o Automático
                  </label>
                  <input
                    type="text"
                    maxLength={4}
                    value={empCustomPin}
                    onChange={(e) =>
                      setEmpCustomPin(e.target.value.replace(/\D/g, ""))
                    }
                    placeholder="Vacío = Aleatorio"
                    className="mt-1 w-full rounded-xl border border-voxly-border bg-voxly-surface px-3 py-2 font-mono text-xs font-bold text-voxly-text"
                  />
                </div>

                <div className="flex items-end">
                  <button
                    type="submit"
                    className="min-h-[38px] w-full rounded-xl bg-[#007BFF] px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-[#0069D9]"
                  >
                    + Registrar Empleado
                  </button>
                </div>
              </form>

              {/* Lista de Empleados y Control de Baja Instantánea */}
              <div className="mt-4 space-y-2.5">
                {!config.empleadosPin || config.empleadosPin.length === 0 ? (
                  <p className="py-4 text-center text-xs text-voxly-muted">
                    Aún no hay empleados registrados con PIN individual en esta
                    sucursal.
                  </p>
                ) : (
                  config.empleadosPin.map((emp) => (
                    <div
                      key={emp.id}
                      className={`flex flex-col justify-between gap-3 rounded-2xl border p-4 transition sm:flex-row sm:items-center ${
                        emp.activo
                          ? "border-voxly-border bg-voxly-elevated"
                          : "border-rose-500/30 bg-rose-500/5 opacity-80"
                      }`}
                    >
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-voxly-text">
                            {emp.nombre}
                          </span>
                          {emp.cargo && (
                            <span className="text-xs text-voxly-muted">
                              • {emp.cargo}
                            </span>
                          )}
                          <span className="rounded-md bg-[#007BFF]/15 px-2 py-0.5 text-[10px] font-bold text-[#007BFF]">
                            Puesto: {emp.puesto}
                          </span>
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                              emp.activo
                                ? "bg-emerald-500/15 text-emerald-400"
                                : "bg-rose-500/20 text-rose-400"
                            }`}
                          >
                            {emp.activo
                              ? "ACTIVO"
                              : "DADO DE BAJA • PIN INUTILIZADO"}
                          </span>
                        </div>
                        <p className="mt-1 text-[11px] text-voxly-muted">
                          {emp.ultimoAccesoAt
                            ? `Último ingreso en terminal: ${new Date(
                                emp.ultimoAccesoAt
                              ).toLocaleString("es-PY")}`
                            : "Sin ingresos registrados aún"}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {emp.activo && (
                          <button
                            type="button"
                            onClick={() => void handleRegenerarEmpleadoPin(emp)}
                            className="min-h-[36px] rounded-xl border border-voxly-border bg-voxly-surface px-3 py-1.5 text-xs font-semibold text-voxly-text hover:border-[#007BFF]"
                          >
                            Nuevo PIN
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => void handleToggleEmpleadoActivo(emp)}
                          className={`min-h-[36px] rounded-xl px-3.5 py-1.5 text-xs font-bold transition ${
                            emp.activo
                              ? "border border-rose-500/40 bg-rose-500/10 text-rose-400 hover:bg-rose-500 hover:text-white"
                              : "bg-[#007BFF] text-white hover:bg-[#0069D9]"
                          }`}
                        >
                          {emp.activo
                            ? "Dar de Baja / Inutilizar PIN"
                            : "Reactivar Empleado"}
                        </button>

                        <button
                          type="button"
                          onClick={() => void handleDeleteEmpleadoPin(emp)}
                          className="min-h-[36px] rounded-xl px-2.5 py-1.5 text-xs font-semibold text-voxly-muted hover:text-rose-400"
                        >
                          Eliminar
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>

            {/* 2. Tarjeta de PINs Generales de Respaldo Caja y Cocina */}
            <section className="voxly-widget rounded-2xl border border-voxly-border bg-voxly-surface p-6 shadow-sm">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-voxly-text">
                  PIN General de Puesto • Respaldo
                </h2>
                <span className="rounded-md bg-[#007BFF]/15 px-2.5 py-1 font-mono text-xs font-bold text-[#007BFF]">
                  Local: {config.codigoAcceso}
                </span>
              </div>
              <p className="mt-1 text-xs text-voxly-muted">
                PIN general opcional para la tablet fija de Caja o Cocina además
                de los PINs individuales por empleado.
              </p>

              <div className="mt-5 space-y-4">
                {/* PIN CAJA */}
                <div className="rounded-2xl border border-voxly-border bg-voxly-elevated p-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-sm font-bold text-voxly-text">
                        Terminal de Caja
                      </h3>
                      <p className="text-xs text-voxly-muted">
                        Estado:{" "}
                        <strong className="text-[#007BFF]">
                          {config.hasPinCaja
                            ? "PIN Configurado"
                            : "Sin configurar"}
                        </strong>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleGeneratePin("CAJA")}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#007BFF] px-3.5 py-2 text-xs font-bold text-white transition hover:bg-[#0069D9]"
                    >
                      <KeySvgIcon />
                      <span>Generar PIN Aleatorio</span>
                    </button>
                  </div>

                  <div className="mt-3 flex gap-2">
                    <input
                      type="text"
                      maxLength={4}
                      value={customPinCaja}
                      onChange={(e) =>
                        setCustomPinCaja(e.target.value.replace(/\D/g, ""))
                      }
                      placeholder="O define 4 dígitos"
                      className="flex-1 rounded-xl border border-voxly-border bg-voxly-surface px-3 py-2 font-mono text-xs text-voxly-text"
                    />
                    <button
                      type="button"
                      disabled={customPinCaja.length !== 4}
                      onClick={() =>
                        void handleGeneratePin("CAJA", customPinCaja)
                      }
                      className="rounded-xl border border-[#007BFF]/45 bg-[#007BFF]/15 px-4 py-2 text-xs font-bold text-[#007BFF] disabled:opacity-40"
                    >
                      Guardar PIN Caja
                    </button>
                  </div>
                </div>

                {/* PIN COCINA */}
                <div className="rounded-2xl border border-voxly-border bg-voxly-elevated p-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-sm font-bold text-voxly-text">
                        Monitor de Cocina KDS
                      </h3>
                      <p className="text-xs text-voxly-muted">
                        Estado:{" "}
                        <strong className="text-[#007BFF]">
                          {config.hasPinCocina
                            ? "PIN Configurado"
                            : "Sin configurar"}
                        </strong>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleGeneratePin("COCINA")}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#007BFF] px-3.5 py-2 text-xs font-bold text-white transition hover:bg-[#0069D9]"
                    >
                      <KeySvgIcon />
                      <span>Generar PIN Aleatorio</span>
                    </button>
                  </div>

                  <div className="mt-3 flex gap-2">
                    <input
                      type="text"
                      maxLength={4}
                      value={customPinCocina}
                      onChange={(e) =>
                        setCustomPinCocina(e.target.value.replace(/\D/g, ""))
                      }
                      placeholder="O define 4 dígitos"
                      className="flex-1 rounded-xl border border-voxly-border bg-voxly-surface px-3 py-2 font-mono text-xs text-voxly-text"
                    />
                    <button
                      type="button"
                      disabled={customPinCocina.length !== 4}
                      onClick={() =>
                        void handleGeneratePin("COCINA", customPinCocina)
                      }
                      className="rounded-xl border border-[#007BFF]/45 bg-[#007BFF]/15 px-4 py-2 text-xs font-bold text-[#007BFF] disabled:opacity-40"
                    >
                      Guardar PIN Cocina
                    </button>
                  </div>
                </div>
              </div>
            </section>

            {/* 3. Reglas de Cancelación IA y Código de Sucursal */}
            <section className="voxly-widget rounded-2xl border border-voxly-border bg-voxly-surface p-6 shadow-sm">
              <h2 className="text-base font-bold text-voxly-text">
                Política de Cancelación y Código de Local
              </h2>
              <p className="mt-1 text-xs text-voxly-muted">
                Controla hasta qué minuto un cliente puede cancelar su pedido
                vía bot y el código corto para las tablets del local.
              </p>

              <form
                onSubmit={(e) => void handleSaveRules(e)}
                className="mt-5 space-y-4"
              >
                <div>
                  <label className="block text-xs font-semibold text-voxly-text">
                    Código Corto de Sucursal para /acceso-pin
                  </label>
                  <input
                    type="text"
                    required
                    value={codigoAccesoInput}
                    onChange={(e) =>
                      setCodigoAccesoInput(e.target.value.toUpperCase())
                    }
                    className="mt-1 w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3.5 py-2.5 font-mono text-xs font-bold uppercase text-voxly-text"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-voxly-text">
                    Teléfono de Emergencia y Desvío Humano
                  </label>
                  <input
                    type="text"
                    value={telefonoEmergencia}
                    onChange={(e) => setTelefonoEmergencia(e.target.value)}
                    placeholder="+595981..."
                    className="mt-1 w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3.5 py-2.5 text-xs text-voxly-text"
                  />
                </div>

                <div className="rounded-2xl border border-voxly-border bg-voxly-elevated p-4">
                  <label className="flex items-center justify-between gap-3">
                    <div>
                      <span className="block text-xs font-bold text-voxly-text">
                        Permitir cancelación por cliente vía IA
                      </span>
                      <span className="text-[11px] text-voxly-muted">
                        Si el pedido sigue en NUEVO o dentro del límite en
                        EN_COCINA.
                      </span>
                    </div>
                    <input
                      type="checkbox"
                      checked={permiteCancelacion}
                      onChange={(e) => setPermiteCancelacion(e.target.checked)}
                      className="h-4 w-4 accent-[#007BFF]"
                    />
                  </label>

                  <div className="mt-3">
                    <label className="block text-xs font-semibold text-voxly-text">
                      Minutos límite para cancelar una vez en cocina
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={120}
                      value={minutosLimite}
                      onChange={(e) =>
                        setMinutosLimite(
                          Math.max(0, Math.trunc(Number(e.target.value) || 0))
                        )
                      }
                      className="mt-1 w-32 rounded-xl border border-voxly-border bg-voxly-surface px-3 py-2 font-mono text-xs font-bold text-voxly-text"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  className="w-full rounded-xl bg-[#007BFF] px-5 py-2.5 text-xs font-bold text-white transition hover:bg-[#0069D9]"
                >
                  Guardar Reglas de la Sucursal
                </button>
              </form>
            </section>

            {/* 4. Zonas y Tarifas de Delivery por Sucursal (con input formateado en Gs. con puntos) */}
            <section className="voxly-widget rounded-2xl border border-voxly-border bg-voxly-surface p-6 shadow-sm lg:col-span-2">
              <h2 className="text-base font-bold text-voxly-text">
                Zonas y Tarifas de Delivery • {config.zonasDelivery.length}
              </h2>
              <p className="mt-1 text-xs text-voxly-muted">
                Estas tarifas alimentan el motor determinista{" "}
                <code>calcularResumenPedido</code> en <code>/logica</code> y la
                conciliación de liquidación a deliverys en Reportes.
              </p>

              <form
                onSubmit={(e) => void handleCreateZona(e)}
                className="mt-4 flex flex-col gap-3 sm:flex-row"
              >
                <input
                  type="text"
                  required
                  value={nuevaZonaNombre}
                  onChange={(e) => setNuevaZonaNombre(e.target.value)}
                  placeholder="Nombre de zona: Villa Morra, Carmelitas, Hasta 5 km..."
                  className="flex-1 rounded-xl border border-voxly-border bg-voxly-elevated px-3.5 py-2.5 text-xs text-voxly-text"
                />
                <GuaraniesAmountInput
                  required
                  value={nuevaZonaTarifa}
                  onChange={(val) => setNuevaZonaTarifa(val)}
                  className="w-full sm:w-52"
                />
                <button
                  type="submit"
                  className="rounded-xl bg-[#007BFF] px-5 py-2.5 text-xs font-bold text-white transition hover:bg-[#0069D9]"
                >
                  + Agregar Zona
                </button>
              </form>

              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3">
                {config.zonasDelivery.map((z) => (
                  <div
                    key={z.id}
                    className="flex items-center justify-between rounded-xl border border-voxly-border bg-voxly-elevated p-3.5"
                  >
                    <div>
                      <p className="text-xs font-bold text-voxly-text">
                        {z.nombre}
                      </p>
                      <p className="font-mono text-xs font-bold text-[#007BFF]">
                        {formatGuaranies(z.tarifaGs)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleDeleteZona(z.id)}
                      className="rounded-lg px-2.5 py-1 text-xs font-semibold text-voxly-muted hover:text-rose-400"
                    >
                      Quitar
                    </button>
                  </div>
                ))}
              </div>
            </section>

            {/* 5. Acceso Directo a Configuración de Reservas y Google Calendar */}
            <section className="voxly-widget flex flex-col justify-between gap-4 rounded-2xl border border-[#007BFF]/40 bg-voxly-surface p-6 shadow-sm sm:flex-row sm:items-center lg:col-span-2">
              <div>
                <h2 className="text-base font-bold text-voxly-text">
                  Cupos de Reservas y Sincronización con Google Calendar
                </h2>
                <p className="mt-1 text-xs text-voxly-muted">
                  Configura la capacidad máxima de personas por franja, horarios
                  de reserva y la vinculación OAuth con Google Calendar de esta
                  sucursal.
                </p>
              </div>
              <a
                href={`/dashboard/reservas?sucursalId=${encodeURIComponent(
                  selectedSucursalId
                )}&tab=ajustes`}
                className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-xl bg-[#007BFF] px-5 py-2.5 text-xs font-bold text-white transition hover:bg-[#0069D9]"
              >
                Configurar Reservas y Google Calendar
              </a>
            </section>
          </div>
        )}
      </div>
    </TenantNavSidebar>
  );
}

export default function ConfiguracionPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[100dvh] items-center justify-center bg-[#0B0F19] text-white">
          <div className="h-7 w-7 animate-spin rounded-full border-2 border-white/20 border-t-[#007BFF]" />
        </div>
      }
    >
      <ConfiguracionContent />
    </Suspense>
  );
}
