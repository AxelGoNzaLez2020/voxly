import type { ServerResponse } from "node:http";

export type RealtimeEventType =
  | "pedido:nuevo"
  | "pedido:actualizado"
  | "pedido:cancelado_en_cocina"
  | "menu:actualizado"
  | "chat:mensaje_nuevo"
  | "chat:estado_actualizado"
  | "chat:alerta_humana"
  | "whatsapp:estado_conexion"
  | "llamada:actualizada"
  | "llamada:concurrencia";

export interface RealtimeBranchEvent {
  readonly event: RealtimeEventType;
  readonly sucursalId: string;
  readonly organizacionId: string;
  readonly timestamp: string;
  readonly data: Record<string, unknown>;
}

/**
 * Salas en tiempo real estrictamente aisladas por sucursal (`room: sucursal:{sucursal_id}`).
 * Garantiza que un evento de una sucursal jamás llegue a terminales de otra sucursal.
 */
/**
 * Perfil del suscriptor. COCINA solo recibe lo que necesita para cocinar: estado de
 * pedidos y cancelaciones, sin montos, sin datos de clientes y sin chats.
 */
export type PerfilTiempoReal = "COMPLETO" | "COCINA";

const EVENTOS_COCINA: ReadonlySet<RealtimeEventType> = new Set<RealtimeEventType>([
  "pedido:actualizado",
  "pedido:cancelado_en_cocina",
  "menu:actualizado"
]);
const CAMPOS_COCINA: ReadonlySet<string> = new Set([
  "pedidoId",
  "numeroDiario",
  "estado",
  "motivoCancelacion",
  "motivo",
  "canceladoPor",
  "estabaEnCocina"
]);

const branchSubscribers = new Map<string, Set<ServerResponse>>();
const perfilPorSuscriptor = new WeakMap<ServerResponse, PerfilTiempoReal>();

function getRoomKey(sucursalId: string): string {
  return `sucursal:${sucursalId}`;
}

export function subscribeToBranchRoom(
  sucursalId: string,
  res: ServerResponse,
  perfil: PerfilTiempoReal = "COMPLETO"
): () => void {
  perfilPorSuscriptor.set(res, perfil);
  const room = getRoomKey(sucursalId);
  let set = branchSubscribers.get(room);
  if (!set) {
    set = new Set<ServerResponse>();
    branchSubscribers.set(room, set);
  }
  set.add(res);

  return () => {
    const currentSet = branchSubscribers.get(room);
    if (currentSet) {
      currentSet.delete(res);
      if (currentSet.size === 0) {
        branchSubscribers.delete(room);
      }
    }
  };
}

export function emitBranchRealtimeEvent(
  payload: Omit<RealtimeBranchEvent, "timestamp">
): void {
  const room = getRoomKey(payload.sucursalId);
  const subscribers = branchSubscribers.get(room);
  if (!subscribers || subscribers.size === 0) {
    return;
  }

  const fullEvent: RealtimeBranchEvent = {
    ...payload,
    timestamp: new Date().toISOString()
  };

  const formattedFrame = `event: ${fullEvent.event}\ndata: ${JSON.stringify(fullEvent)}\n\n`;

  let frameCocina: string | null | undefined;
  const obtenerFrameCocina = (): string | null => {
    if (frameCocina !== undefined) return frameCocina;
    if (!EVENTOS_COCINA.has(fullEvent.event)) {
      frameCocina = null;
      return null;
    }
    const data = Object.fromEntries(
      Object.entries(fullEvent.data).filter(([k]) => CAMPOS_COCINA.has(k))
    );
    const reducido = { event: fullEvent.event, timestamp: fullEvent.timestamp, data };
    frameCocina = `event: ${fullEvent.event}\ndata: ${JSON.stringify(reducido)}\n\n`;
    return frameCocina;
  };

  for (const clientRes of subscribers) {
    try {
      const frame =
        perfilPorSuscriptor.get(clientRes) === "COCINA" ? obtenerFrameCocina() : formattedFrame;
      if (frame === null) continue;
      clientRes.write(frame);
    } catch {
      subscribers.delete(clientRes);
    }
  }
}
