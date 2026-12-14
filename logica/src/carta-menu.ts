/**
 * @voxly/logica — Reglas puras de la carta: importación de menú (reemplazar o sumar y actualizar),
 * categorías sugeridas y rangos de fechas de reportes en la zona horaria del restaurante.
 * Sin Prisma ni red: todo es testeable en memoria.
 */

import { claveDiaLocal, normalizarNombrePlato } from "./dashboard-analytics.js";

/** Categorías habituales de una carta gastronómica (sugerencias: el restaurante puede escribir otras). */
export const CATEGORIAS_CARTA_SUGERIDAS: readonly string[] = Object.freeze([
  "Entradas",
  "Platos principales",
  "Parrilla",
  "Hamburguesas y lomitos",
  "Pizzas",
  "Pastas",
  "Ensaladas",
  "Minutas",
  "Guarniciones",
  "Menú infantil",
  "Combos y promociones",
  "Postres",
  "Bebidas sin alcohol",
  "Jugos y licuados",
  "Cervezas",
  "Vinos",
  "Tragos",
  "Cafetería",
  "Aderezos y salsas",
  "Extras"
]);

export type ModoImportacionCarta = "REEMPLAZAR" | "SUMAR_ACTUALIZAR";

export interface ModificadorImportadoInput {
  readonly nombre: string;
  readonly precioExtraGs: number;
  readonly obligatorio: boolean;
}

export interface PlatoImportadoInput {
  readonly nombre: string;
  readonly descripcion: string | null;
  readonly categoria: string;
  readonly precioGs: number;
  readonly costoInsumoGs: number;
  readonly modificadores: readonly ModificadorImportadoInput[];
}

export interface PlatoExistenteInput {
  readonly id: string;
  readonly nombre: string;
  readonly descripcion: string | null;
  readonly costoInsumoGs: number;
  readonly modificadores: readonly {
    readonly id: string;
    readonly nombre: string;
  }[];
}

export interface ActualizacionPlatoPlan {
  readonly id: string;
  readonly nombre: string;
  readonly categoria: string;
  readonly descripcion: string | null;
  readonly precioGs: number;
  readonly costoInsumoGs: number;
  readonly modificadoresActualizar: readonly {
    readonly id: string;
    readonly precioExtraGs: number;
    readonly obligatorio: boolean;
  }[];
  readonly modificadoresCrear: readonly ModificadorImportadoInput[];
}

export interface PlanImportacionCarta {
  readonly crear: readonly PlatoImportadoInput[];
  readonly actualizar: readonly ActualizacionPlatoPlan[];
  /** Platos actuales que salen de la carta (el backend borra los que no tienen ventas y archiva el resto). */
  readonly quitarIds: readonly string[];
}

function limpiarTexto(valor: string): string {
  return valor.trim().replace(/\s+/g, " ");
}

function limpiarPlato(p: PlatoImportadoInput): PlatoImportadoInput | null {
  const nombre = limpiarTexto(p.nombre);
  if (!nombre) return null;
  const vistos = new Set<string>();
  const modificadores: ModificadorImportadoInput[] = [];
  for (const m of p.modificadores) {
    const nombreMod = limpiarTexto(m.nombre);
    const clave = normalizarNombrePlato(nombreMod);
    if (!nombreMod || vistos.has(clave)) continue;
    vistos.add(clave);
    modificadores.push({
      nombre: nombreMod,
      precioExtraGs: Math.max(0, Math.round(m.precioExtraGs || 0)),
      obligatorio: Boolean(m.obligatorio)
    });
  }
  return {
    nombre,
    descripcion: p.descripcion?.trim() || null,
    categoria: limpiarTexto(p.categoria) || "General",
    precioGs: Math.max(0, Math.round(p.precioGs || 0)),
    costoInsumoGs: Math.max(0, Math.round(p.costoInsumoGs || 0)),
    modificadores
  };
}

/**
 * Une los platos repetidos dentro del mismo menú subido (mismo nombre): queda la última versión.
 */
export function deduplicarPlatosImportados(
  platos: readonly PlatoImportadoInput[]
): readonly PlatoImportadoInput[] {
  const porNombre = new Map<string, PlatoImportadoInput>();
  for (const p of platos) {
    const limpio = limpiarPlato(p);
    if (!limpio) continue;
    const clave = normalizarNombrePlato(limpio.nombre);
    if (porNombre.has(clave)) porNombre.delete(clave);
    porNombre.set(clave, limpio);
  }
  return [...porNombre.values()];
}

/**
 * Decide qué hacer con cada plato al importar un menú:
 * - REEMPLAZAR: todos los platos actuales salen de la carta y entran los del menú nuevo.
 * - SUMAR_ACTUALIZAR: los platos con el mismo nombre se actualizan (precio, categoría y extras)
 *   respetando el costo de insumo que ya cargó el dueño. Los platos nuevos se agregan.
 */
export function planificarImportacionCarta(
  existentes: readonly PlatoExistenteInput[],
  importados: readonly PlatoImportadoInput[],
  modo: ModoImportacionCarta
): PlanImportacionCarta {
  const nuevos = deduplicarPlatosImportados(importados);

  if (modo === "REEMPLAZAR") {
    return {
      crear: nuevos,
      actualizar: [],
      quitarIds: existentes.map((e) => e.id)
    };
  }

  const existentesPorNombre = new Map<string, PlatoExistenteInput>();
  for (const e of existentes) {
    const clave = normalizarNombrePlato(e.nombre);
    if (!existentesPorNombre.has(clave)) existentesPorNombre.set(clave, e);
  }

  const crear: PlatoImportadoInput[] = [];
  const actualizar: ActualizacionPlatoPlan[] = [];

  for (const plato of nuevos) {
    const existente = existentesPorNombre.get(
      normalizarNombrePlato(plato.nombre)
    );
    if (!existente) {
      crear.push(plato);
      continue;
    }

    const modsExistentes = new Map(
      existente.modificadores.map((m) => [normalizarNombrePlato(m.nombre), m])
    );
    const modificadoresActualizar: {
      id: string;
      precioExtraGs: number;
      obligatorio: boolean;
    }[] = [];
    const modificadoresCrear: ModificadorImportadoInput[] = [];
    for (const m of plato.modificadores) {
      const previo = modsExistentes.get(normalizarNombrePlato(m.nombre));
      if (previo) {
        modificadoresActualizar.push({
          id: previo.id,
          precioExtraGs: m.precioExtraGs,
          obligatorio: m.obligatorio
        });
      } else {
        modificadoresCrear.push(m);
      }
    }

    actualizar.push({
      id: existente.id,
      nombre: existente.nombre,
      categoria: plato.categoria,
      descripcion: plato.descripcion ?? existente.descripcion,
      precioGs: plato.precioGs,
      costoInsumoGs:
        existente.costoInsumoGs > 0
          ? existente.costoInsumoGs
          : plato.costoInsumoGs,
      modificadoresActualizar,
      modificadoresCrear
    });
  }

  return { crear, actualizar, quitarIds: [] };
}

// ---------------------------------------------------------------------------
// Rangos de fechas de reportes en la zona horaria del restaurante
// ---------------------------------------------------------------------------

export type PresetRangoReporte = "HOY" | "AYER" | "7D" | "MES" | "CUSTOM";

export interface RangoReporte {
  /** Primer instante del rango (UTC). */
  readonly desde: Date;
  /** Último instante del rango (UTC, inclusive). */
  readonly hasta: Date;
  /** Días locales `YYYY-MM-DD` del rango, para mostrar en pantalla e impresión. */
  readonly desdeDia: string;
  readonly hastaDia: string;
  readonly preset: PresetRangoReporte;
}

const PATRON_DIA = /^\d{4}-\d{2}-\d{2}$/;

function diaValido(dia: string | undefined | null): dia is string {
  if (!dia || !PATRON_DIA.test(dia)) return false;
  const [y = 0, m = 1, d = 1] = dia.split("-").map(Number);
  const fecha = new Date(Date.UTC(y, m - 1, d));
  return (
    fecha.getUTCFullYear() === y &&
    fecha.getUTCMonth() === m - 1 &&
    fecha.getUTCDate() === d
  );
}

/** Suma (o resta) días a un día local `YYYY-MM-DD`. */
export function sumarDiasLocal(dia: string, dias: number): string {
  const [y = 1970, m = 1, d = 1] = dia.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + dias)).toISOString().slice(0, 10);
}

function desfaseMinutos(fecha: Date, zonaHoraria: string): number {
  const partes = new Intl.DateTimeFormat("en-US", {
    timeZone: zonaHoraria,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  }).formatToParts(fecha);
  const valor = (tipo: string): number =>
    Number(partes.find((p) => p.type === tipo)?.value ?? "0");
  const comoUtc = Date.UTC(
    valor("year"),
    valor("month") - 1,
    valor("day"),
    valor("hour") % 24,
    valor("minute"),
    valor("second")
  );
  const segundosExactos = fecha.getTime() - (fecha.getTime() % 1000);
  return Math.round((comoUtc - segundosExactos) / 60000);
}

/** Instante UTC en que empieza el día local `YYYY-MM-DD` en la zona horaria indicada. */
export function inicioDiaLocalUtc(
  dia: string,
  zonaHoraria: string = "America/Asuncion"
): Date {
  const [y = 1970, m = 1, d = 1] = dia.split("-").map(Number);
  const medianocheComoUtc = Date.UTC(y, m - 1, d, 0, 0, 0);
  try {
    const desfase1 = desfaseMinutos(new Date(medianocheComoUtc), zonaHoraria);
    let instante = medianocheComoUtc - desfase1 * 60000;
    const desfase2 = desfaseMinutos(new Date(instante), zonaHoraria);
    if (desfase2 !== desfase1) instante = medianocheComoUtc - desfase2 * 60000;
    return new Date(instante);
  } catch {
    return new Date(medianocheComoUtc);
  }
}

/**
 * Rango de un reporte en días locales del restaurante.
 * "7D" son los últimos 7 días contando hoy. Un rango personalizado inválido o incompleto cae en "Hoy".
 */
export function calcularRangoReporte(opciones: {
  readonly preset: PresetRangoReporte;
  readonly ahora: Date;
  readonly zonaHoraria?: string;
  readonly desde?: string | null;
  readonly hasta?: string | null;
}): RangoReporte {
  const tz = opciones.zonaHoraria ?? "America/Asuncion";
  const hoy = claveDiaLocal(opciones.ahora, tz);
  let preset = opciones.preset;
  let desdeDia = hoy;
  let hastaDia = hoy;

  if (preset === "AYER") {
    desdeDia = sumarDiasLocal(hoy, -1);
    hastaDia = desdeDia;
  } else if (preset === "7D") {
    desdeDia = sumarDiasLocal(hoy, -6);
  } else if (preset === "MES") {
    desdeDia = `${hoy.slice(0, 7)}-01`;
  } else if (preset === "CUSTOM") {
    const desde = opciones.desde;
    const hasta = opciones.hasta;
    if (diaValido(desde) && diaValido(hasta)) {
      desdeDia = desde <= hasta ? desde : hasta;
      hastaDia = desde <= hasta ? hasta : desde;
    } else {
      preset = "HOY";
    }
  }

  return {
    desde: inicioDiaLocalUtc(desdeDia, tz),
    hasta: new Date(
      inicioDiaLocalUtc(sumarDiasLocal(hastaDia, 1), tz).getTime() - 1
    ),
    desdeDia,
    hastaDia,
    preset
  };
}
