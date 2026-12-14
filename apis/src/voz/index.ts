/**
 * @voxly/apis — Submódulo Voz (STT / TTS / Telefonía IA Vapi-Retell) (100% SERVER-SIDE ONLY)
 */

export type AudioMimeType =
  | "audio/ogg"
  | "audio/mpeg"
  | "audio/wav"
  | "audio/webm";

export interface SpeechToTextRequest {
  readonly restauranteId: string;
  readonly audioBuffer: Uint8Array;
  readonly mimeType: AudioMimeType;
  readonly languageCode?: string;
}

export interface SpeechToTextResult {
  readonly transcript: string;
  readonly confidence?: number;
  readonly durationSeconds: number;
}

export interface TextToSpeechRequest {
  readonly restauranteId: string;
  readonly text: string;
  readonly voiceId: string;
  readonly languageCode?: string;
}

export interface TextToSpeechResult {
  readonly audioBuffer: Uint8Array;
  readonly mimeType: AudioMimeType;
  readonly durationSeconds: number;
}

/**
 * Contrato base para proveedores de transcripción (Speech-to-Text) y síntesis de voz (Text-to-Speech).
 * Jamás debe exponer credenciales ni endpoints internos fuera de /apis.
 */
export interface VoiceProvider {
  readonly providerName: string;
  transcribeAudio(request: SpeechToTextRequest): Promise<SpeechToTextResult>;
  synthesizeSpeech(request: TextToSpeechRequest): Promise<TextToSpeechResult>;
  checkHealth(): Promise<boolean>;
}

export interface VoiceTelephonyToolSpec {
  readonly name: string;
  readonly description: string;
  readonly parameters: Record<string, unknown>;
}

export interface SyncVoiceAssistantInput {
  readonly organizacion: {
    readonly id: string;
    readonly nombre: string;
  };
  readonly sucursal: {
    readonly id: string;
    readonly nombre: string;
    readonly vapiAssistantId?: string | null;
    readonly telefonoEmergencia?: string | null;
    readonly saludoVozPersonalizado?: string | null;
    readonly despedidaVozPersonalizada?: string | null;
  };
  readonly voiceConfig: {
    readonly voiceId: string;
    readonly estabilidad: number;
    readonly similitud: number;
    readonly velocidad: number;
    /** Parámetro `style` de ElevenLabs según el estilo ALEGRE/NORMAL/SERIO. */
    readonly expresividad?: number;
  };
  readonly systemPrompt: string;
  readonly webhookUrl: string;
  readonly webhookSecret: string;
  readonly tools: readonly VoiceTelephonyToolSpec[];
}

export interface SyncVoiceAssistantResult {
  readonly ok: boolean;
  readonly configured: boolean;
  readonly synced: boolean;
  readonly provider: "VAPI" | "RETELL";
  readonly assistantId: string | null;
  readonly missingKeys: readonly string[];
  readonly warningMessage: string | null;
}

export type NormalizedVoiceWebhookEventType =
  | "call-started"
  | "tool-calls"
  | "end-of-call-report"
  | "status-update"
  | "unknown";

export interface NormalizedVoiceToolCall {
  readonly id: string;
  readonly name: string;
  readonly arguments: Record<string, unknown>;
}

export interface NormalizedTranscriptLine {
  readonly rol: "CLIENTE" | "IA";
  readonly texto: string;
  readonly segundo: number;
}

export interface ParsedVoiceWebhookEvent {
  readonly authorized: boolean;
  readonly eventType: NormalizedVoiceWebhookEventType;
  readonly providerCallId: string;
  readonly assistantId: string | null;
  readonly phoneNumberId: string | null;
  readonly sucursalIdDirect: string | null;
  readonly telefonoOrigen: string;
  readonly telefonoDestino: string | null;
  readonly status: string | null;
  readonly toolCalls: readonly NormalizedVoiceToolCall[];
  readonly durationSeconds: number;
  readonly audioUrl: string | null;
  readonly transcriptMessages: readonly NormalizedTranscriptLine[];
  readonly summary: string | null;
  readonly sentiment: "POSITIVO" | "NEUTRO" | "NEGATIVO" | null;
  readonly endedReason: string | null;
  /** Costo total informado por el proveedor (US$), o null si no lo manda. */
  readonly costUsd: number | null;
}

export interface VoiceTelephonyProvider {
  readonly providerName: "VAPI" | "RETELL";
  getMissingEnvKeys(): readonly string[];
  syncAssistant(
    input: SyncVoiceAssistantInput
  ): Promise<SyncVoiceAssistantResult>;
  parseIncomingWebhook(
    headers: Record<string, unknown>,
    body: unknown
  ): ParsedVoiceWebhookEvent;
}
