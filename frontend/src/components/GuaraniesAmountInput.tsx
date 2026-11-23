"use client";

import React from "react";
import { formatGuaranies } from "@voxly/logica";

interface GuaraniesAmountInputProps {
  readonly value: number;
  readonly onChange: (nextValue: number) => void;
  readonly placeholder?: string;
  readonly required?: boolean;
  readonly disabled?: boolean;
  readonly className?: string;
  readonly inputClassName?: string;
  readonly ariaLabel?: string;
}

/**
 * Input numérico especializado para Guaraníes (PYG).
 * Muestra SIEMPRE el prefijo "Gs." y los separadores de miles con puntos ("45.000", "18.000", "1.250.000")
 * mientras el usuario escribe, manteniendo el estado interno como entero puro sin decimales.
 */
export function GuaraniesAmountInput({
  value,
  onChange,
  placeholder = "0",
  required = false,
  disabled = false,
  className = "",
  inputClassName = "",
  ariaLabel
}: GuaraniesAmountInputProps) {
  const safeInt = Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
  const formattedDigits = formatGuaranies(safeInt, { includeSymbol: false });

  function handleTextChange(e: React.ChangeEvent<HTMLInputElement>) {
    const rawDigits = e.target.value.replace(/[^0-9]/g, "");
    if (!rawDigits) {
      onChange(0);
      return;
    }
    const parsed = Number.parseInt(rawDigits, 10);
    if (Number.isFinite(parsed)) {
      onChange(Math.max(0, parsed));
    }
  }

  return (
    <div
      className={`flex items-center overflow-hidden rounded-xl border border-voxly-border bg-voxly-elevated focus-within:border-[#007BFF] ${className}`}
    >
      <span className="select-none border-r border-voxly-border bg-voxly-surface/60 px-2.5 py-2 font-mono text-xs font-bold text-[#007BFF]">
        Gs.
      </span>
      <input
        type="text"
        inputMode="numeric"
        required={required}
        disabled={disabled}
        aria-label={ariaLabel}
        value={formattedDigits}
        placeholder={placeholder}
        onChange={handleTextChange}
        className={`w-full bg-transparent px-3 py-2 font-mono text-xs font-bold text-voxly-text focus:outline-none ${inputClassName}`}
      />
    </div>
  );
}
