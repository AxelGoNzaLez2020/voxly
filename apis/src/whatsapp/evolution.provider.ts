import type {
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
  WhatsAppStatusErrorCode,
  WhatsAppWebhookSyncResult
} from "./index.js";

export interface EvolutionProviderConfig {
  readonly baseUrl: string;
  readonly apiKey: string;
  readonly timeoutMs?: number;
}

interface SafeResponse {
  readonly ok: boolean;
  readonly status: number;
  /** true cuando no hubo respuesta HTTP (red caída, contenedor apagado o timeout). */
  readonly networkError: boolean;
  readonly data: Record<string, unknown> | null;
}

/** Mensajes opacos en español: jamás incluyen URLs internas, headers ni tokens. */
const STATUS_ERROR_MESSAGES: Record<WhatsAppStatusErrorCode, string> = {
  PROVEEDOR_NO_DISPONIBLE:
    "No se pudo contactar a Evolution API. Verifica que el contenedor Docker esté encendido.",
  CREDENCIALES_INVALIDAS:
    "Evolution API rechazó la credencial del servidor (EVOLUTION_API_KEY).",
  INSTANCIA_INEXISTENTE:
    "La instancia de WhatsApp no existe en Evolution API. Vuelve a vincular el número con el QR.",
  RESPUESTA_INVALIDA:
    "Evolution API devolvió una respuesta inesperada al consultar el estado."
};

function mapRawStateToNormalized(rawState: string | undefined): {
  state: WhatsAppConnectionState;
  normalizedStatus: WhatsAppNormalizedStatus;
} {
  const s = (rawState ?? "").toLowerCase();
  if (s === "open" || s === "connected") {
    return { state: "connected", normalizedStatus: "CONECTADO" };
  }
  if (s === "connecting" || s === "qr" || s === "qr_ready") {
    return { state: "qr_ready", normalizedStatus: "PENDIENTE_QR" };
  }
  return { state: "disconnected", normalizedStatus: "DESCONECTADO" };
}

function isInstanceNotFound(res: SafeResponse): boolean {
  if (res.status === 404) return true;
  const text = JSON.stringify(res.data ?? {}).toLowerCase();
  return text.includes("does not exist") || text.includes("not found");
}

function classifyFailure(res: SafeResponse): WhatsAppStatusErrorCode {
  if (res.networkError) return "PROVEEDOR_NO_DISPONIBLE";
  if (res.status === 401 || res.status === 403) {
    // Evolution v1 responde 403 "already in use" en algunos endpoints; solo es credencial si lo dice
    const text = JSON.stringify(res.data ?? {}).toLowerCase();
    if (!text.includes("already")) return "CREDENCIALES_INVALIDAS";
  }
  if (isInstanceNotFound(res)) return "INSTANCIA_INEXISTENTE";
  return "RESPUESTA_INVALIDA";
}

function extractQr(data: Record<string, unknown> | null): {
  qrBase64: string | null;
  pairingCode: string | null;
} {
  if (!data) return { qrBase64: null, pairingCode: null };
  let qrBase64: string | null = null;
  if (typeof data["base64"] === "string") {
    qrBase64 = data["base64"];
  } else {
    const qrcodeObj = data["qrcode"] as Record<string, unknown> | undefined;
    if (typeof qrcodeObj?.["base64"] === "string") {
      qrBase64 = qrcodeObj["base64"];
    }
  }
  const pairingCode =
    typeof data["pairingCode"] === "string" ? data["pairingCode"] : null;
  return { qrBase64, pairingCode };
}

/**
 * Agrega el secreto del webhook como query `?secret=`.
 * Evolution API v1.8 no persiste headers personalizados del webhook, por lo que el
 * único canal fiable para autenticar el callback es la propia URL (solo viaja entre
 * Evolution y /backend; los logs de /backend la censuran).
 */
export function buildAuthenticatedWebhookUrl(
  webhookUrl: string,
  webhookSecret: string
): string {
  const url = new URL(webhookUrl);
  url.searchParams.set("secret", webhookSecret);
  return url.toString();
}

/**
 * Adaptador Server-Side de Evolution API que implementa WhatsAppProvider.
 * Jamás filtra URLs, headers ni tokens hacia capas superiores.
 * El estado de conexión SIEMPRE se consulta en vivo: nunca se asume "conectado".
 */
export class EvolutionWhatsAppProvider implements WhatsAppProvider {
  public readonly providerName = "evolution-api";
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly timeoutMs: number;

  public constructor(config: EvolutionProviderConfig) {
    this.baseUrl = config.baseUrl.replace(/\/+$/, "");
    this.apiKey = config.apiKey;
    this.timeoutMs = config.timeoutMs ?? 4500;
  }

  private async safeRequest(
    path: string,
    init: RequestInit
  ): Promise<SafeResponse> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await fetch(`${this.baseUrl}${path}`, {
        ...init,
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          apikey: this.apiKey,
          ...(init.headers ?? {})
        }
      });

      const text = await response.text();
      let data: Record<string, unknown> | null = null;
      try {
        data = text ? (JSON.parse(text) as Record<string, unknown>) : null;
      } catch {
        data = null;
      }

      return {
        ok: response.ok,
        status: response.status,
        networkError: false,
        data
      };
    } catch {
      // ⚠️ SEGURIDAD: Jamás propagamos errores de red con la URL interna o headers de Evolution API
      return { ok: false, status: 503, networkError: true, data: null };
    } finally {
      clearTimeout(timer);
    }
  }

  public async createInstance(
    input: WhatsAppCreateInstanceInput
  ): Promise<WhatsAppCreateInstanceResult> {
    const res = await this.safeRequest("/instance/create", {
      method: "POST",
      body: JSON.stringify({
        instanceName: input.instanceName,
        token: input.instanceToken,
        qrcode: true
      })
    });

    if (res.networkError) {
      return {
        instanceName: input.instanceName,
        status: "DESCONECTADO",
        qrBase64: null,
        errorCode: "PROVEEDOR_NO_DISPONIBLE",
        errorMessage: STATUS_ERROR_MESSAGES.PROVEEDOR_NO_DISPONIBLE
      };
    }

    // Si la instancia ya existía (403/409 "already in use"), seguimos con el estado real.
    const created = extractQr(res.ok ? res.data : null);
    if (created.qrBase64) {
      return {
        instanceName: input.instanceName,
        status: "PENDIENTE_QR",
        qrBase64: created.qrBase64,
        errorCode: null,
        errorMessage: null
      };
    }

    const live = await this.getConnectionStatus(
      input.restauranteId,
      input.instanceName
    );
    if (live.normalizedStatus === "CONECTADO" || live.errorCode) {
      return {
        instanceName: input.instanceName,
        status: live.normalizedStatus,
        qrBase64: null,
        errorCode: live.errorCode,
        errorMessage: live.errorMessage
      };
    }

    const qr = await this.getQrCode(input.restauranteId, input.instanceName);
    return {
      instanceName: input.instanceName,
      status: qr.status,
      qrBase64: qr.qrBase64,
      errorCode: qr.errorCode,
      errorMessage: qr.errorMessage
    };
  }

  public async getQrCode(
    restauranteId: string,
    instanceName: string
  ): Promise<WhatsAppQrCodeResult> {
    const res = await this.safeRequest(
      `/instance/connect/${encodeURIComponent(instanceName)}`,
      { method: "GET" }
    );

    if (!res.ok) {
      const errorCode = classifyFailure(res);
      return {
        instanceName,
        status: "DESCONECTADO",
        qrBase64: null,
        pairingCode: null,
        errorCode,
        errorMessage: STATUS_ERROR_MESSAGES[errorCode]
      };
    }

    const { qrBase64, pairingCode } = extractQr(res.data);
    if (qrBase64) {
      return {
        instanceName,
        status: "PENDIENTE_QR",
        qrBase64,
        pairingCode,
        errorCode: null,
        errorMessage: null
      };
    }

    // Sin QR: o ya está conectada, o Evolution todavía está generando el código.
    const live = await this.getConnectionStatus(restauranteId, instanceName);
    return {
      instanceName,
      status: live.normalizedStatus,
      qrBase64: null,
      pairingCode,
      errorCode: live.errorCode,
      errorMessage: live.errorMessage
    };
  }

  public async getConnectionStatus(
    _restauranteId: string,
    instanceName: string
  ): Promise<WhatsAppInstanceStatus> {
    const res = await this.safeRequest(
      `/instance/connectionState/${encodeURIComponent(instanceName)}`,
      { method: "GET" }
    );

    if (!res.ok || !res.data) {
      const errorCode = res.ok ? "RESPUESTA_INVALIDA" : classifyFailure(res);
      return {
        instanceName,
        state: "disconnected",
        normalizedStatus: "DESCONECTADO",
        // Una instancia inexistente es una respuesta definitiva: está desconectada.
        verified: errorCode === "INSTANCIA_INEXISTENTE",
        errorCode,
        errorMessage: STATUS_ERROR_MESSAGES[errorCode]
      };
    }

    const instanceObj = res.data["instance"] as
      | Record<string, unknown>
      | undefined;
    const rawState =
      typeof instanceObj?.["state"] === "string"
        ? instanceObj["state"]
        : typeof res.data["state"] === "string"
          ? res.data["state"]
          : undefined;

    if (!rawState) {
      return {
        instanceName,
        state: "disconnected",
        normalizedStatus: "DESCONECTADO",
        verified: false,
        errorCode: "RESPUESTA_INVALIDA",
        errorMessage: STATUS_ERROR_MESSAGES.RESPUESTA_INVALIDA
      };
    }

    const mapped = mapRawStateToNormalized(rawState);
    return {
      instanceName,
      state: mapped.state,
      normalizedStatus: mapped.normalizedStatus,
      verified: true,
      errorCode: null,
      errorMessage: null
    };
  }

  public async logoutInstance(
    _restauranteId: string,
    instanceName: string
  ): Promise<{ readonly loggedOut: boolean }> {
    const res = await this.safeRequest(
      `/instance/logout/${encodeURIComponent(instanceName)}`,
      { method: "DELETE" }
    );
    this.syncedWebhooks.delete(instanceName);
    return { loggedOut: res.ok || isInstanceNotFound(res) };
  }

  public async getInstanceStatus(
    restauranteId: string,
    instanceName: string
  ): Promise<WhatsAppInstanceStatus> {
    return this.getConnectionStatus(restauranteId, instanceName);
  }

  public async sendTextMessage(
    request: WhatsAppSendTextRequest
  ): Promise<WhatsAppSendResult> {
    return this.sendText(
      request.instanceName,
      request.recipientPhoneE164,
      request.text
    );
  }

  public async sendText(
    instanceName: string,
    to: string,
    text: string
  ): Promise<WhatsAppSendResult> {
    const cleanTo = to.replace(/[^0-9+]/g, "");
    const res = await this.safeRequest(
      `/message/sendText/${encodeURIComponent(instanceName)}`,
      {
        method: "POST",
        body: JSON.stringify({
          number: cleanTo,
          text,
          textMessage: { text }
        })
      }
    );

    return {
      messageId:
        typeof res.data?.["key"] === "object" &&
        res.data["key"] !== null &&
        typeof (res.data["key"] as Record<string, unknown>)["id"] === "string"
          ? ((res.data["key"] as Record<string, unknown>)["id"] as string)
          : `msg_txt_${Date.now()}`,
      deliveredToGateway: res.ok,
      timestampIso: new Date().toISOString()
    };
  }

  public async sendAudioPTT(
    instanceName: string,
    to: string,
    audioBase64OrBuffer: string | Buffer
  ): Promise<WhatsAppSendResult> {
    const cleanTo = to.replace(/[^0-9+]/g, "");
    const rawBase64 = Buffer.isBuffer(audioBase64OrBuffer)
      ? audioBase64OrBuffer.toString("base64")
      : audioBase64OrBuffer.replace(/^data:audio\/[^;]+;base64,/, "");

    const res = await this.safeRequest(
      `/message/sendWhatsAppAudio/${encodeURIComponent(instanceName)}`,
      {
        method: "POST",
        body: JSON.stringify({
          number: cleanTo,
          audio: rawBase64,
          audioMessage: { audio: rawBase64 },
          options: {
            delay: 200,
            presence: "recording",
            encoding: true
          }
        })
      }
    );

    return {
      messageId:
        typeof res.data?.["key"] === "object" &&
        res.data["key"] !== null &&
        typeof (res.data["key"] as Record<string, unknown>)["id"] === "string"
          ? ((res.data["key"] as Record<string, unknown>)["id"] as string)
          : `msg_ptt_${Date.now()}`,
      deliveredToGateway: res.ok,
      timestampIso: new Date().toISOString()
    };
  }

  public async sendDocument(
    instanceName: string,
    to: string,
    fileUrlOrBase64: string,
    fileName: string,
    caption?: string
  ): Promise<WhatsAppSendResult> {
    const cleanTo = to.replace(/[^0-9+]/g, "");
    const cleanMedia = fileUrlOrBase64.replace(
      /^data:application\/pdf;base64,/,
      ""
    );

    const res = await this.safeRequest(
      `/message/sendMedia/${encodeURIComponent(instanceName)}`,
      {
        method: "POST",
        body: JSON.stringify({
          number: cleanTo,
          mediatype: "document",
          mimetype: "application/pdf",
          caption: caption ?? "",
          media: cleanMedia,
          fileName
        })
      }
    );

    return {
      messageId:
        typeof res.data?.["key"] === "object" &&
        res.data["key"] !== null &&
        typeof (res.data["key"] as Record<string, unknown>)["id"] === "string"
          ? ((res.data["key"] as Record<string, unknown>)["id"] as string)
          : `msg_doc_${Date.now()}`,
      deliveredToGateway: res.ok,
      timestampIso: new Date().toISOString()
    };
  }

  public async sendImage(
    instanceName: string,
    to: string,
    imageUrlOrBase64: string,
    mimeType: string,
    fileName: string,
    caption?: string
  ): Promise<WhatsAppSendResult> {
    const cleanTo = to.replace(/[^0-9+]/g, "");
    const cleanMedia = imageUrlOrBase64.replace(/^data:[^;]+;base64,/, "");

    const res = await this.safeRequest(
      `/message/sendMedia/${encodeURIComponent(instanceName)}`,
      {
        method: "POST",
        body: JSON.stringify({
          number: cleanTo,
          mediatype: "image",
          mimetype: mimeType,
          caption: caption ?? "",
          media: cleanMedia,
          fileName
        })
      }
    );

    return {
      messageId:
        typeof res.data?.["key"] === "object" &&
        res.data["key"] !== null &&
        typeof (res.data["key"] as Record<string, unknown>)["id"] === "string"
          ? ((res.data["key"] as Record<string, unknown>)["id"] as string)
          : `msg_img_${Date.now()}`,
      deliveredToGateway: res.ok,
      timestampIso: new Date().toISOString()
    };
  }

  public async sendPresence(
    instanceName: string,
    to: string,
    type: WhatsAppPresenceType,
    delayMs = 2000
  ): Promise<{ readonly ok: boolean }> {
    const cleanTo = to.replace(/[^0-9+]/g, "");
    const res = await this.safeRequest(
      `/chat/sendPresence/${encodeURIComponent(instanceName)}`,
      {
        method: "POST",
        body: JSON.stringify({
          number: cleanTo,
          // v1.8 lee `options`; v2 lee los campos planos
          options: { presence: type, delay: delayMs },
          presence: type,
          delay: delayMs
        })
      }
    );
    return { ok: res.ok };
  }

  public async downloadMedia(
    instanceName: string,
    messagePayload: Record<string, unknown>
  ): Promise<WhatsAppDownloadedMedia> {
    // 1. Si el webhook ya incluye audio base64 directo
    const directBase64 =
      typeof messagePayload["base64"] === "string"
        ? messagePayload["base64"]
        : typeof (messagePayload["message"] as Record<string, unknown> | undefined)?.[
              "base64"
            ] === "string"
          ? ((messagePayload["message"] as Record<string, unknown>)[
              "base64"
            ] as string)
          : null;

    if (directBase64) {
      const cleaned = directBase64.replace(/^data:[^;]+;base64,/, "");
      return {
        ok: true,
        buffer: Buffer.from(cleaned, "base64"),
        mimeType: "audio/ogg"
      };
    }

    // 2. Descarga vía endpoint de Evolution API getBase64FromMediaMessage
    const res = await this.safeRequest(
      `/chat/getBase64FromMediaMessage/${encodeURIComponent(instanceName)}`,
      {
        method: "POST",
        body: JSON.stringify({
          message: messagePayload,
          convertToMp4: false
        })
      }
    );

    if (res.ok && res.data && typeof res.data["base64"] === "string") {
      const cleaned = res.data["base64"].replace(/^data:[^;]+;base64,/, "");
      const mimeType =
        typeof res.data["mimetype"] === "string"
          ? res.data["mimetype"]
          : "audio/ogg";
      return {
        ok: true,
        buffer: Buffer.from(cleaned, "base64"),
        mimeType
      };
    }

    return {
      ok: false,
      buffer: null,
      mimeType: "audio/ogg"
    };
  }


  private readonly syncedWebhooks = new Set<string>();

  /**
   * Registra el webhook de la instancia. Compatible con Evolution API v1.8 (cuerpo plano)
   * y v2 (cuerpo anidado en `webhook`). El secreto viaja en la query de la URL porque
   * v1.8 descarta los headers personalizados.
   */
  public async setWebhook(
    instanceName: string,
    webhookUrl: string,
    webhookSecret: string
  ): Promise<WhatsAppWebhookSyncResult> {
    const events = ["MESSAGES_UPSERT", "CONNECTION_UPDATE"] as const;
    const authenticatedUrl = buildAuthenticatedWebhookUrl(
      webhookUrl,
      webhookSecret
    );
    const secretHeaders = {
      "x-voxly-webhook-secret": webhookSecret,
      "x-webhook-secret": webhookSecret
    };
    const path = `/webhook/set/${encodeURIComponent(instanceName)}`;

    // 1. Formato v1.8 (plano)
    let res = await this.safeRequest(path, {
      method: "POST",
      body: JSON.stringify({
        enabled: true,
        url: authenticatedUrl,
        webhook_by_events: false,
        webhook_base64: true,
        headers: secretHeaders,
        events
      })
    });

    // 2. Formato v2 (anidado) si el servidor rechazó el cuerpo plano
    if (!res.ok && !res.networkError && res.status === 400) {
      res = await this.safeRequest(path, {
        method: "POST",
        body: JSON.stringify({
          webhook: {
            enabled: true,
            url: authenticatedUrl,
            webhookByEvents: false,
            webhookBase64: true,
            headers: secretHeaders,
            events
          }
        })
      });
    }

    if (res.ok) {
      this.syncedWebhooks.add(instanceName);
      return {
        synced: true,
        providerReachable: true,
        eventsConfigured: events,
        message: "Webhook sincronizado correctamente con Evolution API."
      };
    }

    this.syncedWebhooks.delete(instanceName);
    const errorCode = classifyFailure(res);
    return {
      synced: false,
      providerReachable: !res.networkError,
      eventsConfigured: [],
      message: STATUS_ERROR_MESSAGES[errorCode]
    };
  }

  public isWebhookSynced(instanceName: string): boolean {
    return this.syncedWebhooks.has(instanceName);
  }

  public async checkHealth(): Promise<boolean> {
    const res = await this.safeRequest("/", { method: "GET" });
    return res.ok;
  }
}
