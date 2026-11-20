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

/**
 * Contrato base para el motor de mensajería WhatsApp (Evolution API).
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
  getInstanceStatus(
    restauranteId: string,
    instanceName: string
  ): Promise<WhatsAppInstanceStatus>;
  checkHealth(): Promise<boolean>;
}
