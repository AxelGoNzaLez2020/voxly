import {
  normalizarMatrizPlanesVoz,
  resolverCapacidadesPlan,
  type CapacidadesPlanResueltas,
  type ConfigGlobalVozInput,
  type OrganizacionPlanVozInput,
  type PlanCapacidadVozConfig
} from "@voxly/logica";

/**
 * Lo que realmente rige para un restaurante: los valores de su plan
 * (HQ → Bots, Voces y Planes) salvo los que tenga personalizados.
 * En la base, null significa "según el plan".
 */
export interface PlanEfectivo {
  readonly plan: PlanCapacidadVozConfig;
  readonly capacidades: CapacidadesPlanResueltas;
  readonly precioMensualCents: number;
  readonly precioPersonalizado: boolean;
  readonly minutosIncluidos: number;
  readonly minutosPersonalizados: boolean;
  readonly conversacionesIncluidas: number;
  readonly conversacionesPersonalizadas: boolean;
}

export type OrgParaPlan = OrganizacionPlanVozInput & {
  readonly precio_mensual: number | null;
  readonly limite_conversaciones_mes: number | null;
};

export function resolverPlanEfectivo(
  org: OrgParaPlan,
  configGlobal: ConfigGlobalVozInput | null | undefined
): PlanEfectivo {
  const plan = normalizarMatrizPlanesVoz(configGlobal?.planes_config_json)[org.plan];
  const capacidades = resolverCapacidadesPlan(org, configGlobal);
  const minutosPersonalizados =
    capacidades.puedeUsarVozTelefonica &&
    typeof org.limite_minutos_voz === "number" &&
    org.limite_minutos_voz > 0;
  return {
    plan,
    capacidades,
    precioMensualCents: org.precio_mensual ?? plan.precioMensualCents,
    precioPersonalizado: org.precio_mensual !== null,
    minutosIncluidos: capacidades.minutosIncluidos,
    minutosPersonalizados,
    conversacionesIncluidas: org.limite_conversaciones_mes ?? plan.conversacionesIncluidas,
    conversacionesPersonalizadas: org.limite_conversaciones_mes !== null
  };
}

/** Guarda null si el valor es igual al del plan (así sigue los cambios del plan). */
export function valorPersonalizadoONull(valor: number | null | undefined, delPlan: number): number | null {
  if (valor === null || valor === undefined) return null;
  return valor === delPlan ? null : valor;
}
