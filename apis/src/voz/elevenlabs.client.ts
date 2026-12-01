/**
 * @voxly/apis — Cliente Privado ElevenLabs (Voz Oficial de Voxly + Voz Personalizada por Cliente).
 * 100% SERVER-SIDE ONLY. Usa el modelo rápido multilingüe `eleven_flash_v2_5`
 * optimizado para español natural y notas de voz de WhatsApp.
 * Jamás expone ELEVENLABS_API_KEY ni Voice IDs internos hacia /frontend.
 */

export interface ElevenLabsClientConfig {
  readonly apiKey: string;
  readonly defaultVoiceId: string;
  readonly modelId?: string;
  readonly timeoutMs?: number;
}

export interface ResolveVoiceSelectionInput {
  readonly usaVozPersonalizada: boolean;
  readonly elevenlabsVoiceIdOrg?: string | null;
  readonly elevenlabsVoiceIdSucursal?: string | null;
}

export interface ElevenLabsTtsResult {
  readonly ok: boolean;
  readonly usedElevenLabs: boolean;
  readonly audioBuffer: Buffer;
  readonly audioBase64: string;
  readonly mimeType: string;
  readonly warningMessage: string | null;
}

/**
 * Genera un clip WAV PCM válido (tono suave armónico de 1.2s) como respaldo en desarrollo
 * cuando ELEVENLABS_API_KEY aún no está configurada con una clave real en .env.
 */
function buildFallbackVoiceWavBuffer(): Buffer {
  const sampleRate = 16000;
  const durationSeconds = 1.2;
  const numSamples = Math.floor(sampleRate * durationSeconds);
  const dataSize = numSamples * 2;
  const buffer = Buffer.alloc(44 + dataSize);

  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write("WAVE", 8);
  buffer.write("fmt ", 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20); // PCM
  buffer.writeUInt16LE(1, 22); // Mono
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const envelope = Math.sin((Math.PI * i) / numSamples);
    const wave =
      0.55 * Math.sin(2 * Math.PI * 220 * t) +
      0.3 * Math.sin(2 * Math.PI * 330 * t) +
      0.15 * Math.sin(2 * Math.PI * 440 * t);
    const sample = Math.max(
      -32768,
      Math.min(32767, Math.round(wave * envelope * 9500))
    );
    buffer.writeInt16LE(sample, 44 + i * 2);
  }

  return buffer;
}

export class ElevenLabsClient {
  private readonly apiKey: string;
  private readonly defaultVoiceId: string;
  private readonly modelId: string;
  private readonly timeoutMs: number;

  public constructor(config: ElevenLabsClientConfig) {
    this.apiKey = config.apiKey.trim();
    this.defaultVoiceId =
      config.defaultVoiceId.trim() || "JBFqnCBsd6RMkjVDRZzb";
    this.modelId = config.modelId ?? "eleven_flash_v2_5";
    this.timeoutMs = config.timeoutMs ?? 15000;
  }

  private hasRealApiKey(): boolean {
    const k = this.apiKey;
    return (
      k.length > 20 &&
      !k.includes("placeholder") &&
      !k.includes("dev_only") &&
      !k.includes("your_elevenlabs") &&
      !k.includes("VOICE_PROVIDER")
    );
  }

  /**
   * Resuelve automáticamente qué voz utilizar:
   * - Si la organización tiene activo el add-on `usa_voz_personalizada === true` y un Voice ID cargado
   *   (en la sucursal o en la organización), utiliza esa voz exclusiva.
   * - En caso contrario, utiliza automáticamente `VOXLY_DEFAULT_VOICE_ID` (Voz Oficial de Voxly).
   */
  public resolveVoiceId(input: ResolveVoiceSelectionInput): {
    readonly voiceId: string;
    readonly isCustomVoice: boolean;
  } {
    if (input.usaVozPersonalizada) {
      const branchVoice = input.elevenlabsVoiceIdSucursal?.trim();
      if (branchVoice && branchVoice.length > 4) {
        return { voiceId: branchVoice, isCustomVoice: true };
      }
      const orgVoice = input.elevenlabsVoiceIdOrg?.trim();
      if (orgVoice && orgVoice.length > 4) {
        return { voiceId: orgVoice, isCustomVoice: true };
      }
    }

    return {
      voiceId: this.defaultVoiceId,
      isCustomVoice: false
    };
  }

  /**
   * Sintetiza texto a voz humana natural con ElevenLabs (`eleven_flash_v2_5`).
   */
  public async textToSpeech(
    text: string,
    voiceId?: string | null
  ): Promise<ElevenLabsTtsResult> {
    const targetVoiceId =
      voiceId && voiceId.trim().length > 4
        ? voiceId.trim()
        : this.defaultVoiceId;

    if (!this.hasRealApiKey()) {
      const fallbackBuf = buildFallbackVoiceWavBuffer();
      return {
        ok: true,
        usedElevenLabs: false,
        audioBuffer: fallbackBuf,
        audioBase64: `data:audio/wav;base64,${fallbackBuf.toString("base64")}`,
        mimeType: "audio/wav",
        warningMessage:
          "Modo simulación local activo: cargá ELEVENLABS_API_KEY y VOXLY_DEFAULT_VOICE_ID en .env para escuchar la síntesis real de ElevenLabs."
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await fetch(
        `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(targetVoiceId)}?output_format=mp3_44100_64`,
        {
          method: "POST",
          signal: controller.signal,
          headers: {
            "Content-Type": "application/json",
            "xi-api-key": this.apiKey
          },
          body: JSON.stringify({
            text,
            model_id: this.modelId,
            voice_settings: {
              stability: 0.55,
              similarity_boost: 0.8,
              style: 0.15,
              use_speaker_boost: true
            }
          })
        }
      );

      if (!response.ok) {
        const fallbackBuf = buildFallbackVoiceWavBuffer();
        return {
          ok: true,
          usedElevenLabs: false,
          audioBuffer: fallbackBuf,
          audioBase64: `data:audio/wav;base64,${fallbackBuf.toString("base64")}`,
          mimeType: "audio/wav",
          warningMessage:
            "ElevenLabs no pudo sintetizar el audio con el Voice ID indicado; se generó vista previa de respaldo."
        };
      }

      const arrayBuf = await response.arrayBuffer();
      const audioBuffer = Buffer.from(arrayBuf);

      return {
        ok: true,
        usedElevenLabs: true,
        audioBuffer,
        audioBase64: `data:audio/mpeg;base64,${audioBuffer.toString("base64")}`,
        mimeType: "audio/mpeg",
        warningMessage: null
      };
    } catch {
      const fallbackBuf = buildFallbackVoiceWavBuffer();
      return {
        ok: true,
        usedElevenLabs: false,
        audioBuffer: fallbackBuf,
        audioBase64: `data:audio/wav;base64,${fallbackBuf.toString("base64")}`,
        mimeType: "audio/wav",
        warningMessage:
          "No se pudo conectar con ElevenLabs; se reprodujo audio local de verificación."
      };
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Genera una vista previa de voz segura para probar en `/admin` antes de activar el bot.
   */
  public async createVoicePreview(
    voiceId?: string | null,
    sampleText?: string
  ): Promise<ElevenLabsTtsResult> {
    const cleanText =
      sampleText?.trim() ||
      "Buenas noches, bienvenido a nuestro restaurante. Contame qué te gustaría pedir hoy y te lo preparamos enseguida.";
    return this.textToSpeech(cleanText, voiceId);
  }
}
