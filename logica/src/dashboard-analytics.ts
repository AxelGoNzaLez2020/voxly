/**
 * @voxly/logica — Analítica pura del Resumen del Restaurante (tendencias, series y ranking).
 * Sin dependencias de Prisma ni de red: todo es testeable con datos en memoria.
 */

/**
 * Variación porcentual redondeada entre el período actual y el anterior.
 * Devuelve `null` si el período anterior es 0 (la UI muestra "Nuevo" en vez de un infinito).
 */
export function calcularVariacionPorcentual(
  actual: number,
  previo: number
): number | null {
  if (!Number.isFinite(actual) || !Number.isFinite(previo)) return null;
  if (previo <= 0) return null;
  return Math.round(((actual - previo) / previo) * 100);
}

/**
 * Clave de día local `YYYY-MM-DD` en la zona horaria del restaurante.
 */
export function claveDiaLocal(
  fecha: Date,
  zonaHoraria: string = "America/Asuncion"
): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: zonaHoraria,
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).format(fecha);
  } catch {
    return fecha.toISOString().slice(0, 10);
  }
}

export interface EventoSerieDiariaInput {
  readonly timestamp: Date;
  readonly montoGs?: number;
  readonly clienteId?: string | null;
  readonly esLlamada?: boolean;
}

export interface PuntoSerieDiaria {
  readonly fecha: string;
  readonly montoGs: number;
  readonly clientes: number;
  readonly llamadas: number;
}

/**
 * Serie de los últimos `dias` días locales (incluye hoy), en orden cronológico, con huecos en cero.
 */
export function construirSerieDiaria(
  eventos: readonly EventoSerieDiariaInput[],
  dias: number,
  ahora: Date,
  zonaHoraria: string = "America/Asuncion"
): readonly PuntoSerieDiaria[] {
  const n = Math.max(1, Math.min(90, Math.round(dias)));
  const claves: string[] = [];
  for (let i = n - 1; i >= 0; i -= 1) {
    const clave = claveDiaLocal(
      new Date(ahora.getTime() - i * 24 * 3600 * 1000),
      zonaHoraria
    );
    if (!claves.includes(clave)) claves.push(clave);
  }

  const acumulado = new Map<
    string,
    { montoGs: number; clientes: Set<string>; llamadas: number }
  >();
  for (const clave of claves) {
    acumulado.set(clave, { montoGs: 0, clientes: new Set(), llamadas: 0 });
  }

  for (const ev of eventos) {
    const bucket = acumulado.get(claveDiaLocal(ev.timestamp, zonaHoraria));
    if (!bucket) continue;
    if (typeof ev.montoGs === "number" && Number.isFinite(ev.montoGs)) {
      bucket.montoGs += ev.montoGs;
    }
    if (ev.clienteId) bucket.clientes.add(ev.clienteId);
    if (ev.esLlamada) bucket.llamadas += 1;
  }

  return claves.map((fecha) => {
    const b = acumulado.get(fecha);
    return Object.freeze({
      fecha,
      montoGs: b?.montoGs ?? 0,
      clientes: b?.clientes.size ?? 0,
      llamadas: b?.llamadas ?? 0
    });
  });
}

export interface ItemVendidoInput {
  readonly productoId: string;
  readonly nombre: string;
  /**
   * Solo cuentan los platos que siguen cargados en la carta actual (no archivados).
   * Un plato agotado por hoy (sin stock) sigue contando.
   */
  readonly enMenu: boolean;
  readonly cantidad: number;
  readonly subtotalGs: number;
}

export interface PlatoMasVendido {
  readonly nombre: string;
  readonly unidades: number;
  readonly ingresosGs: number;
}

/**
 * Nombre de plato normalizado para comparar: sin tildes, sin espacios repetidos y en minúsculas.
 */
export function normalizarNombrePlato(nombre: string): string {
  return nombre
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

/**
 * Ranking de platos más vendidos SOLO con platos que siguen cargados en la carta.
 * `agruparPorNombre` evita duplicar un mismo plato clonado en varias sucursales ("Todas las sucursales").
 */
export function rankingPlatosMasVendidos(
  items: readonly ItemVendidoInput[],
  opciones: { readonly limite?: number; readonly agruparPorNombre?: boolean } = {}
): readonly PlatoMasVendido[] {
  const limite = Math.max(1, opciones.limite ?? 5);
  const grupos = new Map<
    string,
    { nombre: string; unidades: number; ingresosGs: number }
  >();
  for (const it of items) {
    if (!it.enMenu) continue;
    if (!it.nombre.trim() || it.cantidad <= 0) continue;
    const clave = opciones.agruparPorNombre
      ? normalizarNombrePlato(it.nombre)
      : it.productoId;
    const g = grupos.get(clave) ?? {
      nombre: it.nombre.trim(),
      unidades: 0,
      ingresosGs: 0
    };
    g.unidades += it.cantidad;
    g.ingresosGs += Math.max(0, it.subtotalGs);
    grupos.set(clave, g);
  }
  return [...grupos.values()]
    .sort((a, b) => b.unidades - a.unidades || b.ingresosGs - a.ingresosGs)
    .slice(0, limite)
    .map((g) => Object.freeze({ ...g }));
}
