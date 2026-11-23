/**
 * @voxly/logica — Motor Determinista de Pedidos, Máquina de Estados y Regla Inteligente de Cancelación (Fase 2).
 * 100% TypeScript puro, sin floats imprecisos para Guaraníes y sin dependencias externas.
 */

export type EstadoPedidoOperativo =
  | "NUEVO"
  | "EN_COCINA"
  | "LISTO"
  | "EN_CAMINO"
  | "ENTREGADO"
  | "CANCELADO";

export type TipoEntregaPedido = "DELIVERY" | "RETIRO" | "MOSTRADOR";

export type CanceladoPorActor = "CLIENTE_IA" | "LOCAL";

export interface ModificadorSeleccionadoInput {
  readonly id?: string;
  readonly nombre: string;
  readonly precio_extra: number;
}

export interface ItemCalculoPedidoInput {
  readonly producto_id: string;
  readonly nombre: string;
  readonly cantidad: number;
  readonly precio_venta: number;
  readonly costo_insumo: number;
  readonly notas?: string;
  readonly modificadores?: readonly ModificadorSeleccionadoInput[];
}

export interface CalculoResumenPedidoInput {
  readonly items: readonly ItemCalculoPedidoInput[];
  readonly tipo_entrega: TipoEntregaPedido;
  readonly costo_envio_zona?: number;
}

export interface ItemPedidoCalculado {
  readonly producto_id: string;
  readonly nombre: string;
  readonly cantidad: number;
  readonly precio_unitario: number;
  readonly costo_unitario_snapshot: number;
  readonly subtotal: number;
  readonly ganancia_item: number;
  readonly notas: string | null;
  readonly modificadores_json: ReadonlyArray<{
    readonly nombre: string;
    readonly precio_extra: number;
  }>;
}

export interface ResumenPedidoCalculado {
  readonly items: readonly ItemPedidoCalculado[];
  readonly subtotal: number;
  readonly costo_delivery: number;
  readonly total: number;
  readonly costo_total_insumos: number;
  readonly ganancia_estimada: number;
  readonly margen_porcentaje: number;
}

/**
 * 1. Motor de Cálculos (`calcularResumenPedido`):
 * Calcula en enteros puros (Guaraníes) subtotal, costo_delivery, total y ganancia_estimada
 * congelando `costo_unitario_snapshot` y `modificadores_json` para reportes históricos inmutables.
 */
export function calcularResumenPedido(
  input: CalculoResumenPedidoInput
): ResumenPedidoCalculado {
  if (!Array.isArray(input.items) || input.items.length === 0) {
    throw new Error("El pedido debe contener al menos un producto.");
  }

  let subtotal = 0;
  let costoTotalInsumos = 0;

  const itemsCalculados: ItemPedidoCalculado[] = input.items.map((item) => {
    const cantidad = Math.round(item.cantidad);
    if (!Number.isFinite(cantidad) || cantidad <= 0) {
      throw new RangeError(
        `Cantidad inválida para el producto ${item.nombre}.`
      );
    }

    const precioBase = Math.round(item.precio_venta);
    const costoInsumoSnapshot = Math.max(0, Math.round(item.costo_insumo));

    if (!Number.isFinite(precioBase) || precioBase < 0) {
      throw new RangeError(`Precio inválido para el producto ${item.nombre}.`);
    }

    const rawMods: readonly ModificadorSeleccionadoInput[] =
      item.modificadores ?? [];
    const modsNormalizados = rawMods.map((m: ModificadorSeleccionadoInput) => ({
      nombre: m.nombre.trim(),
      precio_extra: Math.max(0, Math.round(m.precio_extra))
    }));

    const extraModificadores = modsNormalizados.reduce(
      (
        acc: number,
        m: { readonly nombre: string; readonly precio_extra: number }
      ) => acc + m.precio_extra,
      0
    );

    const precioUnitarioFinal = precioBase + extraModificadores;
    const subtotalItem = precioUnitarioFinal * cantidad;
    const costoTotalItem = costoInsumoSnapshot * cantidad;
    const gananciaItem = subtotalItem - costoTotalItem;

    subtotal += subtotalItem;
    costoTotalInsumos += costoTotalItem;

    return {
      producto_id: item.producto_id,
      nombre: item.nombre,
      cantidad,
      precio_unitario: precioUnitarioFinal,
      costo_unitario_snapshot: costoInsumoSnapshot,
      subtotal: subtotalItem,
      ganancia_item: gananciaItem,
      notas: item.notas?.trim() ? item.notas.trim() : null,
      modificadores_json: modsNormalizados
    };
  });

  const costoDelivery =
    input.tipo_entrega === "DELIVERY"
      ? Math.max(0, Math.round(input.costo_envio_zona ?? 0))
      : 0;

  const total = subtotal + costoDelivery;
  const gananciaEstimada = subtotal - costoTotalInsumos;
  const margenPorcentaje =
    subtotal > 0 ? Math.round((gananciaEstimada / subtotal) * 100) : 0;

  return Object.freeze({
    items: Object.freeze(itemsCalculados),
    subtotal,
    costo_delivery: costoDelivery,
    total,
    costo_total_insumos: costoTotalInsumos,
    ganancia_estimada: gananciaEstimada,
    margen_porcentaje: margenPorcentaje
  });
}

const TRANSICIONES_PERMITIDAS: Readonly<
  Record<EstadoPedidoOperativo, readonly EstadoPedidoOperativo[]>
> = {
  NUEVO: ["EN_COCINA", "CANCELADO"],
  EN_COCINA: ["LISTO", "CANCELADO"],
  LISTO: ["EN_CAMINO", "ENTREGADO", "CANCELADO"],
  EN_CAMINO: ["ENTREGADO", "CANCELADO"],
  ENTREGADO: [],
  CANCELADO: []
};

/**
 * 2. Máquina de Estados (`validarTransicionPedido`):
 * Garantiza transiciones deterministas e impide estados inválidos (ej. CANCELADO -> ENTREGADO).
 */
export function validarTransicionPedido(
  estadoActual: EstadoPedidoOperativo,
  nuevoEstado: EstadoPedidoOperativo
): {
  readonly valido: boolean;
  readonly motivo?: string;
} {
  if (estadoActual === nuevoEstado) {
    return { valido: true };
  }

  const permitidos = TRANSICIONES_PERMITIDAS[estadoActual] ?? [];
  if (permitidos.includes(nuevoEstado)) {
    return { valido: true };
  }

  return {
    valido: false,
    motivo: `Transición inválida: un pedido en estado ${estadoActual} no puede pasar a ${nuevoEstado}.`
  };
}

export interface PedidoParaCancelacion {
  readonly estado: EstadoPedidoOperativo;
  readonly aceptado_at: Date | string | null;
  readonly pagado: boolean;
  readonly metodo_pago: string;
}

export interface ConfigCancelacionSucursal {
  readonly permite_cancelacion_cliente: boolean;
  readonly minutos_limite_cancelacion: number;
}

export interface ResultadoEvaluacionCancelacion {
  readonly permitido: boolean;
  readonly alertaCocina: boolean;
  readonly requiereAtencionHumana: boolean;
  readonly requiereDevolucion: boolean;
  readonly minutosTranscurridos: number;
  readonly motivoRechazo?: string;
}

/**
 * 3. Regla Inteligente de Cancelación (`evaluarCancelacionPedido`):
 * - Si estado es NUEVO -> permitido: true, alertaCocina: false.
 * - Si estado es EN_COCINA y permite_cancelacion_cliente === true y minutos <= minutos_limite_cancelacion
 *   -> permitido: true, alertaCocina: true (dispara alerta roja en /cocina).
 * - Si pasó el límite o está LISTO / EN_CAMINO / ENTREGADO -> permitido: false, requiereAtencionHumana: true.
 * - Si pagado === true y metodo_pago === 'TRANSFERENCIA' -> requiereDevolucion: true.
 */
export function evaluarCancelacionPedido(
  pedido: PedidoParaCancelacion,
  configSucursal: ConfigCancelacionSucursal,
  ahora: Date = new Date()
): ResultadoEvaluacionCancelacion {
  const requiereDevolucion =
    Boolean(pedido.pagado) &&
    pedido.metodo_pago.trim().toUpperCase() === "TRANSFERENCIA";

  if (pedido.estado === "NUEVO") {
    return {
      permitido: true,
      alertaCocina: false,
      requiereAtencionHumana: false,
      requiereDevolucion,
      minutosTranscurridos: 0
    };
  }

  let minutosTranscurridos = 0;
  if (pedido.aceptado_at) {
    const aceptadoDate =
      pedido.aceptado_at instanceof Date
        ? pedido.aceptado_at
        : new Date(pedido.aceptado_at);
    const diffMs = Math.max(0, ahora.getTime() - aceptadoDate.getTime());
    minutosTranscurridos = diffMs / (1000 * 60);
  }

  if (pedido.estado === "EN_COCINA") {
    if (
      configSucursal.permite_cancelacion_cliente &&
      minutosTranscurridos <= configSucursal.minutos_limite_cancelacion
    ) {
      return {
        permitido: true,
        alertaCocina: true,
        requiereAtencionHumana: false,
        requiereDevolucion,
        minutosTranscurridos: Math.round(minutosTranscurridos * 10) / 10
      };
    }

    return {
      permitido: false,
      alertaCocina: false,
      requiereAtencionHumana: true,
      requiereDevolucion,
      minutosTranscurridos: Math.round(minutosTranscurridos * 10) / 10,
      motivoRechazo: configSucursal.permite_cancelacion_cliente
        ? `Superó el límite de ${configSucursal.minutos_limite_cancelacion} minutos en cocina.`
        : "La sucursal no permite cancelaciones automáticas una vez iniciada la preparación en cocina."
    };
  }

  return {
    permitido: false,
    alertaCocina: false,
    requiereAtencionHumana: true,
    requiereDevolucion,
    minutosTranscurridos: Math.round(minutosTranscurridos * 10) / 10,
    motivoRechazo: `El pedido se encuentra en estado ${pedido.estado} y requiere intervención del local.`
  };
}
