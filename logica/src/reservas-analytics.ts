/**
 * @voxly/logica — Motor Determinista de Reservas, Cupos por Franja y Matriz de Calor de Horarios Pico (Fase 2.5).
 * 100% TypeScript puro, isomórfico y sin dependencias externas.
 */

export type EstadoReservaOperativo =
  | "PENDIENTE"
  | "CONFIRMADA"
  | "SENTADA"
  | "COMPLETADA"
  | "CANCELADA"
  | "NO_SHOW";

export type CanalReservaOperativo = "VOZ" | "WHATSAPP" | "MANUAL" | "MOSTRADOR";

export interface FranjaHorariaReserva {
  /** Hora de apertura en formato HH:mm, ej. "12:00" o "19:00" */
  readonly apertura: string;
  /** Hora de cierre en formato HH:mm, ej. "15:00" o "23:30" */
  readonly cierre: string;
}

export interface HorariosReservaConfig {
  /** Días habilitados (0 = Lunes ... 6 = Domingo). Si se omite, se asumen todos [0..6] */
  readonly diasHabilitados?: readonly number[];
  /** Franjas horarias permitidas en el día */
  readonly franjas: readonly FranjaHorariaReserva[];
}

export const DEFAULT_HORARIOS_RESERVA: HorariosReservaConfig = Object.freeze({
  diasHabilitados: [0, 1, 2, 3, 4, 5, 6],
  franjas: [
    { apertura: "11:30", cierre: "15:30" },
    { apertura: "18:30", cierre: "23:45" }
  ]
});

export interface ReservaExistenteInput {
  readonly id?: string;
  readonly fecha_hora_inicio: Date | string;
  readonly fecha_hora_fin: Date | string;
  readonly cantidad_personas: number;
  readonly estado: EstadoReservaOperativo;
}

export interface BloqueOcupadoExternoInput {
  readonly id?: string;
  readonly titulo?: string;
  readonly fecha_hora_inicio: Date | string;
  readonly fecha_hora_fin: Date | string;
  /** Si es true, bloquea la franja completa en Google Calendar; si es false, descuenta cuposOcupados */
  readonly bloquea_local_completo?: boolean;
  readonly cupos_bloqueados?: number;
}

export interface SolicitudReservaInput {
  readonly fecha_hora_inicio: Date | string;
  readonly fecha_hora_fin?: Date | string;
  readonly cantidad_personas: number;
  readonly excluir_reserva_id?: string;
}

export interface ConfigReservasSucursalInput {
  readonly acepta_reservas: boolean;
  readonly capacidad_maxima_reservas: number;
  readonly duracion_reserva_min: number;
  readonly horarios_reserva_json?: HorariosReservaConfig | null;
  readonly zona_horaria?: string;
}

export interface ResultadoDisponibilidadReserva {
  readonly disponible: boolean;
  readonly codigo:
    | "DISPONIBLE"
    | "CERCA_DEL_LIMITE"
    | "RESERVAS_DESHABILITADAS"
    | "CANTIDAD_INVALIDA"
    | "FUERA_DE_HORARIO"
    | "BLOQUEADO_GOOGLE_CALENDAR"
    | "CAPACIDAD_EXCEDIDA";
  readonly mensaje: string;
  readonly fechaHoraInicio: Date;
  readonly fechaHoraFin: Date;
  readonly cuposOcupados: number;
  readonly cuposSolicitados: number;
  readonly cuposRestantesAntes: number;
  readonly cuposRestantesDespues: number;
  readonly capacidadMaxima: number;
  readonly porcentajeOcupacionResultante: number;
  readonly alertaCercaDelLimite: boolean;
}

function parseHhMmToMinutes(hhmm: string): number {
  const parts = hhmm.trim().split(":");
  const h = Number(parts[0] ?? 0);
  const m = Number(parts[1] ?? 0);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return 0;
  return h * 60 + m;
}

/**
 * Extrae el índice de día (0 = Lunes ... 6 = Domingo) y hora/minuto local en la zona horaria indicada.
 */
export function extractLocalDayAndTime(
  dateInput: Date | string,
  timeZone: string = "America/Asuncion"
): {
  readonly dayIndexMondayZero: number;
  readonly hour: number;
  readonly minute: number;
  readonly minutesOfDay: number;
} {
  const d = typeof dateInput === "string" ? new Date(dateInput) : dateInput;
  try {
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false
    });
    const parts = formatter.formatToParts(d);
    const weekdayStr =
      parts.find((p) => p.type === "weekday")?.value ?? "Mon";
    const hourStr = parts.find((p) => p.type === "hour")?.value ?? "0";
    const minuteStr = parts.find((p) => p.type === "minute")?.value ?? "0";

    const weekdayMap: Record<string, number> = {
      Mon: 0,
      Tue: 1,
      Wed: 2,
      Thu: 3,
      Fri: 4,
      Sat: 5,
      Sun: 6
    };

    const dayIndexMondayZero = weekdayMap[weekdayStr] ?? 0;
    const rawHour = Number(hourStr);
    const hour = rawHour === 24 ? 0 : rawHour;
    const minute = Number(minuteStr);

    return {
      dayIndexMondayZero,
      hour,
      minute,
      minutesOfDay: hour * 60 + minute
    };
  } catch {
    const jsDay = d.getUTCDay();
    const dayIndexMondayZero = jsDay === 0 ? 6 : jsDay - 1;
    const hour = d.getUTCHours();
    const minute = d.getUTCMinutes();
    return {
      dayIndexMondayZero,
      hour,
      minute,
      minutesOfDay: hour * 60 + minute
    };
  }
}

/**
 * 1. Motor Determinista de Disponibilidad de Reservas (`verificarDisponibilidadReserva`):
 * Valida horarios habilitados, bloqueos externos de Google Calendar y suma de personas
 * en reservas solapadas para garantizar que ni el personal ni la IA sobrevendan el local.
 */
export function verificarDisponibilidadReserva(
  reservasActivas: readonly ReservaExistenteInput[],
  bloquesOcupadosExternos: readonly BloqueOcupadoExternoInput[],
  solicitud: SolicitudReservaInput,
  configSucursal: ConfigReservasSucursalInput
): ResultadoDisponibilidadReserva {
  const inicio =
    typeof solicitud.fecha_hora_inicio === "string"
      ? new Date(solicitud.fecha_hora_inicio)
      : solicitud.fecha_hora_inicio;

  const duracionMin = Math.max(15, Math.round(configSucursal.duracion_reserva_min || 90));
  const fin = solicitud.fecha_hora_fin
    ? typeof solicitud.fecha_hora_fin === "string"
      ? new Date(solicitud.fecha_hora_fin)
      : solicitud.fecha_hora_fin
    : new Date(inicio.getTime() + duracionMin * 60 * 1000);

  const capacidadMaxima = Math.max(
    1,
    Math.round(configSucursal.capacidad_maxima_reservas || 40)
  );
  const personasSolicitadas = Math.round(solicitud.cantidad_personas);

  if (!configSucursal.acepta_reservas) {
    return Object.freeze({
      disponible: false,
      codigo: "RESERVAS_DESHABILITADAS",
      mensaje: "Las reservas automáticas se encuentran pausadas en esta sucursal.",
      fechaHoraInicio: inicio,
      fechaHoraFin: fin,
      cuposOcupados: 0,
      cuposSolicitados: personasSolicitadas,
      cuposRestantesAntes: 0,
      cuposRestantesDespues: 0,
      capacidadMaxima,
      porcentajeOcupacionResultante: 100,
      alertaCercaDelLimite: true
    });
  }

  if (!Number.isFinite(personasSolicitadas) || personasSolicitadas <= 0) {
    return Object.freeze({
      disponible: false,
      codigo: "CANTIDAD_INVALIDA",
      mensaje: "La cantidad de personas debe ser mayor a cero.",
      fechaHoraInicio: inicio,
      fechaHoraFin: fin,
      cuposOcupados: 0,
      cuposSolicitados: personasSolicitadas,
      cuposRestantesAntes: capacidadMaxima,
      cuposRestantesDespues: capacidadMaxima,
      capacidadMaxima,
      porcentajeOcupacionResultante: 0,
      alertaCercaDelLimite: false
    });
  }

  // 1. Validar horarios habilitados de la sucursal
  const horariosConfig = configSucursal.horarios_reserva_json;
  if (
    horariosConfig &&
    Array.isArray(horariosConfig.franjas) &&
    horariosConfig.franjas.length > 0
  ) {
    const tz = configSucursal.zona_horaria ?? "America/Asuncion";
    const localTime = extractLocalDayAndTime(inicio, tz);

    if (
      Array.isArray(horariosConfig.diasHabilitados) &&
      horariosConfig.diasHabilitados.length > 0 &&
      !horariosConfig.diasHabilitados.includes(localTime.dayIndexMondayZero)
    ) {
      return Object.freeze({
        disponible: false,
        codigo: "FUERA_DE_HORARIO",
        mensaje: "El día seleccionado no tiene turnos de reserva habilitados.",
        fechaHoraInicio: inicio,
        fechaHoraFin: fin,
        cuposOcupados: 0,
        cuposSolicitados: personasSolicitadas,
        cuposRestantesAntes: capacidadMaxima,
        cuposRestantesDespues: capacidadMaxima,
        capacidadMaxima,
        porcentajeOcupacionResultante: 0,
        alertaCercaDelLimite: false
      });
    }

    const dentroDeAlgunaFranja = horariosConfig.franjas.some((fr) => {
      const minApertura = parseHhMmToMinutes(fr.apertura);
      const minCierre = parseHhMmToMinutes(fr.cierre);
      return (
        localTime.minutesOfDay >= minApertura &&
        localTime.minutesOfDay <= minCierre
      );
    });

    if (!dentroDeAlgunaFranja) {
      return Object.freeze({
        disponible: false,
        codigo: "FUERA_DE_HORARIO",
        mensaje: "El horario solicitado está fuera de las franjas de reserva de la sucursal.",
        fechaHoraInicio: inicio,
        fechaHoraFin: fin,
        cuposOcupados: 0,
        cuposSolicitados: personasSolicitadas,
        cuposRestantesAntes: capacidadMaxima,
        cuposRestantesDespues: capacidadMaxima,
        capacidadMaxima,
        porcentajeOcupacionResultante: 0,
        alertaCercaDelLimite: false
      });
    }
  }

  // 2. Verificar solapamiento con bloques ocupados externos (Google Calendar)
  const inicioMs = inicio.getTime();
  const finMs = fin.getTime();
  let cuposBloqueadosExternos = 0;

  for (const bloque of bloquesOcupadosExternos) {
    const bInicio =
      typeof bloque.fecha_hora_inicio === "string"
        ? new Date(bloque.fecha_hora_inicio).getTime()
        : bloque.fecha_hora_inicio.getTime();
    const bFin =
      typeof bloque.fecha_hora_fin === "string"
        ? new Date(bloque.fecha_hora_fin).getTime()
        : bloque.fecha_hora_fin.getTime();

    const seSolapa = inicioMs < bFin && finMs > bInicio;
    if (!seSolapa) continue;

    if (bloque.bloquea_local_completo !== false && !bloque.cupos_bloqueados) {
      return Object.freeze({
        disponible: false,
        codigo: "BLOQUEADO_GOOGLE_CALENDAR",
        mensaje: `Horario bloqueado en Google Calendar: ${
          bloque.titulo ?? "Evento privado del local"
        }.`,
        fechaHoraInicio: inicio,
        fechaHoraFin: fin,
        cuposOcupados: capacidadMaxima,
        cuposSolicitados: personasSolicitadas,
        cuposRestantesAntes: 0,
        cuposRestantesDespues: 0,
        capacidadMaxima,
        porcentajeOcupacionResultante: 100,
        alertaCercaDelLimite: true
      });
    }

    cuposBloqueadosExternos += Math.max(0, Math.round(bloque.cupos_bloqueados ?? 0));
  }

  // 3. Sumar cupos de reservas activas solapadas en la misma franja
  const estadosQueOcupanMesa: readonly EstadoReservaOperativo[] = [
    "PENDIENTE",
    "CONFIRMADA",
    "SENTADA"
  ];

  let cuposReservasSolapadas = 0;
  for (const res of reservasActivas) {
    if (
      solicitud.excluir_reserva_id &&
      res.id === solicitud.excluir_reserva_id
    ) {
      continue;
    }
    if (!estadosQueOcupanMesa.includes(res.estado)) {
      continue;
    }

    const rInicio =
      typeof res.fecha_hora_inicio === "string"
        ? new Date(res.fecha_hora_inicio).getTime()
        : res.fecha_hora_inicio.getTime();
    const rFin =
      typeof res.fecha_hora_fin === "string"
        ? new Date(res.fecha_hora_fin).getTime()
        : res.fecha_hora_fin.getTime();

    const seSolapa = inicioMs < rFin && finMs > rInicio;
    if (seSolapa) {
      cuposReservasSolapadas += Math.max(0, Math.round(res.cantidad_personas));
    }
  }

  const cuposOcupados = cuposReservasSolapadas + cuposBloqueadosExternos;
  const cuposRestantesAntes = Math.max(0, capacidadMaxima - cuposOcupados);
  const totalResultante = cuposOcupados + personasSolicitadas;
  const porcentajeOcupacionResultante = Math.min(
    999,
    Math.round((totalResultante / capacidadMaxima) * 100)
  );

  if (totalResultante > capacidadMaxima) {
    return Object.freeze({
      disponible: false,
      codigo: "CAPACIDAD_EXCEDIDA",
      mensaje: `Capacidad superada en esta franja: quedan ${cuposRestantesAntes} cupos disponibles de ${capacidadMaxima}.`,
      fechaHoraInicio: inicio,
      fechaHoraFin: fin,
      cuposOcupados,
      cuposSolicitados: personasSolicitadas,
      cuposRestantesAntes,
      cuposRestantesDespues: 0,
      capacidadMaxima,
      porcentajeOcupacionResultante,
      alertaCercaDelLimite: true
    });
  }

  const cuposRestantesDespues = Math.max(0, capacidadMaxima - totalResultante);
  const alertaCercaDelLimite = porcentajeOcupacionResultante >= 80;

  return Object.freeze({
    disponible: true,
    codigo: alertaCercaDelLimite ? "CERCA_DEL_LIMITE" : "DISPONIBLE",
    mensaje: alertaCercaDelLimite
      ? `Disponible con alta ocupación: quedarán ${cuposRestantesDespues} lugares libres de ${capacidadMaxima}.`
      : `Disponible: quedan ${cuposRestantesDespues} lugares libres de ${capacidadMaxima}.`,
    fechaHoraInicio: inicio,
    fechaHoraFin: fin,
    cuposOcupados,
    cuposSolicitados: personasSolicitadas,
    cuposRestantesAntes,
    cuposRestantesDespues,
    capacidadMaxima,
    porcentajeOcupacionResultante,
    alertaCercaDelLimite
  });
}

// ============================================================================
// 2. AGREGADOR DETERMINISTA DE MATRIZ DE CALOR DE HORARIOS PICO (HEATMAP)
// ============================================================================

export type TipoEventoCalor = "PEDIDO" | "LLAMADA" | "WHATSAPP";

export interface EventoActividadInput {
  readonly timestamp: Date | string;
  readonly tipo: TipoEventoCalor;
  readonly cantidad?: number;
}

export interface CeldaCalorHorario {
  readonly diaIndice: number;
  readonly diaNombre: string;
  readonly diaCorto: string;
  readonly hora: number;
  readonly franjaEtiqueta: string;
  readonly pedidos: number;
  readonly llamadas: number;
  readonly whatsapp: number;
  readonly todo: number;
  readonly intensidadTodo: number;
  readonly intensidadPedidos: number;
  readonly intensidadLlamadas: number;
  readonly intensidadWhatsapp: number;
}

export interface MatrizCalorHorariosResult {
  readonly zonaHoraria: string;
  readonly dias: ReadonlyArray<{
    readonly indice: number;
    readonly nombre: string;
    readonly corto: string;
  }>;
  readonly horas: readonly number[];
  readonly celdas: readonly CeldaCalorHorario[];
  readonly maximos: {
    readonly todo: number;
    readonly pedidos: number;
    readonly llamadas: number;
    readonly whatsapp: number;
  };
  readonly picoMaximo: {
    readonly diaNombre: string;
    readonly franjaEtiqueta: string;
    readonly totalEventos: number;
    readonly pedidos: number;
    readonly llamadas: number;
    readonly whatsapp: number;
  } | null;
}

const DIAS_SEMANA = [
  { indice: 0, nombre: "Lunes", corto: "Lun" },
  { indice: 1, nombre: "Martes", corto: "Mar" },
  { indice: 2, nombre: "Miércoles", corto: "Mié" },
  { indice: 3, nombre: "Jueves", corto: "Jue" },
  { indice: 4, nombre: "Viernes", corto: "Vie" },
  { indice: 5, nombre: "Sábado", corto: "Sáb" },
  { indice: 6, nombre: "Domingo", corto: "Dom" }
] as const;

const FRANJAS_HORAS_OPERATIVAS = [
  10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23
] as const;

export function construirMatrizCalorHorarios(
  eventos: readonly EventoActividadInput[],
  zonaHoraria: string = "America/Asuncion"
): MatrizCalorHorariosResult {
  const accum = new Map<
    string,
    { pedidos: number; llamadas: number; whatsapp: number }
  >();

  for (const d of DIAS_SEMANA) {
    for (const h of FRANJAS_HORAS_OPERATIVAS) {
      accum.set(`${d.indice}:${h}`, { pedidos: 0, llamadas: 0, whatsapp: 0 });
    }
  }

  for (const ev of eventos) {
    const weight = Math.max(1, Math.round(ev.cantidad ?? 1));
    const local = extractLocalDayAndTime(ev.timestamp, zonaHoraria);
    const clampedHour =
      local.hour < 10 ? 10 : local.hour > 23 ? 23 : local.hour;
    const key = `${local.dayIndexMondayZero}:${clampedHour}`;
    const bucket = accum.get(key);
    if (!bucket) continue;

    if (ev.tipo === "PEDIDO") bucket.pedidos += weight;
    else if (ev.tipo === "LLAMADA") bucket.llamadas += weight;
    else if (ev.tipo === "WHATSAPP") bucket.whatsapp += weight;
  }

  let maxTodo = 0;
  let maxPedidos = 0;
  let maxLlamadas = 0;
  let maxWhatsapp = 0;

  for (const val of accum.values()) {
    const todo = val.pedidos + val.llamadas + val.whatsapp;
    if (todo > maxTodo) maxTodo = todo;
    if (val.pedidos > maxPedidos) maxPedidos = val.pedidos;
    if (val.llamadas > maxLlamadas) maxLlamadas = val.llamadas;
    if (val.whatsapp > maxWhatsapp) maxWhatsapp = val.whatsapp;
  }

  const celdas: CeldaCalorHorario[] = [];
  let picoMaximo: MatrizCalorHorariosResult["picoMaximo"] = null;

  for (const d of DIAS_SEMANA) {
    for (const h of FRANJAS_HORAS_OPERATIVAS) {
      const bucket = accum.get(`${d.indice}:${h}`) ?? {
        pedidos: 0,
        llamadas: 0,
        whatsapp: 0
      };
      const todo = bucket.pedidos + bucket.llamadas + bucket.whatsapp;
      const nextH = h === 23 ? "00:00" : `${String(h + 1).padStart(2, "0")}:00`;
      const franjaEtiqueta = `${String(h).padStart(2, "0")}:00–${nextH}`;

      const celda: CeldaCalorHorario = {
        diaIndice: d.indice,
        diaNombre: d.nombre,
        diaCorto: d.corto,
        hora: h,
        franjaEtiqueta,
        pedidos: bucket.pedidos,
        llamadas: bucket.llamadas,
        whatsapp: bucket.whatsapp,
        todo,
        intensidadTodo: maxTodo > 0 ? Math.round((todo / maxTodo) * 100) / 100 : 0,
        intensidadPedidos:
          maxPedidos > 0
            ? Math.round((bucket.pedidos / maxPedidos) * 100) / 100
            : 0,
        intensidadLlamadas:
          maxLlamadas > 0
            ? Math.round((bucket.llamadas / maxLlamadas) * 100) / 100
            : 0,
        intensidadWhatsapp:
          maxWhatsapp > 0
            ? Math.round((bucket.whatsapp / maxWhatsapp) * 100) / 100
            : 0
      };

      celdas.push(celda);

      if (todo > 0 && (!picoMaximo || todo > picoMaximo.totalEventos)) {
        picoMaximo = {
          diaNombre: d.nombre,
          franjaEtiqueta,
          totalEventos: todo,
          pedidos: bucket.pedidos,
          llamadas: bucket.llamadas,
          whatsapp: bucket.whatsapp
        };
      }
    }
  }

  return Object.freeze({
    zonaHoraria,
    dias: DIAS_SEMANA,
    horas: FRANJAS_HORAS_OPERATIVAS,
    celdas: Object.freeze(celdas),
    maximos: {
      todo: maxTodo,
      pedidos: maxPedidos,
      llamadas: maxLlamadas,
      whatsapp: maxWhatsapp
    },
    picoMaximo
  });
}
