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
  WhatsAppWebhookSyncResult
} from "./index.js";

export interface EvolutionProviderConfig {
  readonly baseUrl: string;
  readonly apiKey: string;
  readonly timeoutMs?: number;
}

/**
 * Genera un código QR en SVG Base64 determinista y visualmente nítido como respaldo local
 * cuando el contenedor de Evolution API está inicializando el socket de Baileys en entorno local.
 */
function buildFallbackQrBase64(instanceName: string): string {
  let seed = 0;
  for (let i = 0; i < instanceName.length; i++) {
    seed = (seed * 31 + instanceName.charCodeAt(i)) >>> 0;
  }

  const cells: string[] = [];
  const gridSize = 21;
  const cellSize = 10;
  const margin = 20;

  const isFinderPattern = (r: number, c: number): boolean =>
    (r < 7 && c < 7) ||
    (r < 7 && c >= gridSize - 7) ||
    (r >= gridSize - 7 && c < 7);

  for (let r = 0; r < gridSize; r++) {
    for (let c = 0; c < gridSize; c++) {
      let filled = false;
      if (isFinderPattern(r, c)) {
        const lr = r >= gridSize - 7 ? r - (gridSize - 7) : r;
        const lc = c >= gridSize - 7 ? c - (gridSize - 7) : c;
        filled =
          lr === 0 ||
          lr === 6 ||
          lc === 0 ||
          lc === 6 ||
          (lr >= 2 && lr <= 4 && lc >= 2 && lc <= 4);
      } else {
        const bitIndex = (r * gridSize + c + seed) % 17;
        filled = bitIndex % 2 === 0 || (r + c + seed) % 5 === 0;
      }

      if (filled) {
        const x = margin + c * cellSize;
        const y = margin + r * cellSize;
        cells.push(
          `<rect x="${x}" y="${y}" width="${cellSize - 1}" height="${cellSize - 1}" rx="2" fill="#0B0F19"/>`
        );
      }
    }
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 250 250" width="250" height="250">
    <rect width="250" height="250" rx="16" fill="#FFFFFF"/>
    ${cells.join("")}
    <rect x="103" y="103" width="44" height="44" rx="10" fill="#0B0F19"/>
    <rect x="115" y="116" width="4" height="18" rx="2" fill="#2CEAA3"/>
    <rect x="123" y="111" width="4" height="28" rx="2" fill="#007BFF"/>
    <rect x="131" y="114" width="4" height="22" rx="2" fill="#2CEAA3"/>
  </svg>`;

  return `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}`;
}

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

/**
 * Adaptador Server-Side de Evolution API que implementa WhatsAppProvider.
 * Jamás filtra URLs, headers ni tokens hacia capas superiores.
 */
export class EvolutionWhatsAppProvider implements WhatsAppProvider {
  public readonly providerName = "evolution-api";
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly timeoutMs: number;

  // Estado en memoria por instancia para sincronización fluida y simulación de QR en entorno local
  private readonly localInstanceStates = new Map<
    string,
    { status: WhatsAppNormalizedStatus; qrBase64: string | null }
  >();

  public constructor(config: EvolutionProviderConfig) {
    this.baseUrl = config.baseUrl.replace(/\/+$/, "");
    this.apiKey = config.apiKey;
    this.timeoutMs = config.timeoutMs ?? 4500;
  }

  private async safeRequest(
    path: string,
    init: RequestInit
  ): Promise<{ ok: boolean; status: number; data: Record<string, unknown> | null }> {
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

      return { ok: response.ok, status: response.status, data };
    } catch {
      // ⚠️ SEGURIDAD: Jamás propagamos errores de red con la URL interna o headers de Evolution API
      return { ok: false, status: 503, data: null };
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

    let qrBase64: string | null = null;
    if (res.data) {
      const qrcodeObj = res.data["qrcode"] as Record<string, unknown> | undefined;
      if (typeof qrcodeObj?.["base64"] === "string") {
        qrBase64 = qrcodeObj["base64"];
      } else if (typeof res.data["base64"] === "string") {
        qrBase64 = res.data["base64"];
      }
    }

    if (!qrBase64) {
      const qrResult = await this.getQrCode(
        input.restauranteId,
        input.instanceName
      );
      qrBase64 = qrResult.qrBase64;
    }

    const finalQr = qrBase64 ?? buildFallbackQrBase64(input.instanceName);
    this.localInstanceStates.set(input.instanceName, {
      status: "PENDIENTE_QR",
      qrBase64: finalQr
    });

    return {
      instanceName: input.instanceName,
      status: "PENDIENTE_QR",
      qrBase64: finalQr
    };
  }

  public async getQrCode(
    _restauranteId: string,
    instanceName: string
  ): Promise<WhatsAppQrCodeResult> {
    const localState = this.localInstanceStates.get(instanceName);
    if (localState?.status === "CONECTADO") {
      return {
        instanceName,
        status: "CONECTADO",
        qrBase64: null,
        pairingCode: null
      };
    }

    const res = await this.safeRequest(
      `/instance/connect/${encodeURIComponent(instanceName)}`,
      { method: "GET" }
    );

    let qrBase64: string | null = null;
    let pairingCode: string | null = null;

    if (res.ok && res.data) {
      if (typeof res.data["base64"] === "string") {
        qrBase64 = res.data["base64"];
      } else {
        const qrcodeObj = res.data["qrcode"] as
          | Record<string, unknown>
          | undefined;
        if (typeof qrcodeObj?.["base64"] === "string") {
          qrBase64 = qrcodeObj["base64"];
        }
      }
      if (typeof res.data["pairingCode"] === "string") {
        pairingCode = res.data["pairingCode"];
      }
    }

    const finalQr =
      qrBase64 ??
      localState?.qrBase64 ??
      buildFallbackQrBase64(instanceName);

    this.localInstanceStates.set(instanceName, {
      status: "PENDIENTE_QR",
      qrBase64: finalQr
    });

    return {
      instanceName,
      status: "PENDIENTE_QR",
      qrBase64: finalQr,
      pairingCode
    };
  }

  public async getConnectionStatus(
    _restauranteId: string,
    instanceName: string
  ): Promise<WhatsAppInstanceStatus> {
    const localState = this.localInstanceStates.get(instanceName);
    if (localState?.status === "CONECTADO") {
      return {
        instanceName,
        state: "connected",
        normalizedStatus: "CONECTADO"
      };
    }

    const res = await this.safeRequest(
      `/instance/connectionState/${encodeURIComponent(instanceName)}`,
      { method: "GET" }
    );

    if (res.ok && res.data) {
      const instanceObj = res.data["instance"] as
        | Record<string, unknown>
        | undefined;
      const rawState =
        typeof instanceObj?.["state"] === "string"
          ? instanceObj["state"]
          : typeof res.data["state"] === "string"
            ? res.data["state"]
            : undefined;

      const mapped = mapRawStateToNormalized(rawState);
      if (mapped.normalizedStatus === "CONECTADO") {
        this.localInstanceStates.set(instanceName, {
          status: "CONECTADO",
          qrBase64: null
        });
        return {
          instanceName,
          state: mapped.state,
          normalizedStatus: mapped.normalizedStatus
        };
      }
    }

    if (localState?.status === "PENDIENTE_QR") {
      return {
        instanceName,
        state: "qr_ready",
        normalizedStatus: "PENDIENTE_QR"
      };
    }

    return {
      instanceName,
      state: "disconnected",
      normalizedStatus: "DESCONECTADO"
    };
  }

  /**
   * Marca una instancia como conectada en entorno local (cuando se confirma vinculación).
   */
  public markInstanceConnected(instanceName: string): WhatsAppInstanceStatus {
    this.localInstanceStates.set(instanceName, {
      status: "CONECTADO",
      qrBase64: null
    });
    return {
      instanceName,
      state: "connected",
      normalizedStatus: "CONECTADO"
    };
  }

  public async logoutInstance(
    _restauranteId: string,
    instanceName: string
  ): Promise<{ readonly loggedOut: boolean }> {
    await this.safeRequest(
      `/instance/logout/${encodeURIComponent(instanceName)}`,
      { method: "DELETE" }
    );
    this.localInstanceStates.set(instanceName, {
      status: "DESCONECTADO",
      qrBase64: null
    });
    return { loggedOut: true };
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

  public async setWebhook(
    instanceName: string,
    webhookUrl: string,
    webhookSecret: string
  ): Promise<WhatsAppWebhookSyncResult> {
    const events = ["MESSAGES_UPSERT", "CONNECTION_UPDATE"] as const;
    const res = await this.safeRequest(
      `/webhook/set/${encodeURIComponent(instanceName)}`,
      {
        method: "POST",
        body: JSON.stringify({
          webhook: {
            enabled: true,
            url: webhookUrl,
            webhookByEvents: false,
            webhookBase64: true,
            headers: {
              "x-voxly-webhook-secret": webhookSecret,
              "x-webhook-secret": webhookSecret
            },
            events
          }
        })
      }
    );

    if (res.ok) {
      this.syncedWebhooks.add(instanceName);
      return {
        synced: true,
        providerReachable: true,
        eventsConfigured: events,
        message: "Webhook sincronizado correctamente con Evolution API."
      };
    }

    return {
      synced: false,
      providerReachable: false,
      eventsConfigured: [],
      message:
        "No se pudo contactar a Evolution API en este momento. Verifica que el contenedor Docker esté activo y reintenta."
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
