"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { formatGuaranies } from "@voxly/logica";
import { TenantNavSidebar } from "../../../components/TenantNavSidebar";
import { API_BASE_URL } from "../../../lib/session";

interface ZonaDeliveryDto {
  readonly id: string;
  readonly nombre: string;
  readonly tarifaGs: number;
  readonly activa: boolean;
}

interface ConfiguracionSucursalData {
  readonly id: string;
  readonly nombre: string;
  readonly ciudad: string | null;
  readonly direccion: string | null;
  readonly telefonoLocal: string | null;
  readonly telefonoEmergencia: string | null;
  readonly codigoAcceso: string;
  readonly permiteCancelacionCliente: boolean;
  readonly minutosLimiteCancelacion: number;
  readonly hasPinCaja: boolean;
  readonly hasPinCocina: boolean;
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

  // Generación / Cambio de PIN (Mostrado una sola vez en texto plano)
  const [customPinCaja, setCustomPinCaja] = useState("");
  const [customPinCocina, setCustomPinCocina] = useState("");
  const [oneTimePinReveal, setOneTimePinReveal] = useState<{
    rolOperativo: "CAJA" | "COCINA";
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
            telefono_emergencia: telefonoEmergencia.trim() || null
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
        setErrorMessage("El PIN personalizado debe tener exactamente 4 dígitos.");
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
        rolOperativo: data.rolOperativo,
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
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#007BFF]/15 px-3 py-1 text-xs font-bold text-[#007BFF]">
              Seguridad de Planta • Hasheo Criptográfico
            </span>
            <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">
              Configuración Operativa y PINs
            </h1>
            <p className="mt-1 text-xs text-voxly-muted">
              Administra los PINs de 4 dígitos para tablets de Caja y Cocina,
              políticas de cancelación IA y tarifas de delivery.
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
                Copiar enlace directo (/acceso-pin?local={config.codigoAcceso})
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
                  Nuevo PIN de {oneTimePinReveal.rolOperativo} generado para{" "}
                  <code>{oneTimePinReveal.codigoAcceso}</code>
                </h2>
                <p className="mt-1 text-xs text-voxly-muted">
                  Anótalo ahora. Por seguridad, en PostgreSQL solo se guarda el
                  hash criptográfico irreversible y no volverá a mostrarse en
                  texto plano.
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
            {/* 1. Tarjeta de PINs Operativos Caja y Cocina */}
            <section className="voxly-widget rounded-2xl border border-voxly-border bg-voxly-surface p-6 shadow-sm">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-voxly-text">
                  PINs Operativos de 4 Dígitos
                </h2>
                <span className="rounded-md bg-[#007BFF]/15 px-2.5 py-1 font-mono text-xs font-bold text-[#007BFF]">
                  Local: {config.codigoAcceso}
                </span>
              </div>
              <p className="mt-1 text-xs text-voxly-muted">
                Los operadores que ingresan con PIN solo pueden ver la pantalla
                de Caja o Cocina de esta sucursal. Tienen bloqueado el acceso a
                reportes, costos y otras sucursales.
              </p>

              <div className="mt-5 space-y-4">
                {/* PIN CAJA */}
                <div className="rounded-2xl border border-voxly-border bg-voxly-elevated p-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-sm font-bold text-voxly-text">
                        Terminal de Caja (/caja)
                      </h3>
                      <p className="text-xs text-voxly-muted">
                        Estado:{" "}
                        <strong className="text-[#007BFF]">
                          {config.hasPinCaja
                            ? "PIN Configurado (Hasheado)"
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
                      placeholder="O define 4 dígitos (ej. 1234)"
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
                        Monitor de Cocina KDS (/cocina)
                      </h3>
                      <p className="text-xs text-voxly-muted">
                        Estado:{" "}
                        <strong className="text-[#007BFF]">
                          {config.hasPinCocina
                            ? "PIN Configurado (Hasheado)"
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
                      placeholder="O define 4 dígitos (ej. 5678)"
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

            {/* 2. Reglas de Cancelación IA y Código de Sucursal */}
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
                    Código Corto de Sucursal (para /acceso-pin)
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
                    Teléfono de Emergencia / Desvío Humano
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
                      Minutos límite para cancelar una vez en cocina (0 a 120
                      min)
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

            {/* 3. Zonas y Tarifas de Delivery por Sucursal */}
            <section className="voxly-widget rounded-2xl border border-voxly-border bg-voxly-surface p-6 shadow-sm lg:col-span-2">
              <h2 className="text-base font-bold text-voxly-text">
                Zonas y Tarifas de Delivery ({config.zonasDelivery.length})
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
                  placeholder="Nombre de zona (ej. Villa Morra / Carmelitas / Hasta 5 km)"
                  className="flex-1 rounded-xl border border-voxly-border bg-voxly-elevated px-3.5 py-2.5 text-xs text-voxly-text"
                />
                <input
                  type="number"
                  required
                  min={0}
                  step={1000}
                  value={nuevaZonaTarifa}
                  onChange={(e) =>
                    setNuevaZonaTarifa(
                      Math.max(0, Math.trunc(Number(e.target.value) || 0))
                    )
                  }
                  placeholder="Tarifa en Gs."
                  className="w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3.5 py-2.5 font-mono text-xs font-bold text-voxly-text sm:w-44"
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

            {/* 4. Acceso Directo a Configuración de Reservas y Google Calendar */}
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
