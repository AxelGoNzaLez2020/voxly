"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { SoundWavesCanvas } from "../../components/SoundWavesCanvas";
import { VoxlyLogo } from "../../components/VoxlyLogo";
import { API_BASE_URL } from "../../lib/session";

interface WhitelistPreviewAccount {
  readonly email: string;
  readonly nombre: string;
  readonly rol: "SUPER_ADMIN" | "DUENO" | "ENCARGADO";
  readonly activo: boolean;
  readonly organizacionNombre: string | null;
  readonly organizacionActiva: boolean | null;
  readonly sucursalNombre: string | null;
  readonly sucursalActiva: boolean | null;
}

function GoogleGIcon() {
  return (
    <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.58-1.14 2.92-2.4 3.82v3.18h3.88c2.27-2.09 3.54-5.17 3.54-9.24z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.18c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.28C3.26 21.3 7.31 24 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.11c-.24-.72-.38-1.49-.38-2.11s.14-1.39.38-2.11V6.61H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.39l3.99-3.28z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.61l3.99 3.28c.95-2.85 3.6-4.96 6.72-4.96z"
      />
    </svg>
  );
}

/** Teclado numérico: entrada con PIN para el equipo del local. */
function PinPadIcon() {
  return (
    <svg
      className="h-5 w-5 shrink-0"
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
    >
      <circle cx="6" cy="5" r="1.6" />
      <circle cx="12" cy="5" r="1.6" />
      <circle cx="18" cy="5" r="1.6" />
      <circle cx="6" cy="11" r="1.6" />
      <circle cx="12" cy="11" r="1.6" />
      <circle cx="18" cy="11" r="1.6" />
      <circle cx="6" cy="17" r="1.6" />
      <circle cx="12" cy="17" r="1.6" />
      <circle cx="18" cy="17" r="1.6" />
      <circle cx="12" cy="22" r="1.4" />
    </svg>
  );
}

function CloseSvgIcon() {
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
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </svg>
  );
}

function LoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const errorQuery = searchParams.get("error");

  const [isLoading, setIsLoading] = useState(false);
  const [showPinModal, setShowPinModal] = useState(false);
  const [showGoogleChooser, setShowGoogleChooser] = useState(false);
  const [oauthMode, setOauthMode] = useState<
    "google_cloud" | "local_whitelist_handshake"
  >("local_whitelist_handshake");
  const [devAccounts, setDevAccounts] = useState<WhitelistPreviewAccount[]>([]);
  const [customGoogleEmail, setCustomGoogleEmail] = useState("");
  const [bannerError, setBannerError] = useState<
    "unauthorized" | "suspended" | null
  >(null);

  useEffect(() => {
    if (errorQuery === "unauthorized" || errorQuery === "suspended") {
      setBannerError(errorQuery);
    } else {
      setBannerError(null);
    }
  }, [errorQuery]);

  useEffect(() => {
    let mounted = true;
    fetch(`${API_BASE_URL}/auth/whitelist-preview`, {
      credentials: "include"
    })
      .then(async (res) => {
        if (!res.ok) return;
        const data = (await res.json()) as {
          oauthMode?: "google_cloud" | "local_whitelist_handshake";
          accounts?: WhitelistPreviewAccount[];
        };
        if (!mounted) return;
        if (data.oauthMode) setOauthMode(data.oauthMode);
        if (Array.isArray(data.accounts)) setDevAccounts(data.accounts);
      })
      .catch(() => {
        // Silencioso si el backend aún se está iniciando
      });
    return () => {
      mounted = false;
    };
  }, []);

  async function executeGoogleSignIn(emailToUse: string) {
    setIsLoading(true);
    setBannerError(null);
    try {
      const res = await fetch(`${API_BASE_URL}/auth/google/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ email: emailToUse })
      });

      const payload = (await res.json()) as {
        status: "ok" | "error";
        redirectUrl?: string;
        reason?: "unauthorized" | "suspended";
      };

      if (!res.ok || payload.status === "error") {
        const reason = payload.reason ?? "unauthorized";
        setBannerError(reason);
        setShowGoogleChooser(false);
        setIsLoading(false);
        router.replace(`/login?error=${reason}`);
        return;
      }

      setShowGoogleChooser(false);
      router.push(payload.redirectUrl ?? "/admin");
    } catch {
      window.location.href = `${API_BASE_URL}/auth/google?email=${encodeURIComponent(
        emailToUse
      )}`;
    }
  }

  function handleMainGoogleButtonClick() {
    if (isLoading) return;

    if (oauthMode === "google_cloud") {
      setIsLoading(true);
      window.location.href = `${API_BASE_URL}/auth/google`;
      return;
    }

    setShowGoogleChooser(true);
  }

  return (
    <div
      suppressHydrationWarning
      className="relative flex min-h-[100dvh] w-full flex-col justify-between overflow-hidden bg-[#0B0F19] text-[#F8FAFC] selection:bg-[#007BFF]/30 selection:text-[#2CEAA3]"
    >
      {/* Halo radial ambiental superior centrado (gradiente puro sin filter: blur para 60fps constantes) */}
      <div
        suppressHydrationWarning
        className="pointer-events-none absolute -top-20 left-1/2 h-[420px] w-[96vw] max-w-3xl -translate-x-1/2"
        style={{
          background:
            "radial-gradient(ellipse 65% 55% at 50% 25%, rgba(44,234,163,0.16) 0%, rgba(0,123,255,0.14) 40%, rgba(11,15,25,0) 75%)"
        }}
        aria-hidden="true"
      />

      {/* ====================================================================
          BLOQUE CENTRAL UNIFICADO: LOGO ARRIBA + LOGIN EN EL MEDIO
          ==================================================================== */}
      <main className="relative z-10 mx-auto flex w-full max-w-lg flex-1 flex-col items-center justify-center px-5 pt-10 pb-28 sm:px-8 sm:pb-32">
        {/* 1. Logo oficial de Voxly centrado arriba del login */}
        <div className="flex flex-col items-center text-center">
          <VoxlyLogo variant="dark-bg" className="h-14 w-auto sm:h-16" />
          <p className="mt-3 text-sm font-medium text-slate-300 sm:text-base">
            Atención inteligente 24/7{" "}
            <span className="bg-gradient-to-r from-[#007BFF] via-[#2EE6D6] to-[#2CEAA3] bg-clip-text font-bold text-transparent">
              por Voz y WhatsApp
            </span>
          </p>
        </div>

        {/* 2. Tarjeta de Login Centrada (Sin backdrop-blur apilado sobre canvas) */}
        <section className="mt-7 w-full max-w-md rounded-3xl border border-white/10 bg-[#111827]/95 p-6 shadow-[0_20px_50px_rgba(0,0,0,0.55)] sm:p-8">
          <div className="text-center">
            <h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
              Iniciar sesión
            </h1>
          </div>

          {/* Banners Animados de Error (Lista Blanca / Kill Switch) */}
          {bannerError === "unauthorized" && (
            <div
              role="alert"
              className="mt-5 w-full rounded-xl border border-rose-500/30 bg-rose-500/10 p-3.5 text-left text-xs leading-relaxed text-rose-200 shadow-lg backdrop-blur-sm transition-all duration-300"
            >
              <div className="flex items-start gap-2.5">
                <span className="mt-0.5 inline-block h-2 w-2 shrink-0 rounded-full bg-rose-400" />
                <div>
                  <p className="font-semibold text-rose-100">
                    Acceso restringido por Lista Blanca
                  </p>
                  <p className="mt-1 text-rose-200/90">
                    La cuenta de Google seleccionada no está registrada como
                    organización, sucursal ni administrador autorizado.
                  </p>
                </div>
              </div>
            </div>
          )}

          {bannerError === "suspended" && (
            <div
              role="alert"
              className="mt-5 w-full rounded-xl border border-amber-500/35 bg-amber-500/10 p-3.5 text-left text-xs leading-relaxed text-amber-100 shadow-lg backdrop-blur-sm transition-all duration-300"
            >
              <div className="flex items-start gap-2.5">
                <span className="mt-0.5 inline-block h-2 w-2 shrink-0 rounded-full bg-amber-400" />
                <div>
                  <p className="font-semibold text-amber-50">
                    Acceso suspendido temporalmente
                  </p>
                  <p className="mt-1 text-amber-200/90">
                    El acceso operativo de tu organización o sucursal se
                    encuentra pausado por administración central (Kill Switch
                    activo).
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Botón Único Principal: Continuar con Google */}
          <div className="mt-6 w-full">
            <button
              type="button"
              onClick={handleMainGoogleButtonClick}
              disabled={isLoading}
              className="group relative flex min-h-[50px] w-full items-center justify-center gap-3.5 rounded-xl border border-white/15 bg-[#0B0F19]/90 px-5 py-3.5 text-sm font-semibold text-white shadow-[0_4px_24px_rgba(0,0,0,0.45)] transition-all duration-200 hover:border-[#2CEAA3]/50 hover:bg-[#162033] hover:shadow-[0_0_25px_rgba(0,123,255,0.25)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-70"
            >
              {isLoading ? (
                <>
                  <span
                    className="h-5 w-5 animate-spin rounded-full border-2 border-white/20 border-t-[#2CEAA3]"
                    aria-hidden="true"
                  />
                  <span>Verificando Lista Blanca...</span>
                </>
              ) : (
                <>
                  <GoogleGIcon />
                  <span>Continuar con Google</span>
                </>
              )}
            </button>
          </div>

          {/* Separador entre las dos formas de entrar */}
          <div className="mt-5 flex w-full items-center gap-3" aria-hidden="true">
            <span className="h-px flex-1 bg-white/10" />
            <span className="text-[11px] font-medium text-slate-500">o</span>
            <span className="h-px flex-1 bg-white/10" />
          </div>

          {/* Entrada secundaria: equipo de Caja y Cocina con PIN */}
          <div className="mt-5 w-full">
            <button
              type="button"
              onClick={() => router.push("/acceso-pin")}
              disabled={isLoading}
              className="group flex min-h-[50px] w-full items-center gap-3.5 rounded-xl border border-white/10 bg-white/[0.03] px-5 py-3 text-left transition-colors duration-200 hover:border-[#007BFF]/45 hover:bg-[#007BFF]/[0.06] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-70"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#007BFF]/10 text-[#3B9BFF] transition-colors group-hover:bg-[#007BFF]/20">
                <PinPadIcon />
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="text-sm font-semibold text-white">
                  Entrar a Caja o Cocina
                </span>
                <span className="text-xs text-slate-400">
                  Con el PIN del local
                </span>
              </span>
            </button>
          </div>
        </section>
      </main>

      {/* ====================================================================
          ONDAS DE SONIDO FLUIDAS 60FPS ABAJO DE EXTREMO A EXTREMO (SIN CORTE)
          ==================================================================== */}
      <footer className="pointer-events-none absolute inset-x-0 bottom-0 z-0 w-full">
        <SoundWavesCanvas paused={showGoogleChooser || showPinModal} />
      </footer>

      {/* ====================================================================
          MODAL: ACCESO RÁPIDO CAJA / COCINA (PIN FASE 2)
          ==================================================================== */}
      {showPinModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#050811]/85 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-2xl border border-white/15 bg-[#111827] p-6 shadow-2xl">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#007BFF]/15 text-[#2CEAA3]">
                <VoxlyLogo variant="isotipo" className="h-6 w-6" />
              </div>
              <div>
                <h3 className="text-base font-semibold text-white">
                  Acceso Operativo Caja / Cocina
                </h3>
                <p className="text-xs text-slate-400">
                  Terminales táctiles de planta
                </p>
              </div>
            </div>

            <p className="mt-4 rounded-xl border border-[#2CEAA3]/25 bg-[#0B0F19]/80 p-3.5 text-xs leading-relaxed text-slate-200">
              Acceso por PIN se habilita en la Fase 2.
            </p>

            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setShowPinModal(false)}
                className="min-h-[42px] rounded-xl bg-[#007BFF] px-5 py-2 text-xs font-semibold text-white transition hover:bg-[#0069D9] active:scale-[0.98]"
              >
                Entendido
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ====================================================================
          MODAL SELECTOR GOOGLE OAUTH (RUTEO INVISIBLE OPCIÓN A — ZERO-BLUR 60FPS)
          ==================================================================== */}
      {showGoogleChooser && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#050811]/85 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-white/15 bg-[#111827] p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/10 pb-4">
              <div className="flex items-center gap-3">
                <GoogleGIcon />
                <div>
                  <h3 className="text-base font-semibold text-white">
                    Seleccionar cuenta de Google
                  </h3>
                  <p className="text-xs text-slate-400">
                    Ruteo invisible por rol en Lista Blanca (`voxly_db`)
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGoogleChooser(false)}
                aria-label="Cerrar"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
              >
                <CloseSvgIcon />
              </button>
            </div>

            <div className="voxly-scroll mt-4 max-h-64 space-y-2.5 overflow-y-auto pr-1">
              <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
                Cuentas autorizadas en Lista Blanca
              </p>

              {devAccounts.map((acc) => (
                <button
                  key={acc.email}
                  type="button"
                  disabled={isLoading}
                  onClick={() => void executeGoogleSignIn(acc.email)}
                  className="flex w-full items-center justify-between rounded-xl border border-white/10 bg-[#0B0F19]/90 p-3.5 text-left transition hover:border-[#2CEAA3]/50 hover:bg-[#162033] active:scale-[0.99]"
                >
                  <div className="min-w-0 pr-2">
                    <p className="truncate text-sm font-semibold text-white">
                      {acc.nombre}
                    </p>
                    <p className="truncate text-xs text-slate-400">
                      {acc.email}
                    </p>
                    {acc.organizacionNombre && (
                      <p className="mt-1 text-[11px] text-[#2CEAA3]">
                        {acc.organizacionNombre}
                        {acc.sucursalNombre ? ` • ${acc.sucursalNombre}` : ""}
                        {acc.organizacionActiva === false ||
                        acc.sucursalActiva === false
                          ? " (Suspendida)"
                          : ""}
                      </p>
                    )}
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-bold ${
                      acc.rol === "SUPER_ADMIN"
                        ? "bg-[#007BFF]/20 text-[#007BFF]"
                        : acc.organizacionActiva === false ||
                            acc.sucursalActiva === false
                          ? "bg-amber-500/20 text-amber-300"
                          : "bg-[#2CEAA3]/15 text-[#2CEAA3]"
                    }`}
                  >
                    {acc.rol}
                  </span>
                </button>
              ))}
            </div>

            <div className="mt-5 border-t border-white/10 pt-4">
              <p className="text-xs text-slate-400">
                Probar otro correo Gmail (ej. para verificar rechazo de Lista
                Blanca):
              </p>
              <div className="mt-2.5 flex gap-2">
                <input
                  type="email"
                  value={customGoogleEmail}
                  onChange={(e) => setCustomGoogleEmail(e.target.value)}
                  placeholder="correo@gmail.com"
                  className="flex-1 rounded-xl border border-white/15 bg-[#0B0F19] px-3.5 py-2.5 text-xs text-white placeholder-slate-500 focus:border-[#007BFF] focus:outline-none"
                />
                <button
                  type="button"
                  disabled={isLoading || !customGoogleEmail.trim()}
                  onClick={() =>
                    void executeGoogleSignIn(customGoogleEmail.trim())
                  }
                  className="rounded-xl bg-[#007BFF] px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-[#0069D9] disabled:opacity-50"
                >
                  Probar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[100dvh] items-center justify-center bg-[#0B0F19] text-white">
          <div className="h-6 w-6 animate-spin rounded-full border-2 border-white/20 border-t-[#2CEAA3]" />
        </div>
      }
    >
      <LoginContent />
    </Suspense>
  );
}
