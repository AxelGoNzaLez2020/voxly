"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  DEFAULT_PLANES_CONFIG_VOZ,
  formatUsdCents,
  montoCuotaInstalacionCents,
  revisarCorreoGoogle,
  type PlanCapacidadVozConfig,
  type ProveedorTelefonia
} from "@voxly/logica";
import { PlanComercialEditor } from "./PlanComercialEditor";
import { TelefonoParaguayInput } from "./TelefonoParaguayInput";
import { UsdAmountInput } from "./UsdAmountInput";
import { UsoConsumoPanel } from "./UsoConsumoPanel";
import { ValorSegunPlan } from "./ValorSegunPlan";
import { PagosPanel } from "./PagosPanel";
import { VoxlyLogo } from "./VoxlyLogo";
import { ChatBotSimulator } from "./ChatBotSimulator";
import { API_BASE_URL } from "../lib/session";
import {
  formatCallStatusLabel,
  formatChannelModeLabel,
  formatDateTimePy,
  formatPlanLabel,
  formatRoleLabel
} from "../lib/formatters";
import { AdminVoiceCatalogPanel } from "./AdminVoiceCatalogPanel";
import { OrgLogoUploader } from "./OrgLogoUploader";

export type AdminModuleKey =
  | "resumen"
  | "empresas"
  | "pagos"
  | "canales"
  | "bots_planes"
  | "consumo"
  | "sistema"
  | "terminos"
  | "soporte";

type PlanOption = "ESENCIAL" | "PRO" | "ENTERPRISE";
type ConceptoPago =
  | "SETUP_INICIAL"
  | "MENSUALIDAD"
  | "SUCURSAL_EXTRA"
  | "EXCEDENTE_MINUTOS"
  | "VOZ_PERSONALIZADA"
  | "EXCEDENTE_CHAT"
  | "LINEA_EXTRA";
type EstadoPago = "PENDIENTE" | "PAGADO" | "VENCIDO" | "ANULADO";
type MetodoPago = "TRANSFERENCIA" | "EFECTIVO" | "TARJETA" | "OTRO";

interface SucursalAdminItem {
  readonly id: string;
  readonly nombre: string;
  readonly ciudad: string | null;
  readonly direccion: string | null;
  readonly telefonoLocal: string | null;
  readonly telefonoEmergencia: string | null;
  readonly esCasaMatriz: boolean;
  readonly evolutionInstance: string | null;
  readonly maskedToken: string | null;
  readonly whatsappConectado: boolean;
  readonly whatsappEstado?: WhatsAppUiStatus;
  readonly whatsappError?: string | null;
  readonly whatsappNumero?: string | null;
  readonly vapiAssistantId: string | null;
  readonly vapiPhoneNumberId?: string | null;
  readonly telefonoVozIa?: string | null;
  readonly elevenlabsVoiceId: string | null;
  readonly usaVozPersonalizadaSucursal?: boolean;
  readonly vozPersonalizadaNombre?: string | null;
  readonly botWhatsappActivo?: boolean;
  readonly saludoWhatsappPersonalizado?: string | null;
  readonly notifWhatsappPedidos?: boolean;
  readonly notifWhatsappReservas?: boolean;
  readonly botVozActivo?: boolean;
  readonly saludoVozPersonalizado?: string | null;
  readonly despedidaVozPersonalizada?: string | null;
  readonly puentePdfEnLlamada?: boolean;
  readonly puenteGpsEnLlamada?: boolean;
  readonly puenteResumenAliasWhatsapp?: boolean;
  readonly menuPdfUrl?: string | null;
  readonly aceptaDelivery?: boolean;
  readonly aceptaRetiro?: boolean;
  readonly emiteFacturaRuc?: boolean;
  readonly datosTransferencia?: string | null;
  readonly aceptaReservas?: boolean;
  readonly productosCount?: number;
  readonly zonasCount?: number;
  readonly activo: boolean;
}

interface UsuarioTenantItem {
  readonly id: string;
  readonly email: string;
  readonly nombre: string;
  readonly rol: "SUPER_ADMIN" | "DUENO" | "ENCARGADO";
  readonly activo: boolean;
  readonly sucursalId: string | null;
  readonly ultimoAccesoAt: string | null;
}

interface OrganizacionAdminItem {
  readonly id: string;
  readonly nombre: string;
  readonly slug: string;
  readonly rubro: string;
  readonly rucEmpresa: string | null;
  readonly telefonoContacto: string;
  readonly moneda: string;
  readonly zonaHoraria: string;
  readonly modoCanales: "POR_SUCURSAL" | "CENTRALIZADO";
  readonly plan: PlanOption;
  /** Lo que rige hoy: el del plan o el personalizado. */
  readonly precioMensual: number;
  readonly precioPersonalizado?: boolean;
  readonly diaVencimiento: number;
  readonly limiteMinutosVoz: number;
  readonly minutosPersonalizados?: boolean;
  readonly limiteConversaciones?: number;
  readonly conversacionesPersonalizadas?: boolean;
  readonly minutosVozUsadosMes: number;
  readonly quotaPorcentaje: number;
  readonly quotaNivel: "NORMAL" | "ALERTA_80" | "LIMITE_100";
  readonly activo: boolean;
  readonly notasInternas: string | null;
  readonly logoUrl?: string | null;
  readonly usaVozPersonalizada?: boolean;
  readonly costoAddonVoz?: number;
  readonly elevenlabsVoiceIdOrg?: string | null;
  readonly modoAudioWhatsapp?: "SOLO_TEXTO" | "ESPEJO_AUDIO" | "SIEMPRE_AUDIO";
  readonly nivelFormalidad?:
    | "FORMAL_EJECUTIVO"
    | "PROFESIONAL_CERCANO"
    | "CERCANO_LOCAL";
  readonly nivelEmojis?: "NINGUNO" | "MINIMO";
  readonly nombreAsistente?: string | null;
  readonly ritmoHumanoSeg?: number;
  readonly habilitarVozTelefonica?: boolean | null;
  readonly maxLlamadasSimultaneas?: number | null;
  readonly politicaExcesoMinutos?:
    | "DESVIAR_HUMANO"
    | "PERMITIR_Y_COBRAR_EXCEDENTE";
  readonly politicaDesbordeConcurrencia?:
    | "DESVIAR_HUMANO"
    | "RECHAZAR_OCUPADO";
  readonly estadoPago: "AL_DIA" | "PENDIENTE" | "VENCIDO";
  readonly dueno: {
    readonly id: string;
    readonly email: string;
    readonly nombre: string;
    readonly activo: boolean;
  } | null;
  readonly sucursales: readonly SucursalAdminItem[];
  readonly usuarios: readonly UsuarioTenantItem[];
  readonly createdAt: string;
}

const ESTADO_PAGO_UI: Record<
  OrganizacionAdminItem["estadoPago"],
  { readonly texto: string; readonly clase: string }
> = {
  AL_DIA: { texto: "Pagos al día", clase: "bg-[#2CEAA3]/15 text-[#2CEAA3]" },
  PENDIENTE: { texto: "Pago pendiente", clase: "bg-amber-400/15 text-amber-500" },
  VENCIDO: { texto: "Pago vencido", clase: "bg-red-500/15 text-red-500" }
};

interface ResumenSaaSData {
  readonly periodoActual: string;
  readonly kpis: {
    readonly empresasActivas: number;
    readonly empresasSuspendidas: number;
    readonly totalEmpresas: number;
    readonly totalSucursales: number;
    readonly sucursalesActivas: number;
    readonly mrrEstimadoCents: number;
    readonly recaudadoMesCents: number;
    readonly pendienteMesCents: number;
    readonly vencidoMesCents: number;
    readonly whatsappsConectados: number;
    readonly alertasConsumoCount: number;
  };
  readonly alertasConsumoVoz: ReadonlyArray<{
    readonly organizacionId: string;
    readonly nombre: string;
    readonly plan: string;
    readonly usados: number;
    readonly limite: number;
    readonly porcentaje: number;
    readonly nivel: "NORMAL" | "ALERTA_80" | "LIMITE_100";
  }>;
  readonly alertasPrioritarias: ReadonlyArray<{
    readonly id: string;
    readonly tipo: "PAGO_PENDIENTE" | "WHATSAPP_DESCONECTADO" | "CUOTA_VOZ";
    readonly organizacionId: string;
    readonly organizacionNombre: string;
    readonly mensaje: string;
  }>;
}

interface PagoSaaSItem {
  readonly id: string;
  readonly organizacionId: string;
  readonly organizacionNombre: string;
  readonly organizacionPlan: string;
  readonly organizacionActiva: boolean;
  readonly concepto: ConceptoPago;
  readonly periodoMes: string;
  readonly monto: number;
  readonly moneda: string;
  readonly estado: EstadoPago;
  readonly metodoPago: MetodoPago | null;
  readonly comprobanteRef: string | null;
  readonly fechaVencimiento: string;
  readonly fechaPago: string | null;
  readonly registradoPor: string;
  readonly notas: string | null;
  readonly createdAt: string;
}

interface SistemaSaludData {
  readonly salud: {
    readonly postgresql: "OK" | "ERROR";
    readonly redis: "OK" | "ERROR";
    readonly evolutionApi: "OK" | "STANDBY";
    readonly timestamp: string;
  };
  readonly auditLogs: ReadonlyArray<{
    readonly id: string;
    readonly accion: string;
    readonly actorEmail: string;
    readonly actorNombre: string;
    readonly organizacionNombre: string;
    readonly detalle: Record<string, unknown>;
    readonly ip: string | null;
    readonly createdAt: string;
  }>;
}

interface QrModalState {
  readonly sucursalId: string;
  readonly sucursalNombre: string;
  readonly organizacionNombre: string;
  readonly instanceName: string | null;
  readonly connectionStatus: WhatsAppUiStatus;
  readonly qrBase64: string | null;
  readonly maskedToken: string | null;
  readonly errorMessage: string | null;
}

type WhatsAppUiStatus = "CONECTADO" | "PENDIENTE_QR" | "DESCONECTADO" | "ERROR";

interface ConfigGlobalVozAdmin {
  readonly id: string;
  readonly proveedorTelefonia: ProveedorTelefonia;
  readonly vozPredeterminadaNombre: string;
  readonly vozPredeterminadaProviderId: string;
  readonly vozEstabilidad: number;
  readonly vozSimilitud: number;
  readonly vozVelocidad: number;
  readonly planesConfig: Record<PlanOption, PlanCapacidadVozConfig>;
  readonly missingTelephonyKeys: readonly string[];
  readonly updatedAt: string;
}

interface BotDiagnosticoData {
  readonly sucursalId: string;
  readonly sucursalNombre: string;
  readonly organizacionNombre: string;
  readonly postgresOk: boolean;
  readonly redisOk: boolean;
  readonly openaiConfigurado: boolean;
  readonly elevenLabsConfigurado: boolean;
  readonly vozOficialConfigurada: boolean;
  readonly vapiConfigurado: boolean;
  readonly whatsappConectado: boolean;
  readonly whatsappEstado?: WhatsAppUiStatus;
  readonly whatsappError?: string | null;
  readonly webhookSincronizado: boolean;
  readonly menuEnRedis: {
    readonly activo: boolean;
    readonly cantidadPlatos: number;
  };
  readonly pdfMenuCargado: boolean;
  readonly googleCalendarConectado: boolean;
  readonly horariosYTransferenciaCargados: boolean;
  readonly zonasDeliveryCount: number;
  readonly timestamp: string;
}

interface CallSimulationResult {
  readonly escenario: string;
  readonly llamadaId: string | null;
  readonly providerCallId: string;
  readonly estadoFinal: string;
  readonly accionAdmision: string;
  readonly telefonoDesvio: string | null;
  readonly vozUtilizada: string;
  readonly detalle: string;
}

/* ==========================================================================
   ICONOGRAFÍA 100% VECTORIAL SVG (CERO EMOJIS)
   ========================================================================== */
function SvgIcon({
  name,
  className = "h-5 w-5"
}: {
  readonly name:
    | "resumen"
    | "empresas"
    | "pagos"
    | "canales"
    | "bots_planes"
    | "consumo"
    | "sistema"
    | "terminos"
    | "soporte"
    | "plus"
    | "close"
    | "check"
    | "branch"
    | "alert"
    | "logout"
    | "sun"
    | "moon"
    | "refresh"
    | "arrow-left";
  readonly className?: string;
}) {
  switch (name) {
    case "terminos":
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <polyline points="14 2 14 8 20 8" />
          <line x1="16" y1="13" x2="8" y2="13" />
          <line x1="16" y1="17" x2="8" y2="17" />
        </svg>
      );
    case "soporte":
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M3 18v-6a9 9 0 0 1 18 0v6" />
          <path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z" />
        </svg>
      );
    case "resumen":
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <rect x="3" y="3" width="7" height="9" rx="1.5" />
          <rect x="14" y="3" width="7" height="5" rx="1.5" />
          <rect x="14" y="12" width="7" height="9" rx="1.5" />
          <rect x="3" y="16" width="7" height="5" rx="1.5" />
        </svg>
      );
    case "empresas":
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M3 21h18M5 21V7l8-4v18M19 21V11l-6-4" />
          <path d="M9 9v.01M9 13v.01M9 17v.01" />
        </svg>
      );
    case "pagos":
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <rect x="2" y="5" width="20" height="14" rx="2" />
          <line x1="2" y1="10" x2="22" y2="10" />
        </svg>
      );
    case "canales":
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
        </svg>
      );
    case "bots_planes":
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <rect x="4" y="8" width="16" height="12" rx="3" />
          <path d="M12 4v4" />
          <circle cx="12" cy="3" r="1" />
          <path d="M9 14h.01M15 14h.01" strokeLinecap="round" strokeWidth="2.5" />
          <path d="M9.5 17h5" strokeLinecap="round" />
        </svg>
      );
    case "consumo":
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M12 2v20M17 5v14M7 8v8M22 11v2M2 11v2" strokeLinecap="round" />
        </svg>
      );
    case "sistema":
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
        </svg>
      );
    case "plus":
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
          <line x1="12" y1="5" x2="12" y2="19" />
          <line x1="5" y1="12" x2="19" y2="12" />
        </svg>
      );
    case "close":
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <line x1="18" y1="6" x2="6" y2="18" />
          <line x1="6" y1="6" x2="18" y2="18" />
        </svg>
      );
    case "check":
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
          <polyline points="20 6 9 17 4 12" />
        </svg>
      );
    case "branch":
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <line x1="6" y1="3" x2="6" y2="15" />
          <circle cx="18" cy="6" r="3" />
          <circle cx="6" cy="18" r="3" />
          <path d="M18 9a9 9 0 0 1-9 9" />
        </svg>
      );
    case "alert":
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
          <line x1="12" y1="9" x2="12" y2="13" />
          <line x1="12" y1="17" x2="12.01" y2="17" />
        </svg>
      );
    case "logout":
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
          <polyline points="16 17 21 12 16 7" />
          <line x1="21" y1="12" x2="9" y2="12" />
        </svg>
      );
    case "sun":
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="12" cy="12" r="4" />
          <line x1="12" y1="2" x2="12" y2="4" />
          <line x1="12" y1="20" x2="12" y2="22" />
          <line x1="4.93" y1="4.93" x2="6.34" y2="6.34" />
          <line x1="17.66" y1="17.66" x2="19.07" y2="19.07" />
          <line x1="2" y1="12" x2="4" y2="12" />
          <line x1="20" y1="12" x2="22" y2="12" />
          <line x1="4.93" y1="19.07" x2="6.34" y2="17.66" />
          <line x1="17.66" y1="6.34" x2="19.07" y2="4.93" />
        </svg>
      );
    case "moon":
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
        </svg>
      );
    case "refresh":
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <polyline points="23 4 23 10 17 10" />
          <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
        </svg>
      );
    case "arrow-left":
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <line x1="19" y1="12" x2="5" y2="12" />
          <polyline points="12 19 5 12 12 5" />
        </svg>
      );
  }
}

const NAV_MODULES: ReadonlyArray<{
  readonly key: AdminModuleKey;
  readonly label: string;
  readonly shortLabel: string;
}> = [
  { key: "resumen", label: "Resumen SaaS", shortLabel: "Resumen" },
  {
    key: "empresas",
    label: "Restaurantes y Sucursales",
    shortLabel: "Locales"
  },
  {
    key: "pagos",
    label: "Cobros y Pagos",
    shortLabel: "Pagos"
  },
  {
    key: "canales",
    label: "Canales",
    shortLabel: "Canales"
  },
  {
    key: "bots_planes",
    label: "Bots, Voces y Planes",
    shortLabel: "Bots"
  },
  {
    key: "consumo",
    label: "Consumo y Ganancias",
    shortLabel: "Consumo"
  },
  {
    key: "sistema",
    label: "Auditoría y Salud",
    shortLabel: "Sistema"
  },
  {
    key: "terminos",
    label: "Términos de Uso",
    shortLabel: "Términos"
  },
  {
    key: "soporte",
    label: "Soporte Técnico",
    shortLabel: "Soporte"
  }
];

function stripParentheses(text: string): string {
  return text.replace(/[()]/g, "");
}

export function DeveloperHqApp({
  initialModule = "resumen",
  initialOrgId = null
}: {
  readonly initialModule?: AdminModuleKey;
  readonly initialOrgId?: string | null;
}) {
  const router = useRouter();
  const [activeModule, setActiveModule] = useState<AdminModuleKey>(initialModule);
  const [selectedOrgId, setSelectedOrgId] = useState<string | null>(initialOrgId);
  const [adminEmail, setAdminEmail] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(true);
  const [fetchError, setFetchError] = useState<string | null>(null);

  // Modo Visual Dual: Modo Híbrido Claro por defecto vs Modo Oscuro
  const [isLightMode, setIsLightMode] = useState<boolean>(true);

  const [resumen, setResumen] = useState<ResumenSaaSData | null>(null);
  const [organizaciones, setOrganizaciones] = useState<OrganizacionAdminItem[]>([]);
  const [pagos, setPagos] = useState<PagoSaaSItem[]>([]);
  const [sistema, setSistema] = useState<SistemaSaludData | null>(null);

  const [searchRestaurante, setSearchRestaurante] = useState("");
  const [filterPlan, setFilterPlan] = useState<string>("ALL");

  // Fase 3 & Fase 4: Setup de Identidad, Voz Oficial/Personalizada, Concurrencia y Planes en /admin
  const [botSetupStatus, setBotSetupStatus] = useState<string | null>(null);
  const [previewingVoice, setPreviewingVoice] = useState(false);
  const [voicePreviewWarning, setVoicePreviewWarning] = useState<string | null>(
    null
  );
  const [globalVoiceCfg, setGlobalVoiceCfg] =
    useState<ConfigGlobalVozAdmin | null>(null);
  const [globalVoiceDraft, setGlobalVoiceDraft] = useState<{
    proveedorTelefonia: ProveedorTelefonia;
    vozPredeterminadaNombre: string;
    vozPredeterminadaProviderId: string;
    vozEstabilidad: number;
    vozSimilitud: number;
    vozVelocidad: number;
    planesConfig: Record<PlanOption, PlanCapacidadVozConfig>;
  }>({
    proveedorTelefonia: "VAPI",
    vozPredeterminadaNombre: "Voz Oficial Voxly",
    vozPredeterminadaProviderId: "",
    vozEstabilidad: 0.55,
    vozSimilitud: 0.78,
    vozVelocidad: 1.0,
    planesConfig: {
      ESENCIAL: { ...DEFAULT_PLANES_CONFIG_VOZ.ESENCIAL },
      PRO: { ...DEFAULT_PLANES_CONFIG_VOZ.PRO },
      ENTERPRISE: { ...DEFAULT_PLANES_CONFIG_VOZ.ENTERPRISE }
    }
  });
  const [savingGlobalVoice, setSavingGlobalVoice] = useState(false);
  const [globalVoiceFeedback, setGlobalVoiceFeedback] = useState<{
    readonly kind: "ok" | "error";
    readonly text: string;
  } | null>(null);
  const [syncingBranchId, setSyncingBranchId] = useState<string | null>(null);
  const [syncBranchFeedback, setSyncBranchFeedback] = useState<
    Record<
      string,
      {
        readonly kind: "ok" | "warn" | "error";
        readonly text: string;
      }
    >
  >({});

  // Fase 5: Semáforo de Diagnóstico, Auto-Webhook y Laboratorio Local (Chat + Llamadas/Concurrencia)
  const [labBranchId, setLabBranchId] = useState<string>("");
  const [diagnosticoBot, setDiagnosticoBot] =
    useState<BotDiagnosticoData | null>(null);
  const [loadingDiagnostico, setLoadingDiagnostico] = useState(false);
  const [syncingWebhookBranchId, setSyncingWebhookBranchId] = useState<
    string | null
  >(null);
  const [webhookFeedback, setWebhookFeedback] = useState<
    Record<string, { readonly ok: boolean; readonly text: string }>
  >({});
  const [runningCallScenario, setRunningCallScenario] = useState<string | null>(
    null
  );
  const [callSimResult, setCallSimResult] =
    useState<CallSimulationResult | null>(null);
  const [callSimError, setCallSimError] = useState<string | null>(null);

  const loadBranchDiagnostico = useCallback(async (sucursalId: string) => {
    if (!sucursalId) return;
    setLoadingDiagnostico(true);
    try {
      const res = await fetch(
        `${API_BASE_URL}/admin/diagnostico-bot/${encodeURIComponent(sucursalId)}`,
        { credentials: "include" }
      );
      if (res.ok) {
        const json = (await res.json()) as { diagnostico: BotDiagnosticoData };
        setDiagnosticoBot(json.diagnostico);
      }
    } finally {
      setLoadingDiagnostico(false);
    }
  }, []);

  async function handleSyncWhatsappWebhook(sucursalId: string) {
    setSyncingWebhookBranchId(sucursalId);
    try {
      const res = await fetch(
        `${API_BASE_URL}/admin/sucursales/${encodeURIComponent(
          sucursalId
        )}/whatsapp/sync-webhook`,
        {
          method: "POST",
          credentials: "include"
        }
      );
      const json = (await res.json()) as {
        webhook?: { synced: boolean; message: string };
        message?: string;
      };
      if (!res.ok) {
        setWebhookFeedback((prev) => ({
          ...prev,
          [sucursalId]: {
            ok: false,
            text: json.message ?? "No se pudo sincronizar el webhook."
          }
        }));
        return;
      }
      setWebhookFeedback((prev) => ({
        ...prev,
        [sucursalId]: {
          ok: Boolean(json.webhook?.synced),
          text:
            json.webhook?.message ??
            "Webhook sincronizado con Evolution API."
        }
      }));
      if (labBranchId === sucursalId) {
        void loadBranchDiagnostico(sucursalId);
      }
    } catch {
      setWebhookFeedback((prev) => ({
        ...prev,
        [sucursalId]: {
          ok: false,
          text: "Error de red al sincronizar el webhook."
        }
      }));
    } finally {
      setSyncingWebhookBranchId(null);
    }
  }

  async function handleRunCallSimulation(
    sucursalId: string,
    escenario:
      | "LLAMADA_PEDIDO"
      | "LLAMADA_RESERVA"
      | "PRUEBA_CONCURRENCIA_DESBORDE"
  ) {
    setRunningCallScenario(escenario);
    setCallSimError(null);
    try {
      const res = await fetch(`${API_BASE_URL}/admin/simular-llamada`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          sucursalId,
          escenario,
          telefonoCliente: "+595981777888"
        })
      });
      const json = (await res.json()) as CallSimulationResult & {
        message?: string;
      };
      if (!res.ok) {
        setCallSimError(
          json.message ?? "No se pudo ejecutar la simulación de llamada."
        );
        return;
      }
      setCallSimResult(json);
      void loadAllHqData();
    } catch {
      setCallSimError("Error de red al simular la llamada telefónica.");
    } finally {
      setRunningCallScenario(null);
    }
  }

  async function handleSaveGlobalVoiceConfig(e: React.FormEvent) {
    e.preventDefault();
    setSavingGlobalVoice(true);
    setGlobalVoiceFeedback(null);
    try {
      const res = await fetch(`${API_BASE_URL}/admin/configuracion-global-voz`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          proveedor_telefonia: globalVoiceDraft.proveedorTelefonia,
          voz_predeterminada_nombre:
            globalVoiceDraft.vozPredeterminadaNombre.trim() ||
            "Voz Oficial Voxly",
          voz_predeterminada_provider_id:
            globalVoiceDraft.vozPredeterminadaProviderId.trim() || null,
          voz_estabilidad: globalVoiceDraft.vozEstabilidad,
          voz_similitud: globalVoiceDraft.vozSimilitud,
          voz_velocidad: globalVoiceDraft.vozVelocidad,
          planes_config_json: globalVoiceDraft.planesConfig
        })
      });
      const json = (await res.json()) as {
        status?: string;
        message?: string;
      };
      if (!res.ok) {
        setGlobalVoiceFeedback({
          kind: "error",
          text:
            json.message ??
            "No se pudo guardar la configuración global de voz y planes."
        });
        return;
      }
      setGlobalVoiceFeedback({
        kind: "ok",
        text: "Voz y planes guardados. Los restaurantes que siguen el plan ya usan los nuevos precios y límites (también en Consumo y en el próximo cierre de mes)."
      });
      await loadAllHqData();
    } catch {
      setGlobalVoiceFeedback({
        kind: "error",
        text: "Error de red al guardar la configuración global."
      });
    } finally {
      setSavingGlobalVoice(false);
    }
  }

  async function handleUpdateOrgPlanConcurrency(
    orgId: string,
    patch: Record<string, unknown>
  ) {
    setBotSetupStatus(null);
    try {
      const res = await fetch(
        `${API_BASE_URL}/admin/organizaciones/${encodeURIComponent(
          orgId
        )}/plan-voz-concurrencia`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify(patch)
        }
      );
      if (res.ok) {
        setBotSetupStatus(
          "Plan, precio, límites y políticas del restaurante actualizados."
        );
        await loadAllHqData();
      } else {
        setBotSetupStatus(
          "No se pudo actualizar la concurrencia o políticas de la empresa."
        );
      }
    } catch {
      setBotSetupStatus(
        "Error de red al actualizar la concurrencia de llamadas."
      );
    }
  }

  async function handleUpdateBranchBotsAdmin(
    sucursalId: string,
    patch: Record<string, unknown>
  ) {
    setBotSetupStatus(null);
    try {
      const res = await fetch(
        `${API_BASE_URL}/admin/sucursales/${encodeURIComponent(
          sucursalId
        )}/bots-canales`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify(patch)
        }
      );
      if (res.ok) {
        setBotSetupStatus(
          "Infraestructura de Chatbot y Bot de Llamadas guardada para la sucursal."
        );
        await loadAllHqData();
      } else {
        setBotSetupStatus("No se pudo guardar la configuración de la sucursal.");
      }
    } catch {
      setBotSetupStatus("Error de red al guardar la sucursal.");
    }
  }

  async function handleSyncVoiceAssistant(sucursalId: string) {
    setSyncingBranchId(sucursalId);
    try {
      const res = await fetch(
        `${API_BASE_URL}/admin/sucursales/${encodeURIComponent(
          sucursalId
        )}/sincronizar-asistente-voz`,
        {
          method: "POST",
          credentials: "include"
        }
      );
      const json = (await res.json()) as {
        sync?: {
          configured: boolean;
          synced: boolean;
          assistantId?: string | null;
          missingKeys?: readonly string[];
          message?: string;
        };
        vozActivaNombre?: string;
        message?: string;
      };
      if (!res.ok) {
        setSyncBranchFeedback((prev) => ({
          ...prev,
          [sucursalId]: {
            kind: "error",
            text: json.message ?? "Error al sincronizar el asistente de voz."
          }
        }));
        return;
      }

      if (json.sync?.synced) {
        setSyncBranchFeedback((prev) => ({
          ...prev,
          [sucursalId]: {
            kind: "ok",
            text: `Sincronizado en vivo (${json.sync?.assistantId ?? "ID activo"}) con voz "${json.vozActivaNombre ?? "Voz Oficial Voxly"}".`
          }
        }));
        await loadAllHqData();
      } else {
        const missing =
          json.sync?.missingKeys && json.sync.missingKeys.length > 0
            ? ` Falta configurar en .env: ${json.sync.missingKeys.join(", ")}.`
            : "";
        setSyncBranchFeedback((prev) => ({
          ...prev,
          [sucursalId]: {
            kind: "warn",
            text: `${json.sync?.message ?? "Modo Plug-and-Play listo en espera de credenciales."}${missing}`
          }
        }));
      }
    } catch {
      setSyncBranchFeedback((prev) => ({
        ...prev,
        [sucursalId]: {
          kind: "error",
          text: "No se pudo contactar con el backend para sincronizar el asistente."
        }
      }));
    } finally {
      setSyncingBranchId(null);
    }
  }

  async function handleUpdateOrgBotSetup(
    orgId: string,
    patch: Record<string, unknown>
  ) {
    setBotSetupStatus(null);
    try {
      const res = await fetch(
        `${API_BASE_URL}/admin/organizaciones/${encodeURIComponent(
          orgId
        )}/identidad-voz-bot`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify(patch)
        }
      );
      if (res.ok) {
        setBotSetupStatus(
          "Configuración de Identidad, Voz IA y Personalidad del Bot guardada en vivo."
        );
        await loadAllHqData();
      }
    } catch {
      setBotSetupStatus("No se pudo actualizar la configuración del bot.");
    }
  }

  async function handlePlayVoicePreview(voiceId?: string | null) {
    setPreviewingVoice(true);
    setVoicePreviewWarning(null);
    try {
      const res = await fetch(`${API_BASE_URL}/admin/voces/preview`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          voice_id: voiceId || null,
          sample_text:
            "Buenas noches, bienvenido a nuestro restaurante. Contame qué te gustaría pedir hoy y te lo preparamos enseguida."
        })
      });
      if (res.ok) {
        const json = (await res.json()) as {
          audioBase64: string;
          warningMessage: string | null;
        };
        if (json.warningMessage) {
          setVoicePreviewWarning(json.warningMessage);
        }
        if (json.audioBase64) {
          const audio = new Audio(json.audioBase64);
          void audio.play();
        }
      }
    } finally {
      setPreviewingVoice(false);
    }
  }

  // Modal 1: Nuevo Restaurante
  const [showCreateOrgModal, setShowCreateOrgModal] = useState(false);
  const [creatingOrg, setCreatingOrg] = useState(false);
  const [orgForm, setOrgForm] = useState({
    nombre: "",
    rubro: "GASTRONOMIA" as const,
    telefono_contacto: "",
    plan: "PRO" as PlanOption,
    precio_mensual: DEFAULT_PLANES_CONFIG_VOZ.PRO.precioMensualCents,
    instalacion_total: DEFAULT_PLANES_CONFIG_VOZ.PRO.instalacionCents,
    instalacion_cuotas: DEFAULT_PLANES_CONFIG_VOZ.PRO.cuotasInstalacion,
    // Si ya pagó la primera cuota de la instalación al darlo de alta
    estado_setup: "PENDIENTE" as "PENDIENTE" | "PAGADO",
    dia_vencimiento: 5,
    limite_minutos_voz: DEFAULT_PLANES_CONFIG_VOZ.PRO.minutosIncluidos,
    sucursal_nombre: "",
    sucursal_ciudad: "Asunción",
    nombre_dueno: "",
    email_dueno: "",
  });
  const [orgFormError, setOrgFormError] = useState<string | null>(null);

  // Modal 2: Agregar Sucursal
  const [branchModalOrg, setBranchModalOrg] =
    useState<OrganizacionAdminItem | null>(null);
  const [newBranchForm, setNewBranchForm] = useState({
    nombre: "",
    ciudad: "Asunción",
    direccion: "",
    telefono_local: "+595981",
    telefono_emergencia: "+595981"
  });

  // Modal 3: Autorizar Dueño / Encargado
  const [welcomeNotice, setWelcomeNotice] = useState<{
    kind: "ok" | "warn" | "error";
    text: string;
  } | null>(null);
  const [resendingWelcomeId, setResendingWelcomeId] = useState<string | null>(
    null
  );

  function describirCorreoBienvenida(
    resultado: string | undefined,
    email: string
  ): { kind: "ok" | "warn" | "error"; text: string } | null {
    if (resultado === "ENVIADO")
      return { kind: "ok", text: `Correo de bienvenida enviado a ${email}.` };
    if (resultado === "NO_CONFIGURADO")
      return {
        kind: "warn",
        text: "El correo de bienvenida no se envió: falta configurar SMTP_USER y SMTP_PASS en el servidor."
      };
    if (resultado === "ERROR")
      return {
        kind: "error",
        text: `No se pudo enviar el correo de bienvenida a ${email}. Probá reenviarlo en unos minutos.`
      };
    return null;
  }

  async function handleResendWelcome(usuarioId: string, email: string) {
    setResendingWelcomeId(usuarioId);
    setWelcomeNotice(null);
    try {
      const res = await fetch(
        `${API_BASE_URL}/admin/usuarios/${usuarioId}/bienvenida`,
        { method: "POST", credentials: "include" }
      );
      const data = (await res.json()) as {
        correoBienvenida?: string;
        message?: string;
      };
      setWelcomeNotice(
        res.ok
          ? describirCorreoBienvenida(data.correoBienvenida, email)
          : {
              kind: "error",
              text: data.message ?? "No se pudo reenviar el correo."
            }
      );
    } catch {
      setWelcomeNotice({
        kind: "error",
        text: "Error de red al reenviar el correo."
      });
    } finally {
      setResendingWelcomeId(null);
    }
  }

  const [userModalOrg, setUserModalOrg] =
    useState<OrganizacionAdminItem | null>(null);
  const [newUserForm, setNewUserForm] = useState({
    nombre: "",
    email: "",
    rol: "ENCARGADO" as "DUENO" | "ENCARGADO",
    sucursal_id: ""
  });

  // Modal 4: Registrar Pago SaaS
  const [showPagoModal, setShowPagoModal] = useState(false);
  const [newPagoForm, setNewPagoForm] = useState({
    organizacion_id: "",
    concepto: "MENSUALIDAD" as ConceptoPago,
    periodo_mes: "2026-11",
    monto: DEFAULT_PLANES_CONFIG_VOZ.PRO.precioMensualCents,
    estado: "PENDIENTE" as EstadoPago,
    metodo_pago: "TRANSFERENCIA" as MetodoPago,
    comprobante_ref: "",
    notas: ""
  });
  const [cargoError, setCargoError] = useState<string | null>(null);

  // Modal 5: Vinculación WhatsApp QR
  const [qrModal, setQrModal] = useState<QrModalState | null>(null);
  const [qrLoading, setQrLoading] = useState(false);

  // Modal 6: Configurar Canales de Voz / Desvío
  const [voiceEditBranch, setVoiceEditBranch] = useState<{
    readonly sucursalId: string;
    readonly sucursalNombre: string;
    readonly vapiAssistantId: string;
    readonly elevenlabsVoiceId: string;
    readonly telefonoEmergencia: string;
  } | null>(null);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("voxly_theme");
      if (saved === "dark-bento") {
        setIsLightMode(false);
      } else if (saved === "hybrid-light") {
        setIsLightMode(true);
      }
    } catch {
      // Ignora
    }
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = isLightMode
      ? "hybrid-light"
      : "dark-bento";
  }, [isLightMode]);

  function toggleThemeMode() {
    setIsLightMode((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(
          "voxly_theme",
          next ? "hybrid-light" : "dark-bento"
        );
      } catch {
        // Ignora
      }
      return next;
    });
  }

  const loadAllHqData = useCallback(async () => {
    setFetchError(null);
    try {
      const meRes = await fetch(`${API_BASE_URL}/auth/me`, {
        credentials: "include"
      });
      if (meRes.status === 401 || meRes.status === 403) {
        router.replace("/login");
        return;
      }
      if (!meRes.ok) {
        setFetchError(
          "El servidor backend devolvió una respuesta inesperada. Verifica que esté activo en el puerto 4000."
        );
        return;
      }

      const meData = (await meRes.json()) as {
        user?: { email: string; rol: string };
      };
      if (meData.user?.rol !== "SUPER_ADMIN") {
        router.replace("/dashboard");
        return;
      }
      setAdminEmail(meData.user.email);

      const [resumenRes, orgsRes, pagosRes, sisRes, globalVozRes] =
        await Promise.all([
          fetch(`${API_BASE_URL}/admin/resumen`, { credentials: "include" }),
          fetch(`${API_BASE_URL}/admin/organizaciones`, {
            credentials: "include"
          }),
          fetch(`${API_BASE_URL}/admin/pagos`, { credentials: "include" }),
          fetch(`${API_BASE_URL}/admin/sistema`, { credentials: "include" }),
          fetch(`${API_BASE_URL}/admin/configuracion-global-voz`, {
            credentials: "include"
          })
        ]);

      if (resumenRes.ok) {
        const d = (await resumenRes.json()) as { resumen: ResumenSaaSData };
        setResumen(d.resumen);
      }
      if (orgsRes.ok) {
        const d = (await orgsRes.json()) as {
          organizaciones: OrganizacionAdminItem[];
        };
        setOrganizaciones(d.organizaciones);
      }
      if (pagosRes.ok) {
        const d = (await pagosRes.json()) as { pagos: PagoSaaSItem[] };
        setPagos(d.pagos);
      }
      if (sisRes.ok) {
        const d = (await sisRes.json()) as SistemaSaludData;
        setSistema(d);
      }
      if (globalVozRes.ok) {
        const d = (await globalVozRes.json()) as {
          configuracionGlobal: ConfigGlobalVozAdmin;
        };
        const cfg = d.configuracionGlobal;
        setGlobalVoiceCfg(cfg);
        setGlobalVoiceDraft({
          proveedorTelefonia: cfg.proveedorTelefonia,
          vozPredeterminadaNombre: cfg.vozPredeterminadaNombre,
          vozPredeterminadaProviderId: cfg.vozPredeterminadaProviderId ?? "",
          vozEstabilidad: cfg.vozEstabilidad,
          vozSimilitud: cfg.vozSimilitud,
          vozVelocidad: cfg.vozVelocidad,
          planesConfig: {
            ESENCIAL: { ...cfg.planesConfig.ESENCIAL },
            PRO: { ...cfg.planesConfig.PRO },
            ENTERPRISE: { ...cfg.planesConfig.ENTERPRISE }
          }
        });
      }
    } catch {
      setFetchError(
        "No se pudo conectar con el servidor backend. Verifica que esté activo y pulsa Reintentar."
      );
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    void loadAllHqData();
  }, [loadAllHqData]);

  useEffect(() => {
    if (!qrModal || qrModal.connectionStatus === "CONECTADO") return;

    const timer = window.setInterval(async () => {
      try {
        const res = await fetch(
          `${API_BASE_URL}/admin/sucursales/${qrModal.sucursalId}/whatsapp/status`,
          { credentials: "include" }
        );
        if (!res.ok) return;
        const data = (await res.json()) as {
          whatsapp: {
            instanceName: string | null;
            connectionStatus: WhatsAppUiStatus;
            qrBase64: string | null;
            maskedToken: string | null;
            errorMessage?: string | null;
          };
        };

        setQrModal((prev) =>
          prev
            ? {
                ...prev,
                instanceName: data.whatsapp.instanceName,
                connectionStatus: data.whatsapp.connectionStatus,
                qrBase64:
                  data.whatsapp.connectionStatus === "PENDIENTE_QR"
                    ? (data.whatsapp.qrBase64 ?? prev.qrBase64)
                    : null,
                maskedToken: data.whatsapp.maskedToken ?? prev.maskedToken,
                errorMessage: data.whatsapp.errorMessage ?? null
              }
            : null
        );

        if (data.whatsapp.connectionStatus === "CONECTADO") {
          void loadAllHqData();
        }
      } catch {
        // Continúa el siguiente ciclo
      }
    }, 3500);

    return () => window.clearInterval(timer);
  }, [qrModal, loadAllHqData]);

  async function handleCreateOrganizacion(e: React.FormEvent) {
    e.preventDefault();
    const revisionCorreo = revisarCorreoGoogle(orgForm.email_dueno);
    if (revisionCorreo.estado === "INVALIDO" || revisionCorreo.estado === "VACIO") {
      setOrgFormError(
        revisionCorreo.estado === "INVALIDO"
          ? revisionCorreo.motivo
          : "Falta el Gmail del dueño."
      );
      return;
    }
    setCreatingOrg(true);
    setOrgFormError(null);
    try {
      const res = await fetch(`${API_BASE_URL}/admin/organizaciones`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          ...orgForm,
          rubro: "GASTRONOMIA",
          // El teléfono del restaurante es también el de derivación a una persona.
          telefono_emergencia: orgForm.telefono_contacto,
          limite_minutos_voz:
            orgForm.plan === "ESENCIAL" ? 0 : orgForm.limite_minutos_voz
        })
      });
      const data = (await res.json()) as {
        status: string;
        message?: string;
        correoBienvenida?: string;
      };
      if (!res.ok) {
        setOrgFormError(data.message ?? "Error al crear el restaurante.");
        setCreatingOrg(false);
        return;
      }
      setWelcomeNotice(
        describirCorreoBienvenida(data.correoBienvenida, orgForm.email_dueno)
      );
      setShowCreateOrgModal(false);
      setOrgForm({
        ...orgForm,
        nombre: "",
        telefono_contacto: "",
        sucursal_nombre: "",
        nombre_dueno: "",
        email_dueno: "",
        estado_setup: "PENDIENTE"
      });
      await loadAllHqData();
    } catch {
      setOrgFormError("Error de red al crear el restaurante.");
    } finally {
      setCreatingOrg(false);
    }
  }

  async function handleToggleOrgKillSwitch(org: OrganizacionAdminItem) {
    await fetch(`${API_BASE_URL}/admin/organizaciones/${org.id}/kill-switch`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ activo: !org.activo })
    });
    await loadAllHqData();
  }

  async function handleToggleBranchKillSwitch(branch: SucursalAdminItem) {
    await fetch(
      `${API_BASE_URL}/admin/sucursales/${branch.id}/kill-switch`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ activo: !branch.activo })
      }
    );
    await loadAllHqData();
  }

  async function handleAddBranch(e: React.FormEvent) {
    e.preventDefault();
    if (!branchModalOrg) return;
    const res = await fetch(
      `${API_BASE_URL}/admin/organizaciones/${branchModalOrg.id}/sucursales`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(newBranchForm)
      }
    );
    if (res.ok) {
      setBranchModalOrg(null);
      setNewBranchForm({
        nombre: "",
        ciudad: "Asunción",
        direccion: "",
        telefono_local: "+595981",
        telefono_emergencia: "+595981"
      });
      await loadAllHqData();
    }
  }

  async function handleAddTenantUser(e: React.FormEvent) {
    e.preventDefault();
    if (!userModalOrg) return;
    const res = await fetch(
      `${API_BASE_URL}/admin/organizaciones/${userModalOrg.id}/usuarios`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          nombre: newUserForm.nombre,
          email: newUserForm.email,
          rol: newUserForm.rol,
          sucursal_id:
            newUserForm.rol === "ENCARGADO" ? newUserForm.sucursal_id : null
        })
      }
    );
    if (res.ok) {
      const data = (await res.json().catch(() => ({}))) as {
        correoBienvenida?: string;
      };
      setWelcomeNotice(
        describirCorreoBienvenida(data.correoBienvenida, newUserForm.email)
      );
      setUserModalOrg(null);
      setNewUserForm({
        nombre: "",
        email: "",
        rol: "ENCARGADO",
        sucursal_id: ""
      });
      await loadAllHqData();
    }
  }

  /** Abre el formulario de cargo manual (lo que un restaurante debe). */
  function abrirAgregarCargo(organizacionId?: string) {
    const org =
      organizaciones.find((o) => o.id === organizacionId) ?? organizaciones[0];
    setCargoError(null);
    setNewPagoForm({
      organizacion_id: org?.id ?? "",
      concepto: "MENSUALIDAD",
      periodo_mes: new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/Asuncion"
      })
        .format(new Date())
        .slice(0, 7),
      monto: org?.precioMensual ?? DEFAULT_PLANES_CONFIG_VOZ.PRO.precioMensualCents,
      estado: "PENDIENTE",
      metodo_pago: "TRANSFERENCIA",
      comprobante_ref: "",
      notas: ""
    });
    setShowPagoModal(true);
  }

  async function handleCreatePago(e: React.FormEvent) {
    e.preventDefault();
    setCargoError(null);
    const { comprobante_ref, notas, ...resto } = newPagoForm;
    const res = await fetch(`${API_BASE_URL}/admin/pagos`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        ...resto,
        ...(comprobante_ref.trim() ? { comprobante_ref: comprobante_ref.trim() } : {}),
        ...(notas.trim() ? { notas: notas.trim() } : {})
      })
    });
    if (res.ok) {
      setShowPagoModal(false);
      await loadAllHqData();
    } else {
      const data = (await res.json().catch(() => ({}))) as { message?: string };
      setCargoError(data.message ?? "No se pudo agregar el cargo.");
    }
  }

  async function handleOpenBranchQrModal(
    org: OrganizacionAdminItem,
    branch: SucursalAdminItem
  ) {
    setQrLoading(true);
    setQrModal({
      sucursalId: branch.id,
      sucursalNombre: branch.nombre,
      organizacionNombre: org.nombre,
      instanceName: branch.evolutionInstance,
      connectionStatus: "PENDIENTE_QR",
      qrBase64: null,
      maskedToken: branch.maskedToken,
      errorMessage: null
    });

    try {
      const res = await fetch(
        `${API_BASE_URL}/admin/sucursales/${branch.id}/whatsapp/connect`,
        {
          method: "POST",
          credentials: "include"
        }
      );
      if (res.ok) {
        const d = (await res.json()) as {
          whatsapp: {
            instanceName: string;
            connectionStatus: WhatsAppUiStatus;
            qrBase64: string | null;
            maskedToken: string | null;
            errorMessage?: string | null;
          };
        };
        setQrModal({
          sucursalId: branch.id,
          sucursalNombre: branch.nombre,
          organizacionNombre: org.nombre,
          instanceName: d.whatsapp.instanceName,
          connectionStatus: d.whatsapp.connectionStatus,
          qrBase64: d.whatsapp.qrBase64,
          maskedToken: d.whatsapp.maskedToken,
          errorMessage: d.whatsapp.errorMessage ?? null
        });
        await loadAllHqData();
      } else {
        setQrModal((prev) =>
          prev
            ? {
                ...prev,
                connectionStatus: "ERROR",
                errorMessage: "El servidor no pudo iniciar la vinculación."
              }
            : null
        );
      }
    } catch {
      setQrModal((prev) =>
        prev
          ? {
              ...prev,
              connectionStatus: "ERROR",
              errorMessage: "No se pudo contactar con el backend."
            }
          : null
      );
    } finally {
      setQrLoading(false);
    }
  }

  async function handleConfirmBranchQrScan() {
    if (!qrModal) return;
    const res = await fetch(
      `${API_BASE_URL}/admin/sucursales/${qrModal.sucursalId}/whatsapp/confirm-scan`,
      {
        method: "POST",
        credentials: "include"
      }
    );
    const data = (await res.json().catch(() => ({}))) as {
      message?: string;
      whatsapp?: { connectionStatus?: WhatsAppUiStatus };
    };
    if (res.ok) {
      setQrModal((prev) =>
        prev
          ? {
              ...prev,
              connectionStatus: "CONECTADO",
              qrBase64: null,
              errorMessage: null
            }
          : null
      );
      await loadAllHqData();
      return;
    }
    // El backend verificó en vivo y aún no está vinculado (o hubo error): se informa tal cual.
    setQrModal((prev) =>
      prev
        ? {
            ...prev,
            connectionStatus: data.whatsapp?.connectionStatus ?? prev.connectionStatus,
            errorMessage:
              data.message ?? "No se pudo verificar la vinculación."
          }
        : null
    );
  }

  async function handleSaveVoiceChannels(e: React.FormEvent) {
    e.preventDefault();
    if (!voiceEditBranch) return;
    const res = await fetch(
      `${API_BASE_URL}/admin/sucursales/${voiceEditBranch.sucursalId}/canales`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          vapi_assistant_id: voiceEditBranch.vapiAssistantId,
          elevenlabs_voice_id: voiceEditBranch.elevenlabsVoiceId,
          telefono_emergencia: voiceEditBranch.telefonoEmergencia
        })
      }
    );
    if (res.ok) {
      setVoiceEditBranch(null);
      await loadAllHqData();
    }
  }

  async function handleLogout() {
    try {
      await fetch(`${API_BASE_URL}/auth/logout`, {
        method: "POST",
        credentials: "include"
      });
    } finally {
      router.replace("/login");
    }
  }

  const selectedOrg =
    organizaciones.find((o) => o.id === selectedOrgId) ?? null;

  useEffect(() => {
    if (!selectedOrg) {
      setLabBranchId("");
      setDiagnosticoBot(null);
      return;
    }
    const firstBranchId = selectedOrg.sucursales[0]?.id ?? "";
    setLabBranchId((prev) =>
      selectedOrg.sucursales.some((s) => s.id === prev) ? prev : firstBranchId
    );
  }, [selectedOrg]);

  useEffect(() => {
    if (labBranchId) {
      void loadBranchDiagnostico(labBranchId);
    }
  }, [labBranchId, loadBranchDiagnostico]);

  const filteredOrgs = organizaciones.filter((o) => {
    const matchesSearch =
      o.nombre.toLowerCase().includes(searchRestaurante.toLowerCase()) ||
      (o.dueno?.email ?? "")
        .toLowerCase()
        .includes(searchRestaurante.toLowerCase());
    const matchesPlan = filterPlan === "ALL" || o.plan === filterPlan;
    return matchesSearch && matchesPlan;
  });

  return (
    <div
      data-theme={isLightMode ? "hybrid-light" : "dark-bento"}
      className="flex min-h-[100dvh] flex-col bg-voxly-bg text-voxly-text transition-colors duration-200 lg:flex-row"
    >
      {/* ====================================================================
          SIDEBAR FIJO EN ESCRITORIO (#0B0F19 — ACOMPAÑA EL SCROLL)
          ==================================================================== */}
      <aside className="voxly-sidebar-scroll hidden w-64 shrink-0 flex-col justify-between border-r border-white/10 bg-[#0B0F19] p-5 text-white lg:sticky lg:top-0 lg:flex lg:h-[100dvh] lg:overflow-y-auto">
        <div>
          <div className="flex items-center justify-between">
            <VoxlyLogo variant="dark-bg" className="h-9 w-auto" />
          </div>
          <div className="mt-2.5 inline-flex items-center gap-1.5 rounded-full border border-[#007BFF]/40 bg-[#007BFF]/15 px-2.5 py-0.5 text-[10px] font-bold tracking-wider text-[#007BFF]">
            <span>VOXLY RESTAURANTES • HQ</span>
          </div>

          <nav className="mt-7 space-y-1.5" aria-label="Módulos del HQ">
            {NAV_MODULES.map((mod) => {
              const isActive = activeModule === mod.key;
              return (
                <button
                  key={mod.key}
                  type="button"
                  onClick={() => {
                    setActiveModule(mod.key);
                    setSelectedOrgId(null);
                  }}
                  className={`flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-left text-xs font-semibold transition-all duration-200 ${
                    isActive
                      ? "bg-[#007BFF]/20 text-[#007BFF] ring-1 ring-[#007BFF]/50"
                      : "text-slate-400 hover:bg-white/5 hover:text-white"
                  }`}
                >
                  <SvgIcon name={mod.key} className="h-4 w-4 shrink-0" />
                  <span>{mod.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="border-t border-white/10 pt-4">
          <p className="truncate text-xs text-slate-400">
            {adminEmail || "Super Admin"}
          </p>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3.5 py-2.5 text-xs font-semibold text-slate-200 transition hover:border-[#007BFF]/50 hover:text-white"
          >
            <SvgIcon name="logout" className="h-4 w-4 text-[#007BFF]" />
            <span>Cerrar sesión</span>
          </button>
        </div>
      </aside>

      {/* ====================================================================
          CONTENEDOR PRINCIPAL CON TOP BAR LIMPIO (SOLO CONTROLES A LA DERECHA)
          ==================================================================== */}
      <div className="flex flex-1 flex-col pb-20 lg:pb-0">
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-voxly-border bg-voxly-surface/95 px-4 py-3 shadow-sm sm:px-6 lg:justify-end lg:px-8">
          <div className="lg:hidden">
            <VoxlyLogo
              variant={isLightMode ? "light-bg" : "dark-bg"}
              className="h-7 w-auto"
            />
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => void loadAllHqData()}
              aria-label="Actualizar datos"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-voxly-border bg-voxly-elevated text-voxly-muted transition hover:border-[#007BFF]/50 hover:text-[#007BFF]"
            >
              <SvgIcon name="refresh" className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={toggleThemeMode}
              className="inline-flex min-h-[36px] items-center gap-2 rounded-xl border border-voxly-border bg-voxly-elevated px-3.5 py-1.5 text-xs font-semibold text-voxly-text transition hover:border-[#007BFF]/50 active:scale-[0.98]"
            >
              <SvgIcon
                name={isLightMode ? "moon" : "sun"}
                className="h-4 w-4 text-[#007BFF]"
              />
              <span>{isLightMode ? "Modo Oscuro" : "Modo Claro"}</span>
            </button>

            <button
              type="button"
              onClick={() => void handleLogout()}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-1.5 text-xs font-semibold text-voxly-text lg:hidden"
            >
              <SvgIcon name="logout" className="h-3.5 w-3.5 text-[#007BFF]" />
              <span>Salir</span>
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6 lg:p-8">
          {fetchError && (
            <div className="voxly-widget mb-6 flex flex-col justify-between gap-3 rounded-2xl border border-[#007BFF]/35 bg-[#007BFF]/10 p-4 text-xs sm:flex-row sm:items-center">
              <div className="flex items-center gap-2.5">
                <SvgIcon
                  name="alert"
                  className="h-5 w-5 shrink-0 text-[#007BFF]"
                />
                <span className="font-medium text-voxly-text">{fetchError}</span>
              </div>
              <button
                type="button"
                onClick={() => void loadAllHqData()}
                className="shrink-0 rounded-xl bg-[#007BFF] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0069D9]"
              >
                Reintentar conexión
              </button>
            </div>
          )}

          {loading ? (
            <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3">
              <div className="h-8 w-8 animate-spin rounded-full border-2 border-voxly-border border-t-[#007BFF]" />
              <p className="text-xs text-voxly-muted">
                Cargando módulos de Voxly Restaurantes HQ...
              </p>
            </div>
          ) : (
            <div key={`${activeModule}-${selectedOrgId ?? "root"}`}>
              {/* ================================================================
                  MÓDULO 1: RESUMEN SAAS
                  ================================================================ */}
              {activeModule === "resumen" && (
                <div className="space-y-6">
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <h1 className="text-xl font-bold text-voxly-text sm:text-2xl">
                        Resumen SaaS de Restaurantes
                      </h1>
                      <p className="mt-1 text-xs text-voxly-muted">
                        Métricas en vivo de restaurantes adheridos, sucursales,
                        MRR y canales activos
                      </p>
                    </div>

                    <div className="flex flex-wrap gap-2.5">
                      <button
                        type="button"
                        onClick={() => setShowCreateOrgModal(true)}
                        className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#007BFF] px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-[#0069D9] active:scale-[0.98]"
                      >
                        <SvgIcon name="plus" className="h-4 w-4" />
                        <span>Nuevo Restaurante</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveModule("pagos");
                          setSelectedOrgId(null);
                        }}
                        className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-voxly-border bg-voxly-surface px-4 py-2 text-xs font-semibold text-voxly-text shadow-sm transition hover:border-[#007BFF]/50 active:scale-[0.98]"
                      >
                        <SvgIcon
                          name="pagos"
                          className="h-4 w-4 text-[#007BFF]"
                        />
                        <span>Cobros y pagos</span>
                      </button>
                    </div>
                  </div>

                  {/* 6 KPI Cards Animados con Color Único #007BFF */}
                  <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    <div
                      className="voxly-widget rounded-2xl border border-voxly-border bg-voxly-surface p-5 shadow-sm"
                      style={{ animationDelay: "0ms" }}
                    >
                      <p className="text-xs font-medium text-voxly-muted">
                        Restaurantes Activos
                      </p>
                      <p className="mt-2 text-2xl font-bold text-[#007BFF]">
                        {resumen?.kpis.empresasActivas ?? 0}
                        <span className="ml-1.5 text-sm font-normal text-voxly-muted">
                          de {resumen?.kpis.totalEmpresas ?? 0} •{" "}
                          {resumen?.kpis.empresasSuspendidas ?? 0} suspendidos
                        </span>
                      </p>
                    </div>

                    <div
                      className="voxly-widget rounded-2xl border border-voxly-border bg-voxly-surface p-5 shadow-sm"
                      style={{ animationDelay: "50ms" }}
                    >
                      <p className="text-xs font-medium text-voxly-muted">
                        Total de Sucursales
                      </p>
                      <p className="mt-2 text-2xl font-bold text-[#007BFF]">
                        {resumen?.kpis.totalSucursales ?? 0}
                        <span className="ml-1.5 text-sm font-normal text-voxly-muted">
                          • {resumen?.kpis.sucursalesActivas ?? 0} operativas
                        </span>
                      </p>
                    </div>

                    <div
                      className="voxly-widget rounded-2xl border border-voxly-border bg-voxly-surface p-5 shadow-sm"
                      style={{ animationDelay: "100ms" }}
                    >
                      <p className="text-xs font-medium text-voxly-muted">
                        MRR Estimado
                      </p>
                      <p className="mt-2 text-2xl font-bold text-[#007BFF]">
                        {formatUsdCents(resumen?.kpis.mrrEstimadoCents ?? 0)}
                      </p>
                    </div>

                    <div
                      className="voxly-widget rounded-2xl border border-voxly-border bg-voxly-surface p-5 shadow-sm"
                      style={{ animationDelay: "150ms" }}
                    >
                      <p className="text-xs font-medium text-voxly-muted">
                        Cobros del Mes • {resumen?.periodoActual ?? "Actual"}
                      </p>
                      <p className="mt-2 text-lg font-bold text-[#007BFF]">
                        Recaudado:{" "}
                        {formatUsdCents(resumen?.kpis.recaudadoMesCents ?? 0)}
                      </p>
                      <p className="mt-1 text-xs text-voxly-muted">
                        Pendiente:{" "}
                        {formatUsdCents(
                          (resumen?.kpis.pendienteMesCents ?? 0) +
                            (resumen?.kpis.vencidoMesCents ?? 0)
                        )}
                      </p>
                    </div>

                    <div
                      className="voxly-widget rounded-2xl border border-voxly-border bg-voxly-surface p-5 shadow-sm"
                      style={{ animationDelay: "200ms" }}
                    >
                      <p className="text-xs font-medium text-voxly-muted">
                        WhatsApps Conectados
                      </p>
                      <p className="mt-2 text-2xl font-bold text-[#007BFF]">
                        {resumen?.kpis.whatsappsConectados ?? 0}
                        <span className="ml-1.5 text-sm font-normal text-voxly-muted">
                          de {resumen?.kpis.totalSucursales ?? 0} sucursales
                        </span>
                      </p>
                    </div>

                    <div
                      className="voxly-widget rounded-2xl border border-voxly-border bg-voxly-surface p-5 shadow-sm"
                      style={{ animationDelay: "250ms" }}
                    >
                      <p className="text-xs font-medium text-voxly-muted">
                        Alertas de Consumo de Voz
                      </p>
                      <p className="mt-2 text-2xl font-bold text-[#007BFF]">
                        {resumen?.kpis.alertasConsumoCount ?? 0} restaurantes
                      </p>
                    </div>
                  </section>

                  {/* Alertas Prioritarias */}
                  <section
                    className="voxly-widget rounded-2xl border border-voxly-border bg-voxly-surface p-5 shadow-sm"
                    style={{ animationDelay: "300ms" }}
                  >
                    <h2 className="text-xs font-bold uppercase tracking-wider text-voxly-muted">
                      Alertas Prioritarias de Restaurantes
                    </h2>
                    {!resumen || resumen.alertasPrioritarias.length === 0 ? (
                      <p className="mt-3 text-xs text-voxly-muted">
                        Sin alertas pendientes: todos los restaurantes tienen
                        pagos y canales al día.
                      </p>
                    ) : (
                      <div className="mt-3 space-y-2.5">
                        {resumen.alertasPrioritarias.map((al) => (
                          <div
                            key={al.id}
                            className="flex flex-col justify-between gap-2 rounded-xl border border-voxly-border bg-voxly-elevated p-3.5 transition hover:border-[#007BFF]/40 sm:flex-row sm:items-center"
                          >
                            <div className="flex items-center gap-3">
                              <SvgIcon
                                name="alert"
                                className="h-4 w-4 shrink-0 text-[#007BFF]"
                              />
                              <div>
                                <p className="text-xs font-bold text-voxly-text">
                                  {al.organizacionNombre}
                                </p>
                                <p className="text-xs text-voxly-muted">
                                  {stripParentheses(al.mensaje)}
                                </p>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedOrgId(al.organizacionId);
                                setActiveModule("empresas");
                              }}
                              className="self-start rounded-lg bg-[#007BFF]/15 px-3 py-1.5 text-xs font-semibold text-[#007BFF] transition hover:bg-[#007BFF] hover:text-white sm:self-center"
                            >
                              Gestionar
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                </div>
              )}

              {/* ================================================================
                  MÓDULO 2: RESTAURANTES Y SUCURSALES
                  ================================================================ */}
              {activeModule === "empresas" && !selectedOrg && (
                <div className="space-y-6">
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <h1 className="text-xl font-bold text-voxly-text sm:text-2xl">
                        Restaurantes y Sucursales
                      </h1>
                      <p className="mt-1 text-xs text-voxly-muted">
                        Alta de restaurantes, su plan y su estado de pago.
                        Precios y límites siguen el plan salvo que estén
                        personalizados.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowCreateOrgModal(true)}
                      className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#007BFF] px-5 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-[#0069D9] active:scale-[0.98]"
                    >
                      <SvgIcon name="plus" className="h-4 w-4" />
                      <span>Nuevo Restaurante</span>
                    </button>
                  </div>

                  <div className="flex flex-col gap-3 sm:flex-row">
                    <div className="relative flex-1">
                      <input
                        type="text"
                        value={searchRestaurante}
                        onChange={(e) => setSearchRestaurante(e.target.value)}
                        placeholder="Buscar por nombre del restaurante o Gmail del dueño..."
                        className="w-full rounded-xl border border-voxly-border bg-voxly-surface py-2.5 pl-4 pr-4 text-xs text-voxly-text placeholder-voxly-muted focus:border-[#007BFF] focus:outline-none"
                      />
                    </div>
                    <select
                      value={filterPlan}
                      onChange={(e) => setFilterPlan(e.target.value)}
                      className="rounded-xl border border-voxly-border bg-voxly-surface px-4 py-2.5 text-xs text-voxly-text focus:border-[#007BFF] focus:outline-none"
                    >
                      <option value="ALL">Todos los planes</option>
                      <option value="ESENCIAL">Plan Start</option>
                      <option value="PRO">Plan Plus</option>
                      <option value="ENTERPRISE">Plan Signature</option>
                    </select>
                  </div>

                  <div className="grid grid-cols-1 gap-4">
                    {filteredOrgs.length === 0 ? (
                      <div className="voxly-widget rounded-2xl border border-voxly-border bg-voxly-surface p-8 text-center text-xs text-voxly-muted">
                        No se encontraron restaurantes registrados.
                      </div>
                    ) : (
                      filteredOrgs.map((org, idx) => (
                        <article
                          key={org.id}
                          style={{ animationDelay: `${idx * 60}ms` }}
                          className="voxly-widget rounded-2xl border border-voxly-border bg-voxly-surface p-5 shadow-sm"
                        >
                          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                            <div>
                              <div className="flex flex-wrap items-center gap-2">
                                <h2 className="text-base font-bold text-voxly-text">
                                  {org.nombre}
                                </h2>
                                <span className="rounded-md bg-[#007BFF]/15 px-2.5 py-0.5 text-[10px] font-bold text-[#007BFF]">
                                  {formatPlanLabel(org.plan)} •{" "}
                                  {formatUsdCents(org.precioMensual)} / mes
                                  {org.precioPersonalizado ? " (personalizado)" : ""}
                                </span>
                                <span
                                  className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${ESTADO_PAGO_UI[org.estadoPago].clase}`}
                                >
                                  {ESTADO_PAGO_UI[org.estadoPago].texto}
                                </span>
                              </div>
                              <p className="mt-1.5 text-xs text-voxly-muted">
                                Dueño:{" "}
                                <strong className="text-voxly-text">
                                  {org.dueno?.email ?? "Sin asignar"}
                                </strong>{" "}
                                • Sucursales:{" "}
                                <strong className="text-[#007BFF]">
                                  {org.sucursales.length}
                                </strong>{" "}
                                • Chat:{" "}
                                <strong className="text-voxly-text">
                                  {(org.limiteConversaciones ?? 0).toLocaleString("es-PY")}
                                </strong>{" "}
                                conversaciones/mes •{" "}
                                {org.limiteMinutosVoz > 0 ? (
                                  <>
                                    Llamadas: {org.minutosVozUsadosMes} de{" "}
                                    {org.limiteMinutosVoz} min (
                                    {org.quotaPorcentaje}%)
                                  </>
                                ) : (
                                  "Sin llamadas en su plan"
                                )}
                              </p>
                            </div>

                            <div className="flex flex-wrap items-center gap-3">
                              <button
                                type="button"
                                onClick={() =>
                                  void handleToggleOrgKillSwitch(org)
                                }
                                className={`inline-flex min-h-[38px] items-center gap-2 rounded-xl border px-3.5 py-1.5 text-xs font-semibold transition ${
                                  org.activo
                                    ? "border-[#007BFF]/40 bg-[#007BFF]/10 text-[#007BFF]"
                                    : "border-voxly-border bg-voxly-elevated text-voxly-muted"
                                }`}
                              >
                                <span
                                  className={`h-2 w-2 rounded-full ${
                                    org.activo ? "bg-[#007BFF]" : "bg-slate-400"
                                  }`}
                                />
                                <span>
                                  {org.activo ? "Activo" : "Suspendido"}
                                </span>
                              </button>

                              <button
                                type="button"
                                onClick={() => setSelectedOrgId(org.id)}
                                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#007BFF] px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-[#0069D9]"
                              >
                                <SvgIcon name="branch" className="h-3.5 w-3.5" />
                                <span>
                                  Sucursales y Usuarios • {org.sucursales.length}
                                </span>
                              </button>
                            </div>
                          </div>
                        </article>
                      ))
                    )}
                  </div>
                </div>
              )}

              {/* ================================================================
                  DETALLE DE RESTAURANTE
                  ================================================================ */}
              {activeModule === "empresas" && selectedOrg && (
                <div className="space-y-6">
                  <div className="flex flex-col justify-between gap-3 border-b border-voxly-border pb-4 sm:flex-row sm:items-center">
                    <div>
                      <button
                        type="button"
                        onClick={() => setSelectedOrgId(null)}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#007BFF] hover:underline"
                      >
                        <SvgIcon name="arrow-left" className="h-3.5 w-3.5" />
                        <span>Volver a Restaurantes</span>
                      </button>
                      <h1 className="mt-1 text-xl font-bold text-voxly-text sm:text-2xl">
                        {selectedOrg.nombre}
                      </h1>
                      <p className="text-xs text-voxly-muted">
                        Plan {formatPlanLabel(selectedOrg.plan)} •{" "}
                        {formatUsdCents(selectedOrg.precioMensual)} / mes
                        {selectedOrg.precioPersonalizado ? " (precio personalizado)" : ""}
                      </p>
                    </div>

                    <div className="flex flex-wrap gap-2.5">
                      <button
                        type="button"
                        onClick={() =>
                          void handleToggleOrgKillSwitch(selectedOrg)
                        }
                        className="rounded-xl border border-[#007BFF]/40 bg-[#007BFF]/10 px-4 py-2 text-xs font-bold text-[#007BFF] transition hover:bg-[#007BFF] hover:text-white"
                      >
                        {selectedOrg.activo
                          ? "Suspender Restaurante"
                          : "Reactivar Restaurante"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setBranchModalOrg(selectedOrg)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#007BFF] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0069D9]"
                      >
                        <SvgIcon name="plus" className="h-4 w-4" />
                        <span>Agregar Sucursal</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setNewUserForm((prev) => ({
                            ...prev,
                            sucursal_id: selectedOrg.sucursales[0]?.id ?? ""
                          }));
                          setUserModalOrg(selectedOrg);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-voxly-border bg-voxly-surface px-4 py-2 text-xs font-semibold text-voxly-text hover:border-[#007BFF]/50"
                      >
                        <SvgIcon name="plus" className="h-4 w-4 text-[#007BFF]" />
                        <span>Autorizar Gmail</span>
                      </button>
                    </div>
                  </div>

                  <section className="space-y-3">
                    <h2 className="text-xs font-bold uppercase tracking-wider text-voxly-muted">
                      Sucursales del Restaurante • {selectedOrg.sucursales.length}
                    </h2>
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                      {selectedOrg.sucursales.map((suc, idx) => (
                        <div
                          key={suc.id}
                          style={{ animationDelay: `${idx * 60}ms` }}
                          className="voxly-widget rounded-2xl border border-voxly-border bg-voxly-surface p-5 shadow-sm"
                        >
                          <div className="flex items-start justify-between">
                            <div>
                              <div className="flex items-center gap-2">
                                <h3 className="text-sm font-bold text-voxly-text">
                                  {suc.nombre}
                                </h3>
                                {suc.esCasaMatriz && (
                                  <span className="rounded bg-[#007BFF]/15 px-2 py-0.5 text-[10px] font-bold text-[#007BFF]">
                                    CASA MATRIZ
                                  </span>
                                )}
                              </div>
                              <p className="mt-1 text-xs text-voxly-muted">
                                Ciudad: {suc.ciudad ?? "Asunción"} • WhatsApp:{" "}
                                <strong className="text-voxly-text">
                                  {suc.whatsappNumero ??
                                    suc.telefonoLocal ??
                                    "Sin número"}
                                </strong>
                              </p>
                            </div>

                            <button
                              type="button"
                              onClick={() =>
                                void handleToggleBranchKillSwitch(suc)
                              }
                              className={`rounded-full px-3 py-1 text-[11px] font-bold ${
                                suc.activo
                                  ? "bg-[#007BFF]/15 text-[#007BFF]"
                                  : "bg-voxly-elevated text-voxly-muted"
                              }`}
                            >
                              {suc.activo ? "Activa" : "Suspendida"}
                            </button>
                          </div>

                          {/* Badges de Fuentes de Conocimiento Conectadas (Fase 3) */}
                          <div className="mt-3 flex flex-wrap gap-1.5">
                            <span
                              className={`rounded-lg px-2 py-0.5 text-[10px] font-bold ${
                                (suc.productosCount ?? 0) > 0
                                  ? "bg-[#2CEAA3]/15 text-[#2CEAA3]"
                                  : "bg-voxly-elevated text-voxly-muted"
                              }`}
                            >
                              Menú Redis: {suc.productosCount ?? 0} platos
                            </span>
                            <span
                              className={`rounded-lg px-2 py-0.5 text-[10px] font-bold ${
                                suc.menuPdfUrl
                                  ? "bg-[#2CEAA3]/15 text-[#2CEAA3]"
                                  : "bg-voxly-elevated text-voxly-muted"
                              }`}
                            >
                              {suc.menuPdfUrl ? "PDF Carta OK" : "Sin PDF Carta"}
                            </span>
                            <span
                              className={`rounded-lg px-2 py-0.5 text-[10px] font-bold ${
                                (suc.zonasCount ?? 0) > 0
                                  ? "bg-[#007BFF]/15 text-[#007BFF]"
                                  : "bg-voxly-elevated text-voxly-muted"
                              }`}
                            >
                              Zonas: {suc.zonasCount ?? 0}
                            </span>
                            <span
                              className={`rounded-lg px-2 py-0.5 text-[10px] font-bold ${
                                suc.datosTransferencia
                                  ? "bg-[#2CEAA3]/15 text-[#2CEAA3]"
                                  : "bg-voxly-elevated text-voxly-muted"
                              }`}
                            >
                              {suc.datosTransferencia
                                ? "Alias Bancario OK"
                                : "Sin Alias"}
                            </span>
                            <span
                              className={`rounded-lg px-2 py-0.5 text-[10px] font-bold ${
                                suc.aceptaReservas !== false
                                  ? "bg-[#007BFF]/15 text-[#007BFF]"
                                  : "bg-voxly-elevated text-voxly-muted"
                              }`}
                            >
                              {suc.aceptaReservas !== false
                                ? "Reservas Activas"
                                : "Sin Reservas"}
                            </span>
                          </div>

                          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-voxly-border pt-3">
                            <span className="text-xs text-voxly-muted">
                              WhatsApp:{" "}
                              <strong className="text-[#007BFF]">
                                {suc.whatsappConectado
                                  ? "Conectado"
                                  : "Sin conectar"}
                              </strong>
                            </span>
                            <div className="flex flex-wrap items-center gap-2">
                              <a
                                href={`/dashboard/chats?sucursalId=${encodeURIComponent(
                                  suc.id
                                )}`}
                                className="rounded-xl border border-[#2CEAA3]/45 bg-[#2CEAA3]/10 px-3 py-1.5 text-xs font-bold text-[#2CEAA3] transition hover:bg-[#2CEAA3] hover:text-slate-950"
                              >
                                Monitor de Chats
                              </a>
                              <a
                                href={`/dashboard/menu?sucursalId=${encodeURIComponent(
                                  suc.id
                                )}`}
                                className="rounded-xl border border-[#007BFF]/40 bg-[#007BFF]/10 px-3 py-1.5 text-xs font-semibold text-[#007BFF] transition hover:bg-[#007BFF] hover:text-white"
                              >
                                Catálogo e Importador IA
                              </a>
                              <button
                                type="button"
                                onClick={() =>
                                  void handleOpenBranchQrModal(selectedOrg, suc)
                                }
                                className="rounded-xl bg-[#007BFF]/15 px-3.5 py-1.5 text-xs font-semibold text-[#007BFF] transition hover:bg-[#007BFF] hover:text-white"
                              >
                                Vincular WhatsApp
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>

                  {/* ==========================================================
                      ONBOARDING TÉCNICO FASES 3 Y 4: CHATBOT WHATSAPP, BOT DE LLAMADAS, VOZ Y CONCURRENCIA
                      ========================================================== */}
                  <section className="voxly-widget space-y-6 rounded-2xl border border-[#007BFF]/45 bg-voxly-surface p-6 shadow-sm">
                    <div className="flex flex-col justify-between gap-2 border-b border-voxly-border pb-4 sm:flex-row sm:items-center">
                      <div>
                        <span className="rounded-full bg-[#007BFF]/15 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-[#007BFF]">
                          Configuración de Chatbot y Bot de Llamadas • Fases 3 y 4
                        </span>
                        <h2 className="mt-1.5 text-base font-bold text-voxly-text sm:text-lg">
                          Identidad, Motor de Voz IA, Concurrencia y Canales del Bot
                        </h2>
                        <p className="text-xs text-voxly-muted">
                          Configura el logo del cliente, la Voz Predeterminada Voxly vs
                          Voz Personalizada de Marca, el límite de llamadas simultáneas
                          y el puente Plug-and-Play de telefonía por sucursal.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveModule("bots_planes");
                          setSelectedOrgId(null);
                        }}
                        className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl border border-voxly-border bg-voxly-elevated px-3.5 py-2 text-xs font-bold text-voxly-text transition hover:border-[#007BFF] hover:text-[#007BFF]"
                      >
                        <SvgIcon name="bots_planes" className="h-4 w-4" />
                        <span>Editar Voz Global y Planes</span>
                      </button>
                    </div>

                    {botSetupStatus && (
                      <div className="rounded-xl border border-[#2CEAA3]/40 bg-[#2CEAA3]/10 px-4 py-2.5 text-xs font-bold text-[#2CEAA3]">
                        {botSetupStatus}
                      </div>
                    )}

                    {/* 1. Identidad (Logo) y Modo de Canales */}
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                      <OrgLogoUploader
                        orgId={selectedOrg.id}
                        orgNombre={selectedOrg.nombre}
                        logoUrl={selectedOrg.logoUrl}
                        onUpdated={() => loadAllHqData()}
                      />

                      <div>
                        <label className="block text-xs font-bold text-voxly-text">
                          Arquitectura de Canales WhatsApp
                        </label>
                        <div className="mt-1.5 grid grid-cols-2 gap-2">
                          {(
                            [
                              {
                                key: "POR_SUCURSAL",
                                label: "POR SUCURSAL (1 número por local)"
                              },
                              {
                                key: "CENTRALIZADO",
                                label: "CENTRALIZADO (1 número deriva)"
                              }
                            ] as const
                          ).map((m) => (
                            <button
                              key={m.key}
                              type="button"
                              onClick={() =>
                                void handleUpdateOrgBotSetup(selectedOrg.id, {
                                  modo_canales: m.key
                                })
                              }
                              className={`min-h-[40px] rounded-xl border px-3 py-2 text-xs font-bold transition ${
                                selectedOrg.modoCanales === m.key
                                  ? "border-[#007BFF] bg-[#007BFF] text-white"
                                  : "border-voxly-border bg-voxly-elevated text-voxly-muted hover:text-voxly-text"
                              }`}
                            >
                              {m.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* 2. Motor de Voz IA: Voz Oficial Voxly vs Voz Personalizada de Marca */}
                    <div className="space-y-3 border-t border-voxly-border pt-5">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-voxly-muted">
                        Motor de Voz IA para Notas de Voz de WhatsApp (ElevenLabs
                        eleven_flash_v2_5)
                      </h3>

                      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                        <button
                          type="button"
                          onClick={() =>
                            void handleUpdateOrgBotSetup(selectedOrg.id, {
                              usa_voz_personalizada: false
                            })
                          }
                          className={`rounded-2xl border p-4 text-left transition ${
                            !selectedOrg.usaVozPersonalizada
                              ? "border-2 border-[#007BFF] bg-[#007BFF]/10"
                              : "border-voxly-border bg-voxly-elevated"
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-sm font-extrabold text-voxly-text">
                              Voz Oficial Voxly (Incluida)
                            </span>
                            <span className="rounded-full bg-[#2CEAA3]/20 px-2.5 py-0.5 text-[10px] font-bold text-[#2CEAA3]">
                              Sin costo extra
                            </span>
                          </div>
                          <p className="mt-1.5 text-xs text-voxly-muted">
                            Usa automáticamente la Voz Oficial de Voxly (
                            <code>VOXLY_DEFAULT_VOICE_ID</code>) con entonación
                            humana natural.
                          </p>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            void handleUpdateOrgBotSetup(selectedOrg.id, {
                              usa_voz_personalizada: true
                            })
                          }
                          className={`rounded-2xl border p-4 text-left transition ${
                            selectedOrg.usaVozPersonalizada
                              ? "border-2 border-[#007BFF] bg-[#007BFF]/10"
                              : "border-voxly-border bg-voxly-elevated"
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-sm font-extrabold text-voxly-text">
                              Voz Personalizada de Marca (+Plan Premium)
                            </span>
                            <span className="rounded-full bg-[#007BFF]/20 px-2.5 py-0.5 text-[10px] font-bold text-[#007BFF]">
                              Add-on Pago
                            </span>
                          </div>
                          <p className="mt-1.5 text-xs text-voxly-muted">
                            Clonación o Voice ID exclusivo del cliente en
                            ElevenLabs con cobro adicional en Pagos SaaS.
                          </p>
                        </button>
                      </div>

                      {selectedOrg.usaVozPersonalizada && (
                        <div className="grid grid-cols-1 gap-4 rounded-2xl border border-[#007BFF]/40 bg-voxly-elevated p-4 md:grid-cols-3">
                          <div>
                            <label className="block text-xs font-bold text-voxly-text">
                              ElevenLabs Voice ID Exclusivo
                            </label>
                            <input
                              type="text"
                              defaultValue={
                                selectedOrg.elevenlabsVoiceIdOrg ?? ""
                              }
                              placeholder="Ej. JBFqnCBsd6RMkjVDRZzb"
                              onBlur={(e) =>
                                void handleUpdateOrgBotSetup(selectedOrg.id, {
                                  elevenlabs_voice_id_org:
                                    e.target.value.trim() || null
                                })
                              }
                              className="mt-1 w-full rounded-xl border border-voxly-border bg-voxly-surface px-3 py-2 font-mono text-xs text-voxly-text"
                            />
                          </div>

                          <div>
                            <label className="block text-xs font-bold text-voxly-text">
                              Costo add-on de voz personalizada
                            </label>
                            <UsdAmountInput
                              valueCents={selectedOrg.costoAddonVoz ?? 15000}
                              onChange={(val) =>
                                void handleUpdateOrgBotSetup(selectedOrg.id, {
                                  costo_addon_voz: val
                                })
                              }
                              className="mt-1"
                            />
                          </div>

                          <div className="flex items-end">
                            <button
                              type="button"
                              onClick={() => {
                                setNewPagoForm({
                                  organizacion_id: selectedOrg.id,
                                  concepto: "VOZ_PERSONALIZADA",
                                  periodo_mes:
                                    resumen?.periodoActual ?? "2026-11",
                                  monto:
                                    (selectedOrg.costoAddonVoz ?? 0) > 0
                                      ? (selectedOrg.costoAddonVoz ?? 15000)
                                      : 15000,
                                  estado: "PENDIENTE",
                                  metodo_pago: "TRANSFERENCIA",
                                  comprobante_ref: "",
                                  notas: "Voz personalizada (add-on)"
                                });
                                setCargoError(null);
                                setShowPagoModal(true);
                              }}
                              className="min-h-[40px] w-full rounded-xl bg-[#007BFF] px-4 py-2 text-xs font-extrabold text-white hover:bg-[#0069D9]"
                            >
                              + Agregar cargo del add-on
                            </button>
                          </div>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-bold text-voxly-text">
                            Modo de Audio en WhatsApp:
                          </span>
                          {(
                            [
                              { key: "SOLO_TEXTO", label: "Solo texto" },
                              {
                                key: "ESPEJO_AUDIO",
                                label: "Espejo: audio si mandan audio"
                              },
                              { key: "SIEMPRE_AUDIO", label: "Siempre audio" }
                            ] as const
                          ).map((mode) => (
                            <button
                              key={mode.key}
                              type="button"
                              onClick={() =>
                                void handleUpdateOrgBotSetup(selectedOrg.id, {
                                  modo_audio_whatsapp: mode.key
                                })
                              }
                              className={`min-h-[36px] rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                                (selectedOrg.modoAudioWhatsapp ??
                                  "ESPEJO_AUDIO") === mode.key
                                  ? "bg-[#007BFF] text-white"
                                  : "border border-voxly-border bg-voxly-elevated text-voxly-muted hover:text-voxly-text"
                              }`}
                            >
                              {mode.label}
                            </button>
                          ))}
                        </div>

                        <button
                          type="button"
                          disabled={previewingVoice}
                          onClick={() =>
                            void handlePlayVoicePreview(
                              selectedOrg.usaVozPersonalizada
                                ? selectedOrg.elevenlabsVoiceIdOrg
                                : null
                            )
                          }
                          className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-[#2CEAA3]/45 bg-[#2CEAA3]/15 px-4 py-2 text-xs font-extrabold text-[#2CEAA3] transition hover:bg-[#2CEAA3] hover:text-slate-950 disabled:opacity-50"
                        >
                          <span>
                            {previewingVoice
                              ? "Sintetizando muestra..."
                              : "▶ Escuchar Prueba de Voz"}
                          </span>
                        </button>
                      </div>

                      {voicePreviewWarning && (
                        <p className="text-[11px] font-medium text-amber-400">
                          {voicePreviewWarning}
                        </p>
                      )}
                    </div>

                    {/* 3. Personalidad, Seriedad y Modo Humano Real (Cero Emojis) */}
                    <div className="space-y-4 border-t border-voxly-border pt-5">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-voxly-muted">
                        Personalidad, Seriedad y Ritmo Humano del Bot
                      </h3>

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
                        ).map((lvl) => (
                          <button
                            key={lvl.key}
                            type="button"
                            onClick={() =>
                              void handleUpdateOrgBotSetup(selectedOrg.id, {
                                nivel_formalidad: lvl.key
                              })
                            }
                            className={`rounded-2xl border p-3.5 text-left transition ${
                              (selectedOrg.nivelFormalidad ??
                                "PROFESIONAL_CERCANO") === lvl.key
                                ? "border-2 border-[#007BFF] bg-[#007BFF]/10"
                                : "border-voxly-border bg-voxly-elevated"
                            }`}
                          >
                            <p className="text-xs font-extrabold text-voxly-text">
                              {lvl.title}
                            </p>
                            <p className="mt-1 text-[11px] text-voxly-muted">
                              {lvl.desc}
                            </p>
                          </button>
                        ))}
                      </div>

                      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                        <div className="flex items-center justify-between rounded-2xl border border-voxly-border bg-voxly-elevated p-3.5">
                          <div>
                            <p className="text-xs font-bold text-voxly-text">
                              Modo Humano Real • Cero Emojis
                            </p>
                            <p className="text-[11px] text-voxly-muted">
                              Sanitizador regex Unicode activo por defecto
                            </p>
                          </div>
                          <input
                            type="checkbox"
                            checked={
                              (selectedOrg.nivelEmojis ?? "NINGUNO") ===
                              "NINGUNO"
                            }
                            onChange={(e) =>
                              void handleUpdateOrgBotSetup(selectedOrg.id, {
                                nivel_emojis: e.target.checked
                                  ? "NINGUNO"
                                  : "MINIMO"
                              })
                            }
                            className="h-4 w-4 accent-[#007BFF]"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-bold text-voxly-text">
                            Nombre Opcional del Asistente
                          </label>
                          <input
                            type="text"
                            defaultValue={selectedOrg.nombreAsistente ?? ""}
                            placeholder="Ej. Sofía o Atención La Cabrera"
                            onBlur={(e) =>
                              void handleUpdateOrgBotSetup(selectedOrg.id, {
                                nombre_asistente: e.target.value.trim() || null
                              })
                            }
                            className="mt-1 w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3.5 py-2 text-xs text-voxly-text"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-bold text-voxly-text">
                            Ritmo Humano de Escritura (
                            {selectedOrg.ritmoHumanoSeg ?? 3} seg)
                          </label>
                          <input
                            type="range"
                            min={1}
                            max={5}
                            defaultValue={selectedOrg.ritmoHumanoSeg ?? 3}
                            onChange={(e) =>
                              void handleUpdateOrgBotSetup(selectedOrg.id, {
                                ritmo_humano_seg: Number(e.target.value)
                              })
                            }
                            className="mt-2.5 w-full accent-[#007BFF]"
                          />
                        </div>
                      </div>
                    </div>

                    {/* 4. Fase 4: Plan, Concurrencia Escalable y Políticas de Desborde Telefónico */}
                    <div className="space-y-4 border-t border-voxly-border pt-5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h3 className="text-xs font-bold uppercase tracking-wider text-voxly-muted">
                            Plan Telefónico IA, Concurrencia Escalable y Políticas de Desborde
                          </h3>
                          <p className="mt-0.5 text-[11px] text-voxly-muted">
                            Define cuántas llamadas en simultáneo puede atender este cliente (override comercial 1, 3, 5, 10...) y qué ocurre al llegar al cupo.
                          </p>
                        </div>
                        <span className="rounded-full bg-[#007BFF]/15 px-3 py-1 text-[11px] font-bold text-[#007BFF]">
                          Plan base heredado:{" "}
                          {globalVoiceCfg?.planesConfig[selectedOrg.plan]
                            ?.maxLlamadasSimultaneas ??
                            DEFAULT_PLANES_CONFIG_VOZ[selectedOrg.plan]
                              .maxLlamadasSimultaneas}{" "}
                          llamadas simultáneas
                        </span>
                      </div>

                      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                        <div>
                          <label className="block text-xs font-bold text-voxly-text">
                            Plan Comercial de la Empresa
                          </label>
                          <select
                            value={selectedOrg.plan}
                            onChange={(e) =>
                              void handleUpdateOrgPlanConcurrency(
                                selectedOrg.id,
                                { plan: e.target.value as PlanOption }
                              )
                            }
                            className="mt-1.5 min-h-[44px] w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3.5 py-2 text-xs font-semibold text-voxly-text"
                          >
                            <option value="ESENCIAL">Start (solo bot de WhatsApp)</option>
                            <option value="PRO">Plus (bot + llamadas con voz oficial)</option>
                            <option value="ENTERPRISE">Signature (bot + llamadas + voz personalizada)</option>
                          </select>
                        </div>

                        <div>
                          <label className="block text-xs font-bold text-voxly-text">
                            Override de Voz Telefónica IA
                          </label>
                          <div className="mt-1.5 grid grid-cols-3 gap-1.5">
                            {(
                              [
                                { value: null, label: "Heredar" },
                                { value: true, label: "Activar" },
                                { value: false, label: "Bloquear" }
                              ] as const
                            ).map((opt) => {
                              const currentVal =
                                selectedOrg.habilitarVozTelefonica ?? null;
                              const isSelected = currentVal === opt.value;
                              return (
                                <button
                                  key={String(opt.value)}
                                  type="button"
                                  onClick={() =>
                                    void handleUpdateOrgPlanConcurrency(
                                      selectedOrg.id,
                                      { habilitar_voz_telefonica: opt.value }
                                    )
                                  }
                                  className={`min-h-[44px] rounded-xl border px-2 py-2 text-[11px] font-bold transition ${
                                    isSelected
                                      ? "border-[#007BFF] bg-[#007BFF] text-white"
                                      : "border-voxly-border bg-voxly-elevated text-voxly-muted hover:text-voxly-text"
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-bold text-voxly-text">
                            Llamadas Simultáneas (Override Cliente)
                          </label>
                          <div className="mt-1.5 flex gap-2">
                            <input
                              key={`max-conc-${selectedOrg.id}-${selectedOrg.maxLlamadasSimultaneas ?? "inherit"}`}
                              type="number"
                              min={0}
                              max={200}
                              defaultValue={
                                selectedOrg.maxLlamadasSimultaneas ?? ""
                              }
                              placeholder={`Hereda ${
                                globalVoiceCfg?.planesConfig[selectedOrg.plan]
                                  ?.maxLlamadasSimultaneas ??
                                DEFAULT_PLANES_CONFIG_VOZ[selectedOrg.plan]
                                  .maxLlamadasSimultaneas
                              }`}
                              onBlur={(e) => {
                                const raw = e.target.value.trim();
                                const parsedVal =
                                  raw === "" ? null : Number(raw);
                                if (
                                  parsedVal !== null &&
                                  (!Number.isInteger(parsedVal) ||
                                    parsedVal < 0 ||
                                    parsedVal > 200)
                                ) {
                                  return;
                                }
                                void handleUpdateOrgPlanConcurrency(
                                  selectedOrg.id,
                                  { max_llamadas_simultaneas: parsedVal }
                                );
                              }}
                              className="min-h-[44px] w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3.5 py-2 font-mono text-xs text-voxly-text"
                            />
                            {selectedOrg.maxLlamadasSimultaneas !== null &&
                              selectedOrg.maxLlamadasSimultaneas !== undefined && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleUpdateOrgPlanConcurrency(
                                      selectedOrg.id,
                                      { max_llamadas_simultaneas: null }
                                    )
                                  }
                                  className="min-h-[44px] shrink-0 rounded-xl border border-voxly-border bg-voxly-elevated px-3 text-[11px] font-bold text-voxly-muted hover:border-[#007BFF] hover:text-voxly-text"
                                >
                                  Heredar
                                </button>
                              )}
                          </div>
                        </div>
                      </div>

                      {(() => {
                        const planActual =
                          (globalVoiceCfg?.planesConfig ?? DEFAULT_PLANES_CONFIG_VOZ)[
                            selectedOrg.plan
                          ];
                        return (
                          <div className="rounded-xl border border-voxly-border bg-voxly-elevated/40 p-4">
                            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                              <p className="text-[11px] text-voxly-muted">
                                Precio y límites del plan{" "}
                                <strong className="text-voxly-text">
                                  {formatPlanLabel(selectedOrg.plan)}
                                </strong>
                                . Personaliza solo si este cliente tiene un acuerdo distinto.
                              </p>
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedOrgId(null);
                                  setActiveModule("bots_planes");
                                }}
                                className="rounded-lg border border-[#007BFF]/40 bg-[#007BFF]/10 px-2.5 py-1 text-[10px] font-bold text-[#007BFF] hover:bg-[#007BFF] hover:text-white"
                              >
                                Editar planes en Bots, Voces y Planes
                              </button>
                            </div>
                            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                              <ValorSegunPlan
                                etiqueta="Mensualidad (+ IVA)"
                                tipo="usd"
                                valor={selectedOrg.precioMensual}
                                valorPlan={planActual.precioMensualCents}
                                personalizado={Boolean(selectedOrg.precioPersonalizado)}
                                onGuardar={(v) =>
                                  handleUpdateOrgPlanConcurrency(selectedOrg.id, {
                                    precio_mensual: v
                                  })
                                }
                              />
                              <ValorSegunPlan
                                etiqueta="Conversaciones de chat / mes"
                                tipo="entero"
                                unidad="conv."
                                valor={
                                  selectedOrg.limiteConversaciones ??
                                  planActual.conversacionesIncluidas
                                }
                                valorPlan={planActual.conversacionesIncluidas}
                                personalizado={Boolean(
                                  selectedOrg.conversacionesPersonalizadas
                                )}
                                onGuardar={(v) =>
                                  handleUpdateOrgPlanConcurrency(selectedOrg.id, {
                                    limite_conversaciones_mes: v
                                  })
                                }
                              />
                              <ValorSegunPlan
                                etiqueta="Minutos de llamadas / mes"
                                tipo="entero"
                                unidad="min"
                                max={50000}
                                valor={selectedOrg.limiteMinutosVoz}
                                valorPlan={planActual.minutosIncluidos}
                                personalizado={Boolean(selectedOrg.minutosPersonalizados)}
                                disabled={
                                  !planActual.vozTelefonica &&
                                  selectedOrg.habilitarVozTelefonica !== true
                                }
                                onGuardar={(v) =>
                                  handleUpdateOrgPlanConcurrency(selectedOrg.id, {
                                    limite_minutos_voz: v
                                  })
                                }
                              />
                            </div>
                          </div>
                        );
                      })()}

                      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">

                        <div>
                          <label className="block text-xs font-bold text-voxly-text">
                            Política al Agotar Minutos del Mes
                          </label>
                          <select
                            value={
                              selectedOrg.politicaExcesoMinutos ??
                              "DESVIAR_HUMANO"
                            }
                            onChange={(e) =>
                              void handleUpdateOrgPlanConcurrency(
                                selectedOrg.id,
                                { politica_exceso_minutos: e.target.value }
                              )
                            }
                            className="mt-1.5 min-h-[44px] w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3.5 py-2 text-xs text-voxly-text"
                          >
                            <option value="DESVIAR_HUMANO">
                              Desviar automáticamente al teléfono humano
                            </option>
                            <option value="PERMITIR_Y_COBRAR_EXCEDENTE">
                              Permitir atención y facturar excedente
                            </option>
                          </select>
                        </div>

                        <div>
                          <label className="block text-xs font-bold text-voxly-text">
                            Política al Superar Concurrencia Simultánea
                          </label>
                          <select
                            value={
                              selectedOrg.politicaDesbordeConcurrencia ??
                              "DESVIAR_HUMANO"
                            }
                            onChange={(e) =>
                              void handleUpdateOrgPlanConcurrency(
                                selectedOrg.id,
                                {
                                  politica_desborde_concurrencia: e.target.value
                                }
                              )
                            }
                            className="mt-1.5 min-h-[44px] w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3.5 py-2 text-xs text-voxly-text"
                          >
                            <option value="DESVIAR_HUMANO">
                              Desviar al teléfono humano del local
                            </option>
                            <option value="RECHAZAR_OCUPADO">
                              Informar línea ocupada e invitar a WhatsApp
                            </option>
                          </select>
                        </div>
                      </div>
                    </div>

                    {/* 5. Fase 4: Infraestructura de Chatbot y Telefonía IA por Sucursal */}
                    <div className="space-y-4 border-t border-voxly-border pt-5">
                      <div>
                        <h3 className="text-xs font-bold uppercase tracking-wider text-voxly-muted">
                          Infraestructura Plug-and-Play de Chatbot y Bot de Llamadas por Sucursal
                        </h3>
                        <p className="mt-0.5 text-[11px] text-voxly-muted">
                          Asigna el número VoIP, IDs de Vapi/Retell, voz específica por sucursal y sincroniza el asistente en vivo cuando las credenciales estén cargadas.
                        </p>
                      </div>

                      <div className="space-y-4">
                        {selectedOrg.sucursales.map((suc) => {
                          const syncFb = syncBranchFeedback[suc.id];
                          return (
                            <div
                              key={`bots-hq-${suc.id}`}
                              className="space-y-4 rounded-2xl border border-voxly-border bg-voxly-elevated p-4"
                            >
                              <div className="flex flex-col justify-between gap-3 border-b border-voxly-border pb-3 sm:flex-row sm:items-center">
                                <div>
                                  <p className="text-sm font-bold text-voxly-text">
                                    {suc.nombre}
                                    {suc.esCasaMatriz && (
                                      <span className="ml-2 rounded bg-[#007BFF]/15 px-2 py-0.5 text-[10px] font-bold text-[#007BFF]">
                                        Casa Matriz
                                      </span>
                                    )}
                                  </p>
                                  <p className="text-[11px] text-voxly-muted">
                                    {suc.ciudad || "Paraguay"} • Menú:{" "}
                                    {suc.productosCount ?? 0} platos • Zonas:{" "}
                                    {suc.zonasCount ?? 0}
                                  </p>
                                </div>

                                <div className="flex flex-wrap items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleUpdateBranchBotsAdmin(suc.id, {
                                        bot_whatsapp_activo: !(
                                          suc.botWhatsappActivo ?? true
                                        )
                                      })
                                    }
                                    className={`min-h-[38px] rounded-xl border px-3 py-1.5 text-[11px] font-bold transition ${
                                      suc.botWhatsappActivo ?? true
                                        ? "border-[#2CEAA3]/45 bg-[#2CEAA3]/15 text-[#2CEAA3]"
                                        : "border-voxly-border bg-voxly-surface text-voxly-muted"
                                    }`}
                                  >
                                    WhatsApp IA:{" "}
                                    {suc.botWhatsappActivo ?? true
                                      ? "ACTIVO"
                                      : "PAUSADO"}
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleUpdateBranchBotsAdmin(suc.id, {
                                        bot_voz_activo: !(
                                          suc.botVozActivo ?? true
                                        )
                                      })
                                    }
                                    className={`min-h-[38px] rounded-xl border px-3 py-1.5 text-[11px] font-bold transition ${
                                      suc.botVozActivo ?? true
                                        ? "border-[#007BFF]/50 bg-[#007BFF]/15 text-[#007BFF]"
                                        : "border-voxly-border bg-voxly-surface text-voxly-muted"
                                    }`}
                                  >
                                    Llamadas IA:{" "}
                                    {suc.botVozActivo ?? true
                                      ? "ACTIVO"
                                      : "PAUSADO"}
                                  </button>

                                  <button
                                    type="button"
                                    disabled={syncingBranchId === suc.id}
                                    onClick={() =>
                                      void handleSyncVoiceAssistant(suc.id)
                                    }
                                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#007BFF] px-3.5 py-1.5 text-[11px] font-extrabold text-white transition hover:bg-[#0069D9] disabled:opacity-50"
                                  >
                                    <SvgIcon
                                      name="refresh"
                                      className="h-3.5 w-3.5"
                                    />
                                    <span>
                                      {syncingBranchId === suc.id
                                        ? "Sincronizando..."
                                        : "Sincronizar Asistente de Voz"}
                                    </span>
                                  </button>
                                </div>
                              </div>

                              {syncFb && (
                                <div
                                  className={`rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${
                                    syncFb.kind === "ok"
                                      ? "border-[#2CEAA3]/40 bg-[#2CEAA3]/10 text-[#2CEAA3]"
                                      : syncFb.kind === "warn"
                                        ? "border-amber-500/40 bg-amber-500/10 text-amber-400"
                                        : "border-rose-500/40 bg-rose-500/10 text-rose-400"
                                  }`}
                                >
                                  {syncFb.text}
                                </div>
                              )}

                              <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
                                <div>
                                  <label className="block text-[11px] font-bold text-voxly-text">
                                    Número VoIP / Teléfono Voz IA
                                  </label>
                                  <input
                                    type="text"
                                    defaultValue={suc.telefonoVozIa ?? ""}
                                    placeholder="+59521..."
                                    onBlur={(e) =>
                                      void handleUpdateBranchBotsAdmin(suc.id, {
                                        telefono_voz_ia:
                                          e.target.value.trim() || null
                                      })
                                    }
                                    className="mt-1 min-h-[40px] w-full rounded-xl border border-voxly-border bg-voxly-surface px-3 py-2 font-mono text-xs text-voxly-text"
                                  />
                                </div>

                                <div>
                                  <label className="block text-[11px] font-bold text-voxly-text">
                                    Vapi Phone Number ID
                                  </label>
                                  <input
                                    type="text"
                                    defaultValue={suc.vapiPhoneNumberId ?? ""}
                                    placeholder="pn_..."
                                    onBlur={(e) =>
                                      void handleUpdateBranchBotsAdmin(suc.id, {
                                        vapi_phone_number_id:
                                          e.target.value.trim() || null
                                      })
                                    }
                                    className="mt-1 min-h-[40px] w-full rounded-xl border border-voxly-border bg-voxly-surface px-3 py-2 font-mono text-xs text-voxly-text"
                                  />
                                </div>

                                <div>
                                  <label className="block text-[11px] font-bold text-voxly-text">
                                    Vapi Assistant ID
                                  </label>
                                  <input
                                    type="text"
                                    defaultValue={suc.vapiAssistantId ?? ""}
                                    placeholder="asst_..."
                                    onBlur={(e) =>
                                      void handleUpdateBranchBotsAdmin(suc.id, {
                                        vapi_assistant_id:
                                          e.target.value.trim() || null
                                      })
                                    }
                                    className="mt-1 min-h-[40px] w-full rounded-xl border border-voxly-border bg-voxly-surface px-3 py-2 font-mono text-xs text-voxly-text"
                                  />
                                </div>

                                <div>
                                  <label className="block text-[11px] font-bold text-voxly-text">
                                    Teléfono Emergencia / Desvío Humano
                                  </label>
                                  <input
                                    type="text"
                                    defaultValue={suc.telefonoEmergencia ?? ""}
                                    placeholder="+595981..."
                                    onBlur={(e) =>
                                      void handleUpdateBranchBotsAdmin(suc.id, {
                                        telefono_emergencia:
                                          e.target.value.trim() || null
                                      })
                                    }
                                    className="mt-1 min-h-[40px] w-full rounded-xl border border-voxly-border bg-voxly-surface px-3 py-2 font-mono text-xs text-voxly-text"
                                  />
                                </div>
                              </div>

                              <div className="grid grid-cols-1 gap-3 rounded-xl border border-voxly-border bg-voxly-surface p-3 md:grid-cols-3">
                                <label className="flex cursor-pointer items-center justify-between gap-2 text-xs">
                                  <div>
                                    <span className="block font-bold text-voxly-text">
                                      Voz Personalizada por Sucursal
                                    </span>
                                    <span className="text-[11px] text-voxly-muted">
                                      Sobreescribe la voz de la organización solo
                                      en este local
                                    </span>
                                  </div>
                                  <input
                                    type="checkbox"
                                    checked={Boolean(
                                      suc.usaVozPersonalizadaSucursal
                                    )}
                                    onChange={(e) =>
                                      void handleUpdateBranchBotsAdmin(suc.id, {
                                        usa_voz_personalizada_sucursal:
                                          e.target.checked
                                      })
                                    }
                                    className="h-4 w-4 accent-[#007BFF]"
                                  />
                                </label>

                                <div>
                                  <label className="block text-[11px] font-bold text-voxly-text">
                                    Nombre Visible de Voz (Sucursal)
                                  </label>
                                  <input
                                    type="text"
                                    defaultValue={
                                      suc.vozPersonalizadaNombre ?? ""
                                    }
                                    placeholder="Ej. Voz Santa Teresa"
                                    onBlur={(e) =>
                                      void handleUpdateBranchBotsAdmin(suc.id, {
                                        voz_personalizada_nombre:
                                          e.target.value.trim() || null
                                      })
                                    }
                                    className="mt-1 min-h-[38px] w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-1.5 text-xs text-voxly-text"
                                  />
                                </div>

                                <div>
                                  <label className="block text-[11px] font-bold text-voxly-text">
                                    ElevenLabs Voice ID (Sucursal)
                                  </label>
                                  <input
                                    type="text"
                                    defaultValue={suc.elevenlabsVoiceId ?? ""}
                                    placeholder="Vacío = hereda org / Voxly"
                                    onBlur={(e) =>
                                      void handleUpdateBranchBotsAdmin(suc.id, {
                                        elevenlabs_voice_id:
                                          e.target.value.trim() || null
                                      })
                                    }
                                    className="mt-1 min-h-[38px] w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-1.5 font-mono text-xs text-voxly-text"
                                  />
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </section>

                  {/* ==========================================================
                      FASE 5: SEMÁFORO DE PREPARACIÓN + LABORATORIO DE PRUEBAS EN VIVO
                      ========================================================== */}
                  {selectedOrg.sucursales.length > 0 && (
                    <section className="voxly-widget space-y-6 rounded-2xl border border-[#2CEAA3]/40 bg-voxly-surface p-5 shadow-sm sm:p-6">
                      <div className="flex flex-col justify-between gap-3 border-b border-voxly-border pb-4 sm:flex-row sm:items-center">
                        <div>
                          <span className="rounded-full bg-[#2CEAA3]/15 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-[#2CEAA3]">
                            Laboratorio Local y Diagnóstico • Fase 5
                          </span>
                          <h2 className="mt-1.5 text-base font-bold text-voxly-text sm:text-lg">
                            Semáforo de Preparación y Pruebas en Vivo (Chat + Voz)
                          </h2>
                          <p className="text-xs text-voxly-muted">
                            Verifica qué capas están listas para operar en vivo y
                            ejecuta pruebas reales de chat, pedidos, reservas y
                            desborde de concurrencia sin gastar saldo de Vapi.
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            value={labBranchId}
                            onChange={(e) => setLabBranchId(e.target.value)}
                            className="min-h-[42px] rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-2 text-xs font-bold text-voxly-text"
                          >
                            {selectedOrg.sucursales.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.nombre}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            disabled={loadingDiagnostico || !labBranchId}
                            onClick={() =>
                              void loadBranchDiagnostico(labBranchId)
                            }
                            className="min-h-[42px] rounded-xl border border-voxly-border bg-voxly-elevated px-3.5 py-2 text-xs font-bold text-voxly-text hover:border-[#007BFF] hover:text-[#007BFF] disabled:opacity-50"
                          >
                            {loadingDiagnostico
                              ? "Verificando..."
                              : "Refrescar Semáforo"}
                          </button>
                        </div>
                      </div>

                      {/* 1. Semáforo de Preparación del Bot */}
                      {diagnosticoBot && (
                        <div className="space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <h3 className="text-xs font-bold uppercase tracking-wider text-voxly-muted">
                              Semáforo de Preparación •{" "}
                              {diagnosticoBot.sucursalNombre}
                            </h3>
                            <button
                              type="button"
                              disabled={
                                syncingWebhookBranchId ===
                                diagnosticoBot.sucursalId
                              }
                              onClick={() =>
                                void handleSyncWhatsappWebhook(
                                  diagnosticoBot.sucursalId
                                )
                              }
                              className="min-h-[36px] rounded-xl border border-[#2CEAA3]/45 bg-[#2CEAA3]/10 px-3 py-1 text-[11px] font-bold text-[#2CEAA3] hover:bg-[#2CEAA3] hover:text-slate-950 disabled:opacity-50"
                            >
                              {syncingWebhookBranchId ===
                              diagnosticoBot.sucursalId
                                ? "Sincronizando..."
                                : "Sincronizar Webhook Evolution"}
                            </button>
                          </div>

                          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
                            {(
                              [
                                {
                                  label: "PostgreSQL",
                                  level: diagnosticoBot.postgresOk
                                    ? "green"
                                    : "red",
                                  value: diagnosticoBot.postgresOk
                                    ? "Conectado"
                                    : "Sin conexión"
                                },
                                {
                                  label: "Redis Caché / Locks",
                                  level: diagnosticoBot.redisOk
                                    ? "green"
                                    : "amber",
                                  value: diagnosticoBot.redisOk
                                    ? "Activo"
                                    : "Fallback memoria"
                                },
                                {
                                  label: "Cerebro OpenAI",
                                  level: diagnosticoBot.openaiConfigurado
                                    ? "green"
                                    : "red",
                                  value: diagnosticoBot.openaiConfigurado
                                    ? "API Key lista"
                                    : "Falta OPENAI_API_KEY"
                                },
                                {
                                  label: "Voz ElevenLabs",
                                  level: diagnosticoBot.elevenLabsConfigurado
                                    ? "green"
                                    : "amber",
                                  value: diagnosticoBot.elevenLabsConfigurado
                                    ? "Configurado"
                                    : "Opcional pendiente"
                                },
                                {
                                  label: "Voz Oficial Voxly",
                                  level: diagnosticoBot.vozOficialConfigurada
                                    ? "green"
                                    : "amber",
                                  value: diagnosticoBot.vozOficialConfigurada
                                    ? "Asignada"
                                    : "Pendiente ID"
                                },
                                {
                                  label: "Telefonía Vapi",
                                  level: diagnosticoBot.vapiConfigurado
                                    ? "green"
                                    : "amber",
                                  value: diagnosticoBot.vapiConfigurado
                                    ? "Credenciales listas"
                                    : "Modo Plug-and-Play"
                                },
                                {
                                  label: "WhatsApp QR",
                                  level: diagnosticoBot.whatsappConectado
                                    ? "green"
                                    : diagnosticoBot.whatsappEstado === "ERROR"
                                      ? "red"
                                      : "amber",
                                  value: diagnosticoBot.whatsappConectado
                                    ? "Conectado"
                                    : diagnosticoBot.whatsappEstado === "ERROR"
                                      ? `Error: ${diagnosticoBot.whatsappError ?? "sin detalle"}`
                                      : diagnosticoBot.whatsappEstado ===
                                          "PENDIENTE_QR"
                                        ? "Esperando escaneo del QR"
                                        : "Desconectado"
                                },
                                {
                                  label: "Webhook WhatsApp",
                                  level: diagnosticoBot.webhookSincronizado
                                    ? "green"
                                    : "amber",
                                  value: diagnosticoBot.webhookSincronizado
                                    ? "Sincronizado"
                                    : "Sin sincronizar"
                                },
                                {
                                  label: "Menú en Caché",
                                  level:
                                    diagnosticoBot.menuEnRedis.cantidadPlatos >
                                    0
                                      ? "green"
                                      : "red",
                                  value: `${diagnosticoBot.menuEnRedis.cantidadPlatos} platos`
                                },
                                {
                                  label: "Carta PDF Oficial",
                                  level: diagnosticoBot.pdfMenuCargado
                                    ? "green"
                                    : "amber",
                                  value: diagnosticoBot.pdfMenuCargado
                                    ? "Cargada"
                                    : "Opcional sin PDF"
                                },
                                {
                                  label: "Google Calendar",
                                  level: diagnosticoBot.googleCalendarConectado
                                    ? "green"
                                    : "amber",
                                  value: diagnosticoBot.googleCalendarConectado
                                    ? "Conectado"
                                    : "Solo local"
                                },
                                {
                                  label: "Horarios y Alias",
                                  level:
                                    diagnosticoBot.horariosYTransferenciaCargados
                                      ? "green"
                                      : "amber",
                                  value:
                                    diagnosticoBot.horariosYTransferenciaCargados
                                      ? "Completos"
                                      : "Revisar datos"
                                }
                              ] as const
                            ).map((item) => {
                              const styles =
                                item.level === "green"
                                  ? "border-[#2CEAA3]/35 bg-[#2CEAA3]/10 text-[#2CEAA3]"
                                  : item.level === "red"
                                    ? "border-rose-500/40 bg-rose-500/10 text-rose-400"
                                    : "border-amber-500/35 bg-amber-500/10 text-amber-400";
                              return (
                                <div
                                  key={item.label}
                                  className={`rounded-xl border p-3 ${styles}`}
                                >
                                  <p className="text-[10px] font-bold uppercase tracking-wider opacity-85">
                                    {item.label}
                                  </p>
                                  <p className="mt-1 text-xs font-extrabold">
                                    {item.value}
                                  </p>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* 2. Simulador de Chat Real (Sandbox + Inspector) */}
                      {labBranchId && (
                        <div className="border-t border-voxly-border pt-5">
                          <ChatBotSimulator
                            sucursalId={labBranchId}
                            sucursalNombre={
                              selectedOrg.sucursales.find(
                                (s) => s.id === labBranchId
                              )?.nombre ?? "Sucursal"
                            }
                          />
                        </div>
                      )}

                      {/* 3. Simulador Local de Llamadas y Concurrencia (Sin Gastar Saldo Vapi) */}
                      {labBranchId && (
                        <div className="space-y-4 border-t border-voxly-border pt-5">
                          <div>
                            <h3 className="text-xs font-bold uppercase tracking-wider text-voxly-muted">
                              Simulador Local de Llamadas y Concurrencia (Sin
                              Gastar Saldo Vapi)
                            </h3>
                            <p className="mt-0.5 text-xs text-voxly-muted">
                              Ejecuta escenarios reales contra el pipeline de
                              telefonía de Fase 4 para comprobar pedidos en{" "}
                              <code>/caja</code>, reservas y desborde de
                              concurrencia en <code>/dashboard/llamadas</code>.
                            </p>
                          </div>

                          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                            <button
                              type="button"
                              disabled={Boolean(runningCallScenario)}
                              onClick={() =>
                                void handleRunCallSimulation(
                                  labBranchId,
                                  "LLAMADA_PEDIDO"
                                )
                              }
                              className="min-h-[54px] rounded-2xl border border-[#007BFF]/45 bg-[#007BFF]/15 px-4 py-3 text-left transition hover:bg-[#007BFF] hover:text-white disabled:opacity-50"
                            >
                              <p className="text-xs font-extrabold">
                                {runningCallScenario === "LLAMADA_PEDIDO"
                                  ? "Simulando llamada..."
                                  : "1. Simular Llamada + Pedido"}
                              </p>
                              <p className="mt-0.5 text-[11px] opacity-80">
                                Crea pedido Voz IA en /caja + puente WhatsApp
                              </p>
                            </button>

                            <button
                              type="button"
                              disabled={Boolean(runningCallScenario)}
                              onClick={() =>
                                void handleRunCallSimulation(
                                  labBranchId,
                                  "LLAMADA_RESERVA"
                                )
                              }
                              className="min-h-[54px] rounded-2xl border border-[#2CEAA3]/45 bg-[#2CEAA3]/15 px-4 py-3 text-left transition hover:bg-[#2CEAA3] hover:text-slate-950 disabled:opacity-50"
                            >
                              <p className="text-xs font-extrabold">
                                {runningCallScenario === "LLAMADA_RESERVA"
                                  ? "Simulando reserva..."
                                  : "2. Simular Llamada + Reserva"}
                              </p>
                              <p className="mt-0.5 text-[11px] opacity-80">
                                Valida cupo con lock Redis y agenda mesa real
                              </p>
                            </button>

                            <button
                              type="button"
                              disabled={Boolean(runningCallScenario)}
                              onClick={() =>
                                void handleRunCallSimulation(
                                  labBranchId,
                                  "PRUEBA_CONCURRENCIA_DESBORDE"
                                )
                              }
                              className="min-h-[54px] rounded-2xl border border-amber-500/45 bg-amber-500/15 px-4 py-3 text-left text-amber-400 transition hover:bg-amber-500 hover:text-slate-950 disabled:opacity-50"
                            >
                              <p className="text-xs font-extrabold">
                                {runningCallScenario ===
                                "PRUEBA_CONCURRENCIA_DESBORDE"
                                  ? "Ejecutando prueba..."
                                  : "3. Prueba Concurrencia / Desborde"}
                              </p>
                              <p className="mt-0.5 text-[11px] opacity-85">
                                Llena el cupo simultáneo y dispara desvío humano
                              </p>
                            </button>
                          </div>

                          {callSimError && (
                            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs font-semibold text-rose-400">
                              {callSimError}
                            </div>
                          )}

                          {callSimResult && (
                            <div className="rounded-2xl border border-[#007BFF]/40 bg-voxly-elevated p-4 text-xs">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="rounded-full bg-[#007BFF]/15 px-2.5 py-0.5 font-bold text-[#007BFF]">
                                    Estado:{" "}
                                    {formatCallStatusLabel(
                                      callSimResult.estadoFinal
                                    )}
                                  </span>
                                  <span className="rounded-full bg-[#2CEAA3]/15 px-2.5 py-0.5 font-bold text-[#2CEAA3]">
                                    Voz: {callSimResult.vozUtilizada}
                                  </span>
                                  <span className="rounded-full border border-voxly-border bg-voxly-surface px-2.5 py-0.5 font-mono text-[11px] text-voxly-text">
                                    Admisión: {callSimResult.accionAdmision}
                                  </span>
                                </div>
                                <a
                                  href={`/dashboard/llamadas?sucursalId=${encodeURIComponent(
                                    labBranchId
                                  )}`}
                                  className="font-bold text-[#007BFF] underline hover:opacity-80"
                                >
                                  Ver en Historial de Llamadas
                                </a>
                              </div>
                              <p className="mt-2 text-voxly-muted">
                                {callSimResult.detalle}
                              </p>
                            </div>
                          )}
                        </div>
                      )}
                    </section>
                  )}

                  <section
                    className="voxly-widget rounded-2xl border border-voxly-border bg-voxly-surface p-5 shadow-sm"
                    style={{ animationDelay: "140ms" }}
                  >
                    <h2 className="text-xs font-bold uppercase tracking-wider text-voxly-muted">
                      Usuarios en Lista Blanca Google •{" "}
                      {selectedOrg.usuarios.length}
                    </h2>
                    {welcomeNotice && (
                      <p
                        role="status"
                        className={`mt-3 rounded-xl border px-3 py-2 text-xs font-semibold ${
                          welcomeNotice.kind === "ok"
                            ? "border-teal-500/30 bg-teal-500/10 text-[#0D9488]"
                            : welcomeNotice.kind === "warn"
                              ? "border-amber-500/30 bg-amber-500/10 text-amber-500"
                              : "border-rose-500/30 bg-rose-500/10 text-rose-400"
                        }`}
                      >
                        {welcomeNotice.text}
                      </p>
                    )}
                    <div className="mt-3 divide-y divide-voxly-border">
                      {selectedOrg.usuarios.map((u) => {
                        const branchName = selectedOrg.sucursales.find(
                          (s) => s.id === u.sucursalId
                        )?.nombre;
                        return (
                          <div
                            key={u.id}
                            className="flex items-center justify-between py-3"
                          >
                            <div>
                              <p className="text-sm font-semibold text-voxly-text">
                                {stripParentheses(u.nombre)}
                                <span className="ml-2 rounded bg-[#007BFF]/15 px-2 py-0.5 text-[10px] font-bold text-[#007BFF]">
                                  {formatRoleLabel(u.rol)}
                                </span>
                              </p>
                              <p className="text-xs text-voxly-muted">
                                {u.email}
                                {u.rol === "ENCARGADO" &&
                                  ` • Sucursal fija: ${branchName ?? "Asignada"}`}
                              </p>
                            </div>
                            <div className="flex shrink-0 items-center gap-3">
                              {u.activo &&
                                (u.rol === "DUENO" || u.rol === "ENCARGADO") && (
                                  <button
                                    type="button"
                                    disabled={resendingWelcomeId === u.id}
                                    onClick={() =>
                                      void handleResendWelcome(u.id, u.email)
                                    }
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-voxly-border px-2.5 py-1.5 text-[11px] font-semibold text-voxly-text transition hover:border-[#007BFF]/50 hover:text-[#007BFF] disabled:opacity-60"
                                  >
                                    <svg
                                      viewBox="0 0 24 24"
                                      className="h-3.5 w-3.5"
                                      fill="none"
                                      stroke="currentColor"
                                      strokeWidth="2"
                                      strokeLinecap="round"
                                      strokeLinejoin="round"
                                      aria-hidden="true"
                                    >
                                      <rect x="3" y="5" width="18" height="14" rx="2" />
                                      <path d="m3 7 9 6 9-6" />
                                    </svg>
                                    {resendingWelcomeId === u.id
                                      ? "Enviando..."
                                      : "Reenviar bienvenida"}
                                  </button>
                                )}
                              <span className="text-xs font-bold text-[#007BFF]">
                                {u.activo ? "Autorizado" : "Revocado"}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                </div>
              )}

              {/* ================================================================
                  MÓDULO 3: PAGOS Y SUSCRIPCIONES
                  ================================================================ */}
              {activeModule === "pagos" && (
                <PagosPanel
                  cargos={pagos}
                  organizaciones={organizaciones}
                  onReload={loadAllHqData}
                  onAgregarCargo={abrirAgregarCargo}
                />
              )}

              {/* ================================================================
                  MÓDULO 4: CANALES
                  ================================================================ */}
              {activeModule === "canales" && (
                <div className="space-y-6">
                  <div>
                    <h1 className="text-xl font-bold text-voxly-text sm:text-2xl">
                      Canales de Restaurantes
                    </h1>
                    <p className="mt-1 text-xs text-voxly-muted">
                      Vinculación WhatsApp QR en vivo con cifrado AES-256-GCM y
                      configuración de Voz IA por sucursal
                    </p>
                  </div>

                  <div className="space-y-4">
                    {organizaciones.map((org, orgIdx) => (
                      <div
                        key={org.id}
                        style={{ animationDelay: `${orgIdx * 60}ms` }}
                        className="voxly-widget rounded-2xl border border-voxly-border bg-voxly-surface p-5 shadow-sm"
                      >
                        <div className="flex items-center justify-between">
                          <h2 className="text-base font-bold text-voxly-text">
                            {org.nombre}
                          </h2>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="rounded-md bg-[#007BFF]/15 px-2.5 py-0.5 text-[10px] font-bold text-[#007BFF]">
                              Plan {formatPlanLabel(org.plan)}
                            </span>
                            <span
                              className={`rounded-md px-2.5 py-0.5 text-[10px] font-bold ${
                                org.limiteMinutosVoz > 0
                                  ? "bg-[#2CEAA3]/15 text-[#2CEAA3]"
                                  : "bg-voxly-elevated text-voxly-muted"
                              }`}
                            >
                              {org.limiteMinutosVoz > 0
                                ? `Llamadas IA: ${org.limiteMinutosVoz} min/mes`
                                : "Llamadas no incluidas"}
                            </span>
                            <span className="rounded-md bg-voxly-elevated px-2.5 py-0.5 text-[10px] font-bold text-voxly-muted">
                              {formatChannelModeLabel(org.modoCanales)}
                            </span>
                          </div>
                        </div>

                        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
                          {org.sucursales.map((suc) => (
                            <div
                              key={suc.id}
                              className="rounded-xl border border-voxly-border bg-voxly-elevated p-4 transition hover:border-[#007BFF]/40"
                            >
                              <div className="flex items-center justify-between">
                                <div>
                                  <p className="text-sm font-bold text-voxly-text">
                                    {suc.nombre}
                                  </p>
                                  <p className="text-xs text-voxly-muted">
                                    Instancia:{" "}
                                    <code>
                                      {suc.evolutionInstance ??
                                        "Sin inicializar"}
                                    </code>
                                  </p>
                                </div>
                                <span
                                  className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                                    suc.whatsappConectado
                                      ? "bg-[#007BFF]/15 text-[#007BFF]"
                                      : "border border-voxly-border bg-voxly-surface text-voxly-muted"
                                  }`}
                                >
                                  {suc.whatsappConectado
                                    ? "WhatsApp conectado"
                                    : "WhatsApp sin conectar"}
                                </span>
                              </div>

                              {suc.maskedToken && (
                                <p className="mt-2 font-mono text-[11px] text-[#007BFF]">
                                  AES-256-GCM: {suc.maskedToken}
                                </p>
                              )}

                              <p className="mt-2 text-xs text-voxly-muted">
                                Vapi ID:{" "}
                                <strong className="text-voxly-text">
                                  {suc.vapiAssistantId ?? "—"}
                                </strong>{" "}
                                • ElevenLabs:{" "}
                                <strong className="text-voxly-text">
                                  {suc.elevenlabsVoiceId ?? "—"}
                                </strong>
                              </p>
                              <p className="mt-0.5 text-xs text-voxly-muted">
                                Desvío emergencia:{" "}
                                <strong className="text-voxly-text">
                                  {suc.telefonoEmergencia ?? "—"}
                                </strong>
                              </p>

                              <div className="mt-4 flex flex-wrap gap-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleOpenBranchQrModal(org, suc)
                                  }
                                  className="min-h-[38px] rounded-xl bg-[#007BFF] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0069D9]"
                                >
                                  Vincular WhatsApp
                                </button>
                                <button
                                  type="button"
                                  disabled={syncingWebhookBranchId === suc.id}
                                  onClick={() =>
                                    void handleSyncWhatsappWebhook(suc.id)
                                  }
                                  className="min-h-[38px] rounded-xl border border-[#2CEAA3]/45 bg-[#2CEAA3]/10 px-3.5 py-1.5 text-xs font-semibold text-[#2CEAA3] transition hover:bg-[#2CEAA3] hover:text-slate-950 disabled:opacity-50"
                                >
                                  {syncingWebhookBranchId === suc.id
                                    ? "Sincronizando..."
                                    : "Sincronizar Webhook"}
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setVoiceEditBranch({
                                      sucursalId: suc.id,
                                      sucursalNombre: suc.nombre,
                                      vapiAssistantId:
                                        suc.vapiAssistantId ?? "",
                                      elevenlabsVoiceId:
                                        suc.elevenlabsVoiceId ?? "",
                                      telefonoEmergencia:
                                        suc.telefonoEmergencia ?? ""
                                    })
                                  }
                                  className="min-h-[38px] rounded-xl border border-voxly-border bg-voxly-surface px-3.5 py-1.5 text-xs font-semibold text-voxly-text hover:border-[#007BFF]/50"
                                >
                                  Configurar Voz y Desvío
                                </button>
                              </div>
                              {webhookFeedback[suc.id] && (
                                <p
                                  className={`mt-2 text-[11px] font-semibold ${
                                    webhookFeedback[suc.id]?.ok
                                      ? "text-[#2CEAA3]"
                                      : "text-amber-400"
                                  }`}
                                >
                                  {webhookFeedback[suc.id]?.text}
                                </p>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* ================================================================
                  MÓDULO 5: CONSUMO Y CUOTAS DE VOZ
                  ================================================================ */}
              {activeModule === "consumo" && (
                <UsoConsumoPanel onAbrirPlanes={() => setActiveModule("bots_planes")} />
              )}

              {/* ================================================================
                  MÓDULO 6: AUDITORÍA Y SALUD
                  ================================================================ */}
              {activeModule === "sistema" && (
                <div className="space-y-6">
                  <div>
                    <h1 className="text-xl font-bold text-voxly-text sm:text-2xl">
                      Auditoría y Salud de Infraestructura
                    </h1>
                    <p className="mt-1 text-xs text-voxly-muted">
                      Estado en vivo de PostgreSQL, Redis y Evolution API junto
                      con la bitácora inmutable
                    </p>
                  </div>

                  <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <div
                      className="voxly-widget rounded-2xl border border-voxly-border bg-voxly-surface p-5 shadow-sm"
                      style={{ animationDelay: "0ms" }}
                    >
                      <p className="text-xs text-voxly-muted">
                        Base de Datos PostgreSQL
                      </p>
                      <p className="mt-2 text-xl font-bold text-[#007BFF]">
                        {sistema?.salud.postgresql ?? "VERIFICANDO"}
                      </p>
                    </div>

                    <div
                      className="voxly-widget rounded-2xl border border-voxly-border bg-voxly-surface p-5 shadow-sm"
                      style={{ animationDelay: "60ms" }}
                    >
                      <p className="text-xs text-voxly-muted">Motor Redis 7</p>
                      <p className="mt-2 text-xl font-bold text-[#007BFF]">
                        {sistema?.salud.redis ?? "VERIFICANDO"}
                      </p>
                    </div>

                    <div
                      className="voxly-widget rounded-2xl border border-voxly-border bg-voxly-surface p-5 shadow-sm"
                      style={{ animationDelay: "120ms" }}
                    >
                      <p className="text-xs text-voxly-muted">
                        Gateway Evolution API
                      </p>
                      <p className="mt-2 text-xl font-bold text-[#007BFF]">
                        {sistema?.salud.evolutionApi ?? "VERIFICANDO"}
                      </p>
                    </div>
                  </section>

                  <section
                    className="voxly-widget rounded-2xl border border-voxly-border bg-voxly-surface p-5 shadow-sm"
                    style={{ animationDelay: "180ms" }}
                  >
                    <h2 className="text-xs font-bold uppercase tracking-wider text-voxly-muted">
                      Bitácora Cronológica de Desarrolladores
                    </h2>
                    {!sistema || sistema.auditLogs.length === 0 ? (
                      <p className="mt-3 text-xs text-voxly-muted">
                        Aún no hay eventos registrados en la bitácora.
                      </p>
                    ) : (
                      <div className="mt-4 divide-y divide-voxly-border">
                        {sistema.auditLogs.map((log) => (
                          <div
                            key={log.id}
                            className="flex flex-col justify-between gap-2 py-3 sm:flex-row sm:items-center"
                          >
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="rounded bg-[#007BFF]/15 px-2 py-0.5 font-mono text-[11px] font-bold text-[#007BFF]">
                                  {log.accion}
                                </span>
                                <span className="text-xs font-semibold text-voxly-text">
                                  {log.organizacionNombre}
                                </span>
                              </div>
                              <p className="mt-1 text-xs text-voxly-muted">
                                Actor: {log.actorEmail} • Detalle:{" "}
                                <code>{JSON.stringify(log.detalle)}</code>
                              </p>
                            </div>
                            <span className="text-[11px] text-voxly-muted">
                              {formatDateTimePy(log.createdAt)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                </div>
              )}

              {/* ================================================================
                  MÓDULO FASE 4: BOTS, VOCES PREDETERMINADAS Y MATRIZ DE PLANES
                  ================================================================ */}
              {activeModule === "bots_planes" && (
                <div className="space-y-6">
                  <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
                    <div>
                      <h1 className="text-xl font-bold text-voxly-text sm:text-2xl">
                        Bots, Voces y Matriz de Planes
                      </h1>
                      <p className="mt-1 text-xs text-voxly-muted">
                        Define la Voz Oficial Predeterminada de Voxly y la
                        capacidad base de llamadas simultáneas por plan.
                      </p>
                    </div>
                  </div>

                  {/* Estado Plug-and-Play de Credenciales Telefónicas */}
                  {globalVoiceCfg &&
                  globalVoiceCfg.missingTelephonyKeys.length > 0 ? (
                    <div className="flex flex-col gap-2 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex items-start gap-3">
                        <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-amber-500/20 text-amber-400">
                          <SvgIcon name="alert" className="h-4 w-4" />
                        </span>
                        <div>
                          <p className="text-xs font-bold text-amber-400">
                            Modo Plug-and-Play Activo — Credenciales de Telefonía
                            Pendientes
                          </p>
                          <p className="mt-0.5 text-[11px] text-voxly-muted">
                            Toda tu configuración de voces, planes y sucursales se
                            guarda en PostgreSQL ahora mismo. Para activar
                            llamadas reales en vivo, agrega en{" "}
                            <code className="font-mono text-voxly-text">.env</code>:{" "}
                            <span className="font-mono font-semibold text-amber-300">
                              {globalVoiceCfg.missingTelephonyKeys.join(", ")}
                            </span>
                            .
                          </p>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center gap-3 rounded-2xl border border-[#2CEAA3]/40 bg-[#2CEAA3]/10 p-4">
                      <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#2CEAA3]/20 text-[#2CEAA3]">
                        <SvgIcon name="check" className="h-4 w-4" />
                      </span>
                      <p className="text-xs font-semibold text-[#2CEAA3]">
                        Motor de Telefonía IA ({globalVoiceDraft.proveedorTelefonia}
                        ) listo y autenticado para sincronización en vivo.
                      </p>
                    </div>
                  )}

                  {/* Catálogo de voces: oficiales (planes Plus / Signature) y voces propias de clientes */}
                  <AdminVoiceCatalogPanel organizaciones={organizaciones} />

                  {globalVoiceFeedback && (
                    <div
                      className={`rounded-2xl border px-4 py-3 text-xs font-bold ${
                        globalVoiceFeedback.kind === "ok"
                          ? "border-[#2CEAA3]/40 bg-[#2CEAA3]/10 text-[#2CEAA3]"
                          : "border-rose-500/40 bg-rose-500/10 text-rose-400"
                      }`}
                    >
                      {globalVoiceFeedback.text}
                    </div>
                  )}

                  <form
                    onSubmit={(e) => void handleSaveGlobalVoiceConfig(e)}
                    className="space-y-6"
                  >
                    {/* 1. Configuración Global de Voz Predeterminada */}
                    <section className="voxly-widget space-y-5 rounded-2xl border border-voxly-border bg-voxly-surface p-5 shadow-sm sm:p-6">
                      <div className="flex flex-col justify-between gap-3 border-b border-voxly-border pb-4 sm:flex-row sm:items-center">
                        <div>
                          <h2 className="text-base font-bold text-voxly-text">
                            Configuración Global de Voz Predeterminada
                          </h2>
                          <p className="mt-0.5 text-xs text-voxly-muted">
                            Esta voz se asigna automáticamente a todas las
                            empresas y sucursales con configuración estándar
                            (Predeterminada Voxly), sin costo adicional.
                          </p>
                        </div>

                        <button
                          type="button"
                          disabled={previewingVoice}
                          onClick={() =>
                            void handlePlayVoicePreview(
                              globalVoiceDraft.vozPredeterminadaProviderId.trim() ||
                                null
                            )
                          }
                          className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-xl border border-[#2CEAA3]/45 bg-[#2CEAA3]/15 px-4 py-2 text-xs font-extrabold text-[#2CEAA3] transition hover:bg-[#2CEAA3] hover:text-slate-950 disabled:opacity-50"
                        >
                          <span>
                            {previewingVoice
                              ? "Sintetizando muestra..."
                              : "Escuchar Voz Predeterminada"}
                          </span>
                        </button>
                      </div>

                      {voicePreviewWarning && (
                        <p className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-400">
                          {voicePreviewWarning}
                        </p>
                      )}

                      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                        <div>
                          <label className="block text-xs font-bold text-voxly-text">
                            Proveedor de Telefonía IA
                          </label>
                          <select
                            value={globalVoiceDraft.proveedorTelefonia}
                            onChange={(e) =>
                              setGlobalVoiceDraft((prev) => ({
                                ...prev,
                                proveedorTelefonia: e.target
                                  .value as ProveedorTelefonia
                              }))
                            }
                            className="mt-1.5 min-h-[44px] w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3.5 py-2 text-xs font-semibold text-voxly-text"
                          >
                            <option value="VAPI">Vapi (Recomendado)</option>
                            <option value="RETELL">Retell AI</option>
                          </select>
                        </div>

                        <div>
                          <label className="block text-xs font-bold text-voxly-text">
                            Nombre Comercial de Voz Predeterminada
                          </label>
                          <input
                            type="text"
                            value={globalVoiceDraft.vozPredeterminadaNombre}
                            onChange={(e) =>
                              setGlobalVoiceDraft((prev) => ({
                                ...prev,
                                vozPredeterminadaNombre: e.target.value
                              }))
                            }
                            placeholder="Voz Oficial Voxly"
                            className="mt-1.5 min-h-[44px] w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3.5 py-2 text-xs text-voxly-text"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-bold text-voxly-text">
                            ElevenLabs Voice ID Global (Privado HQ)
                          </label>
                          <input
                            type="text"
                            value={globalVoiceDraft.vozPredeterminadaProviderId}
                            onChange={(e) =>
                              setGlobalVoiceDraft((prev) => ({
                                ...prev,
                                vozPredeterminadaProviderId: e.target.value
                              }))
                            }
                            placeholder="Ej. JBFqnCBsd6RMkjVDRZzb"
                            className="mt-1.5 min-h-[44px] w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3.5 py-2 font-mono text-xs text-voxly-text"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-4 rounded-2xl border border-voxly-border bg-voxly-elevated p-4 md:grid-cols-3">
                        <div>
                          <div className="flex items-center justify-between text-xs font-bold text-voxly-text">
                            <span>Estabilidad</span>
                            <span className="font-mono text-[#007BFF]">
                              {globalVoiceDraft.vozEstabilidad.toFixed(2)}
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={1}
                            step={0.05}
                            value={globalVoiceDraft.vozEstabilidad}
                            onChange={(e) =>
                              setGlobalVoiceDraft((prev) => ({
                                ...prev,
                                vozEstabilidad: Number(e.target.value)
                              }))
                            }
                            className="mt-2.5 w-full accent-[#007BFF]"
                          />
                          <p className="mt-1 text-[11px] text-voxly-muted">
                            Valores medios (0.50–0.65) suenan más humanos y menos
                            monótonos.
                          </p>
                        </div>

                        <div>
                          <div className="flex items-center justify-between text-xs font-bold text-voxly-text">
                            <span>Similitud</span>
                            <span className="font-mono text-[#007BFF]">
                              {globalVoiceDraft.vozSimilitud.toFixed(2)}
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={1}
                            step={0.05}
                            value={globalVoiceDraft.vozSimilitud}
                            onChange={(e) =>
                              setGlobalVoiceDraft((prev) => ({
                                ...prev,
                                vozSimilitud: Number(e.target.value)
                              }))
                            }
                            className="mt-2.5 w-full accent-[#007BFF]"
                          />
                          <p className="mt-1 text-[11px] text-voxly-muted">
                            Fidelidad respecto a la muestra original de la voz.
                          </p>
                        </div>

                        <div>
                          <div className="flex items-center justify-between text-xs font-bold text-voxly-text">
                            <span>Velocidad de Habla</span>
                            <span className="font-mono text-[#007BFF]">
                              {globalVoiceDraft.vozVelocidad.toFixed(2)}x
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0.7}
                            max={1.3}
                            step={0.05}
                            value={globalVoiceDraft.vozVelocidad}
                            onChange={(e) =>
                              setGlobalVoiceDraft((prev) => ({
                                ...prev,
                                vozVelocidad: Number(e.target.value)
                              }))
                            }
                            className="mt-2.5 w-full accent-[#007BFF]"
                          />
                          <p className="mt-1 text-[11px] text-voxly-muted">
                            1.00x es velocidad conversacional natural en Paraguay.
                          </p>
                        </div>
                      </div>
                    </section>

                    {/* 2. Editor de Matriz de Planes con Concurrencia Escalable */}
                    <section className="voxly-widget space-y-5 rounded-2xl border border-voxly-border bg-voxly-surface p-5 shadow-sm sm:p-6">
                      <div>
                        <h2 className="text-base font-bold text-voxly-text">
                          Matriz Editable de Planes y Concurrencia Simultánea
                        </h2>
                        <p className="mt-0.5 text-xs text-voxly-muted">
                          Al modificar un plan aquí, todas las organizaciones sin
                          override comercial heredan instantáneamente los nuevos
                          límites de llamadas simultáneas y minutos.
                        </p>
                      </div>

                      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
                        {(["ESENCIAL", "PRO", "ENTERPRISE"] as const).map(
                          (planKey) => {
                            const cfg = globalVoiceDraft.planesConfig[planKey];
                            const accentBadge =
                              planKey === "ENTERPRISE"
                                ? "bg-[#2CEAA3]/15 text-[#2CEAA3]"
                                : planKey === "PRO"
                                  ? "bg-[#007BFF]/15 text-[#007BFF]"
                                  : "bg-slate-500/20 text-voxly-muted";
                            return (
                              <div
                                key={planKey}
                                className="space-y-4 rounded-2xl border border-voxly-border bg-voxly-elevated p-4"
                              >
                                <div className="flex items-center justify-between border-b border-voxly-border pb-3">
                                  <span className="text-sm font-extrabold text-voxly-text">
                                    Plan {formatPlanLabel(planKey)}
                                  </span>
                                  <span
                                    className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${accentBadge}`}
                                  >
                                    {cfg.maxLlamadasSimultaneas} en simultáneo
                                  </span>
                                </div>

                                <label className="flex min-h-[44px] cursor-pointer items-center justify-between rounded-xl border border-voxly-border bg-voxly-surface px-3.5 py-2.5 text-xs">
                                  <span className="font-semibold text-voxly-text">
                                    Habilitar Bot de Llamadas IA
                                  </span>
                                  <input
                                    type="checkbox"
                                    checked={cfg.vozTelefonica}
                                    onChange={(e) =>
                                      setGlobalVoiceDraft((prev) => ({
                                        ...prev,
                                        planesConfig: {
                                          ...prev.planesConfig,
                                          [planKey]: {
                                            ...prev.planesConfig[planKey],
                                            vozTelefonica: e.target.checked
                                          }
                                        }
                                      }))
                                    }
                                    className="h-4 w-4 accent-[#007BFF]"
                                  />
                                </label>

                                <label className="flex min-h-[44px] cursor-pointer items-center justify-between rounded-xl border border-voxly-border bg-voxly-surface px-3.5 py-2.5 text-xs">
                                  <span className="font-semibold text-voxly-text">
                                    Permitir Voz Personalizada
                                  </span>
                                  <input
                                    type="checkbox"
                                    checked={cfg.vozPersonalizada}
                                    onChange={(e) =>
                                      setGlobalVoiceDraft((prev) => ({
                                        ...prev,
                                        planesConfig: {
                                          ...prev.planesConfig,
                                          [planKey]: {
                                            ...prev.planesConfig[planKey],
                                            vozPersonalizada: e.target.checked
                                          }
                                        }
                                      }))
                                    }
                                    className="h-4 w-4 accent-[#007BFF]"
                                  />
                                </label>

                                <div>
                                  <label className="block text-[11px] font-bold text-voxly-text">
                                    Llamadas Simultáneas Base
                                  </label>
                                  <input
                                    type="number"
                                    min={0}
                                    max={200}
                                    value={cfg.maxLlamadasSimultaneas}
                                    onChange={(e) =>
                                      setGlobalVoiceDraft((prev) => ({
                                        ...prev,
                                        planesConfig: {
                                          ...prev.planesConfig,
                                          [planKey]: {
                                            ...prev.planesConfig[planKey],
                                            maxLlamadasSimultaneas: Math.max(
                                              0,
                                              Math.min(
                                                200,
                                                Number(e.target.value) || 0
                                              )
                                            )
                                          }
                                        }
                                      }))
                                    }
                                    className="mt-1 min-h-[44px] w-full rounded-xl border border-voxly-border bg-voxly-surface px-3.5 py-2 font-mono text-xs text-voxly-text"
                                  />
                                </div>

                                <div>
                                  <label className="block text-[11px] font-bold text-voxly-text">
                                    Minutos de Voz Incluidos / Mes
                                  </label>
                                  <input
                                    type="number"
                                    min={0}
                                    max={50000}
                                    value={cfg.minutosIncluidos}
                                    onChange={(e) =>
                                      setGlobalVoiceDraft((prev) => ({
                                        ...prev,
                                        planesConfig: {
                                          ...prev.planesConfig,
                                          [planKey]: {
                                            ...prev.planesConfig[planKey],
                                            minutosIncluidos: Math.max(
                                              0,
                                              Math.min(
                                                50000,
                                                Number(e.target.value) || 0
                                              )
                                            )
                                          }
                                        }
                                      }))
                                    }
                                    className="mt-1 min-h-[44px] w-full rounded-xl border border-voxly-border bg-voxly-surface px-3.5 py-2 font-mono text-xs text-voxly-text"
                                  />
                                </div>

                                <PlanComercialEditor
                                  cfg={cfg}
                                  onChange={(cambios) =>
                                    setGlobalVoiceDraft((prev) => ({
                                      ...prev,
                                      planesConfig: {
                                        ...prev.planesConfig,
                                        [planKey]: {
                                          ...prev.planesConfig[planKey],
                                          ...cambios
                                        }
                                      }
                                    }))
                                  }
                                />
                              </div>
                            );
                          }
                        )}
                      </div>

                      <div className="flex justify-end border-t border-voxly-border pt-4">
                        <button
                          type="submit"
                          disabled={savingGlobalVoice}
                          className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#007BFF] px-6 py-3 text-xs font-extrabold text-white shadow-sm transition hover:bg-[#0069D9] disabled:opacity-50 sm:w-auto"
                        >
                          <SvgIcon name="check" className="h-4 w-4" />
                          <span>
                            {savingGlobalVoice
                              ? "Guardando cambios..."
                              : "Guardar Voz Predeterminada y Matriz de Planes"}
                          </span>
                        </button>
                      </div>
                    </section>
                  </form>

                  {/* 3. Resumen Rápido de Concurrencia y Voces por Empresa */}
                  <section className="voxly-widget space-y-4 rounded-2xl border border-voxly-border bg-voxly-surface p-5 shadow-sm sm:p-6">
                    <div>
                      <h2 className="text-base font-bold text-voxly-text">
                        Concurrencia y Voces Activas por Empresa
                      </h2>
                      <p className="mt-0.5 text-xs text-voxly-muted">
                        Accede directo al panel de cada restaurante para ajustar
                        overrides de llamadas simultáneas, números VoIP o voz
                        personalizada.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      {organizaciones.map((org) => {
                        const basePlan =
                          globalVoiceDraft.planesConfig[org.plan] ??
                          DEFAULT_PLANES_CONFIG_VOZ[org.plan];
                        const effectiveMax =
                          org.maxLlamadasSimultaneas ??
                          basePlan.maxLlamadasSimultaneas;
                        const effectiveVoiceEnabled =
                          org.habilitarVozTelefonica ?? basePlan.vozTelefonica;
                        return (
                          <div
                            key={`org-plan-card-${org.id}`}
                            className="flex flex-col justify-between gap-3 rounded-2xl border border-voxly-border bg-voxly-elevated p-4 sm:flex-row sm:items-center"
                          >
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <p className="text-sm font-bold text-voxly-text">
                                  {org.nombre}
                                </p>
                                <span className="rounded bg-[#007BFF]/15 px-2 py-0.5 text-[10px] font-bold text-[#007BFF]">
                                  {formatPlanLabel(org.plan)}
                                </span>
                                <span
                                  className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                                    effectiveVoiceEnabled
                                      ? "bg-[#2CEAA3]/15 text-[#2CEAA3]"
                                      : "bg-slate-500/20 text-voxly-muted"
                                  }`}
                                >
                                  {effectiveVoiceEnabled
                                    ? `${effectiveMax} llamadas simultáneas`
                                    : "Solo WhatsApp"}
                                </span>
                              </div>
                              <p className="text-[11px] text-voxly-muted">
                                Voz:{" "}
                                <strong className="text-voxly-text">
                                  {org.usaVozPersonalizada
                                    ? "Personalizada de Marca"
                                    : globalVoiceDraft.vozPredeterminadaNombre}
                                </strong>{" "}
                                •{" "}
                                {org.limiteMinutosVoz > 0
                                  ? `${org.minutosVozUsadosMes} / ${org.limiteMinutosVoz} min usados`
                                  : "Sin llamadas en su plan"}
                              </p>
                            </div>

                            <button
                              type="button"
                              onClick={() => {
                                setSelectedOrgId(org.id);
                                setActiveModule("empresas");
                              }}
                              className="min-h-[42px] shrink-0 rounded-xl border border-voxly-border bg-voxly-surface px-4 py-2 text-xs font-bold text-voxly-text transition hover:border-[#007BFF] hover:text-[#007BFF]"
                            >
                              Configurar Bots
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                </div>
              )}

              {/* ================================================================
                  MÓDULO 7: TÉRMINOS DE USO
                  ================================================================ */}
              {activeModule === "terminos" && (
                <div className="space-y-6">
                  <div>
                    <h1 className="text-xl font-bold text-[#007BFF] sm:text-2xl">
                      Términos de Uso
                    </h1>
                    <p className="mt-1 text-xs text-voxly-muted">
                      Condiciones y términos de servicio del sistema.
                    </p>
                  </div>

                  <section className="voxly-widget space-y-7 rounded-2xl border border-voxly-border bg-voxly-surface p-6 shadow-sm sm:p-8">
                    <div className="space-y-2">
                      <h2 className="text-base font-bold text-voxly-text sm:text-lg">
                        1. Aceptación de los Términos
                      </h2>
                      <p className="text-xs leading-relaxed text-voxly-muted sm:text-sm">
                        Al acceder y utilizar este sistema de gestión gastronómica y
                        automatización de restaurantes, usted acepta estar sujeto a estos
                        Términos de Uso. Este software ha sido desarrollado y diseñado
                        exclusivamente por{" "}
                        <strong className="font-semibold text-voxly-text">
                          TAEM (Technologies Automation Engineering Management)
                        </strong>{" "}
                        para la optimización de procesos internos, recepción de pedidos,
                        reservas, ventas y gestión de restaurantes.
                      </p>
                    </div>

                    <div className="space-y-2">
                      <h2 className="text-base font-bold text-voxly-text sm:text-lg">
                        2. Uso y Privacidad de la Información
                      </h2>
                      <p className="text-xs leading-relaxed text-voxly-muted sm:text-sm">
                        Los datos ingresados, incluyendo pero no limitado a: información
                        de clientes, sucursales, recetas, costos de insumos, detalles de
                        pedidos, reservas, cobros y estadísticas financieras, son
                        propiedad estricta del restaurante. Está determinantemente
                        prohibida la exportación, duplicación o divulgación de información
                        confidencial sin la autorización previa de los administradores del
                        sistema.
                      </p>
                    </div>

                    <div className="space-y-2">
                      <h2 className="text-base font-bold text-voxly-text sm:text-lg">
                        3. Responsabilidades del Usuario
                      </h2>
                      <p className="text-xs leading-relaxed text-voxly-muted sm:text-sm">
                        El usuario se compromete a realizar un uso ético y laboral del
                        sistema. Cualquier manipulación indebida, intento de fraude, uso
                        no autorizado de PINs operativos o alteración de los datos
                        registrados será considerada una falta grave y será
                        responsabilidad directa de la cuenta o empleado que ejecutó la
                        acción.
                      </p>
                    </div>

                    <div className="space-y-2">
                      <h2 className="text-base font-bold text-voxly-text sm:text-lg">
                        4. Propiedad Intelectual
                      </h2>
                      <p className="text-xs leading-relaxed text-voxly-muted sm:text-sm">
                        Todo el código, diseño, arquitectura de base de datos, motores
                        deterministas e interfaz gráfica de esta plataforma son propiedad
                        intelectual de{" "}
                        <strong className="font-semibold text-voxly-text">
                          TAEM (Technologies Automation Engineering Management)
                        </strong>
                        . Queda prohibida la reproducción parcial o total del software
                        para su comercialización a terceros sin un acuerdo legal.
                      </p>
                    </div>

                    <div className="space-y-2">
                      <h2 className="text-base font-bold text-voxly-text sm:text-lg">
                        5. Actualizaciones y Soporte
                      </h2>
                      <p className="text-xs leading-relaxed text-voxly-muted sm:text-sm">
                        El desarrollador principal se reserva el derecho de implementar
                        actualizaciones, realizar mantenimiento o modificar funciones del
                        sistema para garantizar el mejor rendimiento. En caso de
                        experimentar anomalías, por favor diríjase al apartado de
                        &quot;Soporte Técnico&quot;.
                      </p>
                    </div>

                    <div className="border-t border-voxly-border pt-6 text-center">
                      <p className="text-xs text-voxly-muted">
                        Desarrollado y diseñado con pasión por{" "}
                        <strong className="font-semibold text-voxly-text">
                          TAEM (Technologies Automation Engineering Management)
                        </strong>
                      </p>
                      <p className="mt-1 text-[11px] text-voxly-muted">
                        © 2026 Voxly. Todos los derechos reservados.
                      </p>
                    </div>
                  </section>
                </div>
              )}

              {/* ================================================================
                  MÓDULO 8: SOPORTE TÉCNICO
                  ================================================================ */}
              {activeModule === "soporte" && (
                <div className="space-y-6">
                  <div>
                    <h1 className="text-xl font-bold text-[#007BFF] sm:text-2xl">
                      Soporte Técnico
                    </h1>
                    <p className="mt-1 text-xs text-voxly-muted">
                      ¿Tienes algún problema con el sistema? Contáctanos para ayudarte.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                    <section className="voxly-widget flex flex-col justify-between rounded-2xl border border-voxly-border bg-voxly-surface p-6 shadow-sm sm:p-7 lg:col-span-7">
                      <div>
                        <h2 className="text-base font-bold text-voxly-text">
                          Contacto Directo
                        </h2>
                        <p className="mt-2.5 text-xs leading-relaxed text-voxly-muted sm:text-sm">
                          Si experimentas alguna falla técnica, error de visualización o
                          requieres asistencia con el manejo del sistema, puedes
                          comunicarte directamente con el equipo de desarrollo a cargo de{" "}
                          <strong className="font-semibold text-voxly-text">
                            TAEM (Technologies Automation Engineering Management)
                          </strong>
                          .
                        </p>

                        <div className="mt-6 space-y-4">
                          <div className="flex items-center gap-3.5 rounded-xl border border-voxly-border bg-voxly-elevated px-4 py-3.5">
                            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#007BFF]/15 text-[#007BFF]">
                              <SvgIcon name="soporte" className="h-4 w-4" />
                            </span>
                            <div>
                              <p className="text-sm font-bold text-voxly-text">
                                +595 0994 450 320 — Axel Emanuel González Martínez
                              </p>
                              <p className="text-[11px] text-voxly-muted">
                                contacto.taem@gmail.com • Soporte directo en Paraguay
                              </p>
                            </div>
                          </div>
                        </div>

                        <p className="mt-6 text-[11px] leading-relaxed text-voxly-muted">
                          * Horario de atención para soporte: Lunes a Viernes, de 08:00 a
                          18:00 hs. Las fallas críticas pueden ser reportadas por WhatsApp
                          24/7 al número 0994 450 320.
                        </p>
                      </div>

                      <div className="mt-6">
                        <a
                          href="https://wa.me/595994450320?text=Hola%20Axel%2C%20necesito%20asistencia%20con%20el%20sistema%20Voxly"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-[46px] w-full items-center justify-center rounded-xl bg-gradient-to-r from-[#007BFF] to-[#6366F1] px-5 py-3 text-xs font-bold text-white shadow-sm transition hover:opacity-95"
                        >
                          Contactar Soporte Principal
                        </a>
                      </div>
                    </section>

                    <section className="voxly-widget flex flex-col justify-between rounded-2xl border border-voxly-border bg-voxly-surface p-6 shadow-sm sm:p-7 lg:col-span-5">
                      <div>
                        <h2 className="text-base font-bold text-voxly-text">
                          Detalles del Sistema
                        </h2>

                        <div className="mt-5 divide-y divide-voxly-border text-xs">
                          <div className="flex items-center justify-between py-3">
                            <span className="text-voxly-muted">Versión del Software:</span>
                            <strong className="font-bold text-voxly-text">
                              v2.5.0 Estable
                            </strong>
                          </div>

                          <div className="flex items-center justify-between py-3">
                            <span className="text-voxly-muted">Licencia:</span>
                            <strong className="font-bold text-voxly-text">Activa</strong>
                          </div>

                          <div className="flex items-start justify-between gap-4 py-3">
                            <span className="shrink-0 text-voxly-muted">
                              Desarrollado por:
                            </span>
                            <strong className="text-right font-bold text-voxly-text">
                              TAEM (Technologies Automation Engineering Management)
                            </strong>
                          </div>

                          <div className="flex items-center justify-between py-3">
                            <span className="text-voxly-muted">Contacto Oficial:</span>
                            <strong className="font-mono font-bold text-[#007BFF]">
                              0994 450 320
                            </strong>
                          </div>

                          <div className="flex items-center justify-between py-3">
                            <span className="text-voxly-muted">Última actualización:</span>
                            <strong className="font-bold text-voxly-text">
                              25/11/2026
                            </strong>
                          </div>
                        </div>
                      </div>

                      <div className="mt-6 rounded-xl border border-[#007BFF]/45 bg-[#007BFF]/10 px-4 py-3.5 text-center">
                        <p className="text-xs font-semibold text-[#007BFF]">
                          Tu sistema se encuentra en su versión más reciente y operando con
                          normalidad.
                        </p>
                      </div>
                    </section>
                  </div>
                </div>
              )}
            </div>
          )}
        </main>
      </div>

      {/* ====================================================================
          BARRA DE NAVEGACIÓN INFERIOR MÓVIL (< lg) — COLOR ÚNICO #007BFF
          ==================================================================== */}
      <nav
        aria-label="Navegación móvil HQ"
        className="voxly-sidebar-scroll fixed inset-x-0 bottom-0 z-40 flex items-center gap-1 overflow-x-auto border-t border-white/10 bg-[#0B0F19] px-2 py-1.5 lg:hidden"
      >
        {NAV_MODULES.map((mod) => {
          const isActive = activeModule === mod.key;
          return (
            <button
              key={mod.key}
              type="button"
              onClick={() => {
                setActiveModule(mod.key);
                setSelectedOrgId(null);
              }}
              className={`flex min-h-[46px] min-w-[68px] shrink-0 flex-col items-center justify-center gap-1 rounded-xl px-2 py-1.5 text-[10px] font-semibold transition ${
                isActive ? "bg-[#007BFF]/15 text-[#007BFF]" : "text-slate-400"
              }`}
            >
              <SvgIcon name={mod.key} className="h-4 w-4" />
              <span className="truncate">{mod.shortLabel}</span>
            </button>
          );
        })}
      </nav>

      {/* ====================================================================
          MODAL 1: ALTA TRANSACCIONAL DE RESTAURANTE
          ==================================================================== */}
      {showCreateOrgModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#050811]/80 p-4">
          <div className="voxly-widget voxly-scroll max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-2xl border border-voxly-border bg-voxly-surface p-6 text-voxly-text shadow-2xl">
            <div className="flex items-center justify-between border-b border-voxly-border pb-3">
              <h2 className="text-base font-bold">Nuevo restaurante</h2>
              <button
                type="button"
                onClick={() => setShowCreateOrgModal(false)}
                className="rounded-lg p-1.5 text-voxly-muted hover:text-voxly-text"
              >
                <SvgIcon name="close" className="h-4 w-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => void handleCreateOrganizacion(e)}
              className="mt-4 space-y-4 text-xs"
            >
              {orgFormError && (
                <div className="rounded-xl border border-[#007BFF]/40 bg-[#007BFF]/10 p-3 text-voxly-text">
                  {orgFormError}
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="font-medium text-voxly-muted">
                    Nombre del Restaurante
                  </label>
                  <input
                    type="text"
                    required
                    value={orgForm.nombre}
                    onChange={(e) =>
                      setOrgForm({ ...orgForm, nombre: e.target.value })
                    }
                    placeholder="Ej. Lomitería El Buen Sabor"
                    className="mt-1 w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-2 text-voxly-text"
                  />
                </div>
                <div>
                  <label className="font-medium text-voxly-muted">Plan</label>
                  <select
                    value={orgForm.plan}
                    onChange={(e) => {
                      const plan = e.target.value as PlanOption;
                      const planes =
                        globalVoiceCfg?.planesConfig ?? DEFAULT_PLANES_CONFIG_VOZ;
                      setOrgForm({
                        ...orgForm,
                        plan,
                        // Precio, instalación y minutos salen del plan elegido (se pueden ajustar).
                        limite_minutos_voz: planes[plan].minutosIncluidos,
                        precio_mensual: planes[plan].precioMensualCents,
                        instalacion_total: planes[plan].instalacionCents,
                        instalacion_cuotas: planes[plan].cuotasInstalacion
                      });
                    }}
                    className="mt-1 w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-2 text-voxly-text"
                  >
                    <option value="ESENCIAL">Start</option>
                    <option value="PRO">Plus</option>
                    <option value="ENTERPRISE">Signature</option>
                  </select>
                  <p className="mt-1 text-[11px] text-voxly-muted">
                    {orgForm.plan === "ESENCIAL"
                      ? "Bot de WhatsApp."
                      : orgForm.plan === "PRO"
                        ? "Bot de WhatsApp + llamadas con la voz oficial de Voxly."
                        : "Bot de WhatsApp + llamadas con voz personalizada."}
                  </p>
                </div>
                <div>
                  <label className="font-medium text-voxly-muted">
                    Precio mensual (+ IVA)
                  </label>
                  <UsdAmountInput
                    required
                    valueCents={orgForm.precio_mensual}
                    onChange={(cents) =>
                      setOrgForm({ ...orgForm, precio_mensual: cents })
                    }
                    className="mt-1"
                  />

                </div>
                <div>
                  <label className="font-medium text-voxly-muted">
                    Minutos de voz por mes
                  </label>
                  {orgForm.plan === "ESENCIAL" ? (
                    <div className="mt-1 rounded-xl border border-dashed border-voxly-border px-3 py-2 text-voxly-muted">
                      No incluye llamadas
                    </div>
                  ) : (
                    <input
                      type="number"
                      required
                      min={10}
                      step={10}
                      value={orgForm.limite_minutos_voz}
                      onChange={(e) =>
                        setOrgForm({
                          ...orgForm,
                          limite_minutos_voz: Number(e.target.value)
                        })
                      }
                      className="mt-1 w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-2 text-voxly-text"
                    />
                  )}
                </div>
                <div>
                  <label className="font-medium text-voxly-muted">
                    Instalación (+ IVA)
                  </label>
                  <UsdAmountInput
                    valueCents={orgForm.instalacion_total}
                    onChange={(cents) =>
                      setOrgForm({ ...orgForm, instalacion_total: cents })
                    }
                    className="mt-1"
                  />
                </div>
                <div>
                  <label className="font-medium text-voxly-muted">
                    Cuotas de la instalación
                  </label>
                  <select
                    value={orgForm.instalacion_cuotas}
                    onChange={(e) =>
                      setOrgForm({
                        ...orgForm,
                        instalacion_cuotas: Number(e.target.value)
                      })
                    }
                    disabled={orgForm.instalacion_total <= 0}
                    className="mt-1 w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-2 text-voxly-text"
                  >
                    {[1, 2, 3, 4, 5, 6].map((n) => (
                      <option key={n} value={n}>
                        {n === 1
                          ? "1 pago"
                          : `${n} cuotas de ${formatUsdCents(
                              montoCuotaInstalacionCents(orgForm.instalacion_total, n, 1)
                            )}`}
                      </option>
                    ))}
                  </select>
                </div>
                {orgForm.instalacion_total > 0 && (
                  <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-2.5 sm:col-span-2">
                    <input
                      type="checkbox"
                      checked={orgForm.estado_setup === "PAGADO"}
                      onChange={(e) =>
                        setOrgForm({
                          ...orgForm,
                          estado_setup: e.target.checked ? "PAGADO" : "PENDIENTE"
                        })
                      }
                      className="mt-0.5 h-4 w-4 accent-[#007BFF]"
                    />
                    <span className="text-voxly-text">
                      Ya pagó{" "}
                      {orgForm.instalacion_cuotas > 1 ? "la primera cuota" : "la instalación"}{" "}
                      (
                      {formatUsdCents(
                        montoCuotaInstalacionCents(
                          orgForm.instalacion_total,
                          orgForm.instalacion_cuotas,
                          1
                        )
                      )}
                      )
                      <span className="block text-[11px] text-voxly-muted">
                        {orgForm.instalacion_cuotas > 1
                          ? "Las demás cuotas se generan solas, una por mes con la mensualidad. Cada cobro se registra en Pagos."
                          : "Si no la marcás, queda pendiente en Pagos para registrarla cuando paguen."}
                      </span>
                    </span>
                  </label>
                )}
                <div>
                  <label className="font-medium text-voxly-muted">
                    Nombre del local
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={orgForm.sucursal_nombre}
                    onChange={(e) =>
                      setOrgForm({
                        ...orgForm,
                        sucursal_nombre: e.target.value
                      })
                    }
                    placeholder="Ej. Sucursal Centro"
                    className="mt-1 w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-2 text-voxly-text"
                  />
                </div>
                <div>
                  <label className="font-medium text-voxly-muted">
                    Teléfono del restaurante
                  </label>
                  <TelefonoParaguayInput
                    required
                    value={orgForm.telefono_contacto}
                    onChange={(telefono) =>
                      setOrgForm({ ...orgForm, telefono_contacto: telefono })
                    }
                    className="mt-1"
                  />
                </div>
                <div>
                  <label className="font-medium text-voxly-muted">
                    Nombre del Dueño
                  </label>
                  <input
                    type="text"
                    required
                    value={orgForm.nombre_dueno}
                    onChange={(e) =>
                      setOrgForm({ ...orgForm, nombre_dueno: e.target.value })
                    }
                    placeholder="Nombre y Apellido"
                    className="mt-1 w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-2 text-voxly-text"
                  />
                </div>
                <div>
                  <label className="font-medium text-voxly-muted">
                    Gmail del dueño
                  </label>
                  <input
                    type="email"
                    required
                    autoComplete="off"
                    spellCheck={false}
                    value={orgForm.email_dueno}
                    onChange={(e) =>
                      setOrgForm({ ...orgForm, email_dueno: e.target.value })
                    }
                    placeholder="dueno@gmail.com"
                    className={`mt-1 w-full rounded-xl border bg-voxly-elevated px-3 py-2 text-voxly-text ${
                      revisarCorreoGoogle(orgForm.email_dueno).estado === "INVALIDO"
                        ? "border-[#DC2626]/60"
                        : "border-voxly-border"
                    }`}
                  />
                  {(() => {
                    const revision = revisarCorreoGoogle(orgForm.email_dueno);
                    if (revision.estado === "VACIO") {
                      return (
                        <p className="mt-1 text-[11px] text-voxly-muted">
                          Con este Gmail va a entrar con «Continuar con Google».
                        </p>
                      );
                    }
                    if (revision.estado === "INVALIDO") {
                      return (
                        <p className="mt-1 text-[11px] text-[#DC2626]">
                          {revision.motivo}{" "}
                          {revision.sugerencia && (
                            <button
                              type="button"
                              onClick={() =>
                                setOrgForm({
                                  ...orgForm,
                                  email_dueno: revision.sugerencia ?? ""
                                })
                              }
                              className="font-semibold text-[#007BFF] underline"
                            >
                              Corregir
                            </button>
                          )}
                        </p>
                      );
                    }
                    return (
                      <p className="mt-1 text-[11px] text-[#16A34A]">
                        {revision.estado === "GMAIL"
                          ? "Gmail válido ✓"
                          : "Correo de empresa: al crear comprobamos que use Google."}
                      </p>
                    );
                  })()}
                </div>
              </div>

              <div className="flex justify-end gap-2 border-t border-voxly-border pt-4">
                <button
                  type="button"
                  onClick={() => setShowCreateOrgModal(false)}
                  className="rounded-xl border border-voxly-border px-4 py-2 text-voxly-muted"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={creatingOrg}
                  className="rounded-xl bg-[#007BFF] px-5 py-2 font-semibold text-white"
                >
                  {creatingOrg
                    ? "Guardando restaurante..."
                    : "Crear restaurante"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ====================================================================
          MODAL 2: AGREGAR NUEVA SUCURSAL
          ==================================================================== */}
      {branchModalOrg && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#050811]/80 p-4">
          <div className="voxly-widget w-full max-w-md rounded-2xl border border-voxly-border bg-voxly-surface p-6 text-voxly-text shadow-2xl">
            <div className="flex items-center justify-between border-b border-voxly-border pb-3">
              <h3 className="text-sm font-bold">
                Agregar Sucursal • {branchModalOrg.nombre}
              </h3>
              <button
                type="button"
                onClick={() => setBranchModalOrg(null)}
                className="text-voxly-muted hover:text-voxly-text"
              >
                <SvgIcon name="close" className="h-4 w-4" />
              </button>
            </div>
            <form
              onSubmit={(e) => void handleAddBranch(e)}
              className="mt-4 space-y-3 text-xs"
            >
              <div>
                <label className="text-voxly-muted">Nombre de la Sucursal</label>
                <input
                  type="text"
                  required
                  value={newBranchForm.nombre}
                  onChange={(e) =>
                    setNewBranchForm({
                      ...newBranchForm,
                      nombre: e.target.value
                    })
                  }
                  placeholder="Ej. Sucursal Villa Morra"
                  className="mt-1 w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-2 text-voxly-text"
                />
              </div>
              <div>
                <label className="text-voxly-muted">Ciudad</label>
                <input
                  type="text"
                  required
                  value={newBranchForm.ciudad}
                  onChange={(e) =>
                    setNewBranchForm({
                      ...newBranchForm,
                      ciudad: e.target.value
                    })
                  }
                  className="mt-1 w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-2 text-voxly-text"
                />
              </div>
              <div>
                <label className="text-voxly-muted">
                  Teléfono de Desvío de Emergencia
                </label>
                <input
                  type="text"
                  required
                  value={newBranchForm.telefono_emergencia}
                  onChange={(e) =>
                    setNewBranchForm({
                      ...newBranchForm,
                      telefono_emergencia: e.target.value
                    })
                  }
                  className="mt-1 w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-2 text-voxly-text"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setBranchModalOrg(null)}
                  className="rounded-xl border border-voxly-border px-4 py-2 text-voxly-muted"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-[#007BFF] px-4 py-2 font-semibold text-white"
                >
                  Guardar Sucursal
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ====================================================================
          MODAL 3: AUTORIZAR USUARIO
          ==================================================================== */}
      {userModalOrg && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#050811]/80 p-4">
          <div className="voxly-widget w-full max-w-md rounded-2xl border border-voxly-border bg-voxly-surface p-6 text-voxly-text shadow-2xl">
            <div className="flex items-center justify-between border-b border-voxly-border pb-3">
              <h3 className="text-sm font-bold">
                Autorizar Gmail • {userModalOrg.nombre}
              </h3>
              <button
                type="button"
                onClick={() => setUserModalOrg(null)}
                className="text-voxly-muted hover:text-voxly-text"
              >
                <SvgIcon name="close" className="h-4 w-4" />
              </button>
            </div>
            <form
              onSubmit={(e) => void handleAddTenantUser(e)}
              className="mt-4 space-y-3 text-xs"
            >
              <div>
                <label className="text-voxly-muted">Nombre</label>
                <input
                  type="text"
                  required
                  value={newUserForm.nombre}
                  onChange={(e) =>
                    setNewUserForm({ ...newUserForm, nombre: e.target.value })
                  }
                  className="mt-1 w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-2 text-voxly-text"
                />
              </div>
              <div>
                <label className="text-voxly-muted">Correo Gmail</label>
                <input
                  type="email"
                  required
                  value={newUserForm.email}
                  onChange={(e) =>
                    setNewUserForm({ ...newUserForm, email: e.target.value })
                  }
                  className="mt-1 w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-2 text-voxly-text"
                />
              </div>
              <div>
                <label className="text-voxly-muted">Rol y Alcance</label>
                <select
                  value={newUserForm.rol}
                  onChange={(e) =>
                    setNewUserForm({
                      ...newUserForm,
                      rol: e.target.value as "DUENO" | "ENCARGADO"
                    })
                  }
                  className="mt-1 w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-2 text-voxly-text"
                >
                  <option value="ENCARGADO">
                    ENCARGADO • Solo su sucursal asignada
                  </option>
                  <option value="DUENO">
                    DUEÑO • Todas las sucursales del restaurante
                  </option>
                </select>
              </div>
              {newUserForm.rol === "ENCARGADO" && (
                <div>
                  <label className="text-voxly-muted">Sucursal Asignada</label>
                  <select
                    value={newUserForm.sucursal_id}
                    onChange={(e) =>
                      setNewUserForm({
                        ...newUserForm,
                        sucursal_id: e.target.value
                      })
                    }
                    className="mt-1 w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-2 text-voxly-text"
                  >
                    {userModalOrg.sucursales.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.nombre}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setUserModalOrg(null)}
                  className="rounded-xl border border-voxly-border px-4 py-2 text-voxly-muted"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-[#007BFF] px-4 py-2 font-semibold text-white"
                >
                  Autorizar Acceso
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ====================================================================
          MODAL 4: AGREGAR CARGO (lo que un restaurante debe)
          ==================================================================== */}
      {showPagoModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#050811]/80 p-4">
          <div className="voxly-widget w-full max-w-md rounded-2xl border border-voxly-border bg-voxly-surface p-6 text-voxly-text shadow-2xl">
            <div className="flex items-start justify-between border-b border-voxly-border pb-3">
              <div>
                <h3 className="text-base font-bold">Agregar cargo</h3>
                <p className="mt-0.5 text-xs text-voxly-muted">
                  Algo que el restaurante tiene que pagar. Queda pendiente hasta
                  que registres el pago.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPagoModal(false)}
                className="rounded-lg p-1.5 text-voxly-muted hover:text-voxly-text"
              >
                <SvgIcon name="close" className="h-4 w-4" />
              </button>
            </div>
            <form
              onSubmit={(e) => void handleCreatePago(e)}
              className="mt-4 space-y-3 text-xs"
            >
              <div>
                <label className="text-voxly-muted">Restaurante</label>
                <select
                  required
                  value={newPagoForm.organizacion_id}
                  onChange={(e) =>
                    setNewPagoForm({
                      ...newPagoForm,
                      organizacion_id: e.target.value
                    })
                  }
                  className="mt-1 w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-2 text-voxly-text"
                >
                  {organizaciones.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.nombre}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-voxly-muted">Concepto</label>
                  <select
                    value={newPagoForm.concepto}
                    onChange={(e) =>
                      setNewPagoForm({
                        ...newPagoForm,
                        concepto: e.target.value as ConceptoPago
                      })
                    }
                    className="mt-1 w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-2 text-voxly-text"
                  >
                    <option value="MENSUALIDAD">Mensualidad</option>
                    <option value="SETUP_INICIAL">Instalación</option>
                    <option value="SUCURSAL_EXTRA">Sucursal extra</option>
                    <option value="LINEA_EXTRA">Línea de llamada extra</option>
                    <option value="EXCEDENTE_CHAT">Excedente de chat</option>
                    <option value="EXCEDENTE_MINUTOS">Excedente de minutos</option>
                    <option value="VOZ_PERSONALIZADA">Voz personalizada</option>
                  </select>
                </div>
                <div>
                  <label className="text-voxly-muted">Mes que corresponde</label>
                  <input
                    type="month"
                    required
                    value={newPagoForm.periodo_mes}
                    onChange={(e) =>
                      setNewPagoForm({ ...newPagoForm, periodo_mes: e.target.value })
                    }
                    className="mt-1 w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-2 text-voxly-text"
                  />
                </div>
              </div>
              <div>
                <label className="text-voxly-muted">Monto (+ IVA)</label>
                <UsdAmountInput
                  required
                  valueCents={newPagoForm.monto}
                  onChange={(cents) =>
                    setNewPagoForm({ ...newPagoForm, monto: cents })
                  }
                  className="mt-1"
                />
              </div>
              <div>
                <label className="text-voxly-muted">Detalle (opcional)</label>
                <input
                  type="text"
                  maxLength={200}
                  value={newPagoForm.notas}
                  onChange={(e) =>
                    setNewPagoForm({ ...newPagoForm, notas: e.target.value })
                  }
                  placeholder="Ej. Voz personalizada adicional"
                  className="mt-1 w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-2 text-voxly-text"
                />
              </div>
              {cargoError && (
                <p className="rounded-lg border border-[#DC2626]/40 bg-[#DC2626]/10 px-3 py-2">
                  {cargoError}
                </p>
              )}
              <div className="flex justify-end gap-2 border-t border-voxly-border pt-4">
                <button
                  type="button"
                  onClick={() => setShowPagoModal(false)}
                  className="rounded-xl border border-voxly-border px-4 py-2 text-voxly-muted"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-[#007BFF] px-5 py-2 font-semibold text-white"
                >
                  Agregar cargo
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ====================================================================
          MODAL 5: VINCULACIÓN WHATSAPP QR EN VIVO
          ==================================================================== */}
      {qrModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#050811]/80 p-4">
          <div className="voxly-widget w-full max-w-md rounded-2xl border border-voxly-border bg-voxly-surface p-6 text-center text-voxly-text shadow-2xl">
            <div className="flex items-center justify-between border-b border-voxly-border pb-3 text-left">
              <div>
                <h3 className="text-sm font-bold">
                  {qrModal.organizacionNombre} • {qrModal.sucursalNombre}
                </h3>
                <p className="text-xs text-voxly-muted">
                  Instancia:{" "}
                  <code className="text-[#007BFF]">
                    {qrModal.instanceName ?? "Inicializando..."}
                  </code>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setQrModal(null)}
                className="rounded-lg p-1.5 text-voxly-muted hover:text-voxly-text"
              >
                <SvgIcon name="close" className="h-4 w-4" />
              </button>
            </div>

            {qrModal.maskedToken && (
              <div className="mt-3 inline-flex items-center gap-2 rounded-full border border-[#007BFF]/30 bg-[#007BFF]/10 px-3 py-1 text-[11px] font-medium text-[#007BFF]">
                <span>AES-256-GCM: {qrModal.maskedToken}</span>
              </div>
            )}

            {qrModal.connectionStatus === "CONECTADO" ? (
              <div className="my-8 flex flex-col items-center justify-center gap-3">
                <div className="flex h-16 w-16 items-center justify-center rounded-full bg-[#007BFF]/15 text-[#007BFF]">
                  <SvgIcon name="check" className="h-8 w-8" />
                </div>
                <h4 className="text-base font-bold text-[#007BFF]">
                  WhatsApp CONECTADO
                </h4>
                <p className="text-xs text-voxly-muted">
                  La sucursal está sincronizada en tiempo real con Evolution API.
                </p>
              </div>
            ) : qrModal.connectionStatus === "ERROR" ? (
              <div className="my-8 flex flex-col items-center justify-center gap-3 text-center">
                <div className="flex h-16 w-16 items-center justify-center rounded-full bg-red-500/15 text-red-500">
                  <SvgIcon name="close" className="h-8 w-8" />
                </div>
                <h4 className="text-base font-bold text-red-500">
                  Error de conexión con WhatsApp
                </h4>
                <p className="max-w-xs text-xs text-voxly-muted">
                  {qrModal.errorMessage ??
                    "No se pudo verificar el estado con Evolution API."}
                </p>
                <p className="text-[11px] text-voxly-muted">
                  Reintentando automáticamente cada 3.5s...
                </p>
              </div>
            ) : (
              <div className="my-6 flex flex-col items-center">
                {qrModal.connectionStatus === "DESCONECTADO" && (
                  <p className="mb-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-center text-[11px] text-amber-500">
                    WhatsApp DESCONECTADO
                    {qrModal.errorMessage ? ` — ${qrModal.errorMessage}` : ""}
                  </p>
                )}
                {qrLoading || !qrModal.qrBase64 ? (
                  <div className="flex h-56 w-56 items-center justify-center rounded-2xl border border-voxly-border bg-voxly-elevated">
                    <div className="h-8 w-8 animate-spin rounded-full border-2 border-voxly-border border-t-[#007BFF]" />
                  </div>
                ) : (
                  <div className="rounded-2xl border-2 border-[#007BFF]/40 bg-white p-3 shadow-md">
                    <img
                      src={qrModal.qrBase64}
                      alt="Código QR WhatsApp en vivo"
                      className="h-52 w-52 object-contain"
                    />
                  </div>
                )}

                <p className="mt-3 text-xs text-voxly-muted">
                  Verificando escaneo automáticamente cada 3.5s...
                </p>

                <button
                  type="button"
                  onClick={() => void handleConfirmBranchQrScan()}
                  className="mt-3 rounded-xl bg-[#007BFF] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0069D9]"
                >
                  Ya escaneé el QR → Verificar vinculación
                </button>
                {qrModal.errorMessage &&
                  qrModal.connectionStatus === "PENDIENTE_QR" && (
                    <p className="mt-2 max-w-xs text-center text-[11px] text-amber-500">
                      {qrModal.errorMessage}
                    </p>
                  )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ====================================================================
          MODAL 6: CONFIGURAR VOZ Y DESVÍO
          ==================================================================== */}
      {voiceEditBranch && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#050811]/80 p-4">
          <div className="voxly-widget w-full max-w-md rounded-2xl border border-voxly-border bg-voxly-surface p-6 text-voxly-text shadow-2xl">
            <div className="flex items-center justify-between border-b border-voxly-border pb-3">
              <h3 className="text-sm font-bold">
                Canales de Voz • {voiceEditBranch.sucursalNombre}
              </h3>
              <button
                type="button"
                onClick={() => setVoiceEditBranch(null)}
                className="text-voxly-muted hover:text-voxly-text"
              >
                <SvgIcon name="close" className="h-4 w-4" />
              </button>
            </div>
            <form
              onSubmit={(e) => void handleSaveVoiceChannels(e)}
              className="mt-4 space-y-3 text-xs"
            >
              <div>
                <label className="text-voxly-muted">Vapi Assistant ID</label>
                <input
                  type="text"
                  value={voiceEditBranch.vapiAssistantId}
                  onChange={(e) =>
                    setVoiceEditBranch({
                      ...voiceEditBranch,
                      vapiAssistantId: e.target.value
                    })
                  }
                  placeholder="asst_vapi_..."
                  className="mt-1 w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-2 text-voxly-text"
                />
              </div>
              <div>
                <label className="text-voxly-muted">ElevenLabs Voice ID</label>
                <input
                  type="text"
                  value={voiceEditBranch.elevenlabsVoiceId}
                  onChange={(e) =>
                    setVoiceEditBranch({
                      ...voiceEditBranch,
                      elevenlabsVoiceId: e.target.value
                    })
                  }
                  placeholder="voice_11labs_..."
                  className="mt-1 w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-2 text-voxly-text"
                />
              </div>
              <div>
                <label className="text-voxly-muted">
                  Teléfono de Desvío de Emergencia
                </label>
                <input
                  type="text"
                  value={voiceEditBranch.telefonoEmergencia}
                  onChange={(e) =>
                    setVoiceEditBranch({
                      ...voiceEditBranch,
                      telefonoEmergencia: e.target.value
                    })
                  }
                  className="mt-1 w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-2 text-voxly-text"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setVoiceEditBranch(null)}
                  className="rounded-xl border border-voxly-border px-4 py-2 text-voxly-muted"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-[#007BFF] px-4 py-2 font-semibold text-white"
                >
                  Guardar Canales
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
