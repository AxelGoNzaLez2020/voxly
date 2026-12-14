"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { formatPlanLabel } from "../lib/formatters";
import { API_BASE_URL } from "../lib/session";

type Genero = "MASCULINA" | "FEMENINA";
type EstiloVoz = "ALEGRE" | "NORMAL" | "SERIO";

interface AdminVozItem {
  readonly id: string;
  readonly nombre: string;
  readonly genero: Genero;
  readonly tipo: "OFICIAL" | "CLIENTE";
  readonly descripcion: string | null;
  readonly elevenlabsVoiceId: string;
  readonly estado: "PROCESANDO" | "ACTIVA" | "ERROR" | "ARCHIVADA";
  readonly organizacion: {
    readonly id: string;
    readonly nombre: string;
    readonly planEtiqueta: string;
  } | null;
  readonly organizacionesQueLaUsan: number;
}

export interface AdminVoiceOrgOption {
  readonly id: string;
  readonly nombre: string;
  readonly plan: string;
  readonly usaVozPersonalizada?: boolean;
}

const MAX_MB = 10;

function Icon({
  name,
  className = "h-4 w-4"
}: {
  readonly name: "upload" | "play" | "archive" | "plus" | "check";
  readonly className?: string;
}) {
  const p = {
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
    case "upload":
      return (
        <svg {...p}>
          <path d="M12 16V4" />
          <path d="M7 9l5-5 5 5" />
          <path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" />
        </svg>
      );
    case "play":
      return (
        <svg {...p}>
          <path d="M7 4.5v15l12-7.5z" fill="currentColor" stroke="none" />
        </svg>
      );
    case "archive":
      return (
        <svg {...p}>
          <rect x="3" y="4" width="18" height="4" rx="1" />
          <path d="M5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8" />
          <path d="M10 12h4" />
        </svg>
      );
    case "plus":
      return (
        <svg {...p}>
          <path d="M12 5v14M5 12h14" />
        </svg>
      );
    case "check":
    default:
      return (
        <svg {...p}>
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        </svg>
      );
  }
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("No se pudo leer el archivo."));
    reader.readAsDataURL(file);
  });
}

const inputCls =
  "mt-1 w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-2 text-xs text-voxly-text";
const labelCls = "block text-[11px] font-bold uppercase text-voxly-muted";

/**
 * Developer HQ: catálogo de voces del sistema (oficiales) y voces propias de clientes (clonadas).
 * Solo el súper admin carga voces; el restaurante solo elige entre las que su plan permite.
 */
export function AdminVoiceCatalogPanel({
  organizaciones
}: {
  readonly organizaciones: readonly AdminVoiceOrgOption[];
}) {
  const [voces, setVoces] = useState<readonly AdminVozItem[]>([]);
  const [elevenlabsOk, setElevenlabsOk] = useState(false);
  const [feedback, setFeedback] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  // Formulario: voz oficial
  const [ofNombre, setOfNombre] = useState("");
  const [ofGenero, setOfGenero] = useState<Genero>("MASCULINA");
  const [ofVoiceId, setOfVoiceId] = useState("");
  const [ofDescripcion, setOfDescripcion] = useState("");

  // Formulario: voz propia de cliente
  const [clOrgId, setClOrgId] = useState("");
  const [clNombre, setClNombre] = useState("");
  const [clGenero, setClGenero] = useState<Genero>("MASCULINA");
  const [clArchivos, setClArchivos] = useState<File[]>([]);
  const [clConsentimiento, setClConsentimiento] = useState(false);
  const [clEscuchada, setClEscuchada] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/admin/voces`, {
        credentials: "include"
      });
      if (!res.ok) return;
      const json = (await res.json()) as {
        voces: AdminVozItem[];
        elevenlabsConfigurado: boolean;
      };
      setVoces(json.voces);
      setElevenlabsOk(json.elevenlabsConfigurado);
    } catch {
      setFeedback({ kind: "error", text: "No se pudo cargar el catálogo de voces." });
    }
  }, []);

  useEffect(() => {
    void load();
    return () => audioRef.current?.pause();
  }, [load]);

  async function escuchar(vozId: string, estilo: EstiloVoz = "NORMAL") {
    setBusy(`play:${vozId}:${estilo}`);
    try {
      const res = await fetch(`${API_BASE_URL}/admin/voces/preview`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ voz_catalogo_id: vozId, estilo })
      });
      const json = (await res.json().catch(() => null)) as {
        audioBase64?: string;
        warningMessage?: string | null;
      } | null;
      if (json?.warningMessage) {
        setFeedback({ kind: "error", text: json.warningMessage });
      }
      if (json?.audioBase64) {
        audioRef.current?.pause();
        const audio = new Audio(json.audioBase64);
        audioRef.current = audio;
        void audio.play();
      }
    } finally {
      setBusy(null);
    }
  }

  async function registrarOficial(e: React.FormEvent) {
    e.preventDefault();
    setBusy("oficial");
    setFeedback(null);
    try {
      const res = await fetch(`${API_BASE_URL}/admin/voces/oficiales`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          nombre: ofNombre.trim(),
          genero: ofGenero,
          elevenlabs_voice_id: ofVoiceId.trim(),
          descripcion: ofDescripcion.trim() || null
        })
      });
      const json = (await res.json().catch(() => null)) as {
        message?: string;
      } | null;
      if (!res.ok) {
        setFeedback({
          kind: "error",
          text: json?.message ?? "No se pudo registrar la voz oficial."
        });
        return;
      }
      setFeedback({ kind: "ok", text: "Voz oficial registrada y disponible para los planes con voz." });
      setOfNombre("");
      setOfVoiceId("");
      setOfDescripcion("");
      await load();
    } finally {
      setBusy(null);
    }
  }

  async function clonarVoz(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    if (clArchivos.some((f) => f.size > MAX_MB * 1024 * 1024)) {
      setFeedback({ kind: "error", text: `Cada audio debe pesar menos de ${MAX_MB} MB.` });
      return;
    }
    setBusy("clonar");
    try {
      const archivos = await Promise.all(
        clArchivos.map(async (f) => ({
          nombre_archivo: f.name,
          mime_type: f.type || "audio/mpeg",
          base64: await fileToBase64(f)
        }))
      );
      const res = await fetch(`${API_BASE_URL}/admin/voces/clonar`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          organizacion_id: clOrgId,
          nombre: clNombre.trim(),
          genero: clGenero,
          consentimiento_confirmado: clConsentimiento,
          asignar_a_organizacion: true,
          archivos
        })
      });
      const json = (await res.json().catch(() => null)) as {
        message?: string;
      } | null;
      if (!res.ok) {
        setFeedback({
          kind: "error",
          text: json?.message ?? "No se pudo crear la voz."
        });
        return;
      }
      setFeedback({
        kind: "ok",
        text: "Voz creada y asignada al cliente. Escuchala en la tabla antes de avisarle."
      });
      setClNombre("");
      setClArchivos([]);
      setClConsentimiento(false);
      setClEscuchada(false);
      await load();
    } catch {
      setFeedback({ kind: "error", text: "Error de red al subir los audios." });
    } finally {
      setBusy(null);
    }
  }

  async function archivar(voz: AdminVozItem) {
    const ok = window.confirm(
      `¿Archivar "${voz.nombre}"? Los restaurantes que la usan vuelven a la voz oficial.`
    );
    if (!ok) return;
    setBusy(`archivar:${voz.id}`);
    try {
      const res = await fetch(`${API_BASE_URL}/admin/voces/${voz.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ estado: "ARCHIVADA" })
      });
      setFeedback(
        res.ok
          ? { kind: "ok", text: "Voz archivada." }
          : { kind: "error", text: "No se pudo archivar la voz." }
      );
      await load();
    } finally {
      setBusy(null);
    }
  }

  const orgsConVozPropia = organizaciones.filter(
    (o) => o.plan === "ENTERPRISE" || o.usaVozPersonalizada
  );
  const visibles = voces.filter((v) => v.estado !== "ARCHIVADA");

  return (
    <section className="voxly-widget space-y-5 rounded-2xl border border-voxly-border bg-voxly-surface p-5 shadow-sm sm:p-6">
      <div className="flex flex-col justify-between gap-3 border-b border-voxly-border pb-4 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-base font-bold text-voxly-text">
            Voces del sistema y voces de clientes
          </h2>
          <p className="mt-0.5 text-xs text-voxly-muted">
            Las oficiales sirven para todos los planes con voz (Plus y Signature).
            Las personalizadas son exclusivas de un cliente con plan Signature.
          </p>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[10px] font-bold ${
            elevenlabsOk
              ? "bg-[#2CEAA3]/15 text-[#10B981]"
              : "bg-amber-500/15 text-amber-500"
          }`}
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${elevenlabsOk ? "bg-[#10B981]" : "bg-amber-500"}`}
          />
          {elevenlabsOk ? "ElevenLabs conectado" : "Falta ELEVENLABS_API_KEY"}
        </span>
      </div>

      {feedback && (
        <div
          className={`rounded-xl border px-4 py-2.5 text-xs font-bold ${
            feedback.kind === "ok"
              ? "border-[#2CEAA3]/40 bg-[#2CEAA3]/10 text-[#10B981]"
              : "border-rose-500/40 bg-rose-500/10 text-rose-400"
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        {/* Registrar voz oficial */}
        <form
          onSubmit={(e) => void registrarOficial(e)}
          className="space-y-3 rounded-2xl border border-voxly-border bg-voxly-elevated p-4"
        >
          <p className="text-xs font-extrabold text-voxly-text">
            Registrar voz oficial (la tuya o la de la locutora)
          </p>
          <p className="text-[11px] text-voxly-muted">
            Creala en ElevenLabs (clonación profesional) y pegá acá su Voice ID.
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block">
              <span className={labelCls}>Nombre visible</span>
              <input
                required
                value={ofNombre}
                onChange={(e) => setOfNombre(e.target.value)}
                placeholder="Voz Oficial Voxly · Masculina"
                className={inputCls}
              />
            </label>
            <label className="block">
              <span className={labelCls}>Género</span>
              <select
                value={ofGenero}
                onChange={(e) => setOfGenero(e.target.value as Genero)}
                className={inputCls}
              >
                <option value="MASCULINA">Masculina</option>
                <option value="FEMENINA">Femenina</option>
              </select>
            </label>
          </div>
          <label className="block">
            <span className={labelCls}>Voice ID de ElevenLabs</span>
            <input
              required
              value={ofVoiceId}
              onChange={(e) => setOfVoiceId(e.target.value)}
              placeholder="Ej. 21m00Tcm4TlvDq8ikWAM"
              className={`${inputCls} font-mono`}
            />
          </label>
          <label className="block">
            <span className={labelCls}>Descripción (opcional)</span>
            <input
              value={ofDescripcion}
              onChange={(e) => setOfDescripcion(e.target.value)}
              placeholder="Cálida y cercana, acento paraguayo."
              className={inputCls}
            />
          </label>
          <button
            type="submit"
            disabled={busy !== null}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#007BFF] px-4 py-2 text-xs font-extrabold text-white transition hover:bg-[#0069D9] disabled:opacity-50"
          >
            <Icon name="plus" />
            {busy === "oficial" ? "Registrando..." : "Registrar voz oficial"}
          </button>
        </form>

        {/* Clonar voz de cliente */}
        <form
          onSubmit={(e) => void clonarVoz(e)}
          className="space-y-3 rounded-2xl border border-voxly-border bg-voxly-elevated p-4"
        >
          <p className="text-xs font-extrabold text-voxly-text">
            Cargar voz personalizada de un cliente (plan Signature)
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block">
              <span className={labelCls}>Cliente</span>
              <select
                required
                value={clOrgId}
                onChange={(e) => setClOrgId(e.target.value)}
                className={inputCls}
              >
                <option value="">Elegí un cliente...</option>
                {orgsConVozPropia.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.nombre} · {formatPlanLabel(o.plan)}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className={labelCls}>Género</span>
              <select
                value={clGenero}
                onChange={(e) => setClGenero(e.target.value as Genero)}
                className={inputCls}
              >
                <option value="MASCULINA">Masculina</option>
                <option value="FEMENINA">Femenina</option>
              </select>
            </label>
          </div>
          <label className="block">
            <span className={labelCls}>Nombre de la voz</span>
            <input
              required
              value={clNombre}
              onChange={(e) => setClNombre(e.target.value)}
              placeholder='Ej. "Voz de Don Carlos"'
              className={inputCls}
            />
          </label>
          <label className="flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-[#38BDF8]/50 px-4 py-5 text-center text-xs font-semibold text-[#0EA5E9] transition hover:bg-[#38BDF8]/10">
            <Icon name="upload" className="h-5 w-5" />
            {clArchivos.length > 0
              ? `${clArchivos.length} audio(s): ${clArchivos.map((f) => f.name).join(", ")}`
              : "Elegí los audios (1 a 3 archivos)"}
            <span className="text-[10px] font-medium text-voxly-muted">
              MP3, WAV o M4A · 1 a 3 minutos en total · sin música ni ruido · máx. {MAX_MB} MB c/u
            </span>
            <input
              type="file"
              accept="audio/*"
              multiple
              className="hidden"
              onChange={(e) =>
                setClArchivos(Array.from(e.target.files ?? []).slice(0, 3))
              }
            />
          </label>
          <label className="flex items-start gap-2 text-[11px] text-voxly-text">
            <input
              type="checkbox"
              checked={clConsentimiento}
              onChange={(e) => setClConsentimiento(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-[#007BFF]"
            />
            La persona dueña de la voz dio su permiso por escrito para usarla en el bot.
          </label>
          <label className="flex items-start gap-2 text-[11px] text-voxly-text">
            <input
              type="checkbox"
              checked={clEscuchada}
              onChange={(e) => setClEscuchada(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-[#007BFF]"
            />
            Revisé que los audios se escuchan claros (sin ruido ni música).
          </label>
          <button
            type="submit"
            disabled={
              busy !== null ||
              !elevenlabsOk ||
              !clOrgId ||
              clArchivos.length === 0 ||
              !clConsentimiento ||
              !clEscuchada
            }
            className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#007BFF] px-4 py-2 text-xs font-extrabold text-white transition hover:bg-[#0069D9] disabled:opacity-50"
          >
            <Icon name="upload" />
            {busy === "clonar" ? "Creando voz (puede tardar)..." : "Crear voz y asignar al cliente"}
          </button>
          {orgsConVozPropia.length === 0 && (
            <p className="text-[11px] text-voxly-muted">
              Ningún cliente tiene plan Signature ni el add-on de voz personalizada.
            </p>
          )}
        </form>
      </div>

      {/* Tabla de voces activas */}
      <div className="overflow-x-auto rounded-2xl border border-voxly-border">
        <table className="w-full min-w-[640px] text-left text-xs">
          <thead className="bg-voxly-elevated text-[11px] uppercase text-voxly-muted">
            <tr>
              <th className="px-4 py-2.5">Voz</th>
              <th className="px-4 py-2.5">Tipo</th>
              <th className="px-4 py-2.5">Disponible para</th>
              <th className="px-4 py-2.5">En uso</th>
              <th className="px-4 py-2.5">Estado</th>
              <th className="px-4 py-2.5 text-right">Acciones</th>
            </tr>
          </thead>
          <tbody>
            {visibles.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-5 text-center text-voxly-muted">
                  Todavía no hay voces en el catálogo. Registrá tus dos voces oficiales arriba.
                </td>
              </tr>
            )}
            {visibles.map((v) => (
              <tr key={v.id} className="border-t border-voxly-border">
                <td className="px-4 py-3">
                  <p className="font-bold text-voxly-text">{v.nombre}</p>
                  <p className="font-mono text-[10px] text-voxly-muted">
                    {v.elevenlabsVoiceId}
                  </p>
                </td>
                <td className="px-4 py-3 text-voxly-text">
                  {v.tipo === "OFICIAL" ? "Sistema" : "Cliente"} ·{" "}
                  {v.genero === "FEMENINA" ? "Femenina" : "Masculina"}
                </td>
                <td className="px-4 py-3">
                  {v.tipo === "OFICIAL" ? (
                    <span className="flex gap-1">
                      <span className="rounded-md bg-[#007BFF]/15 px-2 py-0.5 text-[10px] font-bold text-[#007BFF]">
                        Voz
                      </span>
                      <span className="rounded-md bg-[#7C3AED]/15 px-2 py-0.5 text-[10px] font-bold text-[#7C3AED]">
                        Signature
                      </span>
                    </span>
                  ) : (
                    <span className="text-voxly-text">
                      {v.organizacion?.nombre ?? "—"}
                    </span>
                  )}
                </td>
                <td className="px-4 py-3 font-mono text-voxly-text">
                  {v.organizacionesQueLaUsan}
                </td>
                <td className="px-4 py-3">
                  <span
                    className={`inline-flex items-center gap-1.5 font-bold ${
                      v.estado === "ACTIVA"
                        ? "text-[#10B981]"
                        : v.estado === "ERROR"
                          ? "text-rose-400"
                          : "text-amber-500"
                    }`}
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-current" />
                    {v.estado === "ACTIVA"
                      ? "Activa"
                      : v.estado === "ERROR"
                        ? "Error"
                        : "Procesando"}
                  </span>
                </td>
                <td className="px-4 py-3">
                  <div className="flex justify-end gap-1.5">
                    {(["ALEGRE", "NORMAL", "SERIO"] as const).map((estilo) => (
                      <button
                        key={estilo}
                        type="button"
                        disabled={busy !== null}
                        onClick={() => void escuchar(v.id, estilo)}
                        title={`Escuchar en estilo ${estilo.toLowerCase()}`}
                        className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-voxly-border px-2 text-[10px] font-bold text-voxly-text transition hover:border-[#007BFF] hover:text-[#007BFF] disabled:opacity-50"
                      >
                        <Icon name="play" className="h-3 w-3" />
                        {estilo === "ALEGRE" ? "Alegre" : estilo === "NORMAL" ? "Normal" : "Serio"}
                      </button>
                    ))}
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => void archivar(v)}
                      title="Archivar voz"
                      className="inline-flex min-h-[32px] items-center rounded-lg border border-voxly-border px-2 text-voxly-muted transition hover:border-rose-400 hover:text-rose-400 disabled:opacity-50"
                    >
                      <Icon name="archive" className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
