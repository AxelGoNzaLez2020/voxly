"use client";

import React, { useEffect, useState } from "react";

interface UsdAmountInputProps {
  /** Monto en centavos de dólar (US$ 229 = 22900). */
  readonly valueCents: number;
  readonly onChange: (cents: number) => void;
  readonly required?: boolean;
  readonly disabled?: boolean;
  readonly className?: string;
  readonly ariaLabel?: string;
}

/** "22900" → "229"; "5" → "0,05"; "123450" → "1.234,50". */
function centsATexto(cents: number): string {
  const abs = Math.max(0, Math.round(cents));
  const enteros = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const dec = abs % 100;
  return dec === 0 ? enteros : `${enteros},${String(dec).padStart(2, "0")}`;
}

/** Acepta "229", "229,5", "1.234,50" o "0.05" (punto como decimal si hay 1–2 cifras después). */
function textoACents(texto: string): number | null {
  const limpio = texto.replace(/[^\d.,]/g, "");
  if (!limpio) return 0;
  let entero = limpio;
  let decimales = "";
  const coma = limpio.lastIndexOf(",");
  if (coma >= 0) {
    entero = limpio.slice(0, coma);
    decimales = limpio.slice(coma + 1);
  } else {
    const punto = limpio.lastIndexOf(".");
    if (punto >= 0 && limpio.length - punto - 1 <= 2) {
      entero = limpio.slice(0, punto);
      decimales = limpio.slice(punto + 1);
    }
  }
  entero = entero.replace(/[.,]/g, "");
  decimales = decimales.replace(/[.,]/g, "").slice(0, 2).padEnd(2, "0");
  const cents = Number(entero || "0") * 100 + Number(decimales || "0");
  return Number.isFinite(cents) ? cents : null;
}

/** Campo de monto en dólares con prefijo "US$" y coma decimal. */
export function UsdAmountInput({
  valueCents,
  onChange,
  required = false,
  disabled = false,
  className = "",
  ariaLabel
}: UsdAmountInputProps) {
  const [texto, setTexto] = useState(() => centsATexto(valueCents));

  // Si el valor cambia desde afuera (p. ej. al elegir otro plan), se actualiza el texto.
  useEffect(() => {
    if (textoACents(texto) !== valueCents) setTexto(centsATexto(valueCents));
  }, [valueCents]);

  return (
    <div
      className={`flex items-center overflow-hidden rounded-xl border border-voxly-border bg-voxly-elevated focus-within:border-[#007BFF] ${className}`}
    >
      <span className="select-none border-r border-voxly-border bg-voxly-surface/60 px-2.5 py-2 font-mono text-xs font-bold text-[#007BFF]">
        US$
      </span>
      <input
        type="text"
        inputMode="decimal"
        required={required}
        disabled={disabled}
        aria-label={ariaLabel}
        value={texto}
        placeholder="0"
        onChange={(e) => {
          const nuevo = e.target.value.replace(/[^\d.,]/g, "");
          setTexto(nuevo);
          const cents = textoACents(nuevo);
          if (cents !== null) onChange(cents);
        }}
        onBlur={() => setTexto(centsATexto(valueCents))}
        className="w-full bg-transparent px-3 py-2 font-mono text-xs font-bold text-voxly-text focus:outline-none"
      />
    </div>
  );
}
