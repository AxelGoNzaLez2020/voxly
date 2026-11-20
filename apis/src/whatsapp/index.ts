/**
 * @voxly/apis — Submódulo WhatsApp / Evolution API (100% SERVER-SIDE ONLY)
 * En Fase 0 solo define las interfaces contractuales sin lógica de negocio.
 */

export type WhatsAppConnectionState =
  | "connected"
  | "disconnected"
  | "connecting"
  | "qr_ready";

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
}

/**
 * Contrato base para el motor de mensajería WhatsApp (Evolution API).
 * Jamás debe exponer tokens de instancia, URLs internas ni headers hacia /frontend.
 */
export interface WhatsAppProvider {
  readonly providerName: string;
  sendTextMessage(request: WhatsAppSendTextRequest): Promise<WhatsAppSendResult>;
  getInstanceStatus(
    restauranteId: string,
    instanceName: string
  ): Promise<WhatsAppInstanceStatus>;
  checkHealth(): Promise<boolean>;
}
