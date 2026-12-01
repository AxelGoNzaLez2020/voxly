"use client";

import React, { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { formatGuaranies } from "@voxly/logica";
import {
  TenantNavSidebar,
  type TenantNavBranchOption
} from "../../../components/TenantNavSidebar";
import { API_BASE_URL } from "../../../lib/session";

interface TranscriptTurnDto {
  readonly rol: "CLIENTE" | "IA";
  readonly texto: string;
  readonly segundo: number;
}

interface PuenteActionDto {
  readonly tipo: "PDF_ENVIADO" | "GPS_SOLICITADO" | "RESUMEN_ALIAS_ENVIADO";
  readonly detalle: string;
  readonly timestamp: string;
}

interface LlamadaVozDto {
  readonly id: string;
  readonly providerCallId: string;
  readonly sucursalId: string;
  readonly sucursalNombre: string;
  readonly telefonoOrigen: string;
  readonly telefonoDestino: string | null;
  readonly clienteNombre: string;
  readonly estado:
    | "EN_CURSO"
    | "COMPLETADA"
    | "DERIVADA_HUMANO"
    | "FALLIDA"
    | "RECHAZADA_CUOTA"
    | "DESBORDADA_CONCURRENCIA";
  readonly vozUtilizadaTipo: "PREDETERMINADA_VOXLY" | "PERSONALIZADA_CLIENTE";
  readonly iniciadaAt: string;
  readonly finalizadaAt: string | null;
  readonly duracionSegundos: number;
  readonly audioUrl: string | null;
  readonly resumenIa: string | null;
  readonly sentimiento: "POSITIVO" | "NEUTRO" | "NEGATIVO";
  readonly motivoFin: string | null;
  readonly transcripcion: readonly TranscriptTurnDto[];
  readonly accionesPuenteWhatsapp: readonly PuenteActionDto[];
  readonly pedido: {
    readonly id: string;
    readonly numeroDiario: number;
    readonly totalGs: number;
    readonly estado: string;
  } | null;
  readonly reserva: {
    readonly id: string;
    readonly cantidadPersonas: number;
    readonly fechaHoraInicio: string;
    readonly estado: string;
  } | null;
}

interface LlamadasResponsePayload {
  readonly organizacion: {
    readonly id: string;
    readonly nombre: string;
    readonly plan: string;
  };
  readonly user: { readonly email: string; readonly rol: string };
  readonly sucursales: readonly TenantNavBranchOption[];
  readonly selectedSucursalId: string;
  readonly concurrenciaEnVivo: {
    readonly llamadasActivasAhora: number;
    readonly maxLlamadasSimultaneas: number;
  };
  readonly kpis: {
    readonly totalLlamadas: number;
    readonly duracionPromedioSeg: number;
    readonly conversionCount: number;
    readonly conversionPorcentaje: number;
    readonly minutosUsadosMes: number;
    readonly minutosIncluidosPlan: number;
    readonly llamadasDesbordadas: number;
  };
  readonly llamadas: readonly LlamadaVozDto[];
}

function formatDuration(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}m ${String(rem).padStart(2, "0")}s`;
}

function formatAsuncionDateTime(iso: string): string {
  return new Date(iso).toLocaleString("es-PY", {
    timeZone: "America/Asuncion",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  });
}

function getEstadoLabel(estado: LlamadaVozDto["estado"]): {
  label: string;
  cls: string;
} {
  switch (estado) {
    case "EN_CURSO":
      return {
        label: "En Curso",
        cls: "bg-[#2CEAA3]/20 text-[#2CEAA3]"
      };
    case "COMPLETADA":
      return {
        label: "Completada",
        cls: "bg-[#007BFF]/15 text-[#007BFF]"
      };
    case "DERIVADA_HUMANO":
      return {
        label: "Derivada a Humano",
        cls: "bg-amber-500/20 text-amber-400"
      };
    case "DESBORDADA_CONCURRENCIA":
      return {
        label: "Desbordada",
        cls: "bg-rose-500/20 text-rose-400"
      };
    case "RECHAZADA_CUOTA":
      return {
        label: "Cuota Agotada",
        cls: "bg-rose-500/20 text-rose-400"
      };
    default:
      return {
        label: "Fallida",
        cls: "bg-voxly-elevated text-voxly-muted"
      };
  }
}

function CustomAudioPlayer({ audioUrl }: { readonly audioUrl: string | null }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [rate, setRate] = useState<1 | 1.25 | 1.5>(1);
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(0);

  useEffect(() => {
    setIsPlaying(false);
    setProgress(0);
    setDuration(0);
  }, [audioUrl]);

  if (!audioUrl) {
    return (
      <div className="rounded-2xl border border-voxly-border bg-voxly-elevated p-4 text-xs text-voxly-muted">
        Sin grabación de audio adjunta para esta llamada. Cuando conectes tu
        línea Vapi/Retell en producción, el audio completo aparecerá aquí para
        reproducir y descargar.
      </div>
    );
  }

  function togglePlay() {
    const el = audioRef.current;
    if (!el) return;
    if (isPlaying) {
      el.pause();
      setIsPlaying(false);
    } else {
      el.playbackRate = rate;
      void el.play();
      setIsPlaying(true);
    }
  }

  function cycleRate() {
    const next: 1 | 1.25 | 1.5 = rate === 1 ? 1.25 : rate === 1.25 ? 1.5 : 1;
    setRate(next);
    if (audioRef.current) {
      audioRef.current.playbackRate = next;
    }
  }

  return (
    <div className="rounded-2xl border border-[#007BFF]/35 bg-voxly-elevated p-4">
      <audio
        ref={audioRef}
        src={audioUrl}
        onTimeUpdate={(e) => setProgress(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
        onEnded={() => setIsPlaying(false)}
      />
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={togglePlay}
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#007BFF] text-xs font-extrabold text-white shadow"
        >
          {isPlaying ? "■" : "▶"}
        </button>

        <div className="min-w-0 flex-1">
          <input
            type="range"
            min={0}
            max={Math.max(duration, 1)}
            value={progress}
            onChange={(e) => {
              const t = Number(e.target.value);
              setProgress(t);
              if (audioRef.current) audioRef.current.currentTime = t;
            }}
            className="w-full accent-[#007BFF]"
          />
          <div className="mt-1 flex justify-between font-mono text-[10px] text-voxly-muted">
            <span>{formatDuration(progress)}</span>
            <span>{formatDuration(duration)}</span>
          </div>
        </div>

        <button
          type="button"
          onClick={cycleRate}
          className="min-h-[36px] rounded-xl border border-voxly-border bg-voxly-surface px-3 py-1 font-mono text-xs font-bold text-voxly-text"
        >
          {rate}x
        </button>

        <a
          href={audioUrl}
          download
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-[36px] items-center rounded-xl bg-[#007BFF]/15 px-3 py-1 text-xs font-bold text-[#007BFF] hover:bg-[#007BFF] hover:text-white"
        >
          Descargar
        </a>
      </div>
    </div>
  );
}

function LlamadasHistoryContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const sucursalIdQuery = searchParams.get("sucursalId") ?? "ALL";

  const [selectedSucursalId, setSelectedSucursalId] =
    useState<string>(sucursalIdQuery);
  const [periodo, setPeriodo] = useState<"HOY" | "7D" | "30D">("7D");
  const [estadoFiltro, setEstadoFiltro] = useState<string>("ALL");
  const [sentimientoFiltro, setSentimientoFiltro] = useState<string>("ALL");
  const [resultadoFiltro, setResultadoFiltro] = useState<string>("ALL");
  const [searchText, setSearchText] = useState("");

  const [data, setData] = useState<LlamadasResponsePayload | null>(null);
  const [selectedCall, setSelectedCall] = useState<LlamadaVozDto | null>(null);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [simulating, setSimulating] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const loadCalls = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (selectedSucursalId && selectedSucursalId !== "ALL") {
        params.set("sucursalId", selectedSucursalId);
      }
      params.set("periodo", periodo);
      if (estadoFiltro !== "ALL") params.set("estado", estadoFiltro);
      if (sentimientoFiltro !== "ALL") {
        params.set("sentimiento", sentimientoFiltro);
      }
      if (resultadoFiltro !== "ALL") params.set("resultado", resultadoFiltro);
      if (searchText.trim()) params.set("q", searchText.trim());

      const res = await fetch(
        `${API_BASE_URL}/llamadas?${params.toString()}`,
        { credentials: "include" }
      );
      if (res.status === 401) {
        router.replace("/login");
        return;
      }
      if (res.status === 403) {
        router.replace("/caja");
        return;
      }
      if (!res.ok) return;
      const json = (await res.json()) as LlamadasResponsePayload;
      setData(json);
      if (json.llamadas.length > 0) {
        setSelectedCall((prev) => {
          if (prev) {
            const refreshed = json.llamadas.find((c) => c.id === prev.id);
            if (refreshed) return refreshed;
          }
          return json.llamadas[0] ?? null;
        });
      } else {
        setSelectedCall(null);
      }
    } finally {
      setLoading(false);
    }
  }, [
    estadoFiltro,
    periodo,
    resultadoFiltro,
    router,
    searchText,
    selectedSucursalId,
    sentimientoFiltro
  ]);

  useEffect(() => {
    void loadCalls();
  }, [loadCalls]);

  // Suscripción en tiempo real a eventos de llamadas y concurrencia
  useEffect(() => {
    const streamBranchId =
      selectedSucursalId && selectedSucursalId !== "ALL"
        ? selectedSucursalId
        : data?.sucursales[0]?.id;
    if (!streamBranchId) return;

    const es = new EventSource(
      `${API_BASE_URL}/operacion/realtime/stream?sucursalId=${encodeURIComponent(
        streamBranchId
      )}`,
      { withCredentials: true }
    );
    const onRefresh = () => {
      void loadCalls();
    };
    es.addEventListener("llamada:actualizada", onRefresh);
    es.addEventListener("llamada:concurrencia", onRefresh);
    return () => es.close();
  }, [data?.sucursales, loadCalls, selectedSucursalId]);

  async function handleSimulateCall(
    escenario: "PEDIDO_CON_PUENTE" | "DESBORDE_CONCURRENCIA"
  ) {
    setSimulating(true);
    setToastMsg(null);
    try {
      const targetSuc =
        selectedSucursalId !== "ALL"
          ? selectedSucursalId
          : data?.sucursales[0]?.id;
      const res = await fetch(`${API_BASE_URL}/llamadas/simular`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          sucursal_id: targetSuc,
          escenario
        })
      });
      if (res.ok) {
        setToastMsg(
          escenario === "DESBORDE_CONCURRENCIA"
            ? "Simulación de desborde ejecutada: se registró la llamada excedente y su desvío automático."
            : "Llamada con Puente WhatsApp (PDF + Alias) simulada y registrada en tiempo real."
        );
        await loadCalls();
      }
    } finally {
      setSimulating(false);
    }
  }

  function renderInspectorContent(call: LlamadaVozDto) {
    const badge = getEstadoLabel(call.estado);
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-voxly-border pb-3">
          <div>
            <h3 className="text-base font-extrabold text-voxly-text">
              {call.clienteNombre}
            </h3>
            <p className="font-mono text-xs text-voxly-muted">
              {call.telefonoOrigen} • {call.sucursalNombre}
            </p>
            <p className="mt-1 text-[11px] text-voxly-muted">
              {formatAsuncionDateTime(call.iniciadaAt)} • Duración:{" "}
              <strong className="font-mono text-voxly-text">
                {formatDuration(call.duracionSegundos)}
              </strong>
            </p>
          </div>

          <div className="flex flex-col items-end gap-1.5">
            <span
              className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${badge.cls}`}
            >
              {badge.label}
            </span>
            <span className="rounded-lg bg-voxly-elevated px-2 py-0.5 text-[10px] font-bold text-voxly-muted">
              Sentimiento: {call.sentimiento}
            </span>
          </div>
        </div>

        {/* Reproductor HTML5 Personalizado */}
        <CustomAudioPlayer audioUrl={call.audioUrl} />

        {/* Resumen IA en 2 líneas */}
        <div className="rounded-2xl border border-voxly-border bg-voxly-elevated p-4">
          <p className="text-[10px] font-bold uppercase tracking-wider text-[#007BFF]">
            Resumen Ejecutivo IA
          </p>
          <p className="mt-1.5 text-xs leading-relaxed text-voxly-text">
            {call.resumenIa ??
              "Llamada procesada por el motor de telefonía concurrente de Voxly."}
          </p>
        </div>

        {/* Vínculos directos a Pedido / Reserva y Badges del Puente WhatsApp */}
        {(call.pedido ||
          call.reserva ||
          call.accionesPuenteWhatsapp.length > 0) && (
          <div className="space-y-2.5 rounded-2xl border border-voxly-border bg-voxly-elevated p-4">
            <p className="text-[10px] font-bold uppercase tracking-wider text-voxly-muted">
              Resultado y Puente Omnicanal
            </p>

            <div className="flex flex-wrap gap-2">
              {call.pedido && (
                <Link
                  href={`/caja?sucursalId=${encodeURIComponent(call.sucursalId)}`}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#007BFF] px-3 py-1.5 text-xs font-bold text-white"
                >
                  <span>
                    Pedido #{call.pedido.numeroDiario} •{" "}
                    {formatGuaranies(call.pedido.totalGs)}
                  </span>
                </Link>
              )}

              {call.reserva && (
                <Link
                  href={`/dashboard/reservas?sucursalId=${encodeURIComponent(
                    call.sucursalId
                  )}`}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#2CEAA3]/20 px-3 py-1.5 text-xs font-bold text-[#2CEAA3]"
                >
                  <span>
                    Reserva {call.reserva.cantidadPersonas} pers. •{" "}
                    {call.reserva.estado}
                  </span>
                </Link>
              )}
            </div>

            {call.accionesPuenteWhatsapp.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {call.accionesPuenteWhatsapp.map((act, i) => (
                  <span
                    key={i}
                    className="rounded-lg border border-[#2CEAA3]/40 bg-[#2CEAA3]/10 px-2.5 py-1 text-[10px] font-bold text-[#2CEAA3]"
                  >
                    {act.tipo === "PDF_ENVIADO"
                      ? "PDF enviado"
                      : act.tipo === "GPS_SOLICITADO"
                        ? "GPS pedido"
                        : "Alias enviado"}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Transcripción Completa Diálogo por Diálogo */}
        <div className="space-y-2.5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-voxly-muted">
            Transcripción Diálogo por Diálogo
          </p>

          {call.transcripcion.length === 0 ? (
            <p className="rounded-xl border border-voxly-border bg-voxly-elevated p-4 text-xs text-voxly-muted">
              Esta llamada no generó diálogo con el asistente (motivo:{" "}
              <code>{call.motivoFin ?? call.estado}</code>).
            </p>
          ) : (
            <div className="max-h-[42dvh] space-y-2.5 overflow-y-auto pr-1">
              {call.transcripcion.map((turn, idx) => {
                const isIa = turn.rol === "IA";
                return (
                  <div
                    key={idx}
                    className={`flex flex-col ${
                      isIa ? "items-end" : "items-start"
                    }`}
                  >
                    <div
                      className={`max-w-[90%] rounded-2xl px-3.5 py-2.5 text-xs ${
                        isIa
                          ? "bg-[#007BFF] text-white"
                          : "border border-voxly-border bg-voxly-elevated text-voxly-text"
                      }`}
                    >
                      <div className="mb-1 flex items-center justify-between gap-3 text-[10px] opacity-80">
                        <span className="font-bold">
                          {isIa ? "Asistente Voxly" : "Cliente"}
                        </span>
                        <span className="font-mono">
                          {formatDuration(turn.segundo)}
                        </span>
                      </div>
                      <p className="leading-relaxed">{turn.texto}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <TenantNavSidebar
      activePath="/dashboard/llamadas"
      orgName={data?.organizacion.nombre ?? "Restaurante Voxly"}
      orgPlan={data?.organizacion.plan ?? "PRO"}
      userEmail={data?.user.email ?? ""}
      userRole={data?.user.rol ?? "DUENO"}
      sucursales={data?.sucursales ?? []}
      selectedSucursalId={selectedSucursalId}
      allowAllBranches={data?.user.rol === "DUENO"}
      canSwitchBranch={(data?.sucursales.length ?? 0) > 1}
      onSelectSucursal={(id) => setSelectedSucursalId(id)}
      headerActions={
        <div className="inline-flex min-h-[36px] items-center gap-2 rounded-xl border border-[#2CEAA3]/40 bg-[#2CEAA3]/10 px-3 py-1.5 text-xs font-extrabold text-[#2CEAA3]">
          <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-[#2CEAA3]" />
          <span>
            {data?.concurrenciaEnVivo.llamadasActivasAhora ?? 0} /{" "}
            {data?.concurrenciaEnVivo.maxLlamadasSimultaneas ?? 1} llamadas
            activas ahora
          </span>
        </div>
      }
    >
      <div className="space-y-5">
        {/* Cabecera + Simulador de Verificación */}
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#007BFF]/15 px-3 py-1 text-xs font-bold text-[#007BFF]">
              Telefonía Concurrente IA • Registro y Auditoría de Voz
            </span>
            <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-voxly-text sm:text-3xl">
              Historial de Llamadas
            </h1>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={simulating}
              onClick={() => void handleSimulateCall("PEDIDO_CON_PUENTE")}
              className="min-h-[42px] rounded-xl border border-voxly-border bg-voxly-surface px-3.5 py-2 text-xs font-bold text-voxly-text transition hover:border-[#007BFF] disabled:opacity-50"
            >
              Simular Llamada + Puente WA
            </button>
            <button
              type="button"
              disabled={simulating}
              onClick={() => void handleSimulateCall("DESBORDE_CONCURRENCIA")}
              className="min-h-[42px] rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2 text-xs font-bold text-rose-400 transition hover:bg-rose-500 hover:text-white disabled:opacity-50"
            >
              Probar Desborde Concurrente
            </button>
          </div>
        </div>

        {toastMsg && (
          <div className="rounded-2xl border border-[#2CEAA3]/40 bg-[#2CEAA3]/10 px-4 py-2.5 text-xs font-bold text-[#2CEAA3]">
            {toastMsg}
          </div>
        )}

        {/* 5 Mini-KPIs (2x2+1 en móvil, 5 columnas en PC) */}
        <section className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <div className="voxly-widget rounded-2xl border border-voxly-border bg-voxly-surface p-4 shadow-sm">
            <p className="text-[11px] font-semibold text-voxly-muted">
              Total Llamadas
            </p>
            <p className="mt-1.5 font-mono text-2xl font-extrabold text-[#007BFF]">
              {data?.kpis.totalLlamadas ?? 0}
            </p>
          </div>

          <div className="voxly-widget rounded-2xl border border-voxly-border bg-voxly-surface p-4 shadow-sm">
            <p className="text-[11px] font-semibold text-voxly-muted">
              Duración Promedio
            </p>
            <p className="mt-1.5 font-mono text-2xl font-extrabold text-voxly-text">
              {formatDuration(data?.kpis.duracionPromedioSeg ?? 0)}
            </p>
          </div>

          <div className="voxly-widget rounded-2xl border border-voxly-border bg-voxly-surface p-4 shadow-sm">
            <p className="text-[11px] font-semibold text-voxly-muted">
              Conversión Pedido/Reserva
            </p>
            <p className="mt-1.5 font-mono text-2xl font-extrabold text-[#2CEAA3]">
              {data?.kpis.conversionPorcentaje ?? 0}%
            </p>
            <p className="text-[10px] text-voxly-muted">
              {data?.kpis.conversionCount ?? 0} cerradas
            </p>
          </div>

          <div className="voxly-widget rounded-2xl border border-voxly-border bg-voxly-surface p-4 shadow-sm">
            <p className="text-[11px] font-semibold text-voxly-muted">
              Minutos Usados vs Plan
            </p>
            <p className="mt-1.5 font-mono text-xl font-extrabold text-[#007BFF]">
              {data?.kpis.minutosUsadosMes ?? 0} /{" "}
              {data?.kpis.minutosIncluidosPlan ?? 0}
            </p>
          </div>

          <div className="voxly-widget col-span-2 rounded-2xl border border-voxly-border bg-voxly-surface p-4 shadow-sm lg:col-span-1">
            <p className="text-[11px] font-semibold text-voxly-muted">
              Llamadas Desbordadas
            </p>
            <p className="mt-1.5 font-mono text-2xl font-extrabold text-rose-400">
              {data?.kpis.llamadasDesbordadas ?? 0}
            </p>
            <p className="text-[10px] text-voxly-muted">
              Excedieron concurrencia del plan
            </p>
          </div>
        </section>

        {/* Barra de Filtros Rápidos */}
        <section className="voxly-widget space-y-3 rounded-2xl border border-voxly-border bg-voxly-surface p-4 shadow-sm">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { key: "HOY", label: "Hoy" },
                { key: "7D", label: "7 días" },
                { key: "30D", label: "30 días" }
              ] as const
            ).map((p) => (
              <button
                key={p.key}
                type="button"
                onClick={() => setPeriodo(p.key)}
                className={`min-h-[40px] rounded-xl px-3.5 py-1.5 text-xs font-bold transition ${
                  periodo === p.key
                    ? "bg-[#007BFF] text-white"
                    : "border border-voxly-border bg-voxly-elevated text-voxly-muted"
                }`}
              >
                {p.label}
              </button>
            ))}

            <select
              value={estadoFiltro}
              onChange={(e) => setEstadoFiltro(e.target.value)}
              className="min-h-[40px] rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-1.5 text-xs font-semibold text-voxly-text"
            >
              <option value="ALL">Todos los estados</option>
              <option value="COMPLETADA">Completada</option>
              <option value="DERIVADA_HUMANO">Derivada a Humano</option>
              <option value="DESBORDADA_CONCURRENCIA">Desbordada</option>
              <option value="EN_CURSO">En curso</option>
            </select>

            <select
              value={sentimientoFiltro}
              onChange={(e) => setSentimientoFiltro(e.target.value)}
              className="min-h-[40px] rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-1.5 text-xs font-semibold text-voxly-text"
            >
              <option value="ALL">Todo sentimiento</option>
              <option value="POSITIVO">Positivo</option>
              <option value="NEUTRO">Neutro</option>
              <option value="NEGATIVO">Negativo</option>
            </select>

            <select
              value={resultadoFiltro}
              onChange={(e) => setResultadoFiltro(e.target.value)}
              className="min-h-[40px] rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-1.5 text-xs font-semibold text-voxly-text"
            >
              <option value="ALL">Todo resultado</option>
              <option value="CON_PEDIDO">Con Pedido</option>
              <option value="CON_RESERVA">Con Reserva</option>
              <option value="SOLO_CONSULTA">Solo Consulta</option>
            </select>

            <input
              type="search"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Buscar por teléfono o nombre..."
              className="min-h-[40px] flex-1 rounded-xl border border-voxly-border bg-voxly-elevated px-3.5 py-1.5 text-xs text-voxly-text placeholder:text-voxly-muted"
            />
          </div>
        </section>

        {/* Listado + Inspector Dividido (PC) / Drawer (Móvil) */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <section className="space-y-3 lg:col-span-6">
            {loading ? (
              <div className="flex min-h-[30vh] items-center justify-center">
                <div className="h-7 w-7 animate-spin rounded-full border-2 border-voxly-border border-t-[#007BFF]" />
              </div>
            ) : !data || data.llamadas.length === 0 ? (
              <div className="rounded-2xl border border-voxly-border bg-voxly-surface p-8 text-center text-xs text-voxly-muted">
                No se encontraron llamadas para los filtros seleccionados.
              </div>
            ) : (
              data.llamadas.map((call) => {
                const badge = getEstadoLabel(call.estado);
                const isSelected = selectedCall?.id === call.id;
                return (
                  <button
                    key={call.id}
                    type="button"
                    onClick={() => {
                      setSelectedCall(call);
                      setMobileDrawerOpen(true);
                    }}
                    className={`voxly-widget w-full rounded-2xl border p-4 text-left transition ${
                      isSelected
                        ? "border-[#007BFF] bg-[#007BFF]/10"
                        : "border-voxly-border bg-voxly-surface hover:border-[#007BFF]/45"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-extrabold text-voxly-text">
                          {call.clienteNombre}
                        </p>
                        <p className="font-mono text-xs text-voxly-muted">
                          {call.telefonoOrigen} • {call.sucursalNombre}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${badge.cls}`}
                      >
                        {badge.label}
                      </span>
                    </div>

                    {call.resumenIa && (
                      <p className="mt-2 line-clamp-2 text-xs text-voxly-muted">
                        {call.resumenIa}
                      </p>
                    )}

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-voxly-border pt-2.5 text-[11px]">
                      <span className="font-mono text-voxly-muted">
                        {formatAsuncionDateTime(call.iniciadaAt)} •{" "}
                        {formatDuration(call.duracionSegundos)}
                      </span>

                      <div className="flex flex-wrap gap-1.5">
                        {call.pedido && (
                          <span className="rounded bg-[#007BFF]/15 px-2 py-0.5 text-[10px] font-bold text-[#007BFF]">
                            Pedido #{call.pedido.numeroDiario}
                          </span>
                        )}
                        {call.reserva && (
                          <span className="rounded bg-[#2CEAA3]/15 px-2 py-0.5 text-[10px] font-bold text-[#2CEAA3]">
                            Reserva
                          </span>
                        )}
                        {call.accionesPuenteWhatsapp.map((act, idx) => (
                          <span
                            key={idx}
                            className="rounded bg-voxly-elevated px-2 py-0.5 text-[10px] font-semibold text-voxly-text"
                          >
                            {act.tipo === "PDF_ENVIADO"
                              ? "PDF enviado"
                              : act.tipo === "GPS_SOLICITADO"
                                ? "GPS pedido"
                                : "Alias enviado"}
                          </span>
                        ))}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </section>

          {/* Inspector Desktop */}
          <aside className="voxly-widget hidden rounded-3xl border border-voxly-border bg-voxly-surface p-5 shadow-sm lg:sticky lg:top-20 lg:col-span-6 lg:block lg:self-start">
            {selectedCall ? (
              renderInspectorContent(selectedCall)
            ) : (
              <p className="py-12 text-center text-xs text-voxly-muted">
                Seleccioná una llamada del listado para ver el reproductor, el
                resumen de la IA y la transcripción completa.
              </p>
            )}
          </aside>
        </div>

        {/* Drawer Móvil Deslizable para Inspector de Llamada (375px) */}
        {mobileDrawerOpen && selectedCall && (
          <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-3 lg:hidden">
            <div className="max-h-[88dvh] w-full max-w-lg overflow-y-auto rounded-3xl border border-voxly-border bg-voxly-surface p-5 shadow-2xl">
              <div className="mb-3 flex items-center justify-between">
                <span className="text-xs font-extrabold uppercase text-[#007BFF]">
                  Inspector de Llamada IA
                </span>
                <button
                  type="button"
                  onClick={() => setMobileDrawerOpen(false)}
                  className="min-h-[38px] rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-1 text-xs font-bold text-voxly-text"
                >
                  Cerrar
                </button>
              </div>
              {renderInspectorContent(selectedCall)}
            </div>
          </div>
        )}
      </div>
    </TenantNavSidebar>
  );
}

export default function LlamadasPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[100dvh] items-center justify-center bg-[#0B0F19] text-white">
          <div className="h-7 w-7 animate-spin rounded-full border-2 border-white/20 border-t-[#007BFF]" />
        </div>
      }
    >
      <LlamadasHistoryContent />
    </Suspense>
  );
}
