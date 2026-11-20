/**
 * @voxly/apis — Submódulo Voz (STT / TTS) (100% SERVER-SIDE ONLY)
 * En Fase 0 solo define las interfaces contractuales sin lógica de negocio.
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
