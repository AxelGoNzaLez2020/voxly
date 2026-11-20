/**
 * @voxly/apis — Submódulo OpenAI / LLM (100% SERVER-SIDE ONLY)
 * En Fase 0 solo define las interfaces contractuales sin lógica de negocio.
 */

export interface LLMMessage {
  readonly role: "system" | "user" | "assistant";
  readonly content: string;
}

export interface LLMCompletionRequest {
  readonly restauranteId: string;
  readonly messages: readonly LLMMessage[];
  readonly temperature?: number;
  readonly maxTokens?: number;
}

export interface LLMCompletionResult {
  readonly content: string;
  readonly finishReason: "stop" | "length" | "content_filter" | "tool_calls";
  readonly usage: {
    readonly promptTokens: number;
    readonly completionTokens: number;
    readonly totalTokens: number;
  };
}

/**
 * Contrato base para cualquier proveedor de Modelo de Lenguaje (OpenAI, etc.).
 * Jamás debe exponer headers HTTP, API Keys ni URLs internas fuera de /apis.
 */
export interface LLMProvider {
  readonly providerName: string;
  generateCompletion(
    request: LLMCompletionRequest
  ): Promise<LLMCompletionResult>;
  checkHealth(): Promise<boolean>;
}
