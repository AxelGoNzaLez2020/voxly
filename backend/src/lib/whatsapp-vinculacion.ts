/**
 * Vinculación del WhatsApp de una sucursal por QR (Evolution API).
 * La usan el HQ (/admin/...) y el panel del dueño (/bots/...): la autorización
 * la decide cada ruta; acá solo está la lógica.
 */
import crypto from "node:crypto";
import type { EvolutionWhatsAppProvider } from "@voxly/apis";
import { maskEncryptedSecret, slugifyTenantName } from "@voxly/logica";
import { encryptSecretAes256Gcm } from "@voxly/logica/crypto";
import type { AppEnv } from "../config/env.js";
import { getPrismaClient } from "./prisma.js";
import { refreshBranchWhatsAppStatus, type WhatsAppUiStatus } from "./whatsapp-status.js";

export interface EstadoVinculacionWhatsapp {
  readonly sucursalId: string;
  readonly instanceName: string | null;
  readonly connectionStatus: WhatsAppUiStatus;
  readonly qrBase64: string | null;
  readonly maskedToken: string | null;
  readonly errorCode: string | null;
  readonly errorMessage: string | null;
  readonly webhookSincronizado?: boolean;
  readonly webhookMensaje?: string | null;
}

/** Crea (o reutiliza) la instancia de la sucursal y devuelve el QR para escanear. */
export async function iniciarVinculacionWhatsapp(
  env: AppEnv,
  whatsappProvider: EvolutionWhatsAppProvider,
  opciones: { readonly sucursalId: string; readonly actorId: string; readonly ip: string }
): Promise<EstadoVinculacionWhatsapp | null> {
  const prisma = getPrismaClient();
  const sucursal = await prisma.sucursal.findUnique({
    where: { id: opciones.sucursalId },
    include: { organizacion: true }
  });
  if (!sucursal) return null;

  const cleanBranchSlug = slugifyTenantName(sucursal.nombre).replace(/-/g, "_");
  const instanceName =
    sucursal.evolution_instance ??
    `voxly_${sucursal.organizacion.slug.replace(/-/g, "_")}_${cleanBranchSlug}`;

  const rawInstanceToken = `evo_${crypto.randomBytes(24).toString("hex")}`;
  const encryptedToken =
    sucursal.evolution_token_enc ??
    encryptSecretAes256Gcm(rawInstanceToken, env.ENCRYPTION_MASTER_KEY);

  if (!sucursal.evolution_instance || !sucursal.evolution_token_enc) {
    await prisma.sucursal.update({
      where: { id: sucursal.id },
      data: { evolution_instance: instanceName, evolution_token_enc: encryptedToken }
    });
  }

  const instanceResult = await whatsappProvider.createInstance({
    restauranteId: sucursal.organizacion_id,
    instanceName,
    instanceToken: rawInstanceToken
  });

  const webhookUrl =
    env.EVOLUTION_WEBHOOK_URL ?? `http://host.docker.internal:${env.PORT}/api/webhooks/whatsapp`;
  const webhookSecret = env.EVOLUTION_WEBHOOK_SECRET ?? env.WHATSAPP_WEBHOOK_SECRET;
  const webhookSync = await whatsappProvider.setWebhook(instanceName, webhookUrl, webhookSecret);

  await prisma.auditLog.create({
    data: {
      actor_id: opciones.actorId,
      organizacion_id: sucursal.organizacion_id,
      accion: "CONECTAR_WHATSAPP",
      detalle_json: {
        sucursalId: sucursal.id,
        sucursalNombre: sucursal.nombre,
        instanceName,
        webhookSincronizado: webhookSync.synced
      },
      ip: opciones.ip
    }
  });

  if (instanceResult.status === "CONECTADO" && !sucursal.whatsapp_conectado) {
    await prisma.sucursal.update({
      where: { id: sucursal.id },
      data: { whatsapp_conectado: true }
    });
  }

  const connectHardError =
    instanceResult.errorCode !== null && instanceResult.errorCode !== "INSTANCIA_INEXISTENTE";

  return {
    sucursalId: sucursal.id,
    instanceName,
    connectionStatus: connectHardError ? "ERROR" : instanceResult.status,
    qrBase64: instanceResult.qrBase64,
    maskedToken: maskEncryptedSecret(encryptedToken),
    errorCode: instanceResult.errorCode,
    errorMessage: instanceResult.errorMessage,
    webhookSincronizado: webhookSync.synced,
    webhookMensaje: webhookSync.message
  };
}

/** Estado en vivo de la vinculación; si falta escanear, trae un QR fresco. */
export async function consultarVinculacionWhatsapp(
  whatsappProvider: EvolutionWhatsAppProvider,
  sucursalId: string
): Promise<EstadoVinculacionWhatsapp & { readonly checkedAt?: string }> {
  const prisma = getPrismaClient();
  const sucursal = await prisma.sucursal.findUnique({ where: { id: sucursalId } });

  if (!sucursal || !sucursal.evolution_instance) {
    return {
      sucursalId,
      instanceName: null,
      connectionStatus: "DESCONECTADO",
      qrBase64: null,
      maskedToken: null,
      errorCode: null,
      errorMessage: null
    };
  }

  const live = await refreshBranchWhatsAppStatus(whatsappProvider, sucursal);

  let qrBase64: string | null = null;
  let qrError: { code: string | null; message: string | null } = { code: null, message: null };
  if (live.connectionStatus === "PENDIENTE_QR") {
    const qr = await whatsappProvider.getQrCode(sucursal.organizacion_id, sucursal.evolution_instance);
    qrBase64 = qr.qrBase64;
    qrError = { code: qr.errorCode, message: qr.errorMessage };
  }

  return {
    sucursalId: sucursal.id,
    instanceName: sucursal.evolution_instance,
    connectionStatus: live.connectionStatus,
    qrBase64,
    maskedToken: maskEncryptedSecret(sucursal.evolution_token_enc),
    errorCode: live.errorCode ?? qrError.code,
    errorMessage: live.errorMessage ?? qrError.message,
    checkedAt: live.checkedAt
  };
}
