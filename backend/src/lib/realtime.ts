import type { ServerResponse } from "node:http";

export type RealtimeEventType =
  | "pedido:nuevo"
  | "pedido:actualizado"
  | "pedido:cancelado_en_cocina"
  | "menu:actualizado"
  | "chat:mensaje_nuevo"
  | "chat:estado_actualizado"
  | "chat:alerta_humana"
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
const branchSubscribers = new Map<string, Set<ServerResponse>>();

function getRoomKey(sucursalId: string): string {
  return `sucursal:${sucursalId}`;
}

export function subscribeToBranchRoom(
  sucursalId: string,
  res: ServerResponse
): () => void {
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

  for (const clientRes of subscribers) {
    try {
      clientRes.write(formattedFrame);
    } catch {
      subscribers.delete(clientRes);
    }
  }
}
