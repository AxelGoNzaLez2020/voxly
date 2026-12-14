"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { API_BASE_URL } from "../lib/session";

type EstiloVoz = "ALEGRE" | "NORMAL" | "SERIO";

interface VozCatalogoItem {
  readonly id: string;
  readonly nombre: string;
  readonly genero: "MASCULINA" | "FEMENINA";
  readonly tipo: "OFICIAL" | "CLIENTE";
  readonly descripcion: string | null;
  readonly estado: "PROCESANDO" | "ACTIVA" | "ERROR" | "ARCHIVADA";
  readonly bloqueada: boolean;
  readonly motivoBloqueo: string | null;
  readonly enUso: boolean;
}

interface VocesPayload {
  readonly planEtiqueta: string;
  readonly puedeUsarVoz: boolean;
  readonly puedeUsarVozPropia: boolean;
  readonly estiloActual: EstiloVoz;
  readonly vozActualId: string | null;
  readonly voces: readonly VozCatalogoItem[];
}

const ESTILOS: readonly {
  readonly key: EstiloVoz;
  readonly label: string;
  readonly detalle: string;
}[] = [
  { key: "ALEGRE", label: "Alegre", detalle: "Más energía y entusiasmo" },
  { key: "NORMAL", label: "Normal", detalle: "Amable y natural" },
  { key: "SERIO", label: "Serio", detalle: "Calmado y profesional" }
];

function VoiceIcon({
  name,
  className = "h-5 w-5"
}: {
  readonly name: "mic" | "lock" | "play" | "stop" | "check" | "spark" | "wave";
  readonly className?: string;
}) {
  const common = {
    className,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 2,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true
  };
  switch (name) {
    case "mic":
      return (
        <svg {...common}>
          <rect x="9" y="2" width="6" height="12" rx="3" />
          <path d="M5 10a7 7 0 0 0 14 0" />
          <path d="M12 17v5" />
        </svg>
      );
    case "lock":
      return (
        <svg {...common}>
          <rect x="4" y="11" width="16" height="10" rx="2" />
          <path d="M8 11V7a4 4 0 0 1 8 0v4" />
        </svg>
      );
    case "play":
      return (
        <svg {...common}>
          <path d="M7 4.5v15l12-7.5z" fill="currentColor" stroke="none" />
        </svg>
      );
    case "stop":
      return (
        <svg {...common}>
          <rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none" />
        </svg>
      );
    case "check":
      return (
        <svg {...common}>
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        </svg>
      );
    case "spark":
      return (
        <svg {...common}>
          <path d="M12 3l1.9 5.6L19.5 10l-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.4z" />
          <path d="M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z" />
        </svg>
      );
    case "wave":
    default:
      return (
        <svg {...common}>
          <path d="M3 12h2M7 8v8M11 5v14M15 8v8M19 10v4M21 12h0" />
        </svg>
      );
  }
}

/** Barras decorativas tipo onda de audio (sin librerías). */
function WaveBars({ active }: { readonly active: boolean }) {
  const heights = [40, 70, 50, 90, 60, 80, 45, 95, 55, 75, 40, 85, 60, 70, 50, 90, 45, 65, 80, 55];
  return (
    <div className="flex h-6 flex-1 items-center gap-[3px]" aria-hidden>
      {heights.map((h, i) => (
        <span
          key={i}
          className={`w-[3px] rounded-full ${active ? "animate-pulse bg-[#007BFF]" : "bg-[#007BFF]/35"}`}
          style={{ height: `${h}%`, animationDelay: `${i * 60}ms` }}
        />
      ))}
    </div>
  );
}

export function VoicePickerPanel({
  sucursalId,
  saludoMuestra,
  onChanged
}: {
  readonly sucursalId: string;
  readonly saludoMuestra?: string;
  readonly onChanged?: () => void;
}) {
  const [data, setData] = useState<VocesPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [playingKey, setPlayingKey] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const load = useCallback(async () => {
    if (!sucursalId) return;
    try {
      const res = await fetch(
        `${API_BASE_URL}/bots/voces?sucursalId=${encodeURIComponent(sucursalId)}`,
        { credentials: "include" }
      );
      if (!res.ok) {
        setError("No se pudieron cargar las voces disponibles.");
        return;
      }
      setData((await res.json()) as VocesPayload);
      setError(null);
    } catch {
      setError("Error de red al cargar las voces.");
    } finally {
      setLoading(false);
    }
  }, [sucursalId]);

  useEffect(() => {
    void load();
    return () => {
      audioRef.current?.pause();
    };
  }, [load]);

  async function guardar(
    body: { voz_catalogo_id?: string; estilo_voz?: EstiloVoz },
    key: string
  ) {
    setSavingKey(key);
    setError(null);
    setAviso(null);
    try {
      const res = await fetch(`${API_BASE_URL}/bots/configuracion`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ sucursal_id: sucursalId, ...body })
      });
      if (!res.ok) {
        const json = (await res.json().catch(() => null)) as {
          message?: string;
        } | null;
        setError(json?.message ?? "No se pudo guardar la voz.");
        return;
      }
      setAviso(
        body.estilo_voz
          ? "Estilo actualizado. Las próximas llamadas y audios ya usan este tono."
          : "Voz actualizada. Las próximas llamadas y audios ya usan esta voz."
      );
      await load();
      onChanged?.();
    } finally {
      setSavingKey(null);
    }
  }

  async function escuchar(vozId: string | null, estilo: EstiloVoz) {
    const key = `${vozId ?? "actual"}:${estilo}`;
    if (playingKey === key) {
      audioRef.current?.pause();
      setPlayingKey(null);
      return;
    }
    audioRef.current?.pause();
    setPlayingKey(key);
    setAviso(null);
    try {
      const res = await fetch(`${API_BASE_URL}/bots/voz/preview`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          sucursal_id: sucursalId,
          ...(vozId ? { voz_catalogo_id: vozId } : {}),
          estilo,
          sample_text: saludoMuestra?.trim() || undefined
        })
      });
      const json = (await res.json().catch(() => null)) as {
        audioBase64?: string;
        warningMessage?: string | null;
        message?: string;
      } | null;
      if (!res.ok || !json?.audioBase64) {
        setError(json?.message ?? "No se pudo generar la muestra de voz.");
        setPlayingKey(null);
        return;
      }
      if (json.warningMessage) setAviso(json.warningMessage);
      const audio = new Audio(json.audioBase64);
      audioRef.current = audio;
      audio.onended = () => setPlayingKey(null);
      void audio.play().catch(() => setPlayingKey(null));
    } catch {
      setError("Error de red al generar la muestra.");
      setPlayingKey(null);
    }
  }

  if (loading) {
    return (
      <section className="voxly-widget rounded-2xl border border-voxly-border bg-voxly-surface p-5 text-xs text-voxly-muted shadow-sm">
        Cargando voces disponibles...
      </section>
    );
  }
  if (!data) {
    return (
      <section className="voxly-widget rounded-2xl border border-red-500/40 bg-red-500/10 p-5 text-xs text-red-400">
        {error ?? "No se pudieron cargar las voces."}
      </section>
    );
  }

  const oficiales = data.voces.filter((v) => v.tipo === "OFICIAL");
  const propias = data.voces.filter((v) => v.tipo === "CLIENTE");
  const estilo = data.estiloActual;

  const renderVoz = (v: VozCatalogoItem) => {
    const enUso = v.enUso;
    const procesando = v.estado === "PROCESANDO";
    const playKey = `${v.id}:${estilo}`;
    const gradient =
      v.tipo === "CLIENTE"
        ? "from-[#7C3AED] to-[#A78BFA]"
        : v.genero === "FEMENINA"
          ? "from-[#EC4899] to-[#F472B6]"
          : "from-[#007BFF] to-[#38BDF8]";
    return (
      <article
        key={v.id}
        className={`relative flex flex-col rounded-2xl border p-4 transition ${
          enUso
            ? "border-[#007BFF] bg-voxly-surface shadow-[0_0_0_4px_rgba(0,123,255,0.12)]"
            : v.bloqueada
              ? "border-voxly-border bg-voxly-elevated"
              : "border-voxly-border bg-voxly-surface"
        }`}
      >
        {enUso && (
          <span className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-lg bg-[#007BFF]/15 px-2 py-1 text-[10px] font-extrabold text-[#007BFF]">
            <VoiceIcon name="check" className="h-3 w-3" /> En uso
          </span>
        )}
        {v.bloqueada && !enUso && (
          <span className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-lg bg-[#0F172A] px-2 py-1 text-[10px] font-extrabold text-white">
            <VoiceIcon name="lock" className="h-3 w-3" /> Bloqueada
          </span>
        )}
        <div
          className={`flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br text-white ${gradient} ${v.bloqueada ? "opacity-60" : ""}`}
        >
          <VoiceIcon name={v.tipo === "CLIENTE" ? "spark" : "mic"} />
        </div>
        <h3 className={`mt-3 text-sm font-bold text-voxly-text ${v.bloqueada ? "opacity-60" : ""}`}>
          {v.nombre}
        </h3>
        <p className="mt-0.5 text-xs text-voxly-muted">
          {v.descripcion ??
            (v.tipo === "CLIENTE"
              ? "Voz exclusiva de tu restaurante."
              : v.genero === "FEMENINA"
                ? "Voz oficial femenina con acento paraguayo."
                : "Voz oficial masculina con acento paraguayo.")}
        </p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          <span className="rounded-md bg-voxly-elevated px-2 py-0.5 text-[10px] font-bold text-voxly-text">
            {v.tipo === "CLIENTE" ? "Voz propia" : "Incluida en tu plan"}
          </span>
          <span className="rounded-md bg-voxly-elevated px-2 py-0.5 text-[10px] font-bold text-voxly-text">
            Español PY
          </span>
          {procesando && (
            <span className="rounded-md bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-500">
              Procesando
            </span>
          )}
        </div>

        <button
          type="button"
          disabled={procesando}
          onClick={() => void escuchar(v.id, estilo)}
          className="mt-3 flex min-h-[44px] items-center gap-2.5 rounded-xl bg-voxly-elevated px-2.5 py-2 text-left transition hover:bg-[#007BFF]/10 disabled:opacity-50"
          aria-label={`Escuchar ${v.nombre}`}
        >
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#007BFF] text-white">
            <VoiceIcon
              name={playingKey === playKey ? "stop" : "play"}
              className="h-3.5 w-3.5"
            />
          </span>
          <WaveBars active={playingKey === playKey} />
        </button>

        {v.bloqueada ? (
          <p className="mt-3 text-[11px] font-semibold text-voxly-muted">
            {v.motivoBloqueo}
          </p>
        ) : !enUso ? (
          <button
            type="button"
            disabled={savingKey !== null || procesando}
            onClick={() => void guardar({ voz_catalogo_id: v.id }, v.id)}
            className="mt-3 min-h-[40px] rounded-xl border border-[#007BFF]/45 bg-[#007BFF]/10 px-3 py-2 text-xs font-extrabold text-[#007BFF] transition hover:bg-[#007BFF] hover:text-white disabled:opacity-50"
          >
            {savingKey === v.id ? "Guardando..." : "Usar esta voz"}
          </button>
        ) : null}
      </article>
    );
  };

  return (
    <section className="voxly-widget space-y-5 rounded-2xl border border-voxly-border bg-voxly-surface p-5 shadow-sm">
      <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
        <div>
          <h2 className="text-base font-bold text-voxly-text">
            Voz de tu asistente
          </h2>
          <p className="mt-0.5 text-xs text-voxly-muted">
            Elegí cómo suena el bot en las llamadas y en los audios de WhatsApp.
            Tu plan: <strong className="text-voxly-text">{data.planEtiqueta}</strong>
          </p>
        </div>
      </div>

      {!data.puedeUsarVoz && (
        <div className="flex items-center gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs text-voxly-text">
          <VoiceIcon name="lock" className="h-4 w-4 shrink-0 text-amber-500" />
          Las voces están disponibles desde el plan Plus. Pedí el cambio de plan a tu asesor.
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {oficiales.map(renderVoz)}
        {propias.map(renderVoz)}
        {propias.length === 0 && (
          <article className="relative flex flex-col rounded-2xl border border-voxly-border bg-voxly-elevated p-4">
            {!data.puedeUsarVozPropia && (
              <span className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-lg bg-[#0F172A] px-2 py-1 text-[10px] font-extrabold text-white">
                <VoiceIcon name="lock" className="h-3 w-3" /> Plan Signature
              </span>
            )}
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-[#7C3AED] to-[#A78BFA] text-white opacity-70">
              <VoiceIcon name="spark" />
            </div>
            <h3 className="mt-3 text-sm font-bold text-voxly-text">Tu propia voz</h3>
            <p className="mt-0.5 text-xs text-voxly-muted">
              Clonamos la voz del dueño o de alguien del equipo para que el bot
              suene como tu local. Solo hacen falta 2 minutos de audio.
            </p>
            <p className="mt-3 text-[11px] font-extrabold text-[#7C3AED]">
              {data.puedeUsarVozPropia
                ? "Incluida en tu plan: pedile a tu asesor que la cargue."
                : "Disponible en el plan Signature."}
            </p>
          </article>
        )}
      </div>

      {oficiales.length === 0 && propias.length === 0 && (
        <p className="text-xs text-voxly-muted">
          Todavía no hay voces oficiales cargadas. Mientras tanto el bot usa la
          voz predeterminada de Voxly.
        </p>
      )}

      {/* Estilo de habla de la misma voz */}
      <div className="rounded-2xl border border-voxly-border bg-voxly-elevated p-4">
        <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
          <div>
            <h3 className="text-sm font-bold text-voxly-text">Estilo de habla</h3>
            <p className="text-[11px] text-voxly-muted">
              La misma voz, con otro tono. Se aplica a llamadas y audios.
            </p>
          </div>
          <button
            type="button"
            disabled={!data.puedeUsarVoz}
            onClick={() => void escuchar(data.vozActualId, estilo)}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-[#2CEAA3]/45 bg-[#2CEAA3]/15 px-3.5 py-2 text-xs font-extrabold text-[#10B981] transition hover:bg-[#2CEAA3] hover:text-slate-950 disabled:opacity-50"
          >
            <VoiceIcon
              name={playingKey === `${data.vozActualId ?? "actual"}:${estilo}` ? "stop" : "play"}
              className="h-3.5 w-3.5"
            />
            Escuchar estilo actual
          </button>
        </div>
        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
          {ESTILOS.map((e) => (
            <button
              key={e.key}
              type="button"
              disabled={!data.puedeUsarVoz || savingKey !== null}
              onClick={() =>
                e.key !== estilo && void guardar({ estilo_voz: e.key }, `estilo:${e.key}`)
              }
              className={`min-h-[52px] rounded-xl border px-3.5 py-2.5 text-left transition disabled:opacity-50 ${
                estilo === e.key
                  ? "border-[#007BFF] bg-[#007BFF]/15"
                  : "border-voxly-border bg-voxly-surface hover:border-[#007BFF]/50"
              }`}
            >
              <span
                className={`block text-xs font-extrabold ${estilo === e.key ? "text-[#007BFF]" : "text-voxly-text"}`}
              >
                {savingKey === `estilo:${e.key}` ? "Guardando..." : e.label}
              </span>
              <span className="text-[11px] text-voxly-muted">{e.detalle}</span>
            </button>
          ))}
        </div>
      </div>

      {aviso && (
        <p className="text-[11px] font-semibold text-amber-500">{aviso}</p>
      )}
      {error && (
        <p className="text-[11px] font-semibold text-red-400">{error}</p>
      )}
    </section>
  );
}
