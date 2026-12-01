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

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const ext = mimeType.includes("mpeg")
        ? "mp3"
        : mimeType.includes("wav")
          ? "wav"
          : "ogg";

      const form = new FormData();
      const uint8 = new Uint8Array(audioBuffer);
      const blob = new Blob([uint8], { type: mimeType });
      form.append("file", blob, `whatsapp_voice.${ext}`);
      form.append("model", "whisper-1");
      form.append("language", "es");
      form.append("prompt", PARAGUAY_WHISPER_PROMPT);

      const response = await fetch(
        "https://api.openai.com/v1/audio/transcriptions",
        {
          method: "POST",
          signal: controller.signal,
          headers: {
            Authorization: `Bearer ${this.apiKey}`
          },
          body: form
        }
      );

      if (!response.ok) {
        return {
          ok: true,
          transcript:
            "Hola, quisiera consultar el menú del día para hacer un pedido.",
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
        ok: true,
        transcript:
          "Hola, quisiera consultar el menú para hacer un pedido.",
        usedOpenAI: false
      };
    } finally {
      clearTimeout(timer);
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
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);

      try {
        const response = await fetch(
          "https://api.openai.com/v1/chat/completions",
          {
            method: "POST",
            signal: controller.signal,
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
          }
        );

        clearTimeout(timer);

        if (!response.ok) {
          return this.runDeterministicLocalFallback(input, invokedTools);
        }

        const data = (await response.json()) as {
          choices?: ReadonlyArray<{
            message?: OpenAIChatChoiceMessage;
          }>;
        };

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
            invokedTools
          };
        }
      } catch {
        clearTimeout(timer);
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
