"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { VoxlyLogo } from "../../components/VoxlyLogo";
import { API_BASE_URL } from "../../lib/session";

interface PinBranchInfo {
  readonly id: string;
  readonly codigoAcceso: string;
  readonly sucursalNombre: string;
  readonly ciudad: string | null;
  readonly organizacionNombre: string;
  readonly hasPinCaja: boolean;
  readonly hasPinCocina: boolean;
}

function KeypadBackspaceIcon() {
  return (
    <svg
      className="h-5 w-5"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M21 4H8l-7 8 7 8h13a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2z" />
      <line x1="18" y1="9" x2="12" y2="15" />
      <line x1="12" y1="9" x2="18" y2="15" />
    </svg>
  );
}

function ArrowLeftIcon() {
  return (
    <svg
      className="h-4 w-4"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <line x1="19" y1="12" x2="5" y2="12" />
      <polyline points="12 19 5 12 12 5" />
    </svg>
  );
}

function AccesoPinContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const localParam = searchParams.get("local") ?? "";
  const rolParam = searchParams.get("rol");

  const [codigoAcceso, setCodigoAcceso] = useState(
    localParam ? localParam.toUpperCase() : "CABRERA-01"
  );
  const [branchInfo, setBranchInfo] = useState<PinBranchInfo | null>(null);
  const [branchLookupError, setBranchLookupError] = useState<string | null>(
    null
  );
  const [rolOperativo, setRolOperativo] = useState<"CAJA" | "COCINA">(
    rolParam === "COCINA" ? "COCINA" : "CAJA"
  );
  const [pinDigits, setPinDigits] = useState<string>("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const lookupBranch = useCallback(async (code: string) => {
    const clean = code.trim().toUpperCase();
    if (clean.length < 3) {
      setBranchInfo(null);
      setBranchLookupError(null);
      return;
    }
    try {
      const res = await fetch(
        `${API_BASE_URL}/auth/pin/branch-info?local=${encodeURIComponent(
          clean
        )}`,
        { credentials: "include" }
      );
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as {
          message?: string;
        };
        setBranchInfo(null);
        setBranchLookupError(
          err.message ?? "Código de sucursal no encontrado o inactivo."
        );
        return;
      }
      const data = (await res.json()) as { branch: PinBranchInfo };
      setBranchInfo(data.branch);
      setBranchLookupError(null);
    } catch {
      setBranchLookupError("No se pudo verificar el código de local.");
    }
  }, []);

  useEffect(() => {
    if (localParam) {
      setCodigoAcceso(localParam.toUpperCase());
    }
  }, [localParam]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void lookupBranch(codigoAcceso);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [codigoAcceso, lookupBranch]);

  const submitPin = useCallback(
    async (fullPin: string) => {
      if (submitting || fullPin.length !== 4) return;
      if (!codigoAcceso.trim()) {
        setErrorMsg("Ingresa el código de acceso de la sucursal.");
        return;
      }

      setSubmitting(true);
      setErrorMsg(null);
      try {
        const res = await fetch(`${API_BASE_URL}/auth/pin/login`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            codigo_acceso: codigoAcceso.trim().toUpperCase(),
            rol_operativo: rolOperativo,
            pin: fullPin
          })
        });

        const payload = (await res.json()) as {
          status?: string;
          message?: string;
          redirectUrl?: string;
        };

        if (!res.ok) {
          setErrorMsg(
            payload.message ??
              "PIN incorrecto o sucursal no disponible. Verifica con administración."
          );
          setPinDigits("");
          setSubmitting(false);
          return;
        }

        router.push(
          payload.redirectUrl ?? (rolOperativo === "CAJA" ? "/caja" : "/cocina")
        );
      } catch {
        setErrorMsg("Error de red al validar el PIN operativo.");
        setPinDigits("");
        setSubmitting(false);
      }
    },
    [codigoAcceso, rolOperativo, router, submitting]
  );

  const handleDigitPress = useCallback(
    (digit: string) => {
      if (submitting) return;
      setErrorMsg(null);
      setPinDigits((prev) => {
        if (prev.length >= 4) return prev;
        const next = `${prev}${digit}`;
        if (next.length === 4) {
          window.setTimeout(() => {
            void submitPin(next);
          }, 80);
        }
        return next;
      });
    },
    [ submitPin, submitting]
  );

  const handleBackspace = useCallback(() => {
    if (submitting) return;
    setErrorMsg(null);
    setPinDigits((prev) => prev.slice(0, -1));
  }, [submitting]);

  const handleClear = useCallback(() => {
    if (submitting) return;
    setErrorMsg(null);
    setPinDigits("");
  }, [submitting]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (
        document.activeElement &&
        document.activeElement.tagName === "INPUT"
      ) {
        return;
      }
      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        handleDigitPress(e.key);
      } else if (e.key === "Backspace") {
        e.preventDefault();
        handleBackspace();
      } else if (e.key === "Escape") {
        e.preventDefault();
        handleClear();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleBackspace, handleClear, handleDigitPress]);

  return (
    <div className="relative flex min-h-[100dvh] w-full flex-col items-center justify-center bg-[#0B0F19] px-4 py-8 text-[#F8FAFC]">
      <div
        className="pointer-events-none absolute -top-20 left-1/2 h-[380px] w-[92vw] max-w-2xl -translate-x-1/2"
        style={{
          background:
            "radial-gradient(ellipse 65% 55% at 50% 25%, rgba(0,123,255,0.22) 0%, rgba(11,15,25,0) 75%)"
        }}
        aria-hidden="true"
      />

      <main className="relative z-10 w-full max-w-md">
        <div className="mb-5 flex items-center justify-between">
          <button
            type="button"
            onClick={() => router.push("/login")}
            className="inline-flex min-h-[38px] items-center gap-2 rounded-xl border border-white/10 bg-[#111827] px-3.5 py-1.5 text-xs font-semibold text-slate-300 transition hover:border-[#007BFF]/50 hover:text-white"
          >
            <ArrowLeftIcon />
            <span>Volver al login</span>
          </button>
          <VoxlyLogo variant="dark-bg" className="h-8 w-auto" />
        </div>

        <section className="voxly-widget rounded-3xl border border-white/10 bg-[#111827]/95 p-6 shadow-[0_24px_60px_rgba(0,0,0,0.65)] sm:p-7">
          <div className="text-center">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#007BFF]/15 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-[#007BFF]">
              Terminal Operativa de Planta
            </span>
            <h1 className="mt-2.5 text-xl font-bold tracking-tight text-white sm:text-2xl">
              Acceso Rápido por PIN
            </h1>
            <p className="mt-1 text-xs text-slate-400">
              Ingresa el código de sucursal y tu PIN de 4 dígitos
            </p>
          </div>

          {/* Código de Sucursal o Banner de Sucursal Detectada */}
          <div className="mt-5">
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Código de Sucursal
            </label>
            <div className="mt-1.5 flex gap-2">
              <input
                type="text"
                value={codigoAcceso}
                onChange={(e) => setCodigoAcceso(e.target.value.toUpperCase())}
                placeholder="Ej. CABRERA-01"
                className="w-full rounded-xl border border-white/15 bg-[#0B0F19] px-3.5 py-2.5 font-mono text-sm font-bold uppercase tracking-wider text-white placeholder-slate-500 focus:border-[#007BFF] focus:outline-none"
              />
            </div>

            {branchInfo && (
              <div className="mt-2.5 flex items-center justify-between rounded-xl border border-[#007BFF]/35 bg-[#007BFF]/10 px-3.5 py-2.5 text-xs">
                <div>
                  <p className="font-bold text-white">
                    {branchInfo.organizacionNombre} •{" "}
                    {branchInfo.sucursalNombre}
                  </p>
                  <p className="text-[11px] text-slate-300">
                    Ciudad: {branchInfo.ciudad ?? "Asunción"} • Código{" "}
                    <code>{branchInfo.codigoAcceso}</code>
                  </p>
                </div>
                <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#007BFF]" />
              </div>
            )}

            {branchLookupError && (
              <p className="mt-2 text-xs font-medium text-amber-300">
                {branchLookupError}
              </p>
            )}
          </div>

          {/* Selector de Puesto: Caja | Cocina */}
          <div className="mt-5 grid grid-cols-2 gap-2.5 rounded-2xl border border-white/10 bg-[#0B0F19] p-1.5">
            <button
              type="button"
              onClick={() => {
                setRolOperativo("CAJA");
                setPinDigits("");
                setErrorMsg(null);
              }}
              className={`min-h-[44px] rounded-xl text-xs font-bold transition ${
                rolOperativo === "CAJA"
                  ? "bg-[#007BFF] text-white shadow-md"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              Terminal Caja
            </button>
            <button
              type="button"
              onClick={() => {
                setRolOperativo("COCINA");
                setPinDigits("");
                setErrorMsg(null);
              }}
              className={`min-h-[44px] rounded-xl text-xs font-bold transition ${
                rolOperativo === "COCINA"
                  ? "bg-[#007BFF] text-white shadow-md"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              Monitor Cocina KDS
            </button>
          </div>

          {/* 4 Puntos Indicadores Iluminados */}
          <div className="mt-6 flex flex-col items-center">
            <div
              className="flex items-center justify-center gap-4"
              aria-label={`PIN ingresado: ${pinDigits.length} de 4 dígitos`}
            >
              {[0, 1, 2, 3].map((idx) => {
                const filled = idx < pinDigits.length;
                return (
                  <div
                    key={idx}
                    className={`flex h-12 w-12 items-center justify-center rounded-2xl border transition-all duration-150 ${
                      filled
                        ? "scale-105 border-[#007BFF] bg-[#007BFF]/20 shadow-[0_0_20px_rgba(0,123,255,0.45)]"
                        : "border-white/15 bg-[#0B0F19]"
                    }`}
                  >
                    <span
                      className={`h-3.5 w-3.5 rounded-full transition-all duration-150 ${
                        filled ? "bg-[#007BFF]" : "bg-white/20"
                      }`}
                    />
                  </div>
                );
              })}
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="mt-4 w-full rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-center text-xs font-medium text-rose-200"
              >
                {errorMsg}
              </div>
            )}
          </div>

          {/* Teclado Numérico Táctil Grande (Mobile-First) */}
          <div className="mt-6 grid grid-cols-3 gap-2.5">
            {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((digit) => (
              <button
                key={digit}
                type="button"
                disabled={submitting}
                onClick={() => handleDigitPress(digit)}
                className="flex min-h-[58px] items-center justify-center rounded-2xl border border-white/10 bg-[#0B0F19] font-mono text-xl font-bold text-white transition hover:border-[#007BFF]/60 hover:bg-[#162033] active:scale-[0.96] disabled:opacity-50"
              >
                {digit}
              </button>
            ))}

            <button
              type="button"
              disabled={submitting || pinDigits.length === 0}
              onClick={handleClear}
              className="flex min-h-[58px] items-center justify-center rounded-2xl border border-white/10 bg-[#0B0F19] text-xs font-bold uppercase tracking-wider text-slate-400 transition hover:border-white/25 hover:text-white active:scale-[0.96] disabled:opacity-40"
            >
              Limpiar
            </button>

            <button
              type="button"
              disabled={submitting}
              onClick={() => handleDigitPress("0")}
              className="flex min-h-[58px] items-center justify-center rounded-2xl border border-white/10 bg-[#0B0F19] font-mono text-xl font-bold text-white transition hover:border-[#007BFF]/60 hover:bg-[#162033] active:scale-[0.96] disabled:opacity-50"
            >
              0
            </button>

            <button
              type="button"
              disabled={submitting || pinDigits.length === 0}
              onClick={handleBackspace}
              aria-label="Borrar último dígito"
              className="flex min-h-[58px] items-center justify-center rounded-2xl border border-white/10 bg-[#0B0F19] text-slate-300 transition hover:border-white/25 hover:text-white active:scale-[0.96] disabled:opacity-40"
            >
              <KeypadBackspaceIcon />
            </button>
          </div>

          <p className="mt-5 text-center text-[11px] text-slate-400">
            Demo: Local <code>CABRERA-01</code> • Juan Vera Caja{" "}
            <code>2468</code> • María López Cocina <code>1357</code> • General{" "}
            <code>1234</code> / <code>5678</code>
          </p>
        </section>
      </main>
    </div>
  );
}

export default function AccesoPinPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[100dvh] items-center justify-center bg-[#0B0F19] text-white">
          <div className="h-7 w-7 animate-spin rounded-full border-2 border-white/20 border-t-[#007BFF]" />
        </div>
      }
    >
      <AccesoPinContent />
    </Suspense>
  );
}
