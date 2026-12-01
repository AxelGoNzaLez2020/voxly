"use client";

import React, {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useState
} from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { TenantNavSidebar } from "../../../components/TenantNavSidebar";
import { API_BASE_URL } from "../../../lib/session";
import {
  formatChannelLabel,
  formatReservationStatusLabel
} from "../../../lib/formatters";

interface FranjaHorariaDto {
  apertura: string;
  cierre: string;
}

interface SucursalReservasConfig {
  readonly id: string;
  readonly nombre: string;
  readonly ciudad: string | null;
  readonly restauranteNombre: string;
  readonly zonaHoraria: string;
  readonly aceptaReservas: boolean;
  readonly capacidadMaximaReservas: number;
  readonly duracionReservaMin: number;
  readonly horariosReserva: {
    readonly diasHabilitados?: readonly number[];
    readonly franjas: readonly FranjaHorariaDto[];
  };
  readonly googleCalendarConectado: boolean;
  readonly googleCalendarId: string;
  readonly maskedGoogleToken: string | null;
}

interface BranchOption {
  readonly id: string;
  readonly nombre: string;
  readonly ciudad: string | null;
  readonly codigoAcceso: string | null;
  readonly googleCalendarConectado?: boolean;
}

interface ReservaDto {
  readonly id: string;
  readonly sucursalId: string;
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
  readonly notas: string | null;
  readonly googleEventId: string | null;
  readonly sincronizadoGoogleCalendar: boolean;
}

interface DisponibilidadLiveResult {
  readonly disponible: boolean;
  readonly codigo: string;
  readonly mensaje: string;
  readonly cuposOcupados: number;
  readonly cuposRestantesAntes: number;
  readonly cuposRestantesDespues: number;
  readonly capacidadMaxima: number;
  readonly porcentajeOcupacionResultante: number;
  readonly alertaCercaDelLimite: boolean;
}

function CalendarCheckSvgIcon() {
  return (
    <svg
      className="h-3.5 w-3.5 shrink-0"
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
      <polyline points="9 16 11 18 15 14" />
    </svg>
  );
}

function PlusSvgIcon() {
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
      <line x1="12" y1="5" x2="12" y2="19" />
      <line x1="5" y1="12" x2="19" y2="12" />
    </svg>
  );
}

function SettingsSvgIcon() {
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
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  );
}

function toYyyyMmDd(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function ReservasContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const sucursalIdQuery = searchParams.get("sucursalId") ?? "";
  const openNuevaParam = searchParams.get("nueva") === "1";
  const openAjustesParam = searchParams.get("tab") === "ajustes";

  const [selectedSucursalId, setSelectedSucursalId] =
    useState<string>(sucursalIdQuery);
  const [sucursal, setSucursal] = useState<SucursalReservasConfig | null>(null);
  const [sucursales, setSucursales] = useState<BranchOption[]>([]);
  const [reservas, setReservas] = useState<ReservaDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Vista: DIA | SEMANA | MES | AJUSTES
  const [activeView, setActiveView] = useState<
    "DIA" | "SEMANA" | "MES" | "AJUSTES"
  >(openAjustesParam ? "AJUSTES" : "DIA");
  const [selectedDateStr, setSelectedDateStr] = useState<string>(() =>
    toYyyyMmDd(new Date())
  );
  const [selectedReservaDetail, setSelectedReservaDetail] =
    useState<ReservaDto | null>(null);

  // Modal + Nueva Reserva con validación en vivo contra verificarDisponibilidadReserva
  const [showNewModal, setShowNewModal] = useState<boolean>(openNuevaParam);
  const [newForm, setNewForm] = useState<{
    nombre_cliente: string;
    telefono_cliente: string;
    cantidad_personas: number;
    fecha: string;
    hora: string;
    zona_o_mesa: string;
    canal: "MANUAL" | "VOZ" | "WHATSAPP";
    notas: string;
  }>({
    nombre_cliente: "",
    telefono_cliente: "+595981",
    cantidad_personas: 4,
    fecha: toYyyyMmDd(new Date()),
    hora: "20:30",
    zona_o_mesa: "Salón Principal",
    canal: "MANUAL",
    notas: ""
  });
  const [liveDisponibilidad, setLiveDisponibilidad] =
    useState<DisponibilidadLiveResult | null>(null);
  const [submittingReserva, setSubmittingReserva] = useState(false);

  // Formulario de Ajustes de Reservas y Google Calendar
  const [aceptaReservasInput, setAceptaReservasInput] = useState(true);
  const [capacidadInput, setCapacidadInput] = useState(40);
  const [duracionInput, setDuracionInput] = useState(90);
  const [calendarIdInput, setCalendarIdInput] = useState("primary");
  const [franjasInput, setFranjasInput] = useState<FranjaHorariaDto[]>([
    { apertura: "11:30", cierre: "15:30" },
    { apertura: "18:30", cierre: "23:45" }
  ]);
  const [syncingGcal, setSyncingGcal] = useState(false);

  const loadReservas = useCallback(
    async (branchId?: string) => {
      setErrorMessage(null);
      try {
        const query = branchId
          ? `?sucursalId=${encodeURIComponent(branchId)}`
          : "";
        const res = await fetch(`${API_BASE_URL}/reservas${query}`, {
          credentials: "include"
        });
        if (res.status === 401) {
          router.replace("/login");
          return;
        }
        if (res.status === 403) {
          router.replace("/login?error=suspended");
          return;
        }
        if (!res.ok) {
          setErrorMessage("No se pudo cargar el calendario de reservas.");
          return;
        }
        const data = (await res.json()) as {
          sucursal: SucursalReservasConfig;
          sucursales: BranchOption[];
          reservas: ReservaDto[];
        };
        setSucursal(data.sucursal);
        setSucursales(data.sucursales);
        setSelectedSucursalId(data.sucursal.id);
        setReservas(data.reservas);

        setAceptaReservasInput(data.sucursal.aceptaReservas);
        setCapacidadInput(data.sucursal.capacidadMaximaReservas);
        setDuracionInput(data.sucursal.duracionReservaMin);
        setCalendarIdInput(data.sucursal.googleCalendarId || "primary");
        if (
          data.sucursal.horariosReserva?.franjas &&
          data.sucursal.horariosReserva.franjas.length > 0
        ) {
          setFranjasInput([...data.sucursal.horariosReserva.franjas]);
        }
      } catch {
        setErrorMessage("Error de conexión al cargar las reservas.");
      } finally {
        setLoading(false);
      }
    },
    [router]
  );

  useEffect(() => {
    void loadReservas(selectedSucursalId || sucursalIdQuery || undefined);
  }, [loadReservas, selectedSucursalId, sucursalIdQuery]);

  // Verificación en vivo de disponibilidad cada vez que cambian fecha, hora o cantidad de personas en el modal
  useEffect(() => {
    if (!showNewModal || !selectedSucursalId) return;
    const isoDateTime = `${newForm.fecha}T${newForm.hora}:00`;
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(
          `${API_BASE_URL}/reservas/verificar-disponibilidad`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "include",
            body: JSON.stringify({
              sucursal_id: selectedSucursalId,
              fecha_hora_inicio: new Date(isoDateTime).toISOString(),
              cantidad_personas: newForm.cantidad_personas
            })
          }
        );
        if (res.ok) {
          const data = (await res.json()) as {
            disponibilidad: DisponibilidadLiveResult;
          };
          setLiveDisponibilidad(data.disponibilidad);
        }
      } catch {
        // Silencioso
      }
    }, 200);

    return () => window.clearTimeout(timer);
  }, [
    newForm.cantidad_personas,
    newForm.fecha,
    newForm.hora,
    selectedSucursalId,
    showNewModal
  ]);

  async function handleCreateReserva(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedSucursalId) return;
    setSubmittingReserva(true);
    setErrorMessage(null);
    try {
      const inicioIso = new Date(
        `${newForm.fecha}T${newForm.hora}:00`
      ).toISOString();
      const res = await fetch(`${API_BASE_URL}/reservas`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          sucursal_id: selectedSucursalId,
          nombre_cliente: newForm.nombre_cliente.trim(),
          telefono_cliente: newForm.telefono_cliente.trim(),
          cantidad_personas: newForm.cantidad_personas,
          fecha_hora_inicio: inicioIso,
          zona_o_mesa: newForm.zona_o_mesa.trim() || "Salón Principal",
          canal: newForm.canal,
          estado: "CONFIRMADA",
          notas: newForm.notas.trim() || null
        })
      });

      const payload = (await res.json()) as {
        status?: string;
        message?: string;
        reserva?: { sincronizadoGoogleCalendar?: boolean };
      };

      if (!res.ok) {
        setErrorMessage(
          payload.message ?? "No se pudo crear la reserva en ese horario."
        );
        setSubmittingReserva(false);
        return;
      }

      setShowNewModal(false);
      setNewForm((prev) => ({
        ...prev,
        nombre_cliente: "",
        notas: ""
      }));
      setStatusMessage(
        payload.reserva?.sincronizadoGoogleCalendar
          ? "Reserva confirmada y sincronizada automáticamente con Google Calendar."
          : "Reserva confirmada en el calendario de la sucursal."
      );
      setSelectedDateStr(newForm.fecha);
      await loadReservas(selectedSucursalId);
    } catch {
      setErrorMessage("Error de red al registrar la reserva.");
    } finally {
      setSubmittingReserva(false);
    }
  }

  async function handleUpdateEstado(
    reservaId: string,
    nuevoEstado: ReservaDto["estado"]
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
        setStatusMessage(`Reserva actualizada a estado ${nuevoEstado}.`);
        await loadReservas(selectedSucursalId);
      }
    } catch {
      setErrorMessage("No se pudo actualizar el estado de la reserva.");
    }
  }

  async function handleSaveConfig(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedSucursalId) return;
    setErrorMessage(null);
    try {
      const res = await fetch(`${API_BASE_URL}/reservas/configuracion`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          sucursal_id: selectedSucursalId,
          acepta_reservas: aceptaReservasInput,
          capacidad_maxima_reservas: capacidadInput,
          duracion_reserva_min: duracionInput,
          google_calendar_id: calendarIdInput.trim() || "primary",
          horarios_reserva_json: {
            diasHabilitados: [0, 1, 2, 3, 4, 5, 6],
            franjas: franjasInput
          }
        })
      });
      if (res.ok) {
        setStatusMessage(
          "Configuración de reservas y cupos guardada correctamente."
        );
        await loadReservas(selectedSucursalId);
      }
    } catch {
      setErrorMessage("Error al guardar la configuración de reservas.");
    }
  }

  async function handleConnectGoogleCalendar() {
    if (!selectedSucursalId) return;
    setSyncingGcal(true);
    setErrorMessage(null);
    try {
      const res = await fetch(
        `${API_BASE_URL}/reservas/google-calendar/connect`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            sucursal_id: selectedSucursalId,
            calendar_id: calendarIdInput.trim() || "primary"
          })
        }
      );
      if (res.ok) {
        setStatusMessage(
          "Google Calendar vinculado con cifrado AES-256-GCM en esta sucursal."
        );
        await loadReservas(selectedSucursalId);
      }
    } finally {
      setSyncingGcal(false);
    }
  }

  async function handleSyncGoogleCalendarNow() {
    if (!selectedSucursalId) return;
    setSyncingGcal(true);
    try {
      const res = await fetch(
        `${API_BASE_URL}/reservas/google-calendar/sync-now`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ sucursal_id: selectedSucursalId })
        }
      );
      if (res.ok) {
        const data = (await res.json()) as { syncedCount: number };
        setStatusMessage(
          `Sincronización completada: ${data.syncedCount} reservas enviadas a Google Calendar.`
        );
        await loadReservas(selectedSucursalId);
      }
    } finally {
      setSyncingGcal(false);
    }
  }

  async function handleDisconnectGoogleCalendar() {
    if (!selectedSucursalId) return;
    setSyncingGcal(true);
    try {
      const res = await fetch(
        `${API_BASE_URL}/reservas/google-calendar/disconnect`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ sucursal_id: selectedSucursalId })
        }
      );
      if (res.ok) {
        setStatusMessage("Google Calendar desconectado de esta sucursal.");
        await loadReservas(selectedSucursalId);
      }
    } finally {
      setSyncingGcal(false);
    }
  }

  // Tira horizontal de 7 días centrada en hoy para navegación táctil rápida en celular y PC
  const stripDays = useMemo(() => {
    const base = new Date();
    const list: { dateStr: string; dayShort: string; dayNum: string }[] = [];
    for (let offset = -1; offset <= 7; offset++) {
      const d = new Date(
        base.getFullYear(),
        base.getMonth(),
        base.getDate() + offset
      );
      list.push({
        dateStr: toYyyyMmDd(d),
        dayShort: d
          .toLocaleDateString("es-PY", { weekday: "short" })
          .replace(".", ""),
        dayNum: String(d.getDate()).padStart(2, "0")
      });
    }
    return list;
  }, []);

  const reservasDelDiaSeleccionado = useMemo(() => {
    return reservas.filter(
      (r) => toYyyyMmDd(new Date(r.fechaHoraInicio)) === selectedDateStr
    );
  }, [reservas, selectedDateStr]);

  const personasConfirmadasDia = useMemo(() => {
    return reservasDelDiaSeleccionado
      .filter((r) => r.estado !== "CANCELADA" && r.estado !== "NO_SHOW")
      .reduce((acc, r) => acc + r.cantidadPersonas, 0);
  }, [reservasDelDiaSeleccionado]);

  function getEstadoBadgeClass(estado: ReservaDto["estado"]): string {
    switch (estado) {
      case "CONFIRMADA":
        return "bg-[#007BFF]/15 text-[#007BFF] border-[#007BFF]/40";
      case "SENTADA":
        return "bg-emerald-500/15 text-emerald-400 border-emerald-500/40";
      case "PENDIENTE":
        return "bg-amber-500/15 text-amber-400 border-amber-500/40";
      case "COMPLETADA":
        return "bg-slate-500/15 text-slate-300 border-slate-500/30";
      case "CANCELADA":
      case "NO_SHOW":
      default:
        return "bg-rose-500/15 text-rose-400 border-rose-500/35";
    }
  }

  return (
    <TenantNavSidebar
      activePath="/dashboard/reservas"
      sucursales={sucursales}
      selectedSucursalId={selectedSucursalId}
      canSwitchBranch={sucursales.length > 1}
      onSelectSucursal={(id) => setSelectedSucursalId(id)}
    >
      <div className="space-y-6 pb-20 sm:pb-6">
        {/* Encabezado y Controles de Vista */}
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#007BFF]/15 px-3 py-1 text-xs font-bold text-[#007BFF]">
                Control de Cupos en Vivo • Motor Determinista
              </span>
              {sucursal?.googleCalendarConectado ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#007BFF]/40 bg-[#007BFF]/10 px-3 py-1 text-xs font-bold text-[#007BFF]">
                  <CalendarCheckSvgIcon />
                  <span>Google Calendar Conectado</span>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => setActiveView("AJUSTES")}
                  className="inline-flex items-center gap-1.5 rounded-full border border-voxly-border bg-voxly-surface px-3 py-1 text-xs font-semibold text-voxly-muted hover:border-[#007BFF] hover:text-voxly-text"
                >
                  <span>Vincular Google Calendar</span>
                </button>
              )}
            </div>

            <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">
              Reservas y Calendario
            </h1>
            <p className="mt-1 text-xs text-voxly-muted">
              Sucursal:{" "}
              <strong className="text-voxly-text">
                {sucursal?.nombre ?? "Cargando..."}
              </strong>{" "}
              • Capacidad por franja:{" "}
              <strong className="font-mono text-[#007BFF]">
                {sucursal?.capacidadMaximaReservas ?? 40} personas
              </strong>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Selector Día | Semana | Mes | Ajustes */}
            <div className="inline-flex rounded-2xl border border-voxly-border bg-voxly-surface p-1">
              {(
                [
                  { id: "DIA", label: "Día" },
                  { id: "SEMANA", label: "Semana" },
                  { id: "MES", label: "Mes" },
                  { id: "AJUSTES", label: "Google Calendar y Cupos" }
                ] as const
              ).map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => setActiveView(v.id)}
                  className={`min-h-[38px] rounded-xl px-3.5 py-1.5 text-xs font-bold transition ${
                    activeView === v.id
                      ? "bg-[#007BFF] text-white"
                      : "text-voxly-muted hover:text-voxly-text"
                  }`}
                >
                  {v.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setShowNewModal(true)}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#007BFF] px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-[#0069D9] active:scale-[0.98]"
            >
              <PlusSvgIcon />
              <span>Nueva Reserva</span>
            </button>
          </div>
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

        {/* ====================================================================
            VISTA 1: AGENDA DIARIA MOBILE-FIRST Y DESKTOP (DÍA)
            ==================================================================== */}
        {activeView === "DIA" && (
          <div className="space-y-5">
            {/* Selector horizontal deslizable de días + Indicador de Ocupación */}
            <div className="voxly-widget flex flex-col justify-between gap-4 rounded-2xl border border-voxly-border bg-voxly-surface p-4 shadow-sm lg:flex-row lg:items-center">
              <div className="flex items-center gap-2 overflow-x-auto pb-1 lg:pb-0">
                {stripDays.map((d) => {
                  const isSelected = d.dateStr === selectedDateStr;
                  return (
                    <button
                      key={d.dateStr}
                      type="button"
                      onClick={() => setSelectedDateStr(d.dateStr)}
                      className={`flex min-h-[54px] min-w-[58px] shrink-0 flex-col items-center justify-center rounded-2xl border px-3 py-1.5 transition ${
                        isSelected
                          ? "border-[#007BFF] bg-[#007BFF] text-white shadow-sm"
                          : "border-voxly-border bg-voxly-elevated text-voxly-muted hover:text-voxly-text"
                      }`}
                    >
                      <span className="text-[10px] font-bold uppercase">
                        {d.dayShort}
                      </span>
                      <span className="font-mono text-base font-extrabold">
                        {d.dayNum}
                      </span>
                    </button>
                  );
                })}
                <input
                  type="date"
                  value={selectedDateStr}
                  onChange={(e) => setSelectedDateStr(e.target.value)}
                  className="min-h-[44px] rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-2 text-xs font-semibold text-voxly-text"
                />
              </div>

              <div className="flex items-center justify-between gap-4 rounded-xl border border-voxly-border bg-voxly-elevated px-4 py-2.5 lg:justify-end">
                <div>
                  <span className="block text-[10px] font-bold uppercase text-voxly-muted">
                    Ocupación del Día
                  </span>
                  <span className="font-mono text-sm font-extrabold text-[#007BFF]">
                    {personasConfirmadasDia} /{" "}
                    {sucursal?.capacidadMaximaReservas ?? 40} personas
                  </span>
                </div>
                <span className="rounded-lg bg-[#007BFF]/15 px-2.5 py-1 font-mono text-xs font-bold text-[#007BFF]">
                  {reservasDelDiaSeleccionado.length} reservas
                </span>
              </div>
            </div>

            {/* Grilla de Tarjetas de Reserva del Día + Panel Lateral de Detalle */}
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
              <div className="space-y-3 lg:col-span-2">
                {loading ? (
                  <div className="flex min-h-[30vh] items-center justify-center">
                    <div className="h-8 w-8 animate-spin rounded-full border-2 border-voxly-border border-t-[#007BFF]" />
                  </div>
                ) : reservasDelDiaSeleccionado.length === 0 ? (
                  <div className="voxly-widget rounded-2xl border border-voxly-border bg-voxly-surface p-8 text-center">
                    <p className="text-sm font-bold text-voxly-text">
                      Sin reservas registradas para el {selectedDateStr}
                    </p>
                    <p className="mt-1 text-xs text-voxly-muted">
                      Usa el botón Nueva Reserva para agendar una mesa y
                      sincronizarla con Google Calendar.
                    </p>
                  </div>
                ) : (
                  reservasDelDiaSeleccionado.map((res) => {
                    const waClean = res.telefonoCliente.replace(/[^\d]/g, "");
                    const waLink = `https://wa.me/${waClean}?text=${encodeURIComponent(
                      `Hola ${res.nombreCliente}, te escribimos de ${
                        sucursal?.restauranteNombre ?? "nuestro restaurante"
                      } para confirmar tu reserva de hoy para ${
                        res.cantidadPersonas
                      } personas.`
                    )}`;

                    return (
                      <article
                        key={res.id}
                        onClick={() => setSelectedReservaDetail(res)}
                        className="voxly-widget cursor-pointer rounded-2xl border border-voxly-border bg-voxly-surface p-5 shadow-sm transition hover:border-[#007BFF]"
                      >
                        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="rounded-xl bg-[#007BFF] px-3 py-1 font-mono text-sm font-extrabold text-white">
                                {new Date(
                                  res.fechaHoraInicio
                                ).toLocaleTimeString("es-PY", {
                                  hour: "2-digit",
                                  minute: "2-digit"
                                })}
                              </span>
                              <h3 className="text-base font-bold text-voxly-text">
                                {res.nombreCliente}
                              </h3>
                              <span className="rounded-lg bg-[#007BFF]/15 px-2.5 py-0.5 font-mono text-xs font-bold text-[#007BFF]">
                                {res.cantidadPersonas} personas
                              </span>
                              <span
                                className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${getEstadoBadgeClass(
                                  res.estado
                                )}`}
                              >
                                {res.estado}
                              </span>
                            </div>

                            <p className="mt-2 text-xs text-voxly-muted">
                              Zona / Mesa:{" "}
                              <strong className="text-voxly-text">
                                {res.zonaOMesa}
                              </strong>{" "}
                              • Teléfono:{" "}
                              <strong className="font-mono text-voxly-text">
                                {res.telefonoCliente}
                              </strong>{" "}
                              • Canal:{" "}
                              <strong className="text-[#007BFF]">
                                {res.canal}
                              </strong>
                            </p>

                            {res.notas && (
                              <p className="mt-1.5 text-xs font-medium text-voxly-text">
                                Nota: {res.notas}
                              </p>
                            )}

                            {res.sincronizadoGoogleCalendar && (
                              <div className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-[#007BFF]/35 bg-[#007BFF]/10 px-2.5 py-1 text-[11px] font-bold text-[#007BFF]">
                                <CalendarCheckSvgIcon />
                                <span>Sincronizado con Google Calendar</span>
                              </div>
                            )}
                          </div>

                          <a
                            href={waLink}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex min-h-[38px] shrink-0 items-center justify-center rounded-xl border border-[#007BFF]/40 bg-[#007BFF]/10 px-3.5 py-1.5 text-xs font-bold text-[#007BFF] transition hover:bg-[#007BFF] hover:text-white"
                          >
                            WhatsApp Cliente
                          </a>
                        </div>

                        {/* Acciones Rápidas Táctiles (>=44px en móvil) */}
                        <div
                          className="mt-4 flex flex-wrap gap-2 border-t border-voxly-border pt-3"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {res.estado === "PENDIENTE" && (
                            <button
                              type="button"
                              onClick={() =>
                                void handleUpdateEstado(res.id, "CONFIRMADA")
                              }
                              className="min-h-[42px] rounded-xl bg-[#007BFF] px-4 py-2 text-xs font-bold text-white"
                            >
                              Confirmar
                            </button>
                          )}
                          {(res.estado === "PENDIENTE" ||
                            res.estado === "CONFIRMADA") && (
                            <button
                              type="button"
                              onClick={() =>
                                void handleUpdateEstado(res.id, "SENTADA")
                              }
                              className="min-h-[42px] rounded-xl border border-[#007BFF]/45 bg-[#007BFF]/15 px-4 py-2 text-xs font-bold text-[#007BFF] hover:bg-[#007BFF] hover:text-white"
                            >
                              Sentar en Mesa
                            </button>
                          )}
                          {res.estado === "SENTADA" && (
                            <button
                              type="button"
                              onClick={() =>
                                void handleUpdateEstado(res.id, "COMPLETADA")
                              }
                              className="min-h-[42px] rounded-xl bg-[#007BFF] px-4 py-2 text-xs font-bold text-white"
                            >
                              Marcar Completada
                            </button>
                          )}
                          {res.estado !== "CANCELADA" &&
                            res.estado !== "COMPLETADA" && (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleUpdateEstado(res.id, "NO_SHOW")
                                  }
                                  className="min-h-[42px] rounded-xl border border-voxly-border bg-voxly-elevated px-3.5 py-2 text-xs font-semibold text-voxly-muted hover:text-voxly-text"
                                >
                                  No Asistió
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleUpdateEstado(res.id, "CANCELADA")
                                  }
                                  className="min-h-[42px] rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2 text-xs font-semibold text-rose-400 hover:bg-rose-500 hover:text-white"
                                >
                                  Cancelar
                                </button>
                              </>
                            )}
                        </div>
                      </article>
                    );
                  })
                )}
              </div>

              {/* Panel Lateral de Detalle e Integración Google Calendar */}
              <aside className="space-y-4">
                <div className="voxly-widget rounded-2xl border border-voxly-border bg-voxly-surface p-5 shadow-sm">
                  <h2 className="text-sm font-bold text-voxly-text">
                    {selectedReservaDetail
                      ? "Detalle de Reserva Seleccionada"
                      : "Resumen de Turnos Habilitados"}
                  </h2>

                  {selectedReservaDetail ? (
                    <div className="mt-3 space-y-2.5 text-xs">
                      <p>
                        <span className="text-voxly-muted">Cliente:</span>{" "}
                        <strong className="text-voxly-text">
                          {selectedReservaDetail.nombreCliente}
                        </strong>
                      </p>
                      <p>
                        <span className="text-voxly-muted">Teléfono:</span>{" "}
                        <strong className="font-mono text-voxly-text">
                          {selectedReservaDetail.telefonoCliente}
                        </strong>
                      </p>
                      <p>
                        <span className="text-voxly-muted">Comensales:</span>{" "}
                        <strong className="font-mono text-[#007BFF]">
                          {selectedReservaDetail.cantidadPersonas} personas
                        </strong>
                      </p>
                      <p>
                        <span className="text-voxly-muted">Horario:</span>{" "}
                        <strong className="font-mono text-voxly-text">
                          {new Date(
                            selectedReservaDetail.fechaHoraInicio
                          ).toLocaleTimeString("es-PY", {
                            hour: "2-digit",
                            minute: "2-digit"
                          })}{" "}
                          a{" "}
                          {new Date(
                            selectedReservaDetail.fechaHoraFin
                          ).toLocaleTimeString("es-PY", {
                            hour: "2-digit",
                            minute: "2-digit"
                          })}
                        </strong>
                      </p>
                      <p>
                        <span className="text-voxly-muted">Zona / Mesa:</span>{" "}
                        <strong className="text-voxly-text">
                          {selectedReservaDetail.zonaOMesa}
                        </strong>
                      </p>
                      {selectedReservaDetail.googleEventId && (
                        <p className="rounded-xl border border-[#007BFF]/35 bg-[#007BFF]/10 p-2.5 font-mono text-[11px] text-[#007BFF]">
                          ID Google Calendar:{" "}
                          {selectedReservaDetail.googleEventId}
                        </p>
                      )}
                    </div>
                  ) : (
                    <div className="mt-3 space-y-2 text-xs text-voxly-muted">
                      <p>
                        Duración estándar por turno:{" "}
                        <strong className="font-mono text-voxly-text">
                          {sucursal?.duracionReservaMin ?? 90} min
                        </strong>
                      </p>
                      <div className="space-y-1.5 pt-1">
                        {franjasInput.map((fr, idx) => (
                          <div
                            key={idx}
                            className="flex items-center justify-between rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-2"
                          >
                            <span>Franja {idx + 1}</span>
                            <span className="font-mono font-bold text-[#007BFF]">
                              {fr.apertura} a {fr.cierre}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <div className="voxly-widget rounded-2xl border border-voxly-border bg-voxly-surface p-5 shadow-sm">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-voxly-text">
                      Estado Google Calendar
                    </h3>
                    <SettingsSvgIcon />
                  </div>
                  <p className="mt-1 text-xs text-voxly-muted">
                    {sucursal?.googleCalendarConectado
                      ? `Sincronizando automáticamente con el calendario ${sucursal.googleCalendarId}.`
                      : "Conecta Google Calendar para sincronizar reservas y bloquear horarios cerrados."}
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveView("AJUSTES")}
                    className="mt-3 w-full rounded-xl border border-[#007BFF]/45 bg-[#007BFF]/15 px-4 py-2 text-xs font-bold text-[#007BFF] transition hover:bg-[#007BFF] hover:text-white"
                  >
                    Configurar Google Calendar y Cupos
                  </button>
                </div>
              </aside>
            </div>
          </div>
        )}

        {/* ====================================================================
            VISTA 2 Y 3: SEMANA Y MES (AGRUPACIÓN CRONOLÓGICA COMPLETA)
            ==================================================================== */}
        {(activeView === "SEMANA" || activeView === "MES") && (
          <section className="voxly-widget rounded-3xl border border-voxly-border bg-voxly-surface p-6 shadow-sm">
            <h2 className="text-base font-bold text-voxly-text">
              {activeView === "SEMANA"
                ? "Vista Semanal de Reservas"
                : "Vista Mensual de Reservas"}{" "}
              • {reservas.length} reservas programadas
            </h2>
            <p className="mt-1 text-xs text-voxly-muted">
              Toca cualquier reserva para abrir ese día en la vista detallada.
            </p>

            <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
              {reservas.map((r) => {
                const dateKey = toYyyyMmDd(new Date(r.fechaHoraInicio));
                return (
                  <div
                    key={r.id}
                    onClick={() => {
                      setSelectedDateStr(dateKey);
                      setSelectedReservaDetail(r);
                      setActiveView("DIA");
                    }}
                    className="cursor-pointer rounded-2xl border border-voxly-border bg-voxly-elevated p-4 transition hover:border-[#007BFF]"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs font-bold text-[#007BFF]">
                        {new Date(r.fechaHoraInicio).toLocaleDateString(
                          "es-PY",
                          {
                            weekday: "short",
                            day: "2-digit",
                            month: "short"
                          }
                        )}{" "}
                        ·{" "}
                        {new Date(r.fechaHoraInicio).toLocaleTimeString(
                          "es-PY",
                          {
                            hour: "2-digit",
                            minute: "2-digit"
                          }
                        )}
                      </span>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${getEstadoBadgeClass(
                          r.estado
                        )}`}
                      >
                        {formatReservationStatusLabel(r.estado)}
                      </span>
                    </div>
                    <p className="mt-2 text-sm font-bold text-voxly-text">
                      {r.nombreCliente} · {r.cantidadPersonas} pers.
                    </p>
                    <p className="mt-0.5 text-xs text-voxly-muted">
                      {r.zonaOMesa} • Canal {formatChannelLabel(r.canal)}
                    </p>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* ====================================================================
            VISTA 4: PANEL DE AJUSTES DE RESERVAS Y CONEXIÓN GOOGLE CALENDAR
            ==================================================================== */}
        {activeView === "AJUSTES" && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Tarjeta Google Calendar por Sucursal — Lenguaje de Negocio Claro */}
            <section className="voxly-widget rounded-2xl border border-voxly-border bg-voxly-surface p-6 shadow-sm">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-voxly-text">
                  Sincronización con Google Calendar
                </h2>
                <span
                  className={`rounded-full px-3 py-1 text-[11px] font-bold ${
                    sucursal?.googleCalendarConectado
                      ? "bg-[#007BFF]/15 text-[#007BFF]"
                      : "bg-voxly-elevated text-voxly-muted"
                  }`}
                >
                  {sucursal?.googleCalendarConectado
                    ? "CONECTADO"
                    : "NO CONECTADO"}
                </span>
              </div>
              <p className="mt-1 text-xs text-voxly-muted">
                Conecta la cuenta de Google del restaurante para recibir cada
                reserva directamente en la app Google Calendar de tu celular.
              </p>

              {/* Explicación visual clara en 3 pasos para el dueño del restaurante */}
              <div className="mt-4 space-y-2.5 rounded-2xl border border-voxly-border bg-voxly-elevated p-4 text-xs">
                <p className="font-bold text-voxly-text">
                  ¿Cómo funciona esta conexión automática?
                </p>
                <div className="flex items-start gap-2.5">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#007BFF] font-mono text-[10px] font-bold text-white">
                    1
                  </span>
                  <p className="text-voxly-muted">
                    <strong className="text-voxly-text">
                      Reservas directo a tu celular:
                    </strong>{" "}
                    Cuando un cliente reserva una mesa por WhatsApp IA, Llamada
                    de Voz IA o Recepción Manual, Voxly agenda automáticamente
                    el evento en tu Google Calendar con nombre, teléfono,
                    cantidad de personas y mesa.
                  </p>
                </div>
                <div className="flex items-start gap-2.5">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#007BFF] font-mono text-[10px] font-bold text-white">
                    2
                  </span>
                  <p className="text-voxly-muted">
                    <strong className="text-voxly-text">
                      Cambios y cancelaciones en vivo:
                    </strong>{" "}
                    Si una reserva se reprograma o se cancela, tu Google
                    Calendar se actualiza solo al instante.
                  </p>
                </div>
                <div className="flex items-start gap-2.5">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#007BFF] font-mono text-[10px] font-bold text-white">
                    3
                  </span>
                  <p className="text-voxly-muted">
                    <strong className="text-voxly-text">
                      Bloqueo de horarios desde tu teléfono:
                    </strong>{" "}
                    Si creas un evento en tu Google Calendar por un evento
                    privado o cierre del local, la IA respetará ese bloqueo y no
                    tomará reservas en esa franja.
                  </p>
                </div>
              </div>

              <div className="mt-5 space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-voxly-text">
                    Calendario donde se agendarán las reservas
                  </label>
                  <select
                    value={
                      calendarIdInput === "primary" ? "primary" : "custom"
                    }
                    onChange={(e) => {
                      if (e.target.value === "primary") {
                        setCalendarIdInput("primary");
                      } else if (calendarIdInput === "primary") {
                        setCalendarIdInput("reservas@restaurante.com.py");
                      }
                    }}
                    className="mt-1 w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3.5 py-2.5 text-xs font-semibold text-voxly-text"
                  >
                    <option value="primary">
                      Calendario Principal de la Cuenta Google vinculada
                    </option>
                    <option value="custom">
                      Calendario específico por correo Gmail
                    </option>
                  </select>

                  {calendarIdInput !== "primary" && (
                    <input
                      type="text"
                      value={calendarIdInput}
                      onChange={(e) => setCalendarIdInput(e.target.value)}
                      placeholder="correo-del-calendario@gmail.com"
                      className="mt-2 w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3.5 py-2.5 font-mono text-xs text-voxly-text"
                    />
                  )}
                </div>

                <div className="flex flex-wrap gap-2.5">
                  {!sucursal?.googleCalendarConectado ? (
                    <button
                      type="button"
                      disabled={syncingGcal}
                      onClick={() => void handleConnectGoogleCalendar()}
                      className="min-h-[44px] flex-1 rounded-xl bg-[#007BFF] px-5 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-[#0069D9] disabled:opacity-50"
                    >
                      {syncingGcal
                        ? "Vinculando cuenta..."
                        : "Vincular Cuenta de Google Calendar"}
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={syncingGcal}
                        onClick={() => void handleSyncGoogleCalendarNow()}
                        className="min-h-[44px] flex-1 rounded-xl bg-[#007BFF] px-4 py-2.5 text-xs font-bold text-white transition hover:bg-[#0069D9] disabled:opacity-50"
                      >
                        {syncingGcal
                          ? "Sincronizando reservas..."
                          : "Enviar Reservas Pendientes a Google Calendar"}
                      </button>
                      <button
                        type="button"
                        disabled={syncingGcal}
                        onClick={() => void handleDisconnectGoogleCalendar()}
                        className="min-h-[44px] rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs font-bold text-rose-400 hover:bg-rose-500 hover:text-white"
                      >
                        Desvincular
                      </button>
                    </>
                  )}
                </div>
              </div>
            </section>

            {/* Formulario de Capacidad, Duración y Horarios por Sucursal */}
            <section className="voxly-widget rounded-2xl border border-voxly-border bg-voxly-surface p-6 shadow-sm">
              <h2 className="text-base font-bold text-voxly-text">
                Reglas de Cupos y Horarios de Reserva
              </h2>
              <p className="mt-1 text-xs text-voxly-muted">
                Define cuántas personas caben por turno en el salón y en qué
                horarios están habilitadas las reservas para evitar sobrecupos.
              </p>

              <form
                onSubmit={(e) => void handleSaveConfig(e)}
                className="mt-5 space-y-4"
              >
                <label className="flex items-center justify-between rounded-2xl border border-voxly-border bg-voxly-elevated p-4">
                  <div>
                    <span className="block text-xs font-bold text-voxly-text">
                      Aceptar reservas automáticas por IA
                    </span>
                    <span className="text-[11px] text-voxly-muted">
                      Habilita reservas por WhatsApp, Voz y calendario manual
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={aceptaReservasInput}
                    onChange={(e) => setAceptaReservasInput(e.target.checked)}
                    className="h-4 w-4 accent-[#007BFF]"
                  />
                </label>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-semibold text-voxly-text">
                      Capacidad máxima de personas por franja
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={1000}
                      value={capacidadInput}
                      onChange={(e) =>
                        setCapacidadInput(
                          Math.max(1, Math.trunc(Number(e.target.value) || 40))
                        )
                      }
                      className="mt-1 w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3.5 py-2.5 font-mono text-xs font-bold text-voxly-text"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-voxly-text">
                      Duración promedio por reserva en minutos
                    </label>
                    <input
                      type="number"
                      min={15}
                      max={360}
                      step={15}
                      value={duracionInput}
                      onChange={(e) =>
                        setDuracionInput(
                          Math.max(15, Math.trunc(Number(e.target.value) || 90))
                        )
                      }
                      className="mt-1 w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3.5 py-2.5 font-mono text-xs font-bold text-voxly-text"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <span className="block text-xs font-bold text-voxly-text">
                    Franjas Horarias Habilitadas
                  </span>
                  {franjasInput.map((fr, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <input
                        type="time"
                        value={fr.apertura}
                        onChange={(e) => {
                          const val = e.target.value;
                          setFranjasInput((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, apertura: val } : item
                            )
                          );
                        }}
                        className="rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-2 font-mono text-xs text-voxly-text"
                      />
                      <span className="text-xs text-voxly-muted">hasta</span>
                      <input
                        type="time"
                        value={fr.cierre}
                        onChange={(e) => {
                          const val = e.target.value;
                          setFranjasInput((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, cierre: val } : item
                            )
                          );
                        }}
                        className="rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-2 font-mono text-xs text-voxly-text"
                      />
                    </div>
                  ))}
                </div>

                <button
                  type="submit"
                  className="min-h-[44px] w-full rounded-xl bg-[#007BFF] px-5 py-2.5 text-xs font-bold text-white transition hover:bg-[#0069D9]"
                >
                  Guardar Ajustes de Reservas
                </button>
              </form>
            </section>
          </div>
        )}
      </div>

      {/* Botón Flotante Mobile-First + Nueva Reserva */}
      <button
        type="button"
        onClick={() => setShowNewModal(true)}
        className="fixed right-5 bottom-5 z-40 inline-flex min-h-[52px] items-center gap-2 rounded-2xl bg-[#007BFF] px-5 py-3 text-xs font-extrabold text-white shadow-2xl sm:hidden"
      >
        <PlusSvgIcon />
        <span>Nueva Reserva</span>
      </button>

      {/* Modal + Nueva Reserva con Verificación Determinista en Vivo */}
      {showNewModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#050811]/80 p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={(e) => void handleCreateReserva(e)}
            className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-3xl border border-voxly-border bg-voxly-surface p-6 shadow-2xl"
          >
            <h2 className="text-lg font-bold text-voxly-text">
              Nueva Reserva de Mesa
            </h2>
            <p className="mt-1 text-xs text-voxly-muted">
              Valida disponibilidad en vivo y sincroniza automáticamente con
              Google Calendar si está activo en la sucursal.
            </p>

            {/* Indicador de Disponibilidad en Vivo (/logica) */}
            {liveDisponibilidad && (
              <div
                className={`mt-4 rounded-2xl border p-3.5 text-xs ${
                  !liveDisponibilidad.disponible
                    ? "border-rose-500/45 bg-rose-500/10 text-rose-300"
                    : liveDisponibilidad.alertaCercaDelLimite
                      ? "border-amber-500/45 bg-amber-500/10 text-amber-300"
                      : "border-[#007BFF]/40 bg-[#007BFF]/10 text-[#007BFF]"
                }`}
              >
                <p className="font-bold">{liveDisponibilidad.mensaje}</p>
                <p className="mt-1 font-mono text-[11px]">
                  Ocupación resultante:{" "}
                  {liveDisponibilidad.porcentajeOcupacionResultante}% • Cupos
                  ocupados: {liveDisponibilidad.cuposOcupados} /{" "}
                  {liveDisponibilidad.capacidadMaxima}
                </p>
              </div>
            )}

            <div className="mt-4 space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-voxly-text">
                    Nombre del Cliente
                  </label>
                  <input
                    type="text"
                    required
                    value={newForm.nombre_cliente}
                    onChange={(e) =>
                      setNewForm((prev) => ({
                        ...prev,
                        nombre_cliente: e.target.value
                      }))
                    }
                    placeholder="Ej. Valeria Duarte"
                    className="mt-1 w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3.5 py-2.5 text-xs text-voxly-text"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-voxly-text">
                    Teléfono WhatsApp
                  </label>
                  <input
                    type="text"
                    required
                    value={newForm.telefono_cliente}
                    onChange={(e) =>
                      setNewForm((prev) => ({
                        ...prev,
                        telefono_cliente: e.target.value
                      }))
                    }
                    placeholder="+595981..."
                    className="mt-1 w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3.5 py-2.5 font-mono text-xs text-voxly-text"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="block text-xs font-semibold text-voxly-text">
                    Fecha
                  </label>
                  <input
                    type="date"
                    required
                    value={newForm.fecha}
                    onChange={(e) =>
                      setNewForm((prev) => ({ ...prev, fecha: e.target.value }))
                    }
                    className="mt-1 w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-2.5 font-mono text-xs text-voxly-text"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-voxly-text">
                    Hora
                  </label>
                  <input
                    type="time"
                    required
                    value={newForm.hora}
                    onChange={(e) =>
                      setNewForm((prev) => ({ ...prev, hora: e.target.value }))
                    }
                    className="mt-1 w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-2.5 font-mono text-xs text-voxly-text"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-voxly-text">
                    Cantidad de Personas
                  </label>
                  <input
                    type="number"
                    required
                    min={1}
                    max={120}
                    value={newForm.cantidad_personas}
                    onChange={(e) =>
                      setNewForm((prev) => ({
                        ...prev,
                        cantidad_personas: Math.max(
                          1,
                          Math.trunc(Number(e.target.value) || 2)
                        )
                      }))
                    }
                    className="mt-1 w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-2.5 font-mono text-xs font-bold text-voxly-text"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-voxly-text">
                    Zona o Mesa Asignada
                  </label>
                  <input
                    type="text"
                    value={newForm.zona_o_mesa}
                    onChange={(e) =>
                      setNewForm((prev) => ({
                        ...prev,
                        zona_o_mesa: e.target.value
                      }))
                    }
                    placeholder="Salón Principal / Terraza / VIP"
                    className="mt-1 w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3.5 py-2.5 text-xs text-voxly-text"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-voxly-text">
                    Canal de Origen
                  </label>
                  <select
                    value={newForm.canal}
                    onChange={(e) =>
                      setNewForm((prev) => ({
                        ...prev,
                        canal: e.target.value as "MANUAL" | "VOZ" | "WHATSAPP"
                      }))
                    }
                    className="mt-1 w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3.5 py-2.5 text-xs font-semibold text-voxly-text"
                  >
                    <option value="MANUAL">Recepción Manual</option>
                    <option value="VOZ">Llamada Voz IA</option>
                    <option value="WHATSAPP">WhatsApp IA</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-voxly-text">
                  Notas Especiales
                </label>
                <input
                  type="text"
                  value={newForm.notas}
                  onChange={(e) =>
                    setNewForm((prev) => ({ ...prev, notas: e.target.value }))
                  }
                  placeholder="Ej. Cumpleaños, silla para bebé, mesa tranquila..."
                  className="mt-1 w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3.5 py-2.5 text-xs text-voxly-text"
                />
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setShowNewModal(false)}
                className="min-h-[42px] rounded-xl border border-voxly-border px-4 py-2 text-xs font-semibold text-voxly-muted"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={
                  submittingReserva ||
                  (liveDisponibilidad !== null &&
                    !liveDisponibilidad.disponible)
                }
                className="min-h-[42px] rounded-xl bg-[#007BFF] px-5 py-2 text-xs font-bold text-white transition hover:bg-[#0069D9] disabled:opacity-40"
              >
                {submittingReserva
                  ? "Confirmando..."
                  : "Confirmar y Sincronizar"}
              </button>
            </div>
          </form>
        </div>
      )}
    </TenantNavSidebar>
  );
}

export default function ReservasPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[100dvh] items-center justify-center bg-[#0B0F19] text-white">
          <div className="h-7 w-7 animate-spin rounded-full border-2 border-white/20 border-t-[#007BFF]" />
        </div>
      }
    >
      <ReservasContent />
    </Suspense>
  );
}
