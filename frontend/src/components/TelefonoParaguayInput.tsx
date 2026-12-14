"use client";

import { useEffect, useRef } from "react";
import {
  digitosFaltantesTelefonoPY,
  digitosLocalesTelefonoPY,
  esTelefonoPYValido,
  formatearDigitosTelefonoPY,
  PREFIJO_PARAGUAY,
  tipoTelefonoPY
} from "@voxly/logica";

/** Bandera de Paraguay en SVG (los emojis de banderas no se ven en Windows). */
function BanderaParaguay() {
  return (
    <svg
      viewBox="0 0 30 18"
      className="h-3.5 w-[22px] shrink-0 overflow-hidden rounded-[3px] shadow-[0_0_0_1px_rgba(15,23,42,0.15)]"
      aria-hidden="true"
    >
      <rect width="30" height="6" fill="#D52B1E" />
      <rect y="6" width="30" height="6" fill="#FFFFFF" />
      <rect y="12" width="30" height="6" fill="#0038A8" />
      <circle cx="15" cy="9" r="2.1" fill="none" stroke="#1F7A3A" strokeWidth="0.7" />
      <circle cx="15" cy="9" r="0.8" fill="#F7C400" />
    </svg>
  );
}

interface TelefonoParaguayInputProps {
  /** Número completo guardado, ej. "+595981123456" (o vacío). */
  readonly value: string;
  /** Devuelve siempre "+595" + los dígitos escritos (sin espacios). */
  readonly onChange: (valor: string) => void;
  readonly required?: boolean;
  readonly id?: string;
  readonly className?: string;
}

export function TelefonoParaguayInput({
  value,
  onChange,
  required,
  id,
  className = ""
}: TelefonoParaguayInputProps) {
  const digitos = digitosLocalesTelefonoPY(value);
  const faltan = digitosFaltantesTelefonoPY(digitos);
  const valido = esTelefonoPYValido(digitos);
  const tipo = tipoTelefonoPY(digitos);
  const inputRef = useRef<HTMLInputElement>(null);

  // El navegador no deja enviar el formulario con un número incompleto.
  useEffect(() => {
    const vacioPermitido = !required && !digitos;
    inputRef.current?.setCustomValidity(
      valido || vacioPermitido
        ? ""
        : "Completá el número de Paraguay (9 números para celular)."
    );
  }, [digitos, valido, required]);

  let ayuda: string;
  let colorAyuda = "text-voxly-muted";
  if (!digitos) {
    ayuda = "Celular: 9 números, ej. 981 123 456";
  } else if (valido) {
    ayuda = tipo === "CELULAR" ? "Celular completo ✓" : "Línea fija completa ✓";
    colorAyuda = "text-[#16A34A]";
  } else if (faltan > 0) {
    ayuda = faltan === 1 ? "Falta 1 número" : `Faltan ${faltan} números`;
  } else {
    ayuda = "Revisá el número";
    colorAyuda = "text-[#DC2626]";
  }

  return (
    <div className={className}>
      <div
        className={`flex items-center overflow-hidden rounded-xl border bg-voxly-elevated focus-within:ring-2 focus-within:ring-[#007BFF]/30 ${
          digitos && !valido && faltan === 0 ? "border-[#DC2626]/60" : "border-voxly-border"
        }`}
      >
        <span className="flex items-center gap-1.5 border-r border-voxly-border px-3 py-2 font-semibold text-voxly-text">
          <BanderaParaguay />
          {PREFIJO_PARAGUAY}
        </span>
        <input
          ref={inputRef}
          id={id}
          type="tel"
          inputMode="numeric"
          autoComplete="tel-national"
          required={required}
          value={formatearDigitosTelefonoPY(digitos)}
          onChange={(e) => {
            const nuevos = digitosLocalesTelefonoPY(e.target.value);
            onChange(nuevos ? `${PREFIJO_PARAGUAY}${nuevos}` : "");
          }}
          placeholder="981 123 456"
          className="min-w-0 flex-1 bg-transparent px-3 py-2 text-voxly-text outline-none placeholder:text-voxly-muted/60"
        />
      </div>
      <p className={`mt-1 text-[11px] ${colorAyuda}`}>{ayuda}</p>
    </div>
  );
}
