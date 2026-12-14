import crypto from "node:crypto";
import type {
  NormalizedTranscriptLine,
  NormalizedVoiceToolCall,
  NormalizedVoiceWebhookEventType,
  ParsedVoiceWebhookEvent,
  SyncVoiceAssistantInput,
  SyncVoiceAssistantResult,
  VoiceTelephonyProvider
} from "./index.js";

export interface VapiTelephonyClientConfig {
  readonly apiKey?: string | undefined;
  readonly elevenLabsApiKey?: string | undefined;
  readonly webhookSecret: string;
  readonly baseUrl?: string | undefined;
  readonly timeoutMs?: number | undefined;
}

function isRealSecret(raw: string | undefined): boolean {
  const val = (raw ?? "").trim();
  return (
    val.length > 16 &&
    !val.includes("placeholder") &&
    !val.includes("dev_only") &&
    !val.includes("CHANGE_ME") &&
    !val.includes("VOICE_PROVIDER") &&
    !val.includes("your_")
  );
}

function safeTimingEqual(a: string, b: string): boolean {
  if (!a || !b) return false;
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function normalizeSentiment(
  raw: unknown
): "POSITIVO" | "NEUTRO" | "NEGATIVO" | null {
  if (typeof raw !== "string") return null;
  const upper = raw.trim().toUpperCase();
  if (upper.includes("POS")) return "POSITIVO";
  if (upper.includes("NEG")) return "NEGATIVO";
  if (upper.includes("NEU")) return "NEUTRO";
  return null;
}

function parseTranscriptArray(raw: unknown): NormalizedTranscriptLine[] {
  if (!Array.isArray(raw)) {
    if (typeof raw === "string" && raw.trim().length > 0) {
      return raw
        .split(/\r?\n/)
        .map((line, idx) => {
          const clean = line.trim();
          const isIa =
            clean.toLowerCase().startsWith("ai:") ||
            clean.toLowerCase().startsWith("assistant:") ||
            clean.toLowerCase().startsWith("ia:");
          return {
            rol: (isIa ? "IA" : "CLIENTE") as "CLIENTE" | "IA",
            texto: clean.replace(/^(ai|assistant|ia|user|cliente):\s*/i, ""),
            segundo: idx * 6
          };
        })
        .filter((l) => l.texto.length > 0);
    }
    return [];
  }

  const lines: NormalizedTranscriptLine[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const rawRole = String(rec["rol"] ?? rec["role"] ?? "user").toLowerCase();
    const texto = String(
      rec["texto"] ?? rec["message"] ?? rec["content"] ?? ""
    ).trim();
    if (!texto) continue;

    const rol: "CLIENTE" | "IA" =
      rawRole === "ia" ||
      rawRole === "assistant" ||
      rawRole === "bot" ||
      rawRole === "ai"
        ? "IA"
        : "CLIENTE";

    const secRaw = Number(
      rec["segundo"] ?? rec["secondsFromStart"] ?? rec["time"] ?? i * 5
    );
    const segundo = Number.isFinite(secRaw) && secRaw >= 0 ? Math.round(secRaw) : i * 5;
    lines.push({ rol, texto, segundo });
  }
  return lines;
}

/**
 * Adaptador Privado de Telefonía IA (Vapi — 100% SERVER-SIDE ONLY).
 * Diseño Plug-and-Play: funciona sin romperse cuando faltan API keys en `.env`,
 * reportando `configured: false` + `missingKeys` de forma opaca y segura.
 */
export class VapiTelephonyClient implements VoiceTelephonyProvider {
  public readonly providerName = "VAPI" as const;
  private readonly apiKey: string;
  private readonly elevenLabsApiKey: string;
  private readonly webhookSecret: string;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;

  public constructor(config: VapiTelephonyClientConfig) {
    this.apiKey = (config.apiKey ?? "").trim();
    this.elevenLabsApiKey = (config.elevenLabsApiKey ?? "").trim();
    this.webhookSecret = config.webhookSecret.trim();
    this.baseUrl = (config.baseUrl ?? "https://api.vapi.ai").replace(/\/+$/, "");
    this.timeoutMs = config.timeoutMs ?? 12000;
  }

  public getMissingEnvKeys(): readonly string[] {
    const missing: string[] = [];
    if (!isRealSecret(this.apiKey)) {
      missing.push("VAPI_API_KEY");
    }
    if (!isRealSecret(this.elevenLabsApiKey)) {
      missing.push("ELEVENLABS_API_KEY");
    }
    return missing;
  }

  /**
   * Crea o actualiza un asistente telefónico en Vapi configurando:
   * - Voz ElevenLabs (`eleven_flash_v2_5`) con estabilidad/similitud/velocidad
   * - Barge-in / interrupciones naturales (`stopSpeakingPlan`)
   * - Teléfono de desvío de emergencia (`forwardingPhoneNumber`)
   * - Saludo y despedida personalizados + Webhook seguro `/api/webhooks/voz`
   */
  public async syncAssistant(
    input: SyncVoiceAssistantInput
  ): Promise<SyncVoiceAssistantResult> {
    const missingKeys = this.getMissingEnvKeys();
    if (missingKeys.length > 0) {
      return {
        ok: true,
        configured: false,
        synced: false,
        provider: "VAPI",
        assistantId: input.sucursal.vapiAssistantId ?? null,
        missingKeys,
        warningMessage: `Modo Plug-and-Play activo: configurá ${missingKeys.join(" y ")} en .env para sincronizar el asistente en vivo con Vapi.`
      };
    }

    const firstMessage =
      input.sucursal.saludoVozPersonalizado?.trim() ||
      `Hola, gracias por llamar a ${input.organizacion.nombre}, sucursal ${input.sucursal.nombre}. ¿En qué te puedo ayudar hoy?`;

    const endCallMessage =
      input.sucursal.despedidaVozPersonalizada?.trim() ||
      `Muchas gracias por llamar a ${input.organizacion.nombre}. Que tengas un excelente día.`;

    const payload = {
      name: `Voxly - ${input.organizacion.nombre} (${input.sucursal.nombre})`.slice(
        0,
        40
      ),
      firstMessage,
      endCallMessage,
      transcriber: {
        provider: "deepgram",
        model: "nova-2",
        language: "es-419"
      },
      model: {
        provider: "openai",
        model: "gpt-4o-mini",
        temperature: 0.25,
        messages: [{ role: "system", content: input.systemPrompt }],
        tools: input.tools.map((t) => ({
          type: "function",
          function: {
            name: t.name,
            description: t.description,
            parameters: t.parameters
          },
          server: {
            url: input.webhookUrl,
            secret: input.webhookSecret
          }
        }))
      },
      voice: {
        provider: "11labs",
        voiceId: input.voiceConfig.voiceId,
        model: "eleven_flash_v2_5",
        stability: input.voiceConfig.estabilidad,
        similarityBoost: input.voiceConfig.similitud,
        style: input.voiceConfig.expresividad ?? 0.15,
        useSpeakerBoost: true,
        speed: input.voiceConfig.velocidad
      },
      stopSpeakingPlan: {
        numWords: 2,
        voiceSeconds: 0.25,
        backoffSeconds: 0.8
      },
      ...(input.sucursal.telefonoEmergencia?.trim()
        ? { forwardingPhoneNumber: input.sucursal.telefonoEmergencia.trim() }
        : {}),
      serverUrl: input.webhookUrl,
      serverUrlSecret: input.webhookSecret,
      metadata: {
        organizacionId: input.organizacion.id,
        sucursalId: input.sucursal.id
      }
    };

    const existingId = input.sucursal.vapiAssistantId?.trim() ?? "";
    const isUpdate = existingId.length > 4;
    const endpoint = isUpdate
      ? `${this.baseUrl}/assistant/${encodeURIComponent(existingId)}`
      : `${this.baseUrl}/assistant`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await fetch(endpoint, {
        method: isUpdate ? "PATCH" : "POST",
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.apiKey}`
        },
        body: JSON.stringify(payload)
      });

      if (!response.ok) {
        return {
          ok: false,
          configured: true,
          synced: false,
          provider: "VAPI",
          assistantId: existingId ?? null,
          missingKeys: [],
          warningMessage:
            "El proveedor de telefonía rechazó la sincronización. Revisá el Voice ID y los permisos de tu cuenta Vapi."
        };
      }

      const data = (await response.json()) as { id?: string };
      return {
        ok: true,
        configured: true,
        synced: true,
        provider: "VAPI",
        assistantId: data.id ?? existingId ?? null,
        missingKeys: [],
        warningMessage: null
      };
    } catch {
      return {
        ok: false,
        configured: true,
        synced: false,
        provider: "VAPI",
        assistantId: existingId ?? null,
        missingKeys: [],
        warningMessage:
          "No se pudo establecer conexión con Vapi en este momento; la configuración local quedó guardada en PostgreSQL."
      };
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Valida el secreto de webhook desde `.env` y normaliza eventos de Vapi/Retell:
   * `call-started` (o `assistant-request`), `tool-calls`, `end-of-call-report` y `status-update`.
   */
  public parseIncomingWebhook(
    headers: Record<string, unknown>,
    body: unknown
  ): ParsedVoiceWebhookEvent {
    const rawSecret =
      (typeof headers["x-vapi-secret"] === "string"
        ? headers["x-vapi-secret"]
        : "") ||
      (typeof headers["x-webhook-secret"] === "string"
        ? headers["x-webhook-secret"]
        : "") ||
      (typeof headers["authorization"] === "string"
        ? headers["authorization"].replace(/^Bearer\s+/i, "")
        : "");

    const authorized = safeTimingEqual(rawSecret.trim(), this.webhookSecret);

    const root =
      body && typeof body === "object"
        ? (body as Record<string, unknown>)
        : {};
    const msg =
      root["message"] && typeof root["message"] === "object"
        ? (root["message"] as Record<string, unknown>)
        : root;

    const callObj =
      msg["call"] && typeof msg["call"] === "object"
        ? (msg["call"] as Record<string, unknown>)
        : root["call"] && typeof root["call"] === "object"
          ? (root["call"] as Record<string, unknown>)
          : {};

    const customerObj =
      callObj["customer"] && typeof callObj["customer"] === "object"
        ? (callObj["customer"] as Record<string, unknown>)
        : {};
    const phoneNumObj =
      callObj["phoneNumber"] && typeof callObj["phoneNumber"] === "object"
        ? (callObj["phoneNumber"] as Record<string, unknown>)
        : {};
    const metadataObj =
      callObj["metadata"] && typeof callObj["metadata"] === "object"
        ? (callObj["metadata"] as Record<string, unknown>)
        : {};

    const rawType = String(msg["type"] ?? root["event"] ?? "").toLowerCase();
    let eventType: NormalizedVoiceWebhookEventType = "unknown";
    if (
      rawType === "call-started" ||
      rawType === "assistant-request" ||
      rawType === "call_started"
    ) {
      eventType = "call-started";
    } else if (
      rawType === "tool-calls" ||
      rawType === "function-call" ||
      rawType === "tool_calls"
    ) {
      eventType = "tool-calls";
    } else if (
      rawType === "end-of-call-report" ||
      rawType === "call-ended" ||
      rawType === "call_ended"
    ) {
      eventType = "end-of-call-report";
    } else if (rawType === "status-update" || rawType === "status_update") {
      eventType = "status-update";
    }

    const providerCallId = String(
      callObj["id"] ??
        msg["callId"] ??
        root["provider_call_id"] ??
        `call_${Date.now()}`
    );

    const assistantId =
      typeof callObj["assistantId"] === "string"
        ? callObj["assistantId"]
        : typeof root["assistant_id"] === "string"
          ? root["assistant_id"]
          : null;

    const phoneNumberId =
      typeof callObj["phoneNumberId"] === "string"
        ? callObj["phoneNumberId"]
        : typeof phoneNumObj["id"] === "string"
          ? (phoneNumObj["id"] as string)
          : typeof root["vapi_phone_number_id"] === "string"
            ? root["vapi_phone_number_id"]
            : null;

    const sucursalIdDirect =
      typeof metadataObj["sucursalId"] === "string"
        ? metadataObj["sucursalId"]
        : typeof root["sucursal_id"] === "string"
          ? root["sucursal_id"]
          : null;

    const telefonoOrigen = String(
      customerObj["number"] ??
        root["telefono_origen"] ??
        msg["callerNumber"] ??
        "+595981000000"
    ).trim();

    const telefonoDestino =
      typeof phoneNumObj["number"] === "string"
        ? (phoneNumObj["number"] as string)
        : typeof root["telefono_destino"] === "string"
          ? root["telefono_destino"]
          : null;

    const toolCalls: NormalizedVoiceToolCall[] = [];
    const rawToolCalls =
      msg["toolCallList"] ?? msg["toolCalls"] ?? root["tool_calls"];
    if (Array.isArray(rawToolCalls)) {
      for (let i = 0; i < rawToolCalls.length; i++) {
        const tc = rawToolCalls[i] as Record<string, unknown> | undefined;
        if (!tc) continue;
        const fnObj =
          tc["function"] && typeof tc["function"] === "object"
            ? (tc["function"] as Record<string, unknown>)
            : tc;
        const name = String(fnObj["name"] ?? tc["name"] ?? "").trim();
        if (!name) continue;
        let args: Record<string, unknown> = {};
        const rawArgs = fnObj["arguments"] ?? tc["arguments"];
        if (typeof rawArgs === "string") {
          try {
            args = JSON.parse(rawArgs) as Record<string, unknown>;
          } catch {
            args = {};
          }
        } else if (rawArgs && typeof rawArgs === "object") {
          args = rawArgs as Record<string, unknown>;
        }
        toolCalls.push({
          id: String(tc["id"] ?? `tc_${i}`),
          name,
          arguments: args
        });
      }
    }

    const durationRaw = Number(
      msg["durationSeconds"] ??
        root["duracion_segundos"] ??
        callObj["durationSeconds"] ??
        0
    );
    const durationSeconds =
      Number.isFinite(durationRaw) && durationRaw > 0
        ? Math.round(durationRaw)
        : 0;

    const artifactObj =
      msg["artifact"] && typeof msg["artifact"] === "object"
        ? (msg["artifact"] as Record<string, unknown>)
        : {};
    const analysisObj =
      msg["analysis"] && typeof msg["analysis"] === "object"
        ? (msg["analysis"] as Record<string, unknown>)
        : {};

    const audioUrl =
      typeof msg["recordingUrl"] === "string"
        ? msg["recordingUrl"]
        : typeof artifactObj["recordingUrl"] === "string"
          ? (artifactObj["recordingUrl"] as string)
          : typeof root["audio_url"] === "string"
            ? root["audio_url"]
            : null;

    const transcriptMessages = parseTranscriptArray(
      root["transcripcion_json"] ??
        artifactObj["messages"] ??
        msg["messages"] ??
        msg["transcript"]
    );

    const summary =
      typeof msg["summary"] === "string"
        ? msg["summary"]
        : typeof analysisObj["summary"] === "string"
          ? (analysisObj["summary"] as string)
          : typeof root["resumen_ia"] === "string"
            ? root["resumen_ia"]
            : null;

    const sentiment = normalizeSentiment(
      root["sentimiento"] ?? analysisObj["sentiment"] ?? msg["sentiment"]
    );

    const endedReason =
      typeof msg["endedReason"] === "string"
        ? msg["endedReason"]
        : typeof root["motivo_fin"] === "string"
          ? root["motivo_fin"]
          : null;

    // Costo total de la llamada que informa Vapi en el end-of-call-report (en dólares).
    const costRaw = msg["cost"] ?? callObj["cost"];
    const costUsd =
      typeof costRaw === "number" && Number.isFinite(costRaw) && costRaw >= 0
        ? costRaw
        : null;

    const status =
      typeof msg["status"] === "string"
        ? msg["status"]
        : typeof callObj["status"] === "string"
          ? (callObj["status"] as string)
          : null;

    return {
      authorized,
      eventType,
      providerCallId,
      assistantId,
      phoneNumberId,
      sucursalIdDirect,
      telefonoOrigen,
      telefonoDestino,
      status,
      toolCalls,
      durationSeconds,
      audioUrl,
      transcriptMessages,
      summary,
      sentiment,
      endedReason,
      costUsd
    };
  }
}
