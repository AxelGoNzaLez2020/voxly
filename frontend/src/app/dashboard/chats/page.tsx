"use client";

import React, {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState
} from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { formatGuaranies } from "@voxly/logica";
import {
  TenantNavSidebar,
  type TenantNavBranchOption
} from "../../../components/TenantNavSidebar";
import { WhatsAppChatButton } from "../../../components/DashboardInsights";
import { API_BASE_URL } from "../../../lib/session";
import { resolverUrlArchivo } from "../../../lib/panel-session";
import {
  formatDateTimePy,
  formatDeliveryTypeLabel,
  formatOrderStatusLabel,
  formatPaymentMethodLabel,
  formatReservationStatusLabel
} from "../../../lib/formatters";

type ChatFilterMode = "TODAS" | "IA_ACTIVA" | "PAUSADO" | "REQUIERE_HUMANO";

interface ChatListItemDto {
  readonly id: string;
  readonly sucursalId: string;
  readonly botPausado: boolean;
  readonly botPausadoHasta: string | null;
  readonly requiereAtencionHumana: boolean;
  readonly terminoEnPedido: boolean;
  readonly ultimoMensajeAt: string;
  readonly cliente: {
    readonly id: string;
    readonly nombre: string;
    readonly telefono: string;
    readonly ultimaDireccion: string | null;
    readonly ultimaLat: number | null;
    readonly ultimaLng: number | null;
    readonly ruc: string | null;
    readonly razonSocial: string | null;
  };
  readonly ultimoMensaje: {
    readonly id: string;
    readonly direccion: "ENTRANTE" | "SALIENTE_IA" | "SALIENTE_HUMANO";
    readonly tipo: "TEXTO" | "AUDIO" | "UBICACION" | "DOCUMENTO";
    readonly contenidoTexto: string;
    readonly createdAt: string;
  } | null;
}

interface ChatBubbleDto {
  readonly id: string;
  readonly direccion: "ENTRANTE" | "SALIENTE_IA" | "SALIENTE_HUMANO";
  readonly tipo: "TEXTO" | "AUDIO" | "UBICACION" | "DOCUMENTO";
  readonly contenidoTexto: string | null;
  readonly transcripcion: string | null;
  readonly mediaUrl: string | null;
  readonly lat: number | null;
  readonly lng: number | null;
  readonly createdAt: string;
}

interface ChatDetailDto {
  readonly id: string;
  readonly sucursalId: string;
  readonly botPausado: boolean;
  readonly botPausadoHasta: string | null;
  readonly requiereAtencionHumana: boolean;
  readonly terminoEnPedido: boolean;
  readonly ultimoMensajeAt: string;
  readonly cliente: {
    readonly id: string;
    readonly nombre: string;
    readonly telefono: string;
    readonly ultimaDireccion: string | null;
    readonly ultimaLat: number | null;
    readonly ultimaLng: number | null;
    readonly ruc: string | null;
    readonly razonSocial: string | null;
    readonly ultimosPedidos: ReadonlyArray<{
      readonly id: string;
      readonly numeroDiario: number;
      readonly estado: string;
      readonly tipoEntrega: string;
      readonly totalGs: number;
      readonly metodoPago: string;
      readonly createdAt: string;
      readonly resumenItems: string;
    }>;
    readonly ultimasReservas: ReadonlyArray<{
      readonly id: string;
      readonly cantidadPersonas: number;
      readonly fechaHoraInicio: string;
      readonly zonaOMesa: string | null;
      readonly estado: string;
    }>;
  };
  readonly mensajes: readonly ChatBubbleDto[];
}

function formatRemainingPauseTime(isoString: string | null): string {
  if (!isoString) return "2h 00m";
  const diffMs = new Date(isoString).getTime() - Date.now();
  if (diffMs <= 0) return "0m";
  const totalMin = Math.ceil(diffMs / 60000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function ChatsMonitorContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const sucursalIdQuery = searchParams.get("sucursalId") ?? "";
  const conversacionIdQuery = searchParams.get("conversacionId");

  const [orgName, setOrgName] = useState("");
  const [orgPlan, setOrgPlan] = useState("PRO");
  const [userEmail, setUserEmail] = useState("");
  const [userRole, setUserRole] = useState("DUENO");
  const [sucursales, setSucursales] = useState<TenantNavBranchOption[]>([]);
  const [selectedSucursalId, setSelectedSucursalId] =
    useState<string>(sucursalIdQuery);

  const [conversaciones, setConversaciones] = useState<ChatListItemDto[]>([]);
  const [selectedConvId, setSelectedConvId] = useState<string | null>(
    conversacionIdQuery
  );
  const [chatDetail, setChatDetail] = useState<ChatDetailDto | null>(null);
  const [filterMode, setFilterMode] = useState<ChatFilterMode>("TODAS");
  const [searchQuery, setSearchQuery] = useState("");
  const [loadingList, setLoadingList] = useState(true);

  // Mobile-First navegación: 'list' vs 'chat', y drawer de Memoria del Cliente
  const [mobileScreen, setMobileScreen] = useState<"list" | "chat">(
    conversacionIdQuery ? "chat" : "list"
  );
  const [showMobileMemoryDrawer, setShowMobileMemoryDrawer] = useState(false);

  // Envío manual humano y simulación interactiva
  const [humanInputText, setHumanInputText] = useState("");
  const [sendingHumanMsg, setSendingHumanMsg] = useState(false);
  const [simulatingTurn, setSimulatingTurn] = useState(false);
  const [copiedRuc, setCopiedRuc] = useState(false);
  const [playingAudioId, setPlayingAudioId] = useState<string | null>(null);
  const [statusToast, setStatusToast] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const loadDashboardContext = useCallback(async () => {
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

  const loadConversaciones = useCallback(
    async (branchId?: string) => {
      try {
        const targetBranch = branchId ?? selectedSucursalId;
        const params = new URLSearchParams();
        if (targetBranch) params.set("sucursalId", targetBranch);
        if (filterMode !== "TODAS") params.set("filtro", filterMode);
        if (searchQuery.trim()) params.set("q", searchQuery.trim());

        const res = await fetch(
          `${API_BASE_URL}/chats/conversaciones?${params.toString()}`,
          { credentials: "include" }
        );
        if (!res.ok) return;
        const data = (await res.json()) as {
          selectedSucursalId: string;
          conversaciones: ChatListItemDto[];
        };
        if (!selectedSucursalId && data.selectedSucursalId) {
          setSelectedSucursalId(data.selectedSucursalId);
        }
        setConversaciones(data.conversaciones);
        if (
          !selectedConvId &&
          data.conversaciones.length > 0 &&
          data.conversaciones[0]
        ) {
          setSelectedConvId(data.conversaciones[0].id);
        }
      } catch {
        // Silencioso
      } finally {
        setLoadingList(false);
      }
    },
    [filterMode, searchQuery, selectedConvId, selectedSucursalId]
  );

  const loadChatDetail = useCallback(async (convId: string) => {
    try {
      const res = await fetch(
        `${API_BASE_URL}/chats/conversaciones/${encodeURIComponent(convId)}`,
        { credentials: "include" }
      );
      if (!res.ok) return;
      const data = (await res.json()) as { conversacion: ChatDetailDto };
      setChatDetail(data.conversacion);
    } catch {
      // Silencioso
    }
  }, []);

  useEffect(() => {
    void loadDashboardContext();
  }, [loadDashboardContext]);

  useEffect(() => {
    void loadConversaciones();
  }, [loadConversaciones]);

  useEffect(() => {
    if (selectedConvId) {
      void loadChatDetail(selectedConvId);
    }
  }, [loadChatDetail, selectedConvId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [chatDetail?.mensajes.length]);

  // Suscripción en vivo por sala de sucursal (SSE / WebSocket)
  useEffect(() => {
    if (!selectedSucursalId) return;
    const streamUrl = `${API_BASE_URL}/operacion/realtime/stream?sucursalId=${encodeURIComponent(
      selectedSucursalId
    )}`;
    const es = new EventSource(streamUrl, { withCredentials: true });

    const refreshAll = () => {
      void loadConversaciones(selectedSucursalId);
      if (selectedConvId) {
        void loadChatDetail(selectedConvId);
      }
    };

    es.addEventListener("chat:mensaje_nuevo", refreshAll);
    es.addEventListener("chat:estado_actualizado", refreshAll);
    es.addEventListener("chat:alerta_humana", refreshAll);
    es.addEventListener("pedido:nuevo", refreshAll);
    es.addEventListener("pedido:actualizado", refreshAll);

    return () => {
      es.close();
    };
  }, [loadChatDetail, loadConversaciones, selectedConvId, selectedSucursalId]);

  async function handleTogglePauseBot() {
    if (!chatDetail) return;
    const nextPause = !chatDetail.botPausado;
    try {
      const res = await fetch(
        `${API_BASE_URL}/chats/conversaciones/${encodeURIComponent(
          chatDetail.id
        )}/pausa`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ pausar: nextPause })
        }
      );
      if (res.ok) {
        setStatusToast(
          nextPause
            ? "IA pausada por 2 horas: tomaste el control humano de este chat."
            : "Asistente IA reactivado en esta conversación."
        );
        await loadChatDetail(chatDetail.id);
        await loadConversaciones(selectedSucursalId);
      }
    } catch {
      // Silencioso
    }
  }

  async function handleSendHumanMessage(e: React.FormEvent) {
    e.preventDefault();
    if (!chatDetail || !humanInputText.trim() || sendingHumanMsg) return;
    setSendingHumanMsg(true);
    try {
      const res = await fetch(
        `${API_BASE_URL}/chats/conversaciones/${encodeURIComponent(
          chatDetail.id
        )}/mensajes`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ texto: humanInputText.trim() })
        }
      );
      if (res.ok) {
        setHumanInputText("");
        setStatusToast(
          "Mensaje enviado al WhatsApp del cliente (IA pausada automáticamente por 2h)."
        );
        await loadChatDetail(chatDetail.id);
        await loadConversaciones(selectedSucursalId);
      }
    } finally {
      setSendingHumanMsg(false);
    }
  }

  async function handleSimulateIncoming(
    preset: "AUDIO_WHISPER" | "CARTA_PDF" | "GPS_PIN"
  ) {
    if (!selectedSucursalId || simulatingTurn) return;
    setSimulatingTurn(true);
    setStatusToast(null);
    try {
      const targetPhone =
        chatDetail?.cliente.telefono ?? "+595981777888";
      const targetName =
        chatDetail?.cliente.nombre ?? "Roberto Giménez";

      const payload =
        preset === "AUDIO_WHISPER"
          ? {
              sucursal_id: selectedSucursalId,
              telefono: targetPhone,
              nombre_cliente: targetName,
              tipo: "AUDIO",
              texto:
                "Hola, ¿me podés decir qué platos principales tienen hoy para pedir por delivery?"
            }
          : preset === "CARTA_PDF"
            ? {
                sucursal_id: selectedSucursalId,
                telefono: targetPhone,
                nombre_cliente: targetName,
                tipo: "TEXTO",
                texto: "Hola, ¿me pasás la carta en PDF por favor?"
              }
            : {
                sucursal_id: selectedSucursalId,
                telefono: targetPhone,
                nombre_cliente: targetName,
                tipo: "UBICACION",
                lat: -25.28482,
                lng: -57.56294
              };

      const res = await fetch(`${API_BASE_URL}/chats/simular-entrante`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(payload)
      });

      if (res.ok) {
        const json = (await res.json()) as { conversacionId?: string };
        setStatusToast(
          "Turno de WhatsApp IA procesado en vivo (sin emojis y sincronizado con Redis)."
        );
        await loadConversaciones(selectedSucursalId);
        if (json.conversacionId) {
          setSelectedConvId(json.conversacionId);
          await loadChatDetail(json.conversacionId);
        }
      }
    } finally {
      setSimulatingTurn(false);
    }
  }

  function handlePlayAudioBubble(bubble: ChatBubbleDto) {
    if (playingAudioId === bubble.id) {
      audioRef.current?.pause();
      setPlayingAudioId(null);
      return;
    }
    if (bubble.mediaUrl && bubble.mediaUrl.startsWith("data:audio")) {
      const audio = new Audio(bubble.mediaUrl);
      audioRef.current = audio;
      setPlayingAudioId(bubble.id);
      audio.onended = () => setPlayingAudioId(null);
      void audio.play();
    } else {
      setPlayingAudioId(bubble.id);
      window.setTimeout(() => setPlayingAudioId(null), 1800);
    }
  }

  async function handleCopyCustomerRuc() {
    if (!chatDetail?.cliente.ruc) return;
    const text = `${chatDetail.cliente.ruc}${
      chatDetail.cliente.razonSocial
        ? ` - ${chatDetail.cliente.razonSocial}`
        : ""
    }`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedRuc(true);
      window.setTimeout(() => setCopiedRuc(false), 2000);
    } catch {
      // Silencioso
    }
  }

  const googleMapsUrl = useMemo(() => {
    const lat = chatDetail?.cliente.ultimaLat;
    const lng = chatDetail?.cliente.ultimaLng;
    if (typeof lat === "number" && typeof lng === "number") {
      return `https://www.google.com/maps?q=${lat},${lng}`;
    }
    return null;
  }, [chatDetail?.cliente.ultimaLat, chatDetail?.cliente.ultimaLng]);

  function renderMemoryPanel() {
    if (!chatDetail) {
      return (
        <p className="text-xs text-voxly-muted">
          Seleccioná una conversación para inspeccionar su memoria guardada.
        </p>
      );
    }

    const c = chatDetail.cliente;
    return (
      <div className="space-y-4">
        {/* 1. Ubicación Guardada GPS */}
        <div className="rounded-2xl border border-voxly-border bg-voxly-elevated p-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-voxly-muted">
              Ubicación Guardada
            </span>
            {googleMapsUrl && (
              <span className="rounded-full bg-[#2CEAA3]/15 px-2 py-0.5 text-[10px] font-bold text-[#2CEAA3]">
                GPS Activo
              </span>
            )}
          </div>

          {googleMapsUrl ? (
            <div className="mt-3 space-y-2.5">
              <div className="relative overflow-hidden rounded-xl border border-voxly-border bg-[#0B0F19] p-3">
                <div className="flex items-center gap-2.5">
                  <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#007BFF]/20 text-[#007BFF]">
                    <svg
                      className="h-4 w-4"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                    >
                      <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                      <circle cx="12" cy="10" r="3" />
                    </svg>
                  </span>
                  <div className="min-w-0">
                    <p className="truncate font-mono text-xs font-bold text-white">
                      {c.ultimaLat?.toFixed(5)}, {c.ultimaLng?.toFixed(5)}
                    </p>
                    <p className="truncate text-[11px] text-slate-400">
                      {c.ultimaDireccion ?? "Pin GPS verificado en WhatsApp"}
                    </p>
                  </div>
                </div>
              </div>

              <a
                href={googleMapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl bg-[#007BFF]/15 px-3 py-2 text-xs font-bold text-[#007BFF] transition hover:bg-[#007BFF] hover:text-white"
              >
                <span>Abrir en Google Maps</span>
              </a>
            </div>
          ) : (
            <p className="mt-2 text-xs text-voxly-muted">
              {c.ultimaDireccion
                ? `Dirección escrita: ${c.ultimaDireccion}`
                : "Sin coordenadas GPS registradas aún."}
            </p>
          )}
        </div>

        {/* 2. Datos Fiscales del Cliente (RUC y Razón Social) */}
        <div className="rounded-2xl border border-voxly-border bg-voxly-elevated p-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-voxly-muted">
              Datos del Cliente • Facturación
            </span>
            {c.ruc && (
              <button
                type="button"
                onClick={() => void handleCopyCustomerRuc()}
                className="rounded-lg bg-[#007BFF]/15 px-2.5 py-1 text-[10px] font-bold text-[#007BFF] transition hover:bg-[#007BFF] hover:text-white"
              >
                {copiedRuc ? "Copiado" : "Copiar RUC"}
              </button>
            )}
          </div>

          <div className="mt-3 space-y-1.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-voxly-muted">RUC:</span>
              <strong className="font-mono text-voxly-text">
                {c.ruc ?? "Sin RUC cargado"}
              </strong>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-voxly-muted">Razón Social:</span>
              <strong className="truncate text-right text-voxly-text">
                {c.razonSocial ?? c.nombre}
              </strong>
            </div>
          </div>
        </div>

        {/* 3. Últimos Pedidos y Reservas en el Local */}
        <div className="rounded-2xl border border-voxly-border bg-voxly-elevated p-4">
          <span className="text-[11px] font-bold uppercase tracking-wider text-voxly-muted">
            Últimos Pedidos y Reservas
          </span>

          {c.ultimosPedidos.length === 0 && c.ultimasReservas.length === 0 ? (
            <p className="mt-2 text-xs text-voxly-muted">
              Este cliente aún no registra pedidos ni reservas previas.
            </p>
          ) : (
            <div className="mt-3 space-y-2.5">
              {c.ultimosPedidos.map((p) => (
                <div
                  key={p.id}
                  className="rounded-xl border border-voxly-border bg-voxly-surface p-3 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-extrabold text-[#007BFF]">
                      Pedido #{p.numeroDiario}
                    </span>
                    <span className="font-mono font-bold text-voxly-text">
                      {formatGuaranies(p.totalGs)}
                    </span>
                  </div>
                  <p className="mt-1 line-clamp-2 text-[11px] text-voxly-muted">
                    {p.resumenItems}
                  </p>
                  <div className="mt-1.5 flex items-center justify-between text-[10px] font-semibold text-voxly-muted">
                    <span>
                      {formatDeliveryTypeLabel(p.tipoEntrega)} •{" "}
                      {formatPaymentMethodLabel(p.metodoPago)}
                    </span>
                    <span className="rounded bg-[#007BFF]/15 px-1.5 py-0.5 text-[#007BFF]">
                      {formatOrderStatusLabel(p.estado)}
                    </span>
                  </div>
                </div>
              ))}

              {c.ultimasReservas.map((r) => (
                <div
                  key={r.id}
                  className="rounded-xl border border-voxly-border bg-voxly-surface p-3 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-voxly-text">
                      Reserva • {r.cantidadPersonas} personas
                    </span>
                    <span className="rounded bg-[#2CEAA3]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#2CEAA3]">
                      {formatReservationStatusLabel(r.estado)}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-voxly-muted">
                    {formatDateTimePy(r.fechaHoraInicio)} •{" "}
                    {r.zonaOMesa ?? "Salón Principal"}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <TenantNavSidebar
      activePath="/dashboard/chats"
      orgName={orgName}
      orgPlan={orgPlan}
      userEmail={userEmail}
      userRole={userRole}
      sucursales={sucursales}
      selectedSucursalId={selectedSucursalId}
      canSwitchBranch={sucursales.length > 1}
      onSelectSucursal={(id) => {
        setSelectedSucursalId(id);
        setSelectedConvId(null);
      }}
      headerActions={
        <Link
          href={`/caja?sucursalId=${encodeURIComponent(selectedSucursalId)}`}
          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[#007BFF]/45 bg-[#007BFF]/10 px-3 py-1.5 text-xs font-bold text-[#007BFF] transition hover:bg-[#007BFF] hover:text-white"
        >
          <span>Ir a Terminal Caja</span>
        </Link>
      }
    >
      <div className="space-y-4">
        {/* Encabezado + Barra de Prueba en Vivo del Pipeline Fase 3 */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-voxly-text">
              Monitoreo de Chats y Memoria del Cliente
            </h1>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={simulatingTurn}
              onClick={() => void handleSimulateIncoming("AUDIO_WHISPER")}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-voxly-border bg-voxly-surface px-3 py-2 text-xs font-bold text-voxly-text shadow-sm transition hover:border-[#007BFF] disabled:opacity-50"
            >
              <span>Probar Audio Whisper + Voz IA</span>
            </button>
            <button
              type="button"
              disabled={simulatingTurn}
              onClick={() => void handleSimulateIncoming("CARTA_PDF")}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-voxly-border bg-voxly-surface px-3 py-2 text-xs font-bold text-voxly-text shadow-sm transition hover:border-[#007BFF] disabled:opacity-50"
            >
              <span>Probar Envío Carta PDF</span>
            </button>
            <button
              type="button"
              disabled={simulatingTurn}
              onClick={() => void handleSimulateIncoming("GPS_PIN")}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-voxly-border bg-voxly-surface px-3 py-2 text-xs font-bold text-voxly-text shadow-sm transition hover:border-[#007BFF] disabled:opacity-50"
            >
              <span>Probar Pin GPS</span>
            </button>
          </div>
        </div>

        {statusToast && (
          <div className="rounded-2xl border border-[#007BFF]/40 bg-[#007BFF]/10 px-4 py-2.5 text-xs font-semibold text-[#007BFF]">
            {statusToast}
          </div>
        )}

        {/* Layout Desktop 3 Columnas (Opción 1) + Mobile-First 375px */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* COLUMNA 1: CONVERSACIONES ACTIVAS */}
          <section
            data-tour="chats-lista"
            className={`voxly-widget flex flex-col rounded-3xl border border-voxly-border bg-voxly-surface p-4 shadow-sm lg:col-span-4 ${
              mobileScreen === "chat" ? "hidden lg:flex" : "flex"
            }`}
          >
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-voxly-text">
                  Conversaciones Activas
                </h2>
                <span className="rounded-full bg-[#007BFF]/15 px-2.5 py-0.5 font-mono text-xs font-bold text-[#007BFF]">
                  {conversaciones.length}
                </span>
              </div>

              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar por nombre o teléfono..."
                className="w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3.5 py-2.5 text-xs text-voxly-text placeholder:text-voxly-muted focus:border-[#007BFF] focus:outline-none"
              />

              {/* Filtros rápidos: Todas | IA Activa | Pausado | Requiere Humano */}
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 lg:grid-cols-2">
                {(
                  [
                    { key: "TODAS", label: "Todas" },
                    { key: "IA_ACTIVA", label: "IA Activa" },
                    { key: "PAUSADO", label: "Pausado" },
                    { key: "REQUIERE_HUMANO", label: "Requiere Humano" }
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setFilterMode(tab.key)}
                    className={`min-h-[36px] rounded-xl px-2.5 py-1.5 text-[11px] font-bold transition ${
                      filterMode === tab.key
                        ? "bg-[#007BFF] text-white"
                        : "border border-voxly-border bg-voxly-elevated text-voxly-muted hover:text-voxly-text"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-4 max-h-[62dvh] flex-1 space-y-2 overflow-y-auto pr-1">
              {loadingList ? (
                <p className="py-8 text-center text-xs text-voxly-muted">
                  Cargando conversaciones...
                </p>
              ) : conversaciones.length === 0 ? (
                <p className="py-8 text-center text-xs text-voxly-muted">
                  No hay conversaciones que coincidan con el filtro actual.
                </p>
              ) : (
                conversaciones.map((conv) => {
                  const isSelected = conv.id === selectedConvId;
                  return (
                    <button
                      key={conv.id}
                      type="button"
                      onClick={() => {
                        setSelectedConvId(conv.id);
                        setMobileScreen("chat");
                      }}
                      className={`w-full rounded-2xl border p-3.5 text-left transition ${
                        isSelected
                          ? "border-[#007BFF] bg-[#007BFF]/10"
                          : "border-voxly-border bg-voxly-elevated hover:border-[#007BFF]/40"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-xs font-extrabold text-voxly-text">
                            {conv.cliente.nombre}
                          </p>
                          <p className="font-mono text-[11px] text-voxly-muted">
                            {conv.cliente.telefono}
                          </p>
                        </div>

                        <div className="flex flex-col items-end gap-1">
                          {conv.botPausado ? (
                            <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-400">
                              Pausado
                            </span>
                          ) : (
                            <span className="rounded-full bg-[#2CEAA3]/20 px-2 py-0.5 text-[10px] font-bold text-[#2CEAA3]">
                              IA Activa
                            </span>
                          )}
                          {conv.requiereAtencionHumana && (
                            <span className="rounded-full bg-rose-500/20 px-2 py-0.5 text-[9px] font-extrabold text-rose-400">
                              Requiere Humano
                            </span>
                          )}
                        </div>
                      </div>

                      {conv.ultimoMensaje && (
                        <p className="mt-2 line-clamp-2 text-[11px] text-voxly-muted">
                          {conv.ultimoMensaje.tipo === "AUDIO"
                            ? "[Nota de voz] "
                            : conv.ultimoMensaje.tipo === "DOCUMENTO"
                              ? "[Carta PDF] "
                              : conv.ultimoMensaje.tipo === "UBICACION"
                                ? "[Ubicación GPS] "
                                : ""}
                          {conv.ultimoMensaje.contenidoTexto}
                        </p>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </section>

          {/* COLUMNA 2: CHAT EN VIVO POR WEBSOCKETS */}
          <section
            data-tour="chats-conversacion"
            className={`voxly-widget flex min-h-[68dvh] flex-col justify-between rounded-3xl border border-voxly-border bg-voxly-surface p-4 shadow-sm lg:col-span-5 ${
              mobileScreen === "list" ? "hidden lg:flex" : "flex"
            }`}
          >
            {!chatDetail ? (
              <div className="flex flex-1 items-center justify-center p-8 text-center text-xs text-voxly-muted">
                Seleccioná una conversación de la lista para ver el chat en
                tiempo real.
              </div>
            ) : (
              <>
                {/* Cabecera Fija del Chat con Botón Pausar IA / Tomar Control */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-voxly-border pb-3">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setMobileScreen("list")}
                      className="inline-flex h-9 items-center rounded-xl border border-voxly-border bg-voxly-elevated px-2.5 text-xs font-bold text-voxly-text lg:hidden"
                    >
                      ← Chats
                    </button>
                    <div>
                      <div className="flex items-center gap-2">
                        <h2 className="text-sm font-extrabold text-voxly-text">
                          {chatDetail.cliente.nombre}
                        </h2>
                        <span className="rounded bg-[#2CEAA3]/15 px-2 py-0.5 text-[10px] font-bold text-[#2CEAA3]">
                          WHATSAPP
                        </span>
                      </div>
                      <p className="font-mono text-[11px] text-voxly-muted">
                        {chatDetail.cliente.telefono}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <WhatsAppChatButton telefono={chatDetail.cliente.telefono} />

                    <button
                      type="button"
                      onClick={() => setShowMobileMemoryDrawer(true)}
                      className="inline-flex min-h-[40px] items-center rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-1.5 text-[11px] font-bold text-voxly-text lg:hidden"
                    >
                      Ver Memoria / GPS / RUC
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleTogglePauseBot()}
                      className={`inline-flex min-h-[42px] items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-extrabold shadow-sm transition active:scale-[0.98] ${
                        chatDetail.botPausado
                          ? "bg-amber-500 text-slate-950 hover:bg-amber-400"
                          : "bg-[#007BFF] text-white hover:bg-[#0069D9]"
                      }`}
                    >
                      <span>
                        {chatDetail.botPausado
                          ? `Reactivar IA (${formatRemainingPauseTime(
                              chatDetail.botPausadoHasta
                            )})`
                          : "Pausar IA / Tomar Control"}
                      </span>
                    </button>
                  </div>
                </div>

                {/* Lista de Burbujas en Tiempo Real */}
                <div className="my-3 max-h-[52dvh] flex-1 space-y-3 overflow-y-auto pr-1">
                  {chatDetail.mensajes.map((msg) => {
                    const isIncoming = msg.direccion === "ENTRANTE";
                    const isHuman = msg.direccion === "SALIENTE_HUMANO";

                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${
                          isIncoming ? "items-start" : "items-end"
                        }`}
                      >
                        <div
                          className={`max-w-[88%] rounded-2xl px-4 py-3 text-xs shadow-sm ${
                            isIncoming
                              ? "border border-voxly-border bg-voxly-elevated text-voxly-text"
                              : isHuman
                                ? "bg-amber-500/20 border border-amber-500/40 text-voxly-text"
                                : "bg-[#007BFF] text-white"
                          }`}
                        >
                          <div className="mb-1 flex items-center justify-between gap-3 text-[10px] opacity-80">
                            <span className="font-bold uppercase">
                              {isIncoming
                                ? "Cliente"
                                : isHuman
                                  ? "Operador Humano"
                                  : "Asistente IA Voxly"}
                            </span>
                            <span className="font-mono">
                              {new Date(msg.createdAt).toLocaleTimeString(
                                "es-PY",
                                {
                                  hour: "2-digit",
                                  minute: "2-digit"
                                }
                              )}
                            </span>
                          </div>

                          {/* 1. Burbuja de Nota de Voz + Onda Visual + Transcripción Whisper */}
                          {msg.tipo === "AUDIO" && (
                            <div className="space-y-2">
                              <div className="flex items-center gap-2.5 rounded-xl bg-black/15 px-3 py-2">
                                <button
                                  type="button"
                                  onClick={() => handlePlayAudioBubble(msg)}
                                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white text-[#007BFF] shadow"
                                >
                                  {playingAudioId === msg.id ? "■" : "▶"}
                                </button>
                                <div className="flex flex-1 items-center gap-1">
                                  {[12, 22, 16, 26, 18, 24, 14, 20, 15, 22].map(
                                    (h, idx) => (
                                      <span
                                        key={idx}
                                        style={{ height: `${h}px` }}
                                        className={`w-1 rounded-full ${
                                          playingAudioId === msg.id
                                            ? "animate-pulse bg-[#2CEAA3]"
                                            : "bg-current opacity-60"
                                        }`}
                                      />
                                    )
                                  )}
                                </div>
                                <span className="font-mono text-[10px] font-bold">
                                  Nota de Voz
                                </span>
                              </div>
                              <p className="leading-relaxed">
                                <strong className="opacity-85">
                                  Transcripción Whisper:{" "}
                                </strong>
                                {msg.transcripcion ?? msg.contenidoTexto}
                              </p>
                            </div>
                          )}

                          {/* 2. Burbuja de Documento PDF de Carta */}
                          {msg.tipo === "DOCUMENTO" && (
                            <div className="flex items-center justify-between gap-3 rounded-xl bg-black/15 p-3">
                              <div>
                                <p className="font-mono text-xs font-extrabold">
                                  {msg.contenidoTexto ?? "Menu_Oficial.pdf"}
                                </p>
                                <p className="text-[10px] opacity-80">
                                  Documento PDF • Carta Oficial enviada al
                                  cliente
                                </p>
                              </div>
                              {resolverUrlArchivo(msg.mediaUrl) &&
                              !msg.mediaUrl?.startsWith("data:") ? (
                                <a
                                  href={resolverUrlArchivo(msg.mediaUrl) ?? undefined}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="rounded-lg bg-white/20 px-2.5 py-1 text-[10px] font-bold hover:bg-white/30"
                                >
                                  Ver PDF
                                </a>
                              ) : (
                                <span className="rounded-lg bg-white/20 px-2.5 py-1 font-mono text-[10px] font-bold">
                                  PDF
                                </span>
                              )}
                            </div>
                          )}

                          {/* 3. Burbuja de Pin GPS */}
                          {msg.tipo === "UBICACION" && (
                            <div className="space-y-2">
                              <p className="font-semibold">
                                Ubicación GPS compartida por el cliente
                              </p>
                              {typeof msg.lat === "number" &&
                                typeof msg.lng === "number" && (
                                  <a
                                    href={`https://www.google.com/maps?q=${msg.lat},${msg.lng}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1.5 rounded-xl bg-black/20 px-3 py-1.5 font-mono text-[11px] font-bold underline"
                                  >
                                    Ver Pin ({msg.lat.toFixed(5)},{" "}
                                    {msg.lng.toFixed(5)}) en Google Maps
                                  </a>
                                )}
                            </div>
                          )}

                          {/* 4. Burbuja de Texto Humano Limpio */}
                          {msg.tipo === "TEXTO" && (
                            <p className="whitespace-pre-line leading-relaxed">
                              {msg.contenidoTexto}
                            </p>
                          )}
                        </div>
                      </div>
                    );
                  })}
                  <div ref={messagesEndRef} />
                </div>

                {/* Caja Inferior de Respuesta Humana Directa */}
                <form
                  onSubmit={(e) => void handleSendHumanMessage(e)}
                  className="flex items-center gap-2 border-t border-voxly-border pt-3"
                >
                  <input
                    type="text"
                    value={humanInputText}
                    onChange={(e) => setHumanInputText(e.target.value)}
                    placeholder="Escribir mensaje directo al cliente (pausa automáticamente la IA por 2h)..."
                    className="min-h-[44px] flex-1 rounded-xl border border-voxly-border bg-voxly-elevated px-3.5 py-2 text-xs text-voxly-text placeholder:text-voxly-muted focus:border-[#007BFF] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={sendingHumanMsg || !humanInputText.trim()}
                    className="min-h-[44px] shrink-0 rounded-xl bg-[#007BFF] px-4 py-2 text-xs font-extrabold text-white shadow-sm transition hover:bg-[#0069D9] disabled:opacity-50"
                  >
                    Enviar
                  </button>
                </form>
              </>
            )}
          </section>

          {/* COLUMNA 3: MEMORIA DEL CLIENTE (Desktop) */}
          <aside data-tour="chats-memoria" className="voxly-widget hidden rounded-3xl border border-voxly-border bg-voxly-surface p-4 shadow-sm lg:col-span-3 lg:block">
            <h2 className="mb-3 text-sm font-bold text-voxly-text">
              Memoria del Cliente
            </h2>
            {renderMemoryPanel()}
          </aside>
        </div>

        {/* Drawer Móvil Deslizable para Memoria / GPS / RUC (375px Mobile-First) */}
        {showMobileMemoryDrawer && (
          <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-3 lg:hidden">
            <div className="max-h-[85dvh] w-full max-w-md overflow-y-auto rounded-3xl border border-voxly-border bg-voxly-surface p-5 shadow-2xl">
              <div className="mb-4 flex items-center justify-between">
                <h3 className="text-sm font-extrabold text-voxly-text">
                  Memoria del Cliente • GPS y RUC
                </h3>
                <button
                  type="button"
                  onClick={() => setShowMobileMemoryDrawer(false)}
                  className="rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-1.5 text-xs font-bold text-voxly-text"
                >
                  Cerrar
                </button>
              </div>
              {renderMemoryPanel()}
            </div>
          </div>
        )}
      </div>
    </TenantNavSidebar>
  );
}

export default function ChatsMonitorPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[100dvh] items-center justify-center bg-[#0B0F19] text-white">
          <div className="h-7 w-7 animate-spin rounded-full border-2 border-white/20 border-t-[#007BFF]" />
        </div>
      }
    >
      <ChatsMonitorContent />
    </Suspense>
  );
}
