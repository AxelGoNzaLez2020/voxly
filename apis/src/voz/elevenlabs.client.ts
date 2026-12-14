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

/** Ajustes de voz por estilo (ALEGRE / NORMAL / SERIO) calculados en /logica. */
export interface ElevenLabsVoiceSettingsInput {
  readonly estabilidad: number;
  readonly similitud: number;
  readonly expresividad: number;
  readonly velocidad: number;
}

export interface ElevenLabsCloneAudioFile {
  readonly data: Buffer;
  readonly filename: string;
  readonly mimeType: string;
}

export interface ElevenLabsCloneVoiceInput {
  readonly nombre: string;
  readonly descripcion?: string | null;
  readonly archivos: readonly ElevenLabsCloneAudioFile[];
  readonly quitarRuidoDeFondo?: boolean;
}

export type ElevenLabsCloneErrorCode =
  | "NO_CONFIGURADO"
  | "AUDIO_INVALIDO"
  | "CREDENCIALES_INVALIDAS"
  | "LIMITE_DEL_PLAN"
  | "PROVEEDOR_NO_DISPONIBLE";

export interface ElevenLabsCloneVoiceResult {
  readonly ok: boolean;
  readonly voiceId: string | null;
  readonly errorCode: ElevenLabsCloneErrorCode | null;
  readonly errorMessage: string | null;
}

const CLONE_ERROR_MESSAGES: Readonly<Record<ElevenLabsCloneErrorCode, string>> =
  Object.freeze({
    NO_CONFIGURADO:
      "Falta configurar ELEVENLABS_API_KEY en el servidor para crear voces.",
    AUDIO_INVALIDO:
      "ElevenLabs rechazó el audio. Usá grabaciones claras de 1 a 3 minutos, sin música ni ruido.",
    CREDENCIALES_INVALIDAS:
      "La clave de ElevenLabs fue rechazada. Revisá ELEVENLABS_API_KEY.",
    LIMITE_DEL_PLAN:
      "Tu plan de ElevenLabs no permite más voces clonadas o no incluye clonación.",
    PROVEEDOR_NO_DISPONIBLE:
      "No se pudo conectar con ElevenLabs. Probá de nuevo en unos minutos."
  });

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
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

  /** Indica si hay una clave real cargada (sin exponerla). */
  public isConfigured(): boolean {
    return this.hasRealApiKey();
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
    voiceId?: string | null,
    settings?: ElevenLabsVoiceSettingsInput | null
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
              stability: clamp(settings?.estabilidad ?? 0.55, 0, 1),
              similarity_boost: clamp(settings?.similitud ?? 0.8, 0, 1),
              style: clamp(settings?.expresividad ?? 0.15, 0, 1),
              use_speaker_boost: true,
              speed: clamp(settings?.velocidad ?? 1.0, 0.7, 1.2)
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
    sampleText?: string,
    settings?: ElevenLabsVoiceSettingsInput | null
  ): Promise<ElevenLabsTtsResult> {
    const cleanText =
      sampleText?.trim() ||
      "Buenas noches, bienvenido a nuestro restaurante. Contame qué te gustaría pedir hoy y te lo preparamos enseguida.";
    return this.textToSpeech(cleanText, voiceId, settings);
  }

  /**
   * Clonación instantánea (Instant Voice Cloning): sube 1-3 audios cortos y devuelve el `voice_id`.
   * Los audios NO se guardan en Voxly: solo se reenvían a ElevenLabs.
   */
  public async createInstantVoiceClone(
    input: ElevenLabsCloneVoiceInput
  ): Promise<ElevenLabsCloneVoiceResult> {
    const fail = (
      errorCode: ElevenLabsCloneErrorCode
    ): ElevenLabsCloneVoiceResult => ({
      ok: false,
      voiceId: null,
      errorCode,
      errorMessage: CLONE_ERROR_MESSAGES[errorCode]
    });

    if (!this.hasRealApiKey()) return fail("NO_CONFIGURADO");
    if (input.archivos.length === 0) return fail("AUDIO_INVALIDO");

    const form = new FormData();
    form.append("name", input.nombre.trim().slice(0, 80) || "Voz Voxly");
    if (input.descripcion?.trim()) {
      form.append("description", input.descripcion.trim().slice(0, 300));
    }
    form.append(
      "remove_background_noise",
      input.quitarRuidoDeFondo === false ? "false" : "true"
    );
    for (const archivo of input.archivos) {
      form.append(
        "files",
        new Blob([new Uint8Array(archivo.data)], { type: archivo.mimeType }),
        archivo.filename
      );
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 90_000);
    try {
      const response = await fetch("https://api.elevenlabs.io/v1/voices/add", {
        method: "POST",
        signal: controller.signal,
        headers: { "xi-api-key": this.apiKey },
        body: form
      });
      if (!response.ok) {
        if (response.status === 401) return fail("CREDENCIALES_INVALIDAS");
        if (response.status === 402 || response.status === 403) {
          return fail("LIMITE_DEL_PLAN");
        }
        if (response.status === 400 || response.status === 422) {
          const raw = await response.text().catch(() => "");
          return /limit|quota|subscription|tier/i.test(raw)
            ? fail("LIMITE_DEL_PLAN")
            : fail("AUDIO_INVALIDO");
        }
        return fail("PROVEEDOR_NO_DISPONIBLE");
      }
      const data = (await response.json().catch(() => null)) as {
        voice_id?: unknown;
      } | null;
      const voiceId =
        typeof data?.voice_id === "string" ? data.voice_id.trim() : "";
      if (!voiceId) return fail("PROVEEDOR_NO_DISPONIBLE");
      return { ok: true, voiceId, errorCode: null, errorMessage: null };
    } catch {
      return fail("PROVEEDOR_NO_DISPONIBLE");
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Elimina una voz clonada de la cuenta de ElevenLabs (al archivar una voz de cliente).
   */
  public async deleteVoice(voiceId: string): Promise<boolean> {
    if (!this.hasRealApiKey() || voiceId.trim().length < 5) return false;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await fetch(
        `https://api.elevenlabs.io/v1/voices/${encodeURIComponent(voiceId.trim())}`,
        {
          method: "DELETE",
          signal: controller.signal,
          headers: { "xi-api-key": this.apiKey }
        }
      );
      return response.ok || response.status === 404;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }
}
