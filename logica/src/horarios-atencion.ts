/**
 * Horarios de atención del local, cargados con horas (no con texto libre).
 *
 * Se guardan en `sucursal.horarios_atencion_json` con esta forma (versión 2):
 *   { version: 2, dias: [{ dia: 1..7 (1 = lunes), abierto, franjas: [{ desde: "HH:MM", hasta: "HH:MM" }] }], resumen }
 * Un turno que termina después de medianoche se escribe con `hasta` menor que `desde` (18:00 a 01:00).
 * `resumen` es el texto legible que se arma solo; lo usan el bot y los datos viejos.
 */

export interface FranjaAtencion {
  readonly desde: string;
  readonly hasta: string;
}

export interface DiaAtencion {
  /** 1 = lunes … 7 = domingo. */
  readonly dia: number;
  readonly abierto: boolean;
  readonly franjas: readonly FranjaAtencion[];
}

export interface HorariosAtencionV2 {
  readonly version: 2;
  readonly dias: readonly DiaAtencion[];
  readonly resumen: string;
}

export const NOMBRES_DIAS_ATENCION = [
  "Lunes",
  "Martes",
  "Miércoles",
  "Jueves",
  "Viernes",
  "Sábado",
  "Domingo"
] as const;

export const MAX_FRANJAS_POR_DIA = 3;

const HORA_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function esHoraValida(h: string): boolean {
  return HORA_RE.test(h);
}

export function minutosDeHora(h: string): number {
  const m = HORA_RE.exec(h);
  if (!m) return Number.NaN;
  return Number(m[1]) * 60 + Number(m[2]);
}

/** Problema de un día, o null si está bien. */
export function errorDiaAtencion(d: DiaAtencion): string | null {
  if (!d.abierto) return null;
  if (d.franjas.length === 0) return "Agregá al menos un turno o marcalo como cerrado.";
  if (d.franjas.length > MAX_FRANJAS_POR_DIA) return `Máximo ${MAX_FRANJAS_POR_DIA} turnos por día.`;
  for (const f of d.franjas) {
    if (!esHoraValida(f.desde) || !esHoraValida(f.hasta)) return "Completá las horas de cada turno.";
    if (f.desde === f.hasta) return "Un turno no puede empezar y terminar a la misma hora.";
  }
  return null;
}

function normalizarDias(dias: readonly DiaAtencion[]): DiaAtencion[] {
  return [1, 2, 3, 4, 5, 6, 7].map((n) => {
    const d = dias.find((x) => x.dia === n);
    return d
      ? { dia: n, abierto: d.abierto, franjas: d.abierto ? [...d.franjas].sort((a, b) => minutosDeHora(a.desde) - minutosDeHora(b.desde)) : [] }
      : { dia: n, abierto: false, franjas: [] };
  });
}

const textoFranjas = (fs: readonly FranjaAtencion[]) => fs.map((f) => `${f.desde} a ${f.hasta}`).join(" y ");

/** "Lunes a viernes: 11:30 a 15:30 y 18:30 a 23:45 · Sábado: 18:00 a 01:00 · Domingo: cerrado". */
export function resumenHorariosAtencion(dias: readonly DiaAtencion[]): string {
  const lista = normalizarDias(dias);
  const grupos: { desde: number; hasta: number; clave: string; texto: string }[] = [];
  for (const d of lista) {
    const texto = d.abierto && d.franjas.length > 0 ? textoFranjas(d.franjas) : "cerrado";
    const ultimo = grupos[grupos.length - 1];
    if (ultimo && ultimo.clave === texto && ultimo.hasta === d.dia - 1) {
      ultimo.hasta = d.dia;
    } else {
      grupos.push({ desde: d.dia, hasta: d.dia, clave: texto, texto });
    }
  }
  if (grupos.length === 1 && grupos[0]?.texto === "cerrado") return "";
  return grupos
    .map((g) => {
      const a = NOMBRES_DIAS_ATENCION[g.desde - 1] ?? "";
      const b = NOMBRES_DIAS_ATENCION[g.hasta - 1] ?? "";
      const dias =
        g.desde === g.hasta
          ? a
          : g.hasta === g.desde + 1
            ? `${a} y ${b.toLowerCase()}`
            : `${a} a ${b.toLowerCase()}`;
      return `${dias}: ${g.texto}`;
    })
    .join(" · ");
}

/** Arma lo que se guarda en la base. Devuelve null si no hay ningún día abierto. */
export function construirHorariosAtencion(dias: readonly DiaAtencion[]): HorariosAtencionV2 | null {
  const lista = normalizarDias(dias);
  if (!lista.some((d) => d.abierto && d.franjas.length > 0)) return null;
  return { version: 2, dias: lista, resumen: resumenHorariosAtencion(lista) };
}

function esObjeto(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Lee la versión 2 si el valor la tiene; si es un formato viejo (texto), devuelve null. */
export function leerHorariosAtencion(valor: unknown): HorariosAtencionV2 | null {
  if (!esObjeto(valor) || valor["version"] !== 2 || !Array.isArray(valor["dias"])) return null;
  const dias: DiaAtencion[] = [];
  for (const d of valor["dias"] as unknown[]) {
    if (!esObjeto(d) || typeof d["dia"] !== "number") continue;
    const franjas: FranjaAtencion[] = Array.isArray(d["franjas"])
      ? (d["franjas"] as unknown[]).flatMap((f) =>
          esObjeto(f) && typeof f["desde"] === "string" && typeof f["hasta"] === "string" && esHoraValida(f["desde"]) && esHoraValida(f["hasta"])
            ? [{ desde: f["desde"], hasta: f["hasta"] }]
            : []
        )
      : [];
    dias.push({ dia: d["dia"], abierto: d["abierto"] === true, franjas });
  }
  const lista = normalizarDias(dias);
  return { version: 2, dias: lista, resumen: resumenHorariosAtencion(lista) };
}

/** Texto viejo guardado antes de los horarios con horas (para mostrarlo como referencia). */
export function textoHorariosAntiguo(valor: unknown): string | null {
  if (typeof valor === "string") return valor.trim() || null;
  if (!esObjeto(valor) || valor["version"] === 2) return null;
  if (typeof valor["resumen"] === "string") return valor["resumen"].trim() || null;
  const partes: string[] = [];
  if (typeof valor["dias"] === "string") partes.push(valor["dias"]);
  if (typeof valor["almuerzo"] === "string") partes.push(`Almuerzo: ${valor["almuerzo"]}`);
  if (typeof valor["cena"] === "string") partes.push(`Cena: ${valor["cena"]}`);
  return partes.length > 0 ? partes.join(" • ") : null;
}

/** ¿El local cargó sus horarios? (para la guía de inicio y Pulpi). */
export function horariosAtencionConfigurados(valor: unknown): boolean {
  const v2 = leerHorariosAtencion(valor);
  if (v2) return v2.dias.some((d) => d.abierto && d.franjas.length > 0);
  return Boolean(textoHorariosAntiguo(valor));
}

/** Día de la semana (1 = lunes) y minutos desde medianoche en la zona del local. */
function momentoLocal(ahora: Date, zonaHoraria: string): { dia: number; minutos: number; hora: string } {
  const partes = new Intl.DateTimeFormat("en-US", {
    timeZone: zonaHoraria,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  }).formatToParts(ahora);
  const valor = (t: string) => partes.find((p) => p.type === t)?.value ?? "";
  const dias: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };
  const hh = valor("hour").padStart(2, "0");
  const mm = valor("minute").padStart(2, "0");
  return { dia: dias[valor("weekday")] ?? 1, minutos: Number(hh) * 60 + Number(mm), hora: `${hh}:${mm}` };
}

export interface EstadoAtencionAhora {
  readonly abierto: boolean;
  /** Hora de cierre del turno en curso, si está abierto. */
  readonly cierra: string | null;
  /** Próxima apertura, si está cerrado: día y hora. */
  readonly abre: { readonly dia: number; readonly hora: string } | null;
}

/** Si el local está abierto ahora, hasta cuándo, o cuándo abre. */
export function estadoAtencionAhora(h: HorariosAtencionV2, ahora: Date, zonaHoraria: string): EstadoAtencionAhora {
  const { dia, minutos } = momentoLocal(ahora, zonaHoraria);
  const delDia = (n: number) => h.dias.find((d) => d.dia === n);
  const hoy = delDia(dia);
  const ayer = delDia(dia === 1 ? 7 : dia - 1);

  // Turno de ayer que pasa la medianoche.
  for (const f of ayer?.abierto ? ayer.franjas : []) {
    const d = minutosDeHora(f.desde);
    const a = minutosDeHora(f.hasta);
    if (a < d && minutos < a) return { abierto: true, cierra: f.hasta, abre: null };
  }
  for (const f of hoy?.abierto ? hoy.franjas : []) {
    const d = minutosDeHora(f.desde);
    const a = minutosDeHora(f.hasta);
    const dentro = a > d ? minutos >= d && minutos < a : minutos >= d;
    if (dentro) return { abierto: true, cierra: f.hasta, abre: null };
  }
  for (let i = 0; i < 8; i++) {
    const n = ((dia - 1 + i) % 7) + 1;
    const d = delDia(n);
    if (!d?.abierto) continue;
    const siguiente = d.franjas.find((f) => i > 0 || minutosDeHora(f.desde) > minutos);
    if (siguiente) return { abierto: false, cierra: null, abre: { dia: n, hora: siguiente.desde } };
  }
  return { abierto: false, cierra: null, abre: null };
}

/**
 * Texto de horarios para el bot (WhatsApp o voz). Con `ahora` suma si el local está abierto en este
 * momento, para que el bot no tome pedidos fuera de hora. Devuelve null si no hay horarios.
 */
export function textoHorariosParaBot(valor: unknown, opciones?: { readonly ahora?: Date; readonly zonaHoraria?: string }): string | null {
  const v2 = leerHorariosAtencion(valor);
  if (!v2) return textoHorariosAntiguo(valor);
  if (!v2.resumen) return null;
  if (!opciones?.ahora) return v2.resumen;
  const zona = opciones.zonaHoraria || "America/Asuncion";
  const { dia, hora } = momentoLocal(opciones.ahora, zona);
  const estado = estadoAtencionAhora(v2, opciones.ahora, zona);
  const hoyNombre = (NOMBRES_DIAS_ATENCION[dia - 1] ?? "").toLowerCase();
  let ahora: string;
  if (estado.abierto) {
    ahora = `Ahora (${hoyNombre} ${hora}) el local está ABIERTO hasta las ${estado.cierra ?? ""}.`;
  } else if (estado.abre) {
    const cuando =
      estado.abre.dia === dia ? `hoy a las ${estado.abre.hora}` : `el ${(NOMBRES_DIAS_ATENCION[estado.abre.dia - 1] ?? "").toLowerCase()} a las ${estado.abre.hora}`;
    ahora = `Ahora (${hoyNombre} ${hora}) el local está CERRADO; abre ${cuando}.`;
  } else {
    ahora = `Ahora (${hoyNombre} ${hora}) el local está CERRADO.`;
  }
  return `${v2.resumen}. ${ahora}`;
}
