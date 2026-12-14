"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  TenantNavSidebar,
  type TenantNavBranchOption
} from "../../../components/TenantNavSidebar";
import { ChatBotSimulator } from "../../../components/ChatBotSimulator";
import { VoicePickerPanel } from "../../../components/VoicePickerPanel";
import { VincularWhatsappModal } from "../../../components/VincularWhatsappModal";
import { formatPlanLabel } from "../../../lib/formatters";
import { API_BASE_URL } from "../../../lib/session";

type BotsTabKey = "WHATSAPP" | "VOZ" | "CONOCIMIENTO" | "PROBAR";

interface BotsConfigPayload {
  readonly organizacion: {
    readonly id: string;
    readonly nombre: string;
    readonly plan: "ESENCIAL" | "PRO" | "ENTERPRISE";
    readonly modoCanales: string;
  };
  readonly user: {
    readonly email: string;
    readonly rol: string;
  };
  readonly sucursales: readonly TenantNavBranchOption[];
  readonly selectedSucursalId: string;
  readonly capacidades: {
    readonly plan: "ESENCIAL" | "PRO" | "ENTERPRISE";
    readonly puedeUsarVozTelefonica: boolean;
    readonly puedeUsarVozPersonalizada: boolean;
    readonly minutosIncluidos: number;
    readonly minutosUsados: number;
    readonly minutosRestantes: number;
    readonly maxLlamadasSimultaneas: number;
    readonly cuotaAgotada: boolean;
  };
  readonly llamadasActivasAhora: number;
  readonly missingTelephonyKeys: readonly string[];
  readonly vozResumen: {
    readonly tipo: "PREDETERMINADA_VOXLY" | "PERSONALIZADA_CLIENTE";
    readonly nombreVisible: string;
    readonly origen: string;
    readonly usaVozPersonalizada: boolean;
    readonly estilo?: "ALEGRE" | "NORMAL" | "SERIO";
  };
  readonly puedeUsarAudioWhatsApp?: boolean;
  readonly chatbotWhatsapp: {
    readonly botWhatsappActivo: boolean;
    readonly whatsappConectado: boolean;
    readonly whatsappEstado?:
      | "CONECTADO"
      | "PENDIENTE_QR"
      | "DESCONECTADO"
      | "ERROR"
      | null;
    readonly whatsappError?: string | null;
    readonly whatsappNumero: string | null;
    readonly nivelFormalidad:
      | "FORMAL_EJECUTIVO"
      | "PROFESIONAL_CERCANO"
      | "CERCANO_LOCAL";
    readonly nivelEmojis: "NINGUNO" | "MINIMO";
    readonly nombreAsistente: string | null;
    readonly saludoWhatsappPersonalizado: string | null;
    readonly ritmoHumanoSeg: number;
    readonly modoAudioWhatsapp: "SOLO_TEXTO" | "ESPEJO_AUDIO" | "SIEMPRE_AUDIO";
    readonly notifWhatsappPedidos: boolean;
    readonly notifWhatsappReservas: boolean;
  };
  readonly botLlamadas: {
    readonly botVozActivo: boolean;
    readonly telefonoVozIa: string | null;
    readonly telefonoEmergencia: string | null;
    readonly saludoVozPersonalizado: string | null;
    readonly despedidaVozPersonalizada: string | null;
    readonly politicaExcesoMinutos: string;
    readonly politicaDesbordeConcurrencia: string;
    readonly puentePdfEnLlamada: boolean;
    readonly puenteGpsEnLlamada: boolean;
    readonly puenteResumenAliasWhatsapp: boolean;
    readonly asistenteVinculado: boolean;
  };
  readonly conocimientoConectado: {
    readonly productosActivosCount: number;
    readonly tieneMenuPdf: boolean;
    readonly zonasDeliveryCount: number;
    readonly aceptaDelivery: boolean;
    readonly aceptaRetiro: boolean;
    readonly emiteFacturaRuc: boolean;
    readonly tieneDatosTransferencia: boolean;
    readonly tieneHorariosAtencion: boolean;
    readonly permiteCancelacionCliente: boolean;
    readonly minutosLimiteCancelacion: number;
    readonly aceptaReservas: boolean;
    readonly capacidadMaximaReservas: number;
    readonly googleCalendarConectado: boolean;
  };
}

function BotsConfigContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const sucursalIdQuery = searchParams.get("sucursalId") ?? "";
  const initialTab = (
    searchParams.get("tab") === "VOZ"
      ? "VOZ"
      : searchParams.get("tab") === "CONOCIMIENTO"
        ? "CONOCIMIENTO"
        : searchParams.get("tab") === "PROBAR"
          ? "PROBAR"
          : "WHATSAPP"
  ) as BotsTabKey;

  const [activeTab, setActiveTab] = useState<BotsTabKey>(initialTab);
  const [selectedSucursalId, setSelectedSucursalId] =
    useState<string>(sucursalIdQuery);
  const [mostrarQr, setMostrarQr] = useState(false);
  const [data, setData] = useState<BotsConfigPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Estado editable Pestaña 1 (Chatbot WhatsApp)
  const [botWhatsappActivo, setBotWhatsappActivo] = useState(true);
  const [nivelFormalidad, setNivelFormalidad] = useState<
    "FORMAL_EJECUTIVO" | "PROFESIONAL_CERCANO" | "CERCANO_LOCAL"
  >("PROFESIONAL_CERCANO");
  const [nivelEmojis, setNivelEmojis] = useState<"NINGUNO" | "MINIMO">(
    "NINGUNO"
  );
  const [nombreAsistente, setNombreAsistente] = useState("");
  const [saludoWhatsapp, setSaludoWhatsapp] = useState("");
  const [ritmoHumanoSeg, setRitmoHumanoSeg] = useState(3);
  const [modoAudioWhatsapp, setModoAudioWhatsapp] = useState<
    "SOLO_TEXTO" | "ESPEJO_AUDIO" | "SIEMPRE_AUDIO"
  >("ESPEJO_AUDIO");
  const [notifPedidos, setNotifPedidos] = useState(true);
  const [notifReservas, setNotifReservas] = useState(true);

  // Estado editable Pestaña 2 (Bot de Llamadas Voz IA)
  const [botVozActivo, setBotVozActivo] = useState(true);
  const [saludoVoz, setSaludoVoz] = useState("");
  const [despedidaVoz, setDespedidaVoz] = useState("");
  const [telefonoEmergencia, setTelefonoEmergencia] = useState("");
  const [puentePdf, setPuentePdf] = useState(true);
  const [puenteGps, setPuenteGps] = useState(true);
  const [puenteResumen, setPuenteResumen] = useState(true);

  const loadBotsConfig = useCallback(
    async (branchId?: string) => {
      setErrorMessage(null);
      try {
        const q = branchId ? `?sucursalId=${encodeURIComponent(branchId)}` : "";
        const res = await fetch(`${API_BASE_URL}/bots/configuracion${q}`, {
          credentials: "include"
        });
        if (res.status === 401) {
          router.replace("/login");
          return;
        }
        if (res.status === 403) {
          router.replace("/caja");
          return;
        }
        if (!res.ok) {
          setErrorMessage("No se pudo cargar la configuración de los Bots IA.");
          return;
        }
        const json = (await res.json()) as BotsConfigPayload;
        setData(json);
        setSelectedSucursalId(json.selectedSucursalId);

        setBotWhatsappActivo(json.chatbotWhatsapp.botWhatsappActivo);
        setNivelFormalidad(json.chatbotWhatsapp.nivelFormalidad);
        setNivelEmojis(json.chatbotWhatsapp.nivelEmojis);
        setNombreAsistente(json.chatbotWhatsapp.nombreAsistente ?? "");
        setSaludoWhatsapp(
          json.chatbotWhatsapp.saludoWhatsappPersonalizado ?? ""
        );
        setRitmoHumanoSeg(json.chatbotWhatsapp.ritmoHumanoSeg);
        setModoAudioWhatsapp(json.chatbotWhatsapp.modoAudioWhatsapp);
        setNotifPedidos(json.chatbotWhatsapp.notifWhatsappPedidos);
        setNotifReservas(json.chatbotWhatsapp.notifWhatsappReservas);

        setBotVozActivo(json.botLlamadas.botVozActivo);
        setSaludoVoz(json.botLlamadas.saludoVozPersonalizado ?? "");
        setDespedidaVoz(json.botLlamadas.despedidaVozPersonalizada ?? "");
        setTelefonoEmergencia(json.botLlamadas.telefonoEmergencia ?? "");
        setPuentePdf(json.botLlamadas.puentePdfEnLlamada);
        setPuenteGps(json.botLlamadas.puenteGpsEnLlamada);
        setPuenteResumen(json.botLlamadas.puenteResumenAliasWhatsapp);
      } catch {
        setErrorMessage("Error de red al obtener la configuración de Bots IA.");
      } finally {
        setLoading(false);
      }
    },
    [router]
  );

  useEffect(() => {
    void loadBotsConfig(selectedSucursalId || sucursalIdQuery || undefined);
  }, [loadBotsConfig, selectedSucursalId, sucursalIdQuery]);

  async function handleSaveWhatsAppBot(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedSucursalId) return;
    setSaving(true);
    setStatusMessage(null);
    setErrorMessage(null);
    try {
      const res = await fetch(`${API_BASE_URL}/bots/configuracion`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          sucursal_id: selectedSucursalId,
          bot_whatsapp_activo: botWhatsappActivo,
          nivel_formalidad: nivelFormalidad,
          nivel_emojis: nivelEmojis,
          nombre_asistente: nombreAsistente.trim() || null,
          saludo_whatsapp_personalizado: saludoWhatsapp.trim() || null,
          ritmo_humano_seg: ritmoHumanoSeg,
          ...(data?.puedeUsarAudioWhatsApp === false
            ? {}
            : { modo_audio_whatsapp: modoAudioWhatsapp }),
          notif_whatsapp_pedidos: notifPedidos,
          notif_whatsapp_reservas: notifReservas
        })
      });
      if (!res.ok) {
        setErrorMessage("No se pudieron guardar los ajustes del Chatbot WhatsApp.");
        return;
      }
      setStatusMessage("Ajustes del Chatbot WhatsApp guardados y sincronizados en vivo.");
      await loadBotsConfig(selectedSucursalId);
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveVoiceBot(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedSucursalId) return;
    setSaving(true);
    setStatusMessage(null);
    setErrorMessage(null);
    try {
      const res = await fetch(`${API_BASE_URL}/bots/configuracion`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          sucursal_id: selectedSucursalId,
          bot_voz_activo: botVozActivo,
          saludo_voz_personalizado: saludoVoz.trim() || null,
          despedida_voz_personalizada: despedidaVoz.trim() || null,
          telefono_emergencia: telefonoEmergencia.trim() || null,
          puente_pdf_en_llamada: puentePdf,
          puente_gps_en_llamada: puenteGps,
          puente_resumen_alias_whatsapp: puenteResumen
        })
      });
      if (!res.ok) {
        setErrorMessage("No se pudieron guardar los ajustes del Bot de Llamadas.");
        return;
      }
      setStatusMessage("Ajustes del Bot de Llamadas y Puente WhatsApp actualizados.");
      await loadBotsConfig(selectedSucursalId);
    } finally {
      setSaving(false);
    }
  }

  const branchQuery = selectedSucursalId
    ? `?sucursalId=${encodeURIComponent(selectedSucursalId)}`
    : "";

  const usagePercent =
    data && data.capacidades.minutosIncluidos > 0
      ? Math.min(
          100,
          Math.round(
            (data.capacidades.minutosUsados /
              data.capacidades.minutosIncluidos) *
              100
          )
        )
      : 0;

  return (
    <TenantNavSidebar
      activePath="/dashboard/bots"
      orgName={data?.organizacion.nombre ?? ""}
      orgPlan={data?.organizacion.plan ?? "PRO"}
      userEmail={data?.user.email ?? ""}
      userRole={data?.user.rol ?? "DUENO"}
      sucursales={data?.sucursales ?? []}
      selectedSucursalId={selectedSucursalId}
      canSwitchBranch={(data?.sucursales.length ?? 0) > 1}
      onSelectSucursal={(id) => setSelectedSucursalId(id)}
    >
      <div className="space-y-6">
        {/* Encabezado Principal */}
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-voxly-text sm:text-3xl">
              Bots IA — Chat y Voz
            </h1>
            <p className="mt-1 text-xs text-voxly-muted">
              Controlá la personalidad del Chatbot de WhatsApp, el Bot Telefónico
              concurrente y el conocimiento vivo compartido del local.
            </p>
          </div>
        </div>

        {/* Barra Segmentada Deslizable (3 Pestañas — Mobile-First >= 44px) */}
        <div className="flex gap-2 overflow-x-auto rounded-2xl border border-voxly-border bg-voxly-surface p-1.5 shadow-sm">
          {(
            [
              { key: "WHATSAPP", label: "Chatbot WhatsApp" },
              { key: "VOZ", label: "Bot de Llamadas • Voz IA" },
              { key: "CONOCIMIENTO", label: "Conocimiento Conectado" },
              { key: "PROBAR", label: "Probar Bot" }
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => {
                setActiveTab(tab.key);
                setStatusMessage(null);
              }}
              className={`min-h-[44px] flex-1 shrink-0 rounded-xl px-4 py-2 text-xs font-extrabold transition ${
                activeTab === tab.key
                  ? "bg-[#007BFF] text-white shadow-sm"
                  : "text-voxly-muted hover:bg-voxly-elevated hover:text-voxly-text"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {statusMessage && (
          <div className="voxly-widget rounded-2xl border border-[#2CEAA3]/40 bg-[#2CEAA3]/10 px-4 py-3 text-xs font-bold text-[#2CEAA3]">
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

        {loading || !data ? (
          <div className="flex min-h-[35vh] items-center justify-center">
            <div className="h-8 w-8 animate-spin rounded-full border-2 border-voxly-border border-t-[#007BFF]" />
          </div>
        ) : (
          <>
            {/* ==============================================================
                PESTAÑA 1: CHATBOT WHATSAPP
                ============================================================== */}
            {mostrarQr && (
              <VincularWhatsappModal
                sucursalId={data.selectedSucursalId}
                sucursalNombre={
                  data.sucursales.find((x) => x.id === data.selectedSucursalId)?.nombre ??
                  "Sucursal"
                }
                numero={data.chatbotWhatsapp.whatsappNumero ?? null}
                onClose={() => setMostrarQr(false)}
                onConectado={() => void loadBotsConfig(data.selectedSucursalId)}
              />
            )}

            {activeTab === "WHATSAPP" && (
              <form
                onSubmit={(e) => void handleSaveWhatsAppBot(e)}
                className="space-y-5"
              >
                {/* Switch Maestro + Estado WhatsApp */}
                <section className="voxly-widget flex flex-col justify-between gap-4 rounded-2xl border border-voxly-border bg-voxly-surface p-5 shadow-sm sm:flex-row sm:items-center">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-bold text-voxly-text">
                        Asistente Automático de WhatsApp
                      </h2>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                          data.chatbotWhatsapp.whatsappConectado
                            ? "bg-[#2CEAA3]/20 text-[#2CEAA3]"
                            : data.chatbotWhatsapp.whatsappEstado === "ERROR"
                              ? "bg-red-500/20 text-red-400"
                              : "bg-amber-500/20 text-amber-400"
                        }`}
                      >
                        {data.chatbotWhatsapp.whatsappConectado
                          ? "WhatsApp Conectado"
                          : data.chatbotWhatsapp.whatsappEstado === "ERROR"
                            ? "Error de Conexión"
                            : "Falta escanear el QR"}
                      </span>
                    </div>
                    {data.chatbotWhatsapp.whatsappConectado ? (
                      <p className="mt-1 text-xs text-voxly-muted">
                        Número conectado:{" "}
                        <strong className="font-mono text-voxly-text">
                          {data.chatbotWhatsapp.whatsappNumero ??
                            "Vinculado (número no registrado)"}
                        </strong>
                      </p>
                    ) : (
                      <p className="mt-1 text-xs text-voxly-muted">
                        {data.chatbotWhatsapp.whatsappNumero ? (
                          <>
                            Número a vincular:{" "}
                            <span className="font-mono">
                              {data.chatbotWhatsapp.whatsappNumero}
                            </span>{" "}
                            · todavía no está conectado
                          </>
                        ) : (
                          "Todavía no hay un número de WhatsApp vinculado."
                        )}
                      </p>
                    )}
                    {data.chatbotWhatsapp.whatsappEstado === "ERROR" &&
                      data.chatbotWhatsapp.whatsappError && (
                        <p className="mt-1 text-xs font-semibold text-red-400">
                          {data.chatbotWhatsapp.whatsappError}
                        </p>
                      )}
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    {!data.chatbotWhatsapp.whatsappConectado && (
                      <button
                        type="button"
                        onClick={() => setMostrarQr(true)}
                        className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#007BFF] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#0069D9]"
                      >
                        <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                          <path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4z" strokeLinejoin="round" />
                          <path d="M14 14h2v2h-2zM18 14h2M14 18h2M18 18h2v2" strokeLinecap="round" />
                        </svg>
                        Escanear QR
                      </button>
                    )}
                    <label className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-xl border border-voxly-border bg-voxly-elevated px-4 py-2">
                      <span className="text-xs font-bold text-voxly-text">
                        {botWhatsappActivo ? "Bot Encendido" : "Bot Pausado"}
                      </span>
                      <input
                        type="checkbox"
                        checked={botWhatsappActivo}
                        onChange={(e) => setBotWhatsappActivo(e.target.checked)}
                        className="h-4 w-4 accent-[#007BFF]"
                      />
                    </label>

                    <Link
                      href={`/dashboard/chats${branchQuery}`}
                      className="inline-flex min-h-[44px] items-center rounded-xl border border-[#007BFF]/45 bg-[#007BFF]/10 px-4 py-2 text-xs font-bold text-[#007BFF] transition hover:bg-[#007BFF] hover:text-white"
                    >
                      Abrir Monitoreo de Chats
                    </Link>
                  </div>
                </section>

                {/* Personalidad y Tono Humano */}
                <section className="voxly-widget space-y-5 rounded-2xl border border-voxly-border bg-voxly-surface p-5 shadow-sm">
                  <div>
                    <h2 className="text-sm font-bold text-voxly-text">
                      Personalidad y Tono Humano
                    </h2>
                    <p className="mt-0.5 text-xs text-voxly-muted">
                      Define el grado de seriedad y naturalidad en español
                      paraguayo para cada conversación.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                    {(
                      [
                        {
                          key: "FORMAL_EJECUTIVO",
                          title: "Formal / Ejecutivo",
                          desc: 'Trato de "usted", sobrio, impecable y directo.'
                        },
                        {
                          key: "PROFESIONAL_CERCANO",
                          title: "Profesional Cercano",
                          desc: 'Trato natural de "vos" paraguayo, educado y ágil.'
                        },
                        {
                          key: "CERCANO_LOCAL",
                          title: "Cercano Local",
                          desc: "Más distendido y cálido sin perder respeto."
                        }
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => setNivelFormalidad(opt.key)}
                        className={`min-h-[64px] rounded-2xl border p-4 text-left transition ${
                          nivelFormalidad === opt.key
                            ? "border-2 border-[#007BFF] bg-[#007BFF]/10"
                            : "border-voxly-border bg-voxly-elevated"
                        }`}
                      >
                        <p className="text-xs font-extrabold text-voxly-text">
                          {opt.title}
                        </p>
                        <p className="mt-1 text-[11px] text-voxly-muted">
                          {opt.desc}
                        </p>
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                    <label className="flex min-h-[56px] cursor-pointer items-center justify-between rounded-2xl border border-voxly-border bg-voxly-elevated p-3.5">
                      <div>
                        <span className="block text-xs font-bold text-voxly-text">
                          Modo Humano Real • Cero Emojis
                        </span>
                        <span className="text-[11px] text-voxly-muted">
                          Filtro determinista activo por defecto
                        </span>
                      </div>
                      <input
                        type="checkbox"
                        checked={nivelEmojis === "NINGUNO"}
                        onChange={(e) =>
                          setNivelEmojis(
                            e.target.checked ? "NINGUNO" : "MINIMO"
                          )
                        }
                        className="h-4 w-4 accent-[#007BFF]"
                      />
                    </label>

                    <div>
                      <label className="block text-xs font-bold text-voxly-text">
                        Nombre Opcional del Asistente
                      </label>
                      <input
                        type="text"
                        value={nombreAsistente}
                        onChange={(e) => setNombreAsistente(e.target.value)}
                        placeholder="Ej. Sofía o Atención La Cabrera"
                        className="mt-1 min-h-[44px] w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3.5 py-2 text-xs text-voxly-text"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-voxly-text">
                        Ritmo de Escritura Natural: {ritmoHumanoSeg} seg
                      </label>
                      <input
                        type="range"
                        min={1}
                        max={5}
                        value={ritmoHumanoSeg}
                        onChange={(e) =>
                          setRitmoHumanoSeg(Number(e.target.value))
                        }
                        className="mt-3 w-full accent-[#007BFF]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-voxly-text">
                      Saludo Personalizado de Bienvenida en WhatsApp
                    </label>
                    <textarea
                      rows={2}
                      value={saludoWhatsapp}
                      onChange={(e) => setSaludoWhatsapp(e.target.value)}
                      placeholder="Ej. Buenas, gracias por escribir a nuestro restaurante. ¿Qué te gustaría pedir hoy?"
                      className="mt-1 w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3.5 py-2.5 text-xs text-voxly-text"
                    />
                  </div>
                </section>

                {/* Audios en WhatsApp + Notificaciones Automáticas */}
                <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                  <section className="voxly-widget space-y-3 rounded-2xl border border-voxly-border bg-voxly-surface p-5 shadow-sm">
                    <div className="flex items-center justify-between">
                      <h2 className="text-sm font-bold text-voxly-text">
                        Audios en WhatsApp
                      </h2>
                      {data.puedeUsarAudioWhatsApp === false ? (
                        <span className="inline-flex items-center gap-1 rounded-lg bg-[#0F172A] px-2.5 py-1 text-[10px] font-bold text-white">
                          <svg
                            className="h-3 w-3"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth={2}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            aria-hidden
                          >
                            <rect x="4" y="11" width="16" height="10" rx="2" />
                            <path d="M8 11V7a4 4 0 0 1 8 0v4" />
                          </svg>
                          Disponible desde el plan Plus
                        </span>
                      ) : (
                        <span className="rounded-lg bg-[#007BFF]/15 px-2.5 py-1 text-[10px] font-bold text-[#007BFF]">
                          Voz: {data.vozResumen.nombreVisible}
                        </span>
                      )}
                    </div>
                    {data.puedeUsarAudioWhatsApp === false && (
                      <p className="text-[11px] text-voxly-muted">
                        Tu plan {formatPlanLabel(data.capacidades.plan)} responde
                        siempre por escrito. Las notas de voz del bot vienen con
                        los planes Plus y Signature.
                      </p>
                    )}
                    <div className="grid grid-cols-1 gap-2">
                      {(
                        [
                          {
                            key: "SOLO_TEXTO",
                            label: "Solo texto — Responde siempre por escrito"
                          },
                          {
                            key: "ESPEJO_AUDIO",
                            label:
                              "Espejo — Responde con nota de voz solo si mandan audio"
                          },
                          {
                            key: "SIEMPRE_AUDIO",
                            label:
                              "Siempre audio — Responde cada turno con nota de voz"
                          }
                        ] as const
                      ).map((m) => (
                        <button
                          key={m.key}
                          type="button"
                          disabled={
                            data.puedeUsarAudioWhatsApp === false &&
                            m.key !== "SOLO_TEXTO"
                          }
                          onClick={() => setModoAudioWhatsapp(m.key)}
                          className={`min-h-[44px] rounded-xl border px-3.5 py-2.5 text-left text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-45 ${
                            (data.puedeUsarAudioWhatsApp === false
                              ? "SOLO_TEXTO"
                              : modoAudioWhatsapp) === m.key
                              ? "border-[#007BFF] bg-[#007BFF]/15 text-[#007BFF]"
                              : "border-voxly-border bg-voxly-elevated text-voxly-muted hover:text-voxly-text"
                          }`}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                  </section>

                  <section className="voxly-widget space-y-3 rounded-2xl border border-voxly-border bg-voxly-surface p-5 shadow-sm">
                    <h2 className="text-sm font-bold text-voxly-text">
                      Notificaciones Automáticas al Cliente
                    </h2>
                    <p className="text-xs text-voxly-muted">
                      Avisos limpios sin emojis disparados desde Caja, Cocina y
                      Reservas.
                    </p>

                    <label className="flex min-h-[54px] cursor-pointer items-center justify-between rounded-xl border border-voxly-border bg-voxly-elevated px-4 py-3">
                      <div>
                        <span className="block text-xs font-bold text-voxly-text">
                          Avisos Automáticos de Pedidos
                        </span>
                        <span className="text-[11px] text-voxly-muted">
                          En cocina, listo para retiro y en camino
                        </span>
                      </div>
                      <input
                        type="checkbox"
                        checked={notifPedidos}
                        onChange={(e) => setNotifPedidos(e.target.checked)}
                        className="h-4 w-4 accent-[#007BFF]"
                      />
                    </label>

                    <label className="flex min-h-[54px] cursor-pointer items-center justify-between rounded-xl border border-voxly-border bg-voxly-elevated px-4 py-3">
                      <div>
                        <span className="block text-xs font-bold text-voxly-text">
                          Avisos Automáticos de Reservas
                        </span>
                        <span className="text-[11px] text-voxly-muted">
                          Confirmación y cancelación de mesa por WhatsApp
                        </span>
                      </div>
                      <input
                        type="checkbox"
                        checked={notifReservas}
                        onChange={(e) => setNotifReservas(e.target.checked)}
                        className="h-4 w-4 accent-[#007BFF]"
                      />
                    </label>
                  </section>
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={saving}
                    className="min-h-[46px] rounded-xl bg-[#007BFF] px-6 py-2.5 text-xs font-extrabold text-white shadow-sm transition hover:bg-[#0069D9] disabled:opacity-50"
                  >
                    {saving
                      ? "Guardando cambios..."
                      : "Guardar Configuración de Chatbot WhatsApp"}
                  </button>
                </div>
              </form>
            )}

            {/* ==============================================================
                PESTAÑA 2: BOT DE LLAMADAS (VOZ IA)
                ============================================================== */}
            {activeTab === "VOZ" && (
              <form
                onSubmit={(e) => void handleSaveVoiceBot(e)}
                className="space-y-5"
              >
                {/* Aviso si el plan es ESENCIAL y no tiene voz habilitada */}
                {!data.capacidades.puedeUsarVozTelefonica && (
                  <div className="voxly-widget rounded-2xl border border-amber-500/45 bg-amber-500/10 p-5">
                    <h2 className="text-sm font-extrabold text-amber-400">
                      Las llamadas con Voz IA no están incluidas en el plan{" "}
                      {formatPlanLabel(data.capacidades.plan)}
                    </h2>
                    <p className="mt-1 text-xs text-voxly-muted">
                      Tu plan actual cubre el chatbot de WhatsApp, Caja, Cocina y
                      Reservas. Para que el bot atienda llamadas con voz, pedí el
                      cambio al plan Plus o Signature desde Soporte Técnico.
                    </p>
                  </div>
                )}

                {/* Switch Maestro + Resumen de Plan, Concurrencia y Minutos */}
                <section className="voxly-widget rounded-2xl border border-voxly-border bg-voxly-surface p-5 shadow-sm">
                  <div className="flex flex-col justify-between gap-4 border-b border-voxly-border pb-4 sm:flex-row sm:items-center">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-base font-bold text-voxly-text">
                          Bot de Llamadas Telefónicas • Voz IA
                        </h2>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                            data.capacidades.puedeUsarVozTelefonica &&
                            botVozActivo
                              ? "bg-[#2CEAA3]/20 text-[#2CEAA3]"
                              : "bg-voxly-elevated text-voxly-muted"
                          }`}
                        >
                          {data.capacidades.puedeUsarVozTelefonica
                            ? botVozActivo
                              ? "Línea Activa"
                              : "Pausado"
                            : "Requiere plan Plus"}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-voxly-muted">
                        Número VoIP / SIP asignado:{" "}
                        <strong className="font-mono text-voxly-text">
                          {data.botLlamadas.telefonoVozIa ??
                            "Pendiente asignación técnica en HQ"}
                        </strong>
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      <label className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-xl border border-voxly-border bg-voxly-elevated px-4 py-2">
                        <span className="text-xs font-bold text-voxly-text">
                          {botVozActivo ? "Voz IA Encendida" : "Voz IA Pausada"}
                        </span>
                        <input
                          type="checkbox"
                          disabled={!data.capacidades.puedeUsarVozTelefonica}
                          checked={botVozActivo}
                          onChange={(e) => setBotVozActivo(e.target.checked)}
                          className="h-4 w-4 accent-[#007BFF]"
                        />
                      </label>

                      <Link
                        href={`/dashboard/llamadas${branchQuery}`}
                        className="inline-flex min-h-[44px] items-center rounded-xl border border-[#007BFF]/45 bg-[#007BFF]/10 px-4 py-2 text-xs font-bold text-[#007BFF] transition hover:bg-[#007BFF] hover:text-white"
                      >
                        Ver Historial de Llamadas
                      </Link>
                    </div>
                  </div>

                  {/* Métricas del Plan de Concurrencia y Cuota */}
                  <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <div className="rounded-xl border border-voxly-border bg-voxly-elevated p-4">
                      <p className="text-[11px] font-bold uppercase text-voxly-muted">
                        Cupo de Concurrencia
                      </p>
                      <p className="mt-1 text-lg font-extrabold text-[#007BFF]">
                        {data.capacidades.maxLlamadasSimultaneas === 1
                          ? "1 llamada a la vez"
                          : `${data.capacidades.maxLlamadasSimultaneas} llamadas simultáneas`}
                      </p>
                      <p className="mt-0.5 text-[11px] text-voxly-muted">
                        Activas ahora: {data.llamadasActivasAhora} /{" "}
                        {data.capacidades.maxLlamadasSimultaneas}
                      </p>
                    </div>

                    <div className="rounded-xl border border-voxly-border bg-voxly-elevated p-4">
                      <div className="flex items-center justify-between">
                        <p className="text-[11px] font-bold uppercase text-voxly-muted">
                          Minutos del Mes
                        </p>
                        <span className="font-mono text-xs font-bold text-[#007BFF]">
                          {data.capacidades.minutosUsados} /{" "}
                          {data.capacidades.minutosIncluidos} min
                        </span>
                      </div>
                      <div className="mt-2.5 h-2.5 w-full overflow-hidden rounded-full bg-voxly-surface">
                        <div
                          className="h-full bg-[#007BFF] transition-all"
                          style={{ width: `${usagePercent}%` }}
                        />
                      </div>
                      <p className="mt-1.5 text-[11px] text-voxly-muted">
                        Restantes: {data.capacidades.minutosRestantes} min
                      </p>
                    </div>

                    <div className="rounded-xl border border-voxly-border bg-voxly-elevated p-4">
                      <p className="text-[11px] font-bold uppercase text-voxly-muted">
                        Si se llenan las líneas
                      </p>
                      <p className="mt-1 text-sm font-extrabold text-voxly-text">
                        {data.botLlamadas.politicaDesbordeConcurrencia ===
                        "DESVIAR_HUMANO"
                          ? "Desviar al teléfono del local"
                          : "Responder tono ocupado"}
                      </p>
                      <p className="mt-0.5 text-[11px] text-voxly-muted">
                        Al agotar minutos:{" "}
                        {data.botLlamadas.politicaExcesoMinutos ===
                        "DESVIAR_HUMANO"
                          ? "Desvío a humano"
                          : "Permitir excedente"}
                      </p>
                    </div>
                  </div>
                </section>

                {/* Voz del Asistente: voces oficiales, voz propia y estilo (sin exponer Voice IDs) */}
                <VoicePickerPanel
                  sucursalId={selectedSucursalId}
                  saludoMuestra={saludoVoz}
                  onChanged={() => void loadBotsConfig(selectedSucursalId)}
                />

                {/* Guion Telefónico y Puente Omnicanal Voz <-> WhatsApp */}
                <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                  <section className="voxly-widget space-y-4 rounded-2xl border border-voxly-border bg-voxly-surface p-5 shadow-sm">
                    <h2 className="text-sm font-bold text-voxly-text">
                      Guion y Comportamiento Telefónico
                    </h2>

                    <div>
                      <label className="block text-xs font-bold text-voxly-text">
                        Saludo Inicial al Atender la Llamada
                      </label>
                      <textarea
                        rows={2}
                        value={saludoVoz}
                        onChange={(e) => setSaludoVoz(e.target.value)}
                        placeholder="Ej. Hola, gracias por llamar a La Cabrera Santa Teresa. ¿En qué te puedo ayudar?"
                        className="mt-1 w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3.5 py-2.5 text-xs text-voxly-text"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-voxly-text">
                        Mensaje de Despedida
                      </label>
                      <textarea
                        rows={2}
                        value={despedidaVoz}
                        onChange={(e) => setDespedidaVoz(e.target.value)}
                        placeholder="Ej. Muchísimas gracias por tu llamado, que tengas una excelente jornada."
                        className="mt-1 w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3.5 py-2.5 text-xs text-voxly-text"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-voxly-text">
                        Teléfono de Desvío de Emergencia y Desborde
                      </label>
                      <input
                        type="text"
                        value={telefonoEmergencia}
                        onChange={(e) => setTelefonoEmergencia(e.target.value)}
                        placeholder="+595 981 ..."
                        className="mt-1 min-h-[44px] w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3.5 py-2 font-mono text-xs text-voxly-text"
                      />
                    </div>
                  </section>

                  <section className="voxly-widget space-y-3 rounded-2xl border border-voxly-border bg-voxly-surface p-5 shadow-sm">
                    <div>
                      <h2 className="text-sm font-bold text-voxly-text">
                        Puente Omnicanal Voz ↔ WhatsApp
                      </h2>
                      <p className="mt-0.5 text-xs text-voxly-muted">
                        Acciones automáticas que el bot telefónico puede enviar
                        al WhatsApp del cliente durante o al cerrar la llamada.
                      </p>
                    </div>

                    <label className="flex min-h-[58px] cursor-pointer items-center justify-between rounded-xl border border-voxly-border bg-voxly-elevated px-4 py-3">
                      <div>
                        <span className="block text-xs font-bold text-voxly-text">
                          Enviar Carta PDF por WhatsApp en llamada
                        </span>
                        <span className="text-[11px] text-voxly-muted">
                          Si el cliente pide ver el menú mientras hablan
                        </span>
                      </div>
                      <input
                        type="checkbox"
                        checked={puentePdf}
                        onChange={(e) => setPuentePdf(e.target.checked)}
                        className="h-4 w-4 accent-[#007BFF]"
                      />
                    </label>

                    <label className="flex min-h-[58px] cursor-pointer items-center justify-between rounded-xl border border-voxly-border bg-voxly-elevated px-4 py-3">
                      <div>
                        <span className="block text-xs font-bold text-voxly-text">
                          Solicitar pin de ubicación GPS por WhatsApp
                        </span>
                        <span className="text-[11px] text-voxly-muted">
                          Evita deletrear direcciones largas para delivery
                        </span>
                      </div>
                      <input
                        type="checkbox"
                        checked={puenteGps}
                        onChange={(e) => setPuenteGps(e.target.checked)}
                        className="h-4 w-4 accent-[#007BFF]"
                      />
                    </label>

                    <label className="flex min-h-[58px] cursor-pointer items-center justify-between rounded-xl border border-voxly-border bg-voxly-elevated px-4 py-3">
                      <div>
                        <span className="block text-xs font-bold text-voxly-text">
                          Enviar resumen y Alias bancario al confirmar
                        </span>
                        <span className="text-[11px] text-voxly-muted">
                          Manda detalle del pedido o reserva y cuenta bancaria
                        </span>
                      </div>
                      <input
                        type="checkbox"
                        checked={puenteResumen}
                        onChange={(e) => setPuenteResumen(e.target.checked)}
                        className="h-4 w-4 accent-[#007BFF]"
                      />
                    </label>
                  </section>
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={saving}
                    className="min-h-[46px] rounded-xl bg-[#007BFF] px-6 py-2.5 text-xs font-extrabold text-white shadow-sm transition hover:bg-[#0069D9] disabled:opacity-50"
                  >
                    {saving
                      ? "Guardando cambios..."
                      : "Guardar Configuración de Bot de Llamadas"}
                  </button>
                </div>
              </form>
            )}

            {/* ==============================================================
                PESTAÑA 3: CONOCIMIENTO CONECTADO (ALIMENTA CHAT Y VOZ)
                ============================================================== */}
            {activeTab === "CONOCIMIENTO" && (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {[
                  {
                    titulo: "Catálogo y Extras en Redis",
                    ok: data.conocimientoConectado.productosActivosCount > 0,
                    estado: `${data.conocimientoConectado.productosActivosCount} platos activos`,
                    desc: "Lectura en menos de 5 ms compartida entre WhatsApp y Telefonía IA.",
                    href: `/dashboard/menu${branchQuery}`,
                    cta: "Editar Catálogo"
                  },
                  {
                    titulo: "PDF Oficial de la Carta",
                    ok: data.conocimientoConectado.tieneMenuPdf,
                    estado: data.conocimientoConectado.tieneMenuPdf
                      ? "PDF Disponible"
                      : "Sin PDF cargado",
                    desc: "Enviado automáticamente por WhatsApp y mediante el Puente en Llamada.",
                    href: `/dashboard/menu${branchQuery}`,
                    cta: "Subir / Revisar PDF"
                  },
                  {
                    titulo: "Delivery, Retiro, RUC y Alias",
                    ok: data.conocimientoConectado.tieneDatosTransferencia,
                    estado: `${data.conocimientoConectado.zonasDeliveryCount} zonas • ${
                      data.conocimientoConectado.tieneDatosTransferencia
                        ? "Alias OK"
                        : "Falta Alias"
                    }`,
                    desc: `Delivery: ${
                      data.conocimientoConectado.aceptaDelivery ? "Sí" : "No"
                    } • Retiro: ${
                      data.conocimientoConectado.aceptaRetiro ? "Sí" : "No"
                    } • RUC: ${
                      data.conocimientoConectado.emiteFacturaRuc ? "Sí" : "No"
                    }`,
                    href: `/dashboard/configuracion${branchQuery}`,
                    cta: "Configurar Datos"
                  },
                  {
                    titulo: "Horarios de Atención",
                    ok: data.conocimientoConectado.tieneHorariosAtencion,
                    estado: data.conocimientoConectado.tieneHorariosAtencion
                      ? "Configurados"
                      : "Usar horario estándar",
                    desc: "Inyectado automáticamente en los prompts de Chat y Llamadas.",
                    href: `/dashboard/configuracion${branchQuery}`,
                    cta: "Ajustar Horarios"
                  },
                  {
                    titulo: "Regla de Cancelación IA",
                    ok: true,
                    estado: data.conocimientoConectado.permiteCancelacionCliente
                      ? `Límite: ${data.conocimientoConectado.minutosLimiteCancelacion} min`
                      : "Solo Encargado",
                    desc: "Evaluada deterministamente en /logica antes de cancelar en cocina.",
                    href: `/dashboard/configuracion${branchQuery}`,
                    cta: "Ajustar Política"
                  },
                  {
                    titulo: "Reservas y Google Calendar",
                    ok: data.conocimientoConectado.aceptaReservas,
                    estado: data.conocimientoConectado.googleCalendarConectado
                      ? `Cupo ${data.conocimientoConectado.capacidadMaximaReservas} • Calendar OK`
                      : `Cupo ${data.conocimientoConectado.capacidadMaximaReservas} personas`,
                    desc: "Protegido con locks atómicos en Redis ante llamadas y chats simultáneos.",
                    href: `/dashboard/reservas${branchQuery}`,
                    cta: "Gestionar Reservas"
                  }
                ].map((card) => (
                  <article
                    key={card.titulo}
                    className="voxly-widget flex flex-col justify-between rounded-2xl border border-voxly-border bg-voxly-surface p-5 shadow-sm"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-sm font-bold text-voxly-text">
                          {card.titulo}
                        </h3>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                            card.ok
                              ? "bg-[#2CEAA3]/15 text-[#2CEAA3]"
                              : "bg-amber-500/15 text-amber-400"
                          }`}
                        >
                          {card.ok ? "Sincronizado" : "Revisar"}
                        </span>
                      </div>
                      <p className="mt-2 font-mono text-xs font-extrabold text-[#007BFF]">
                        {card.estado}
                      </p>
                      <p className="mt-1.5 text-xs text-voxly-muted">
                        {card.desc}
                      </p>
                    </div>

                    <Link
                      href={card.href}
                      className="mt-4 inline-flex min-h-[40px] w-full items-center justify-center rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-2 text-xs font-bold text-voxly-text transition hover:border-[#007BFF] hover:text-[#007BFF]"
                    >
                      {card.cta}
                    </Link>
                  </article>
                ))}
              </div>
            )}

            {/* ==============================================================
                PESTAÑA 4: PROBAR BOT (SIMULADOR DE CHAT EN VIVO CON INSPECTOR)
                ============================================================== */}
            {activeTab === "PROBAR" && (
              <ChatBotSimulator
                sucursalId={data.selectedSucursalId}
                sucursalNombre={
                  data.sucursales.find((s) => s.id === data.selectedSucursalId)
                    ?.nombre ?? "Sucursal"
                }
              />
            )}
          </>
        )}
      </div>
    </TenantNavSidebar>
  );
}

export default function BotsConfigPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[100dvh] items-center justify-center bg-[#0B0F19] text-white">
          <div className="h-7 w-7 animate-spin rounded-full border-2 border-white/20 border-t-[#007BFF]" />
        </div>
      }
    >
      <BotsConfigContent />
    </Suspense>
  );
}
