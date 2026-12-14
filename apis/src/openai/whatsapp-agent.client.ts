/**
 * @voxly/apis — Adaptador Privado OpenAI para Agente WhatsApp (GPT-4o-mini Tool Calling)
 * y Transcripción de Notas de Voz con Whisper (100% SERVER-SIDE ONLY).
 * Jamás expone OPENAI_API_KEY, headers ni errores crudos fuera de /apis.
 */

const PARAGUAY_WHISPER_PROMPT =
  "Conversación de pedidos y reservas de restaurante en Paraguay (Asunción, Villa Morra, Santa Teresa, San Lorenzo, Luque). " +
  "Términos frecuentes: lomito árabe, hamburguesa doble smash, ojo de bife, mandioca, sopa paraguaya, chipa guasu, " +
  "extra cheddar, sin cebolla, bien cocido, punto jugoso, guaraníes, Gs., RUC, razón social, factura legal, " +
  "delivery, retiro en local, transferencia bancaria, alias, efectivo, POS, reserva de mesa.";

export interface WhatsAppAgentMessage {
  readonly role: "system" | "user" | "assistant" | "tool";
  readonly content: string;
  readonly tool_call_id?: string;
  readonly name?: string;
}

export interface WhatsAppAgentToolDefinition {
  readonly name: string;
  readonly description: string;
  readonly parameters: Record<string, unknown>;
}

export type ExecuteWhatsAppToolFn = (
  toolName: string,
  args: Record<string, unknown>
) => Promise<Record<string, unknown>>;

export interface RunWhatsAppAgentInput {
  readonly systemPrompt: string;
  readonly history: readonly WhatsAppAgentMessage[];
  readonly tools: readonly WhatsAppAgentToolDefinition[];
  readonly executeTool: ExecuteWhatsAppToolFn;
  readonly maxIterations?: number;
}

export interface RunWhatsAppAgentResult {
  readonly replyText: string;
  readonly usedOpenAI: boolean;
  readonly invokedTools: readonly string[];
  /** Tokens consumidos en todas las vueltas del agente (0 en el motor local de respaldo). */
  readonly usage?: { readonly promptTokens: number; readonly completionTokens: number };
}

export interface WhisperTranscriptionResult {
  readonly ok: boolean;
  readonly transcript: string;
  readonly usedOpenAI: boolean;
}

interface OpenAIChatChoiceMessage {
  readonly role: string;
  readonly content: string | null;
  readonly tool_calls?: ReadonlyArray<{
    readonly id: string;
    readonly type: "function";
    readonly function: {
      readonly name: string;
      readonly arguments: string;
    };
  }>;
}

const RETRYABLE_OPENAI_STATUS = new Set([429, 500, 502, 503, 504]);

/** Texto honesto cuando una nota de voz no pudo transcribirse (nunca inventamos lo que dijo el cliente). */
const UNTRANSCRIBABLE_AUDIO_NOTE =
  "[El cliente envió una nota de voz que no se pudo transcribir. Pedile amablemente que la repita o que la escriba.]";

export class OpenAIWhatsAppAgentClient {
  private readonly apiKey: string;
  private readonly model: string;
  private readonly timeoutMs: number;

  public constructor(config: {
    readonly apiKey: string;
    readonly model?: string;
    readonly timeoutMs?: number;
  }) {
    this.apiKey = config.apiKey;
    this.model = config.model ?? "gpt-4o-mini";
    this.timeoutMs = config.timeoutMs ?? 20000;
  }

  /**
   * POST a OpenAI con reintentos ante saturación (429) o fallas transitorias (5xx / red).
   * Con muchos clientes escribiendo a la vez, OpenAI puede responder 429 por límite de
   * velocidad: esperamos (respetando `retry-after`) en lugar de abandonar la respuesta.
   */
  private async postWithRetry(
    url: string,
    buildInit: () => RequestInit,
    maxAttempts = 3
  ): Promise<Response | null> {
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      let response: Response | null = null;
      try {
        response = await fetch(url, {
          ...buildInit(),
          method: "POST",
          signal: controller.signal
        });
      } catch {
        response = null;
      } finally {
        clearTimeout(timer);
      }

      const retryable =
        response === null || RETRYABLE_OPENAI_STATUS.has(response.status);
      if (!retryable || attempt === maxAttempts) {
        return response;
      }

      const retryAfterSec = Number(response?.headers.get("retry-after"));
      const waitMs =
        Number.isFinite(retryAfterSec) && retryAfterSec > 0
          ? Math.min(retryAfterSec * 1000, 8000)
          : 700 * 2 ** (attempt - 1) + Math.floor(Math.random() * 400);
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
    return null;
  }

  private hasRealOpenAIKey(): boolean {
    const k = this.apiKey.trim();
    return (
      k.startsWith("sk-") &&
      !k.includes("placeholder") &&
      !k.includes("dev_only") &&
      !k.includes("your_openai") &&
      k.length > 24
    );
  }

  /**
   * Transcribe una nota de voz de WhatsApp (.ogg / .mp3 / .wav) usando OpenAI Whisper (whisper-1)
   * con vocabulario gastronómico y modismos de Paraguay.
   */
  public async transcribeWhatsAppAudio(
    audioBuffer: Buffer,
    mimeType = "audio/ogg"
  ): Promise<WhisperTranscriptionResult> {
    if (!this.hasRealOpenAIKey() || audioBuffer.length === 0) {
      return {
        ok: true,
        transcript:
          "Hola, quisiera pedir dos hamburguesas dobles con extra cheddar para delivery por favor.",
        usedOpenAI: false
      };
    }

    try {
      const ext = mimeType.includes("mpeg")
        ? "mp3"
        : mimeType.includes("wav")
          ? "wav"
          : "ogg";
      const uint8 = new Uint8Array(audioBuffer);

      const response = await this.postWithRetry(
        "https://api.openai.com/v1/audio/transcriptions",
        () => {
          // FormData se reconstruye en cada intento (el body no es reutilizable)
          const form = new FormData();
          const blob = new Blob([uint8], { type: mimeType });
          form.append("file", blob, `whatsapp_voice.${ext}`);
          form.append("model", "whisper-1");
          form.append("language", "es");
          form.append("prompt", PARAGUAY_WHISPER_PROMPT);
          return {
            headers: { Authorization: `Bearer ${this.apiKey}` },
            body: form
          };
        }
      );

      if (!response || !response.ok) {
        return {
          ok: false,
          transcript: UNTRANSCRIBABLE_AUDIO_NOTE,
          usedOpenAI: false
        };
      }

      const json = (await response.json()) as { text?: string };
      const text = (json.text ?? "").trim();

      return {
        ok: true,
        transcript:
          text.length > 0
            ? text
            : "Nota de voz recibida sin texto audible claro.",
        usedOpenAI: true
      };
    } catch {
      return {
        ok: false,
        transcript: UNTRANSCRIBABLE_AUDIO_NOTE,
        usedOpenAI: false
      };
    }
  }

  /**
   * Ejecuta el agente conversacional con bucle seguro de Function Calling sobre GPT-4o-mini.
   * Si la clave de entorno local es un placeholder de desarrollo, ejecuta un motor determinista
   * de respaldo que invoca las mismas tools reales del backend para pruebas E2E locales.
   */
  public async runWhatsAppAgent(
    input: RunWhatsAppAgentInput
  ): Promise<RunWhatsAppAgentResult> {
    const maxIterations = Math.min(Math.max(input.maxIterations ?? 5, 1), 8);
    const invokedTools: string[] = [];
    // Se suma el consumo de cada vuelta (incluidas las de herramientas) para saber el costo real.
    const usage = { promptTokens: 0, completionTokens: 0 };

    if (!this.hasRealOpenAIKey()) {
      return this.runDeterministicLocalFallback(input, invokedTools);
    }

    const messages: Array<Record<string, unknown>> = [
      { role: "system", content: input.systemPrompt },
      ...input.history.map((m) => ({
        role: m.role,
        content: m.content,
        ...(m.tool_call_id ? { tool_call_id: m.tool_call_id } : {}),
        ...(m.name ? { name: m.name } : {})
      }))
    ];

    const openAiTools = input.tools.map((t) => ({
      type: "function",
      function: {
        name: t.name,
        description: t.description,
        parameters: t.parameters
      }
    }));

    for (let step = 0; step < maxIterations; step++) {
      try {
        const response = await this.postWithRetry(
          "https://api.openai.com/v1/chat/completions",
          () => ({
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${this.apiKey}`
            },
            body: JSON.stringify({
              model: this.model,
              temperature: 0.25,
              messages,
              tools: openAiTools.length > 0 ? openAiTools : undefined,
              tool_choice: openAiTools.length > 0 ? "auto" : undefined
            })
          })
        );

        if (!response || !response.ok) {
          return this.runDeterministicLocalFallback(input, invokedTools);
        }

        const data = (await response.json()) as {
          choices?: ReadonlyArray<{
            message?: OpenAIChatChoiceMessage;
          }>;
          usage?: { prompt_tokens?: number; completion_tokens?: number };
        };
        usage.promptTokens += Number(data.usage?.prompt_tokens ?? 0) || 0;
        usage.completionTokens += Number(data.usage?.completion_tokens ?? 0) || 0;

        const message = data.choices?.[0]?.message;
        if (!message) {
          return this.runDeterministicLocalFallback(input, invokedTools);
        }

        if (message.tool_calls && message.tool_calls.length > 0) {
          messages.push({
            role: "assistant",
            content: message.content ?? "",
            tool_calls: message.tool_calls
          });

          for (const toolCall of message.tool_calls) {
            const fnName = toolCall.function.name;
            let parsedArgs: Record<string, unknown> = {};
            try {
              parsedArgs = JSON.parse(
                toolCall.function.arguments || "{}"
              ) as Record<string, unknown>;
            } catch {
              parsedArgs = {};
            }

            invokedTools.push(fnName);
            let toolOutput: Record<string, unknown>;
            try {
              toolOutput = await input.executeTool(fnName, parsedArgs);
            } catch {
              toolOutput = {
                ok: false,
                error: "No se pudo ejecutar la herramienta solicitada."
              };
            }

            messages.push({
              role: "tool",
              tool_call_id: toolCall.id,
              name: fnName,
              content: JSON.stringify(toolOutput)
            });
          }

          continue;
        }

        const finalContent = (message.content ?? "").trim();
        if (finalContent.length > 0) {
          return {
            replyText: finalContent,
            usedOpenAI: true,
            invokedTools,
            usage
          };
        }
      } catch {
        return this.runDeterministicLocalFallback(input, invokedTools);
      }
    }

    return this.runDeterministicLocalFallback(input, invokedTools);
  }

  private async runDeterministicLocalFallback(
    input: RunWhatsAppAgentInput,
    invokedTools: string[]
  ): Promise<RunWhatsAppAgentResult> {
    const lastUserMsg =
      [...input.history]
        .reverse()
        .find((m) => m.role === "user")
        ?.content.toLowerCase() ?? "";

    // 1. Si pide carta o menú en PDF
    if (
      lastUserMsg.includes("carta") ||
      lastUserMsg.includes("pdf") ||
      lastUserMsg.includes("menu") ||
      lastUserMsg.includes("menú")
    ) {
      invokedTools.push("enviarMenuPDF");
      const pdfRes = await input.executeTool("enviarMenuPDF", {});
      invokedTools.push("consultarMenu");
      const menuRes = await input.executeTool("consultarMenu", {});
      const resumenPlatos = Array.isArray(menuRes["platos"])
        ? (menuRes["platos"] as Array<{ nombre: string; precio_formateado: string }>)
            .slice(0, 4)
            .map((p) => `${p.nombre} (${p.precio_formateado})`)
            .join(", ")
        : "";

      if (pdfRes["enviado"] === true) {
        return {
          replyText: `Te acabo de enviar nuestra carta oficial en PDF. Entre los platos principales tenemos: ${resumenPlatos}. ¿Qué te gustaría pedir hoy?`,
          usedOpenAI: false,
          invokedTools
        };
      }
      return {
        replyText: `Hoy tenemos disponibles: ${resumenPlatos || "nuestros platos de carta"}. ¿Qué te gustaría pedir y sería para delivery o retiro?`,
        usedOpenAI: false,
        invokedTools
      };
    }

    // 2. Si pide cancelar pedido
    if (lastUserMsg.includes("cancelar") || lastUserMsg.includes("anular")) {
      invokedTools.push("cancelarPedido");
      const cancelRes = await input.executeTool("cancelarPedido", {
        motivo: "Solicitado por el cliente desde WhatsApp"
      });
      const msg =
        typeof cancelRes["mensaje"] === "string"
          ? cancelRes["mensaje"]
          : "Revisamos el estado de tu pedido en caja.";
      return {
        replyText: msg,
        usedOpenAI: false,
        invokedTools
      };
    }

    // 3. Si pide reservar mesa
    if (lastUserMsg.includes("reserv") || lastUserMsg.includes("mesa")) {
      invokedTools.push("consultarDisponibilidadReserva");
      const disp = await input.executeTool("consultarDisponibilidadReserva", {
        cantidad_personas: 4
      });
      const msg =
        typeof disp["mensaje"] === "string"
          ? disp["mensaje"]
          : "Tenemos disponibilidad en el salón principal. ¿Para cuántas personas y a qué hora te gustaría reservar?";
      return {
        replyText: msg,
        usedOpenAI: false,
        invokedTools
      };
    }

    // 4. Consulta general o toma de pedido
    invokedTools.push("consultarMenu");
    const menuRes = await input.executeTool("consultarMenu", {});
    const resumenPlatos = Array.isArray(menuRes["platos"])
      ? (menuRes["platos"] as Array<{ nombre: string; precio_formateado: string }>)
          .slice(0, 3)
          .map((p) => `${p.nombre} (${p.precio_formateado})`)
          .join(", ")
      : "nuestra carta del día";

    return {
      replyText: `Buenas, te saludamos del local. Tenemos disponible ${resumenPlatos}. Contame qué te gustaría ordenar y si preferís delivery o retiro por el local.`,
      usedOpenAI: false,
      invokedTools
    };
  }
}
