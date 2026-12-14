"use client";

import React, { useEffect, useState } from "react";
import { formatUsdCents } from "@voxly/logica";
import { UsdAmountInput } from "./UsdAmountInput";

interface ValorSegunPlanProps {
  readonly etiqueta: string;
  /** Valor que rige hoy (el del plan o el personalizado). */
  readonly valor: number;
  /** Valor de la matriz del plan (HQ → Bots, Voces y Planes). */
  readonly valorPlan: number;
  readonly personalizado: boolean;
  readonly tipo: "usd" | "entero";
  readonly unidad?: string;
  readonly max?: number;
  readonly disabled?: boolean;
  /** null = volver a seguir el plan. */
  readonly onGuardar: (valor: number | null) => Promise<void> | void;
}

function formatear(valor: number, tipo: "usd" | "entero", unidad?: string): string {
  if (tipo === "usd") return formatUsdCents(valor);
  return `${valor.toLocaleString("es-PY")}${unidad ? ` ${unidad}` : ""}`;
}

/**
 * Un valor comercial del restaurante que sigue al plan salvo que se personalice.
 * Si sigue al plan, cualquier cambio en la matriz de planes se aplica solo.
 */
export function ValorSegunPlan({
  etiqueta,
  valor,
  valorPlan,
  personalizado,
  tipo,
  unidad,
  max = 1_000_000,
  disabled = false,
  onGuardar
}: ValorSegunPlanProps) {
  const [editando, setEditando] = useState(false);
  const [borrador, setBorrador] = useState(valor);
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    setBorrador(valor);
    setEditando(false);
  }, [valor, personalizado]);

  async function guardar(nuevo: number | null) {
    setGuardando(true);
    try {
      await onGuardar(nuevo);
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <label className="block text-xs font-bold text-voxly-text">{etiqueta}</label>
        <span
          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
            personalizado
              ? "bg-amber-400/15 text-amber-500"
              : "bg-[#2CEAA3]/15 text-[#2CEAA3]"
          }`}
        >
          {personalizado ? "Personalizado" : "Según el plan"}
        </span>
      </div>

      {editando ? (
        <div className="mt-1.5 flex gap-2">
          {tipo === "usd" ? (
            <UsdAmountInput
              valueCents={borrador}
              onChange={setBorrador}
              ariaLabel={etiqueta}
              className="min-h-[44px] w-full"
            />
          ) : (
            <input
              type="number"
              min={0}
              max={max}
              value={borrador}
              aria-label={etiqueta}
              onChange={(e) => {
                const n = Number(e.target.value);
                if (Number.isFinite(n)) setBorrador(Math.max(0, Math.min(max, Math.round(n))));
              }}
              className="min-h-[44px] w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3.5 py-2 font-mono text-xs text-voxly-text"
            />
          )}
          <button
            type="button"
            disabled={guardando}
            onClick={() => void guardar(borrador === valorPlan ? null : borrador)}
            className="min-h-[44px] shrink-0 rounded-xl bg-[#007BFF] px-3 text-[11px] font-bold text-white hover:bg-[#0069D9] disabled:opacity-50"
          >
            Guardar
          </button>
          <button
            type="button"
            disabled={guardando}
            onClick={() => {
              setBorrador(valor);
              setEditando(false);
            }}
            className="min-h-[44px] shrink-0 rounded-xl border border-voxly-border bg-voxly-elevated px-3 text-[11px] font-bold text-voxly-muted hover:text-voxly-text"
          >
            Cancelar
          </button>
        </div>
      ) : (
        <div className="mt-1.5 flex min-h-[44px] items-center justify-between gap-2 rounded-xl border border-voxly-border bg-voxly-elevated px-3.5 py-2">
          <span className="font-mono text-sm font-bold text-voxly-text">
            {formatear(valor, tipo, unidad)}
          </span>
          <div className="flex gap-1.5">
            {personalizado && (
              <button
                type="button"
                disabled={disabled || guardando}
                onClick={() => void guardar(null)}
                className="rounded-lg border border-voxly-border px-2 py-1 text-[10px] font-bold text-voxly-muted hover:border-[#007BFF] hover:text-voxly-text disabled:opacity-50"
              >
                Volver al plan
              </button>
            )}
            <button
              type="button"
              disabled={disabled || guardando}
              onClick={() => setEditando(true)}
              className="rounded-lg border border-[#007BFF]/40 bg-[#007BFF]/10 px-2 py-1 text-[10px] font-bold text-[#007BFF] hover:bg-[#007BFF] hover:text-white disabled:opacity-50"
            >
              {personalizado ? "Cambiar" : "Personalizar"}
            </button>
          </div>
        </div>
      )}
      <p className="mt-1 text-[10px] text-voxly-muted">
        {personalizado
          ? `El plan tiene ${formatear(valorPlan, tipo, unidad)}.`
          : "Si cambia el plan en Bots, Voces y Planes, se actualiza solo."}
      </p>
    </div>
  );
}
