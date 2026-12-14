/**
 * Cantidad entera y acotada para lo que devuelve un modelo de IA (WhatsApp o voz):
 * puede mandar NaN, decimales, negativos o cifras absurdas que inflan un pedido.
 */
export function cantidadSegura(valor: unknown, porDefecto: number, maximo: number): number {
  const n = Math.floor(Number(valor ?? porDefecto));
  if (!Number.isFinite(n) || n < 1) return porDefecto;
  return Math.min(n, maximo);
}

export const MAX_UNIDADES_POR_ITEM = 50;
export const MAX_PERSONAS_RESERVA = 100;
