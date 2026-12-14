import type {
  WhatsAppNormalizedStatus,
  WhatsAppProvider,
  WhatsAppStatusErrorCode
} from "@voxly/apis";
import { getPrismaClient } from "./prisma.js";
import { emitBranchRealtimeEvent } from "./realtime.js";

/**
 * Estado de WhatsApp que ve la interfaz:
 * - CONECTADO / PENDIENTE_QR / DESCONECTADO: confirmado en vivo con Evolution API.
 * - ERROR: no se pudo confirmar (Evolution caído, credencial inválida, respuesta rara).
 */
export type WhatsAppUiStatus = WhatsAppNormalizedStatus | "ERROR";

export interface BranchWhatsAppLiveStatus {
  readonly sucursalId: string;
  readonly instanceName: string | null;
  readonly connectionStatus: WhatsAppUiStatus;
  readonly whatsappConectado: boolean;
  readonly errorCode: WhatsAppStatusErrorCode | null;
  readonly errorMessage: string | null;
  readonly checkedAt: string;
}

interface BranchRef {
  readonly id: string;
  readonly organizacion_id: string;
  readonly evolution_instance: string | null;
  readonly whatsapp_conectado: boolean;
}

/**
 * Consulta el estado REAL de la instancia y corrige `whatsapp_conectado` en la BD en ambos
 * sentidos (conectado ⇄ desconectado). Solo escribe cuando el proveedor dio una respuesta
 * definitiva: si Evolution está caído se reporta ERROR sin tocar la BD.
 */
export async function refreshBranchWhatsAppStatus(
  whatsappProvider: WhatsAppProvider,
  sucursal: BranchRef
): Promise<BranchWhatsAppLiveStatus> {
  const checkedAt = new Date().toISOString();

  if (!sucursal.evolution_instance) {
    if (sucursal.whatsapp_conectado) {
      await persistConnectedFlag(sucursal, false);
    }
    return {
      sucursalId: sucursal.id,
      instanceName: null,
      connectionStatus: "DESCONECTADO",
      whatsappConectado: false,
      errorCode: null,
      errorMessage: null,
      checkedAt
    };
  }

  const live = await whatsappProvider.getConnectionStatus(
    sucursal.organizacion_id,
    sucursal.evolution_instance
  );

  let whatsappConectado = sucursal.whatsapp_conectado;
  if (live.verified) {
    whatsappConectado = live.normalizedStatus === "CONECTADO";
    if (whatsappConectado !== sucursal.whatsapp_conectado) {
      await persistConnectedFlag(sucursal, whatsappConectado);
    }
  }

  const isHardError =
    live.errorCode !== null && live.errorCode !== "INSTANCIA_INEXISTENTE";

  return {
    sucursalId: sucursal.id,
    instanceName: sucursal.evolution_instance,
    connectionStatus: isHardError ? "ERROR" : live.normalizedStatus,
    whatsappConectado,
    errorCode: live.errorCode,
    errorMessage: live.errorMessage,
    checkedAt
  };
}

/**
 * Aplica un evento `connection.update` recibido por webhook (cambio instantáneo).
 */
export async function applyConnectionUpdateEvent(
  instanceName: string,
  rawState: string
): Promise<boolean> {
  const prisma = getPrismaClient();
  const sucursal = await prisma.sucursal.findFirst({
    where: { evolution_instance: instanceName },
    select: {
      id: true,
      organizacion_id: true,
      evolution_instance: true,
      whatsapp_conectado: true
    }
  });
  if (!sucursal) return false;

  const s = rawState.toLowerCase();
  if (s !== "open" && s !== "close" && s !== "connecting") return false;

  const conectado = s === "open";
  if (conectado !== sucursal.whatsapp_conectado) {
    await persistConnectedFlag(sucursal, conectado);
  }
  return true;
}

async function persistConnectedFlag(
  sucursal: BranchRef,
  conectado: boolean
): Promise<void> {
  const prisma = getPrismaClient();
  await prisma.sucursal.update({
    where: { id: sucursal.id },
    data: { whatsapp_conectado: conectado }
  });

  emitBranchRealtimeEvent({
    event: "whatsapp:estado_conexion",
    organizacionId: sucursal.organizacion_id,
    sucursalId: sucursal.id,
    data: {
      instanceName: sucursal.evolution_instance,
      connectionStatus: conectado ? "CONECTADO" : "DESCONECTADO"
    }
  });
}

/**
 * Reconciliador periódico: mantiene la BD alineada con Evolution API aunque se pierda
 * algún evento de webhook (teléfono desvinculado, contenedor reiniciado, etc.).
 */
export function startWhatsAppStatusReconciler(
  whatsappProvider: WhatsAppProvider,
  log: { warn: (obj: unknown, msg?: string) => void },
  intervalMs = 60_000
): () => void {
  let running = false;

  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const prisma = getPrismaClient();
      const sucursales = await prisma.sucursal.findMany({
        where: { evolution_instance: { not: null } },
        select: {
          id: true,
          organizacion_id: true,
          evolution_instance: true,
          whatsapp_conectado: true
        }
      });
      for (const suc of sucursales) {
        const st = await refreshBranchWhatsAppStatus(whatsappProvider, suc);
        if (st.connectionStatus === "ERROR") {
          log.warn(
            { sucursalId: suc.id, errorCode: st.errorCode },
            "No se pudo verificar el estado de WhatsApp de la sucursal"
          );
        }
      }
    } catch (error) {
      log.warn(
        { err: error instanceof Error ? error.message : "desconocido" },
        "Fallo el reconciliador de estado de WhatsApp"
      );
    } finally {
      running = false;
    }
  };

  const first = setTimeout(() => void tick(), 3_000);
  const timer = setInterval(() => void tick(), intervalMs);
  first.unref();
  timer.unref();
  return () => {
    clearTimeout(first);
    clearInterval(timer);
  };
}
