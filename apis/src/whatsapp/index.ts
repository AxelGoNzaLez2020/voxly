/**
 * @voxly/apis — Submódulo WhatsApp / Evolution API (100% SERVER-SIDE ONLY)
 * Implementa el contrato WhatsAppProvider y el adaptador privado de Evolution API.
 * ⚠️ PROHIBIDO exponer URLs internas, headers o API keys fuera de esta capa.
 */

export type WhatsAppConnectionState =
  | "connected"
  | "disconnected"
  | "connecting"
  | "qr_ready";

export type WhatsAppNormalizedStatus =
  | "CONECTADO"
  | "PENDIENTE_QR"
  | "DESCONECTADO";

export type WhatsAppPresenceType = "composing" | "recording";

export interface WhatsAppCreateInstanceInput {
  readonly restauranteId: string;
  readonly instanceName: string;
  readonly instanceToken: string;
}

export interface WhatsAppCreateInstanceResult {
  readonly instanceName: string;
  readonly status: WhatsAppNormalizedStatus;
  readonly qrBase64: string | null;
}

export interface WhatsAppQrCodeResult {
  readonly instanceName: string;
  readonly status: WhatsAppNormalizedStatus;
  readonly qrBase64: string | null;
  readonly pairingCode: string | null;
}

export interface WhatsAppSendTextRequest {
  readonly restauranteId: string;
  readonly instanceName: string;
  readonly recipientPhoneE164: string;
  readonly text: string;
}

export interface WhatsAppSendResult {
  readonly messageId: string;
  readonly deliveredToGateway: boolean;
  readonly timestampIso: string;
}

export interface WhatsAppInstanceStatus {
  readonly instanceName: string;
  readonly state: WhatsAppConnectionState;
  readonly normalizedStatus: WhatsAppNormalizedStatus;
}

export interface WhatsAppDownloadedMedia {
  readonly ok: boolean;
  readonly buffer: Buffer | null;
  readonly mimeType: string;
}

export interface WhatsAppWebhookSyncResult {
  readonly synced: boolean;
  readonly providerReachable: boolean;
  readonly eventsConfigured: readonly string[];
  readonly message: string;
}

/**
 * Contrato desacoplado para el motor de mensajería WhatsApp (Evolution API / futuro Meta Cloud API).
 * Jamás debe exponer tokens de instancia, URLs internas ni headers hacia /frontend.
 */
export interface WhatsAppProvider {
  readonly providerName: string;
  createInstance(
    input: WhatsAppCreateInstanceInput
  ): Promise<WhatsAppCreateInstanceResult>;
  getQrCode(
    restauranteId: string,
    instanceName: string
  ): Promise<WhatsAppQrCodeResult>;
  getConnectionStatus(
    restauranteId: string,
    instanceName: string
  ): Promise<WhatsAppInstanceStatus>;
  logoutInstance(
    restauranteId: string,
    instanceName: string
  ): Promise<{ readonly loggedOut: boolean }>;
  sendTextMessage(request: WhatsAppSendTextRequest): Promise<WhatsAppSendResult>;
  sendText(
    instanceName: string,
    to: string,
    text: string
  ): Promise<WhatsAppSendResult>;
  sendAudioPTT(
    instanceName: string,
    to: string,
    audioBase64OrBuffer: string | Buffer
  ): Promise<WhatsAppSendResult>;
  sendDocument(
    instanceName: string,
    to: string,
    fileUrlOrBase64: string,
    fileName: string,
    caption?: string
  ): Promise<WhatsAppSendResult>;
  sendPresence(
    instanceName: string,
    to: string,
    type: WhatsAppPresenceType,
    delayMs?: number
  ): Promise<{ readonly ok: boolean }>;
  downloadMedia(
    instanceName: string,
    messagePayload: Record<string, unknown>
  ): Promise<WhatsAppDownloadedMedia>;
  getInstanceStatus(
    restauranteId: string,
    instanceName: string
  ): Promise<WhatsAppInstanceStatus>;
  setWebhook(
    instanceName: string,
    webhookUrl: string,
    webhookSecret: string
  ): Promise<WhatsAppWebhookSyncResult>;
  isWebhookSynced(instanceName: string): boolean;
  checkHealth(): Promise<boolean>;
}
