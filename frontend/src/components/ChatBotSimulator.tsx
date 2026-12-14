"use client";

import React, { useState } from "react";
import { API_BASE_URL } from "../lib/session";
import { resolverUrlArchivo } from "../lib/panel-session";

export interface SimulatorToolTrace {
  readonly nombre: string;
  readonly duracionMs: number;
  readonly resumenResultado: string;
}

export interface SimulatorInspectorData {
  readonly toolsEjecutadas: readonly SimulatorToolTrace[];
  readonly latenciaTotalMs: number;
  readonly emojisFiltrados: number;
  readonly vozResuelta: string;
}

interface ChatTurn {
  readonly id: string;
  readonly role: "user" | "assistant";
  readonly content: string;
  readonly timestamp: string;
  readonly adjuntoPdfUrl?: string | null;
  readonly audioPreviewBase64?: string | null;
  readonly inspector?: SimulatorInspectorData | null;
  readonly avisoConfiguracion?: string | null;
}

interface ChatBotSimulatorProps {
  readonly sucursalId: string;
  readonly sucursalNombre: string;
  readonly allowModeSwitch?: boolean;
}

export function ChatBotSimulator({
  sucursalId,
  sucursalNombre,
  allowModeSwitch = true
}: ChatBotSimulatorProps) {
  const [telefonoPrueba, setTelefonoPrueba] = useState("+595981999111");
  const [modoReal, setModoReal] = useState(false);
  const [inputText, setInputText] = useState("");
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [inspectorOpenMobile, setInspectorOpenMobile] = useState(false);
  const [messages, setMessages] = useState<ChatTurn[]>([]);
  const [lastInspector, setLastInspector] =
    useState<SimulatorInspectorData | null>(null);

  async function sendSimulatedMessage(options: {
    mensaje: string;
    tipo?: "TEXTO" | "UBICACION";
    lat?: number;
    lng?: number;
  }) {
    const text = options.mensaje.trim();
    if (!text || !sucursalId || sending) return;

    setSending(true);
    setErrorMsg(null);

    const nowTime = new Intl.DateTimeFormat("es-PY", {
      timeZone: "America/Asuncion",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false
    }).format(new Date());

    const userTurn: ChatTurn = {
      id: `u_${Date.now()}`,
      role: "user",
      content:
        options.tipo === "UBICACION"
          ? `${text} (GPS: ${options.lat ?? -25.28219}, ${options.lng ?? -57.56312})`
          : text,
      timestamp: nowTime
    };

    const nextHistory = [...messages, userTurn];
    setMessages(nextHistory);
    setInputText("");

    try {
      const res = await fetch(`${API_BASE_URL}/bot/simular-mensaje`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          sucursalId,
          telefonoPrueba: telefonoPrueba.trim() || "+595981999111",
          mensaje: text,
          tipo: options.tipo ?? "TEXTO",
          ...(options.tipo === "UBICACION"
            ? {
                lat: options.lat ?? -25.28219,
                lng: options.lng ?? -57.56312
              }
            : {}),
          modoReal,
          historialSandbox: messages.slice(-10).map((m) => ({
            role: m.role,
            content: m.content
          }))
        })
      });

      const data = (await res.json()) as {
        status?: string;
        message?: string;
        respuesta?: string;
        avisoConfiguracion?: string | null;
        adjuntoPdfUrl?: string | null;
        audioPreviewBase64?: string | null;
        inspector?: SimulatorInspectorData;
      };

      if (!res.ok) {
        setErrorMsg(
          data.message ?? "No se pudo ejecutar la simulación del mensaje."
        );
        return;
      }

      const botTime = new Intl.DateTimeFormat("es-PY", {
        timeZone: "America/Asuncion",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false
      }).format(new Date());

      const botTurn: ChatTurn = {
        id: `a_${Date.now()}`,
        role: "assistant",
        content:
          data.respuesta ??
          "El asistente procesó la solicitud sin contenido de texto.",
        timestamp: botTime,
        adjuntoPdfUrl: data.adjuntoPdfUrl ?? null,
        audioPreviewBase64: data.audioPreviewBase64 ?? null,
        inspector: data.inspector ?? null,
        avisoConfiguracion: data.avisoConfiguracion ?? null
      };

      setMessages((prev) => [...prev, botTurn]);
      if (data.inspector) {
        setLastInspector(data.inspector);
      }
    } catch {
      setErrorMsg("Error de red al conectar con el simulador del bot.");
    } finally {
      setSending(false);
    }
  }

  function handleReset() {
    setMessages([]);
    setLastInspector(null);
    setErrorMsg(null);
  }

  return (
    <div className="space-y-4">
      {/* Cabecera de controles del simulador */}
      <div className="flex flex-col gap-3 rounded-2xl border border-voxly-border bg-voxly-elevated p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <p className="text-xs font-extrabold uppercase tracking-wider text-[#007BFF]">
            Simulador de Chat en Vivo • {sucursalNombre}
          </p>
          <p className="text-xs text-voxly-muted">
            Ejecuta el pipeline real de WhatsApp IA (Prompt vivo, Menú Redis,
            Tools y Sanitizador cero emojis) con inspector técnico en tiempo
            real.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <label
              htmlFor={`sim-phone-${sucursalId}`}
              className="text-[11px] font-bold text-voxly-muted"
            >
              Teléfono prueba:
            </label>
            <input
              id={`sim-phone-${sucursalId}`}
              type="text"
              value={telefonoPrueba}
              onChange={(e) => setTelefonoPrueba(e.target.value)}
              className="min-h-[38px] w-36 rounded-xl border border-voxly-border bg-voxly-surface px-2.5 py-1.5 font-mono text-xs text-voxly-text"
            />
          </div>

          {allowModeSwitch && (
            <label className="flex min-h-[40px] cursor-pointer items-center gap-2 rounded-xl border border-voxly-border bg-voxly-surface px-3 py-1.5 text-xs">
              <input
                type="checkbox"
                checked={modoReal}
                onChange={(e) => setModoReal(e.target.checked)}
                className="h-4 w-4 accent-[#007BFF]"
              />
              <span className="font-bold text-voxly-text">
                Modo Real (impactar /caja y calendario)
              </span>
            </label>
          )}
        </div>
      </div>

      {/* Layout Split: Chat WhatsApp + Panel Inspector */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Columna Chat */}
        <div className="flex flex-col rounded-2xl border border-voxly-border bg-voxly-surface lg:col-span-8">
          {/* Barra superior del chat */}
          <div className="flex items-center justify-between border-b border-voxly-border px-4 py-3">
            <div className="flex items-center gap-2.5">
              <span className="h-2.5 w-2.5 rounded-full bg-[#2CEAA3]" />
              <div>
                <p className="text-xs font-bold text-voxly-text">
                  Asistente WhatsApp IA — {sucursalNombre}
                </p>
                <p className="text-[11px] text-voxly-muted">
                  {modoReal
                    ? "Modo Real activo: pedidos y reservas se guardan en vivo"
                    : "Modo Sandbox seguro: sin modificar pedidos ni mesas"}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleReset}
              className="min-h-[36px] rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-1.5 text-[11px] font-bold text-voxly-muted transition hover:border-[#007BFF] hover:text-voxly-text"
            >
              Reiniciar chat de prueba
            </button>
          </div>

          {/* Historial de mensajes */}
          <div className="voxly-scroll flex h-[380px] flex-col gap-3 overflow-y-auto p-4">
            {messages.length === 0 ? (
              <div className="my-auto rounded-2xl border border-dashed border-voxly-border bg-voxly-elevated p-6 text-center">
                <p className="text-sm font-bold text-voxly-text">
                  Listo para probar el cerebro de tu local
                </p>
                <p className="mt-1 text-xs text-voxly-muted">
                  Usa uno de los botones rápidos de abajo o escribe como si
                  fueras un cliente pidiendo comida, el menú PDF o una reserva.
                </p>
              </div>
            ) : (
              messages.map((m) => (
                <div
                  key={m.id}
                  className={`flex flex-col ${
                    m.role === "user" ? "items-end" : "items-start"
                  }`}
                >
                  <div
                    className={`max-w-[88%] rounded-2xl px-4 py-2.5 text-xs leading-relaxed shadow-sm ${
                      m.role === "user"
                        ? "rounded-br-sm bg-[#007BFF] text-white"
                        : "rounded-bl-sm border border-voxly-border bg-voxly-elevated text-voxly-text"
                    }`}
                  >
                    <p className="whitespace-pre-wrap">{m.content}</p>

                    {m.avisoConfiguracion && (
                      <div className="mt-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-2.5 text-[11px] text-amber-400">
                        {m.avisoConfiguracion}
                      </div>
                    )}

                    {resolverUrlArchivo(m.adjuntoPdfUrl) && (
                      <a
                        href={resolverUrlArchivo(m.adjuntoPdfUrl) ?? undefined}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-[#007BFF]/40 bg-[#007BFF]/15 px-2.5 py-1 text-[11px] font-bold text-[#007BFF]"
                      >
                        Ver Carta PDF Adjunta
                      </a>
                    )}

                    {m.audioPreviewBase64 && (
                      <audio
                        controls
                        src={m.audioPreviewBase64}
                        className="mt-2 h-8 w-full max-w-[240px]"
                      />
                    )}
                  </div>
                  <span className="mt-1 px-1 font-mono text-[10px] text-voxly-muted">
                    {m.role === "user" ? "Cliente prueba" : "Bot Voxly"} •{" "}
                    {m.timestamp}
                  </span>
                </div>
              ))
            )}
          </div>

          {errorMsg && (
            <div className="mx-4 mb-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-400">
              {errorMsg}
            </div>
          )}

          {/* Botones de prueba rápida */}
          <div className="flex flex-wrap gap-2 border-t border-voxly-border bg-voxly-elevated/60 px-4 py-2.5">
            <button
              type="button"
              disabled={sending}
              onClick={() =>
                void sendSimulatedMessage({
                  mensaje: "Hola, ¿me pasás el menú en PDF por favor?"
                })
              }
              className="min-h-[38px] rounded-xl border border-voxly-border bg-voxly-surface px-3 py-1.5 text-[11px] font-bold text-voxly-text transition hover:border-[#007BFF] hover:text-[#007BFF] disabled:opacity-50"
            >
              Pedir Menú PDF
            </button>
            <button
              type="button"
              disabled={sending}
              onClick={() =>
                void sendSimulatedMessage({
                  mensaje: "Te comparto mi ubicación para delivery.",
                  tipo: "UBICACION",
                  lat: -25.28219,
                  lng: -57.56312
                })
              }
              className="min-h-[38px] rounded-xl border border-voxly-border bg-voxly-surface px-3 py-1.5 text-[11px] font-bold text-voxly-text transition hover:border-[#007BFF] hover:text-[#007BFF] disabled:opacity-50"
            >
              Simular Pin GPS
            </button>
            <button
              type="button"
              disabled={sending}
              onClick={() =>
                void sendSimulatedMessage({
                  mensaje:
                    "Quiero reservar una mesa para 4 personas hoy a las 20:30."
                })
              }
              className="min-h-[38px] rounded-xl border border-voxly-border bg-voxly-surface px-3 py-1.5 text-[11px] font-bold text-voxly-text transition hover:border-[#007BFF] hover:text-[#007BFF] disabled:opacity-50"
            >
              Probar Reserva
            </button>
            <button
              type="button"
              disabled={sending}
              onClick={() =>
                void sendSimulatedMessage({
                  mensaje:
                    "¿Aceptan pago con cheque o tienen salón VIP privado con DJ para 80 personas?"
                })
              }
              className="min-h-[38px] rounded-xl border border-amber-500/45 bg-amber-500/10 px-3 py-1.5 text-[11px] font-bold text-amber-400 transition hover:bg-amber-500 hover:text-slate-950 disabled:opacity-50"
            >
              Probar &ldquo;No sé&rdquo; → Alerta Caja
            </button>
          </div>

          {/* Input de envío */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendSimulatedMessage({ mensaje: inputText });
            }}
            className="flex items-center gap-2 border-t border-voxly-border p-3"
          >
            <input
              type="text"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder="Escribe un mensaje como cliente..."
              disabled={sending}
              className="min-h-[44px] flex-1 rounded-xl border border-voxly-border bg-voxly-elevated px-3.5 py-2 text-xs text-voxly-text focus:border-[#007BFF] focus:outline-none"
            />
            <button
              type="submit"
              disabled={sending || !inputText.trim()}
              className="min-h-[44px] shrink-0 rounded-xl bg-[#007BFF] px-5 py-2 text-xs font-extrabold text-white transition hover:bg-[#0069D9] disabled:opacity-50"
            >
              {sending ? "Procesando..." : "Enviar"}
            </button>
          </form>
        </div>

        {/* Columna Panel Inspector Técnico (Acordeón en móvil, fijo en PC) */}
        <div className="rounded-2xl border border-voxly-border bg-voxly-surface lg:col-span-4">
          <button
            type="button"
            onClick={() => setInspectorOpenMobile((prev) => !prev)}
            className="flex w-full items-center justify-between border-b border-voxly-border px-4 py-3 text-left lg:cursor-default"
          >
            <div>
              <p className="text-xs font-extrabold uppercase tracking-wider text-voxly-text">
                Inspector Técnico en Vivo
              </p>
              <p className="text-[11px] text-voxly-muted">
                Tools, latencia y garantía cero emojis
              </p>
            </div>
            <span className="rounded-lg bg-voxly-elevated px-2 py-1 text-[10px] font-bold text-voxly-muted lg:hidden">
              {inspectorOpenMobile ? "Ocultar" : "Ver"}
            </span>
          </button>

          <div
            className={`space-y-4 p-4 ${
              inspectorOpenMobile ? "block" : "hidden lg:block"
            }`}
          >
            {!lastInspector ? (
              <p className="text-xs text-voxly-muted">
                Envía un mensaje para ver las herramientas ejecutadas por la IA,
                la latencia en milisegundos y la voz activa resuelta.
              </p>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="rounded-xl border border-voxly-border bg-voxly-elevated p-3">
                    <p className="text-[10px] font-bold uppercase text-voxly-muted">
                      Latencia Total
                    </p>
                    <p className="mt-1 font-mono text-sm font-extrabold text-[#007BFF]">
                      {lastInspector.latenciaTotalMs} ms
                    </p>
                  </div>

                  <div className="rounded-xl border border-[#2CEAA3]/35 bg-[#2CEAA3]/10 p-3">
                    <p className="text-[10px] font-bold uppercase text-[#2CEAA3]">
                      Sanitizador Humano
                    </p>
                    <p className="mt-1 text-xs font-extrabold text-[#2CEAA3]">
                      0 emojis enviados
                    </p>
                    <p className="text-[10px] text-voxly-muted">
                      Filtrados: {lastInspector.emojisFiltrados}
                    </p>
                  </div>
                </div>

                <div className="rounded-xl border border-voxly-border bg-voxly-elevated p-3">
                  <p className="text-[10px] font-bold uppercase text-voxly-muted">
                    Voz Activa Resuelta
                  </p>
                  <p className="mt-1 text-xs font-bold text-voxly-text">
                    {lastInspector.vozResuelta}
                  </p>
                </div>

                {lastInspector.toolsEjecutadas.some(
                  (t) => t.nombre === "derivarACajaHumano"
                ) && (
                  <div className="rounded-xl border border-amber-500/50 bg-amber-500/15 p-3">
                    <p className="text-[10px] font-extrabold uppercase text-amber-400">
                      Alerta Disparada a Terminal Caja
                    </p>
                    <p className="mt-1 text-xs font-semibold text-voxly-text">
                      El bot pausó la conversación para que una persona real
                      tome el control.
                    </p>
                  </div>
                )}

                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-voxly-muted">
                    Herramientas Ejecutadas (
                    {lastInspector.toolsEjecutadas.length})
                  </p>
                  {lastInspector.toolsEjecutadas.length === 0 ? (
                    <p className="mt-1.5 text-xs text-voxly-muted">
                      Respuesta conversacional directa (sin tool calls en este
                      turno).
                    </p>
                  ) : (
                    <div className="mt-2 space-y-2">
                      {lastInspector.toolsEjecutadas.map((t, idx) => (
                        <div
                          key={`${t.nombre}-${idx}`}
                          className="rounded-xl border border-voxly-border bg-voxly-elevated p-2.5 text-xs"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-mono font-bold text-[#007BFF]">
                              {t.nombre}
                            </span>
                            <span className="font-mono text-[10px] text-voxly-muted">
                              {t.duracionMs} ms
                            </span>
                          </div>
                          <p className="mt-1 text-[11px] text-voxly-muted">
                            {t.resumenResultado}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
