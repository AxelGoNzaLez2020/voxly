"use client";

import type { PlanCapacidadVozConfig } from "@voxly/logica";
import { UsdAmountInput } from "./UsdAmountInput";

type CamposComerciales = Pick<
  PlanCapacidadVozConfig,
  | "conversacionesIncluidas"
  | "precioMensualCents"
  | "instalacionCents"
  | "cuotasInstalacion"
  | "precioConversacionExtraCents"
  | "precioMinutoExtraCents"
  | "precioLineaExtraCents"
  | "precioSucursalExtraCents"
>;

const etiqueta = "block text-[11px] font-bold text-voxly-text";
const campoNumero =
  "mt-1 min-h-[40px] w-full rounded-xl border border-voxly-border bg-voxly-surface px-3 py-2 font-mono text-xs text-voxly-text";

/** Precios y límites comerciales de un plan (en dólares, + IVA). */
export function PlanComercialEditor({
  cfg,
  onChange
}: {
  readonly cfg: PlanCapacidadVozConfig;
  readonly onChange: (cambios: Partial<CamposComerciales>) => void;
}) {
  const entero = (texto: string, max: number) =>
    Math.max(0, Math.min(max, Math.round(Number(texto) || 0)));

  return (
    <div className="space-y-3 border-t border-voxly-border pt-3">
      <p className="text-[10px] font-bold uppercase tracking-wider text-voxly-muted">
        Precio y límites (US$ + IVA)
      </p>

      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className={etiqueta}>Mensualidad</label>
          <UsdAmountInput
            valueCents={cfg.precioMensualCents}
            onChange={(c) => onChange({ precioMensualCents: c })}
            className="mt-1"
          />
        </div>
        <div>
          <label className={etiqueta}>Conversaciones / mes</label>
          <input
            type="number"
            min={0}
            value={cfg.conversacionesIncluidas}
            onChange={(e) => onChange({ conversacionesIncluidas: entero(e.target.value, 10_000_000) })}
            className={campoNumero}
          />
        </div>
        <div>
          <label className={etiqueta}>Instalación</label>
          <UsdAmountInput
            valueCents={cfg.instalacionCents}
            onChange={(c) => onChange({ instalacionCents: c })}
            className="mt-1"
          />
        </div>
        <div>
          <label className={etiqueta}>Cuotas de instalación</label>
          <input
            type="number"
            min={1}
            max={12}
            value={cfg.cuotasInstalacion}
            onChange={(e) => onChange({ cuotasInstalacion: Math.max(1, entero(e.target.value, 12)) })}
            className={campoNumero}
          />
        </div>
      </div>

      <p className="text-[10px] font-bold uppercase tracking-wider text-voxly-muted">Extras</p>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className={etiqueta}>Conversación extra</label>
          <UsdAmountInput
            valueCents={cfg.precioConversacionExtraCents}
            onChange={(c) => onChange({ precioConversacionExtraCents: c })}
            className="mt-1"
          />
        </div>
        <div>
          <label className={etiqueta}>Minuto extra</label>
          <UsdAmountInput
            valueCents={cfg.precioMinutoExtraCents}
            onChange={(c) => onChange({ precioMinutoExtraCents: c })}
            disabled={!cfg.vozTelefonica}
            className="mt-1"
          />
        </div>
        <div>
          <label className={etiqueta}>Línea extra / mes</label>
          <UsdAmountInput
            valueCents={cfg.precioLineaExtraCents}
            onChange={(c) => onChange({ precioLineaExtraCents: c })}
            disabled={!cfg.vozTelefonica}
            className="mt-1"
          />
        </div>
        <div>
          <label className={etiqueta}>Sucursal extra / mes</label>
          <UsdAmountInput
            valueCents={cfg.precioSucursalExtraCents}
            onChange={(c) => onChange({ precioSucursalExtraCents: c })}
            className="mt-1"
          />
        </div>
      </div>
    </div>
  );
}
