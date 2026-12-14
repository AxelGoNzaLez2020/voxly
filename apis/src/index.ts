/**
 * @voxly/apis — CAPA PRIVADA (100% SERVER-SIDE ONLY)
 *
 * REGLA INQUEBRANTABLE DE SEGURIDAD:
 * Este paquete jamás puede ser importado por /frontend ni ejecutado en un navegador.
 */

const globalScope = globalThis as Record<string, unknown>;
if (typeof globalScope["window"] !== "undefined") {
  throw new Error(
    "CRITICAL_SECURITY_VIOLATION: @voxly/apis es un paquete 100% server-side y jamás puede ejecutarse en el navegador."
  );
}

export type {
  LLMCompletionRequest,
  LLMCompletionResult,
  LLMMessage,
  LLMProvider
} from "./openai/index.js";

export {
  OpenAIMenuExtractorClient,
  parsearCartaEnTexto,
  parsearPrecioGuaranies,
  type MenuExtractionFile,
  type MenuExtractionRequest,
  type MenuExtractionResult,
  type ModificadorExtraidoIA,
  type PlatoExtraidoIA
} from "./openai/menu-extractor.client.js";

export {
  OpenAIWhatsAppAgentClient,
  type ExecuteWhatsAppToolFn,
  type RunWhatsAppAgentInput,
  type RunWhatsAppAgentResult,
  type WhatsAppAgentMessage,
  type WhatsAppAgentToolDefinition,
  type WhisperTranscriptionResult
} from "./openai/whatsapp-agent.client.js";

export type {
  WhatsAppConnectionState,
  WhatsAppCreateInstanceInput,
  WhatsAppCreateInstanceResult,
  WhatsAppDownloadedMedia,
  WhatsAppInstanceStatus,
  WhatsAppNormalizedStatus,
  WhatsAppPresenceType,
  WhatsAppProvider,
  WhatsAppQrCodeResult,
  WhatsAppSendResult,
  WhatsAppSendTextRequest,
  WhatsAppStatusErrorCode
} from "./whatsapp/index.js";

export {
  EvolutionWhatsAppProvider,
  buildAuthenticatedWebhookUrl,
  type EvolutionProviderConfig
} from "./whatsapp/evolution.provider.js";

export type {
  AudioMimeType,
  NormalizedTranscriptLine,
  NormalizedVoiceToolCall,
  NormalizedVoiceWebhookEventType,
  ParsedVoiceWebhookEvent,
  SpeechToTextRequest,
  SpeechToTextResult,
  SyncVoiceAssistantInput,
  SyncVoiceAssistantResult,
  TextToSpeechRequest,
  TextToSpeechResult,
  VoiceProvider,
  VoiceTelephonyProvider,
  VoiceTelephonyToolSpec
} from "./voz/index.js";

export {
  ElevenLabsClient,
  type ElevenLabsClientConfig,
  type ElevenLabsCloneAudioFile,
  type ElevenLabsCloneErrorCode,
  type ElevenLabsCloneVoiceInput,
  type ElevenLabsCloneVoiceResult,
  type ElevenLabsTtsResult,
  type ElevenLabsVoiceSettingsInput,
  type ResolveVoiceSelectionInput
} from "./voz/elevenlabs.client.js";

export {
  VapiTelephonyClient,
  type VapiTelephonyClientConfig
} from "./voz/vapi-telephony.client.js";

export {
  GoogleCalendarClient,
  type ExternalBusySlot,
  type GoogleCalendarAdapterConfig,
  type GoogleCalendarReservationPayload,
  type GoogleCalendarStoredTokens,
  type GoogleCalendarSyncResult
} from "./google-calendar/google-calendar.client.js";
