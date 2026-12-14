import type { PrismaClient } from "@prisma/client";
import {
  calcularFacturaUso,
  COSTOS_PROVEEDORES,
  type FacturaUso,
  type PlanSaaS
} from "@voxly/logica";
import { getOrCreateGlobalVoiceConfig } from "./concurrency-locks.js";
import { resolverPlanEfectivo } from "./plan-efectivo.js";

/**
 * Uso real de un mes, medido desde los datos (no desde contadores):
 * - Conversación = un cliente que recibió al menos una respuesta del bot en un día
 *   (hora de Paraguay). Si atiende solo una persona, no cuenta.
 * - Minutos = duración de cada llamada redondeada hacia arriba.
 * - Costo = lo que guardamos de cada respuesta y de cada llamada. Lo que no
 *   tiene costo guardado (registros viejos o sin dato del proveedor) se estima
 *   con las tarifas de COSTOS_PROVEEDORES y se informa aparte.
 */

export interface UsoSucursal {
  readonly sucursalId: string;
  readonly nombre: string;
  readonly activa: boolean;
  readonly conversaciones: number;
  readonly llamadas: number;
  readonly minutos: number;
  readonly costoMicros: number;
  /** Parte de costoMicros que es estimada. */
  readonly costoEstimadoMicros: number;
}

export interface UsoOrganizacion {
  readonly organizacionId: string;
  readonly nombre: string;
  readonly plan: PlanSaaS;
  readonly activa: boolean;
  readonly periodo: string;
  readonly precioMensualCents: number;
  readonly precioPersonalizado: boolean;
  readonly conversacionesIncluidas: number;
  readonly conversacionesPersonalizadas: boolean;
  readonly minutosIncluidos: number;
  readonly minutosPersonalizados: boolean;
  readonly conversaciones: number;
  readonly llamadas: number;
  readonly minutos: number;
  readonly costoMicros: number;
  readonly costoEstimadoMicros: number;
  readonly sucursales: readonly UsoSucursal[];
  readonly factura: FacturaUso;
}

const ZONA_HORARIA_DEFECTO = "America/Asuncion";

/** Valida "YYYY-MM" para usarlo en consultas. */
export function esPeriodoValido(periodo: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(periodo);
}

interface FilaChat {
  sucursal_id: string;
  conversaciones: bigint | number;
  costo: bigint | number | null;
  sin_costo: bigint | number | null;
}

interface FilaVoz {
  sucursal_id: string;
  llamadas: bigint | number;
  minutos: bigint | number | null;
  costo: bigint | number | null;
  segundos_sin_costo: bigint | number | null;
}

interface AcumuladoSucursal {
  conversaciones: number;
  llamadas: number;
  minutos: number;
  costoMicros: number;
  costoEstimadoMicros: number;
}

async function usoPorSucursal(
  prisma: PrismaClient,
  organizacionId: string,
  periodo: string,
  zonaHoraria: string
): Promise<Map<string, AcumuladoSucursal>> {
  const inicio = `${periodo}-01 00:00:00`;
  // created_at se guarda en UTC sin zona: se compara contra los límites del mes local pasados a UTC.
  const chat = await prisma.$queryRaw<FilaChat[]>`
    SELECT sucursal_id::text AS sucursal_id,
           COUNT(DISTINCT (conversacion_id, ((created_at AT TIME ZONE 'UTC') AT TIME ZONE ${zonaHoraria})::date)) AS conversaciones,
           SUM(costo_usd_micros) AS costo,
           COUNT(*) FILTER (WHERE costo_usd_micros = 0) AS sin_costo
    FROM mensajes_conversacion
    WHERE organizacion_id = ${organizacionId}::uuid
      AND direccion = 'SALIENTE_IA'
      AND created_at >= ((${inicio}::timestamp AT TIME ZONE ${zonaHoraria}) AT TIME ZONE 'UTC')
      AND created_at < (((${inicio}::timestamp + INTERVAL '1 month') AT TIME ZONE ${zonaHoraria}) AT TIME ZONE 'UTC')
    GROUP BY sucursal_id`;

  const voz = await prisma.$queryRaw<FilaVoz[]>`
    SELECT sucursal_id::text AS sucursal_id,
           COUNT(*) AS llamadas,
           SUM(CEIL(duracion_segundos / 60.0))::bigint AS minutos,
           SUM(costo_usd_micros) AS costo,
           SUM(duracion_segundos) FILTER (WHERE costo_usd_micros = 0) AS segundos_sin_costo
    FROM llamadas_voz
    WHERE organizacion_id = ${organizacionId}::uuid
      AND duracion_segundos > 0
      AND iniciada_at >= ((${inicio}::timestamp AT TIME ZONE ${zonaHoraria}) AT TIME ZONE 'UTC')
      AND iniciada_at < (((${inicio}::timestamp + INTERVAL '1 month') AT TIME ZONE ${zonaHoraria}) AT TIME ZONE 'UTC')
    GROUP BY sucursal_id`;

  const mapa = new Map<string, AcumuladoSucursal>();
  const fila = (id: string) => {
    let f = mapa.get(id);
    if (!f) {
      f = { conversaciones: 0, llamadas: 0, minutos: 0, costoMicros: 0, costoEstimadoMicros: 0 };
      mapa.set(id, f);
    }
    return f;
  };
  for (const c of chat) {
    const f = fila(c.sucursal_id);
    f.conversaciones += Number(c.conversaciones);
    const estimado = Number(c.sin_costo ?? 0) * COSTOS_PROVEEDORES.microsPorRespuestaEstimada;
    f.costoMicros += Number(c.costo ?? 0) + estimado;
    f.costoEstimadoMicros += estimado;
  }
  for (const v of voz) {
    const f = fila(v.sucursal_id);
    f.llamadas += Number(v.llamadas);
    f.minutos += Number(v.minutos ?? 0);
    const estimado = Math.round(
      (Number(v.segundos_sin_costo ?? 0) / 60) * COSTOS_PROVEEDORES.microsPorMinutoLlamada
    );
    f.costoMicros += Number(v.costo ?? 0) + estimado;
    f.costoEstimadoMicros += estimado;
  }
  return mapa;
}

/** Uso, costo y factura estimada de cada restaurante en un mes. */
export async function calcularUsoOrganizaciones(
  prisma: PrismaClient,
  periodo: string,
  filtro?: { organizacionIds?: readonly string[] }
): Promise<UsoOrganizacion[]> {
  if (!esPeriodoValido(periodo)) throw new Error("Período inválido");

  const configGlobal = await getOrCreateGlobalVoiceConfig();

  const organizaciones = await prisma.organizacion.findMany({
    where: filtro?.organizacionIds ? { id: { in: [...filtro.organizacionIds] } } : {},
    include: { sucursales: { select: { id: true, nombre: true, activo: true } } },
    orderBy: { nombre: "asc" }
  });

  const resultado: UsoOrganizacion[] = [];
  for (const org of organizaciones) {
    const uso = await usoPorSucursal(prisma, org.id, periodo, org.zona_horaria || ZONA_HORARIA_DEFECTO);
    const sucursales: UsoSucursal[] = org.sucursales.map((s) => {
      const u = uso.get(s.id);
      return {
        sucursalId: s.id,
        nombre: s.nombre,
        activa: s.activo,
        conversaciones: u?.conversaciones ?? 0,
        llamadas: u?.llamadas ?? 0,
        minutos: u?.minutos ?? 0,
        costoMicros: u?.costoMicros ?? 0,
        costoEstimadoMicros: u?.costoEstimadoMicros ?? 0
      };
    });

    const totales = sucursales.reduce(
      (acc, s) => ({
        conversaciones: acc.conversaciones + s.conversaciones,
        llamadas: acc.llamadas + s.llamadas,
        minutos: acc.minutos + s.minutos,
        costoMicros: acc.costoMicros + s.costoMicros,
        costoEstimadoMicros: acc.costoEstimadoMicros + s.costoEstimadoMicros
      }),
      { conversaciones: 0, llamadas: 0, minutos: 0, costoMicros: 0, costoEstimadoMicros: 0 }
    );

    const efectivo = resolverPlanEfectivo(org, configGlobal);
    const plan = efectivo.plan;
    const capacidades = efectivo.capacidades;
    const lineasExtra =
      capacidades.tieneOverrideConcurrencia && plan.vozTelefonica
        ? Math.max(0, capacidades.maxLlamadasSimultaneas - plan.maxLlamadasSimultaneas)
        : 0;
    // Precio de la matriz del plan salvo que el restaurante tenga uno personalizado.
    const precioMensualCents =
      org.moneda_cobro === "USD" ? efectivo.precioMensualCents : plan.precioMensualCents;

    resultado.push({
      organizacionId: org.id,
      nombre: org.nombre,
      plan: org.plan,
      activa: org.activo,
      periodo,
      precioMensualCents,
      precioPersonalizado: efectivo.precioPersonalizado,
      conversacionesIncluidas: efectivo.conversacionesIncluidas,
      conversacionesPersonalizadas: efectivo.conversacionesPersonalizadas,
      minutosIncluidos: efectivo.minutosIncluidos,
      minutosPersonalizados: efectivo.minutosPersonalizados,
      ...totales,
      sucursales,
      factura: calcularFacturaUso({
        plan,
        precioMensualCents,
        limiteConversaciones: efectivo.conversacionesIncluidas,
        minutosIncluidos: capacidades.minutosIncluidos,
        conversacionesUsadas: totales.conversaciones,
        minutosUsados: totales.minutos,
        sucursalesActivas: sucursales.filter((s) => s.activa).length,
        lineasExtra,
        costoProveedoresMicros: totales.costoMicros
      })
    });
  }
  return resultado;
}
