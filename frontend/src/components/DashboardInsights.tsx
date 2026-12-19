"use client";

import React, { useCallback, useEffect, useId, useState } from "react";
import Link from "next/link";
import { formatGuaranies } from "@voxly/logica";
import { API_BASE_URL } from "../lib/session";
import {
  AYUDA_ENLACE_WHATSAPP,
  construirEnlaceChatWhatsApp
} from "../lib/whatsapp-link";

/* ==========================================================================
   Piezas visuales del Resumen del Restaurante (Fase 6).
   Solo íconos SVG en línea: nada de emojis.
   ========================================================================== */

/* Paleta del logo de Voxly (azul -> turquesa -> menta), en tonos con buen
   contraste sobre fondo claro y oscuro. */
export type KpiTone = "mint" | "blue" | "turquoise";

export const KPI_TONE_HEX: Record<KpiTone, string> = {
  mint: "#10B981",
  blue: "#007BFF",
  turquoise: "#0BA5A0"
};

export const VOXLY_LOGO_GRADIENT =
  "linear-gradient(90deg,#2D7BFF 0%,#2EE6D6 55%,#2CEAA3 100%)";

/* --------------------------------------------------------------------------
   Flecha de tendencia vs. período anterior
   -------------------------------------------------------------------------- */
export function TrendBadge({
  variacionPct,
  actual,
  etiqueta
}: {
  readonly variacionPct: number | null | undefined;
  readonly actual: number;
  readonly etiqueta?: string | undefined;
}) {
  if (variacionPct === undefined) return null;

  let contenido: React.ReactNode;
  let clase: string;

  if (variacionPct === null) {
    if (actual <= 0) return null;
    clase = "bg-[#007BFF]/12 text-[#007BFF]";
    contenido = (
      <>
        <svg
          className="h-3 w-3"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2.4}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden
        >
          <path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M5.6 18.4l2.8-2.8M15.6 8.4l2.8-2.8" />
        </svg>
        Nuevo
      </>
    );
  } else if (variacionPct === 0) {
    clase = "bg-voxly-elevated text-voxly-muted";
    contenido = (
      <>
        <svg
          className="h-3 w-3"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2.6}
          strokeLinecap="round"
          aria-hidden
        >
          <path d="M5 12h14" />
        </svg>
        0%
      </>
    );
  } else {
    const sube = variacionPct > 0;
    clase = sube
      ? "bg-emerald-500/12 text-emerald-500"
      : "bg-rose-500/12 text-rose-500";
    contenido = (
      <>
        <svg className="h-2.5 w-2.5" viewBox="0 0 10 10" aria-hidden>
          <path
            d={sube ? "M5 1.5 9 8.5H1z" : "M5 8.5 1 1.5h8z"}
            fill="currentColor"
          />
        </svg>
        {sube ? "+" : ""}
        {variacionPct}%
      </>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5">
      <span
        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-extrabold ${clase}`}
      >
        {contenido}
      </span>
      {etiqueta && (
        <span className="text-[10px] font-medium text-voxly-muted">
          {etiqueta}
        </span>
      )}
    </span>
  );
}

/* --------------------------------------------------------------------------
   Mini-gráfico de línea (sin librerías)
   -------------------------------------------------------------------------- */
export function Sparkline({
  valores,
  color,
  ariaLabel
}: {
  readonly valores: readonly number[];
  readonly color: string;
  readonly ariaLabel: string;
}) {
  const gradId = useId().replace(/:/g, "");
  if (valores.length < 2) return null;

  const w = 120;
  const h = 34;
  const pad = 3;
  const max = Math.max(...valores);
  const min = Math.min(...valores);
  const rango = max - min || 1;
  const puntos = valores.map((v, i) => {
    const x = pad + (i * (w - pad * 2)) / (valores.length - 1);
    const y = max === min ? h / 2 : h - pad - ((v - min) / rango) * (h - pad * 2);
    return [x, y] as const;
  });
  const linea = puntos
    .map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`)
    .join(" ");
  const ultimo = puntos[puntos.length - 1];
  const primero = puntos[0];
  const area =
    ultimo && primero
      ? `${linea} L${ultimo[0].toFixed(1)} ${h} L${primero[0].toFixed(1)} ${h} Z`
      : "";

  return (
    <svg
      className="h-9 w-full"
      viewBox={`0 0 ${w} ${h}`}
      preserveAspectRatio="none"
      role="img"
      aria-label={ariaLabel}
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity={0.28} />
          <stop offset="100%" stopColor={color} stopOpacity={0} />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#${gradId})`} />
      <path
        d={linea}
        fill="none"
        stroke={color}
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
      {ultimo && (
        <circle cx={ultimo[0]} cy={ultimo[1]} r={2.4} fill={color} />
      )}
    </svg>
  );
}

/* --------------------------------------------------------------------------
   Barra "En vivo ahora"
   -------------------------------------------------------------------------- */
interface EsperandoCajaItem {
  readonly conversacionId: string;
  readonly sucursalId: string;
  readonly sucursalNombre: string;
  readonly nombreCliente: string | null;
  readonly telefono: string;
  readonly desde: string;
}

interface EnVivoData {
  readonly generadoEn: string;
  readonly selectedSucursalId: string;
  readonly chatsActivos: number;
  readonly llamadasEnCurso: number;
  readonly llamadasMaximas: number;
  readonly planIncluyeVoz: boolean;
  readonly pedidosEnCocina: number;
  readonly pedidosNuevos: number;
  readonly reservasProximas2h: number;
  readonly esperandoCajaTotal: number;
  readonly esperandoCaja: readonly EsperandoCajaItem[];
}

function haceCuanto(iso: string, ahora: number): string {
  const min = Math.max(0, Math.round((ahora - new Date(iso).getTime()) / 60000));
  if (min < 1) return "recién";
  if (min < 60) return `hace ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `hace ${h} h ${min % 60} min`;
  const d = Math.floor(h / 24);
  return d === 1 ? "hace 1 día" : `hace ${d} días`;
}

function LiveStat({
  icon,
  valor,
  etiqueta,
  alerta
}: {
  readonly icon: React.ReactNode;
  readonly valor: React.ReactNode;
  readonly etiqueta: string;
  readonly alerta?: boolean;
}) {
  return (
    <div className="flex min-w-[124px] items-center gap-2.5">
      <span
        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
          alerta ? "bg-amber-400/20 text-amber-300" : "bg-white/10 text-slate-200"
        }`}
      >
        {icon}
      </span>
      <div className="leading-tight">
        <span
          className={`block font-mono text-base font-extrabold ${
            alerta ? "text-amber-300" : "text-white"
          }`}
        >
          {valor}
        </span>
        <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-400">
          {etiqueta}
        </span>
      </div>
    </div>
  );
}

const svgBase = {
  className: "h-4 w-4",
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true
};

function IconChat() {
  return (
    <svg {...svgBase}>
      <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
    </svg>
  );
}
function IconPhone() {
  return (
    <svg {...svgBase}>
      <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
    </svg>
  );
}
function IconFlame() {
  return (
    <svg {...svgBase}>
      <path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.07-2.14-.22-4.05 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.15.43-2.29 1-3a2.5 2.5 0 0 0 2.5 2.5z" />
    </svg>
  );
}
function IconCalendar() {
  return (
    <svg {...svgBase}>
      <rect x="3" y="4" width="18" height="18" rx="2" />
      <path d="M16 2v4M8 2v4M3 10h18" />
    </svg>
  );
}
function IconUserAlert() {
  return (
    <svg {...svgBase}>
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M20 8v4M20 16h.01" />
    </svg>
  );
}
function IconExternal() {
  return (
    <svg {...svgBase} className="h-3.5 w-3.5">
      <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
      <path d="M15 3h6v6M10 14 21 3" />
    </svg>
  );
}

export function WhatsAppChatButton({
  telefono,
  textoInicial,
  compacto
}: {
  readonly telefono: string | null | undefined;
  readonly textoInicial?: string;
  readonly compacto?: boolean;
}) {
  const href = construirEnlaceChatWhatsApp(telefono, textoInicial);
  if (!href) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      title={AYUDA_ENLACE_WHATSAPP}
      className={`inline-flex items-center gap-1.5 rounded-xl bg-[#25D366] font-extrabold text-slate-950 shadow-sm transition hover:bg-[#20bd5a] active:scale-[0.98] ${
        compacto ? "min-h-[32px] px-2.5 py-1 text-[11px]" : "min-h-[42px] px-3.5 py-2 text-xs"
      }`}
    >
      <svg
        className={compacto ? "h-3.5 w-3.5" : "h-4 w-4"}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
      >
        <path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z" />
      </svg>
      Abrir en WhatsApp
      <IconExternal />
    </a>
  );
}

export function LiveNowBar({ sucursalId }: { readonly sucursalId: string }) {
  const [data, setData] = useState<EnVivoData | null>(null);
  const [ahora, setAhora] = useState(() => Date.now());

  const cargar = useCallback(async () => {
    try {
      const res = await fetch(
        `${API_BASE_URL}/tenant/en-vivo?sucursalId=${encodeURIComponent(sucursalId)}`,
        { credentials: "include" }
      );
      if (!res.ok) return;
      const json = (await res.json()) as { data: EnVivoData };
      setData(json.data);
      setAhora(Date.now());
    } catch {
      // Silencioso: la barra es informativa
    }
  }, [sucursalId]);

  // Respaldo por consulta periódica (y única fuente con "Todas las sucursales")
  useEffect(() => {
    void cargar();
    const intervalo = window.setInterval(
      () => void cargar(),
      sucursalId === "ALL" ? 20000 : 30000
    );
    return () => window.clearInterval(intervalo);
  }, [cargar, sucursalId]);

  // Tiempo real por sala de sucursal (SSE)
  useEffect(() => {
    if (!sucursalId || sucursalId === "ALL") return;
    let timer: number | null = null;
    const refrescar = () => {
      if (timer !== null) return;
      timer = window.setTimeout(() => {
        timer = null;
        void cargar();
      }, 700);
    };
    const es = new EventSource(
      `${API_BASE_URL}/operacion/realtime/stream?sucursalId=${encodeURIComponent(sucursalId)}`,
      { withCredentials: true }
    );
    for (const evento of [
      "chat:mensaje_nuevo",
      "chat:estado_actualizado",
      "chat:alerta_humana",
      "pedido:nuevo",
      "pedido:actualizado",
      "pedido:cancelado_en_cocina",
      "llamada:actualizada",
      "llamada:concurrencia"
    ]) {
      es.addEventListener(evento, refrescar);
    }
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      es.close();
    };
  }, [cargar, sucursalId]);

  if (!data) {
    return (
      <section
        data-tour="en-vivo"
        className="flex items-center gap-2.5 rounded-2xl border border-white/10 bg-[#0B1220] px-4 py-5 text-white shadow-sm"
        aria-label="Actividad en vivo"
      >
        <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-slate-500" />
        <span className="text-xs font-extrabold uppercase tracking-wider text-slate-400">
          En vivo ahora · conectando
        </span>
      </section>
    );
  }

  const branchSuffix = (id: string) => `sucursalId=${encodeURIComponent(id)}`;

  return (
    <section
      data-tour="en-vivo"
      className="voxly-widget overflow-hidden rounded-2xl border border-white/10 bg-[#0B1220] text-white shadow-sm"
      style={{ animationDelay: "20ms" }}
      aria-label="Actividad en vivo"
    >
      <div className="flex flex-col gap-4 p-4 lg:flex-row lg:items-center">
        <div className="flex shrink-0 items-center gap-2.5 lg:pr-4">
          <span className="relative flex h-2.5 w-2.5">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-70" />
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-400" />
          </span>
          <span className="text-xs font-extrabold uppercase tracking-wider text-emerald-300">
            En vivo ahora
          </span>
        </div>

        <div className="grid flex-1 grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3 xl:grid-cols-5">
          <LiveStat icon={<IconChat />} valor={data.chatsActivos} etiqueta="Chats activos" />
          {data.planIncluyeVoz ? (
            <LiveStat
              icon={<IconPhone />}
              valor={
                <>
                  {data.llamadasEnCurso}
                  <span className="text-xs font-bold text-slate-400">
                    {" "}
                    / {data.llamadasMaximas}
                  </span>
                </>
              }
              etiqueta="Llamadas en curso"
            />
          ) : (
            <LiveStat icon={<IconPhone />} valor="—" etiqueta="Llamadas (plan Plus)" />
          )}
          <LiveStat
            icon={<IconFlame />}
            valor={
              <>
                {data.pedidosEnCocina}
                {data.pedidosNuevos > 0 && (
                  <span className="text-xs font-bold text-slate-400">
                    {" "}
                    +{data.pedidosNuevos} nuevos
                  </span>
                )}
              </>
            }
            etiqueta="En cocina"
          />
          <LiveStat
            icon={<IconCalendar />}
            valor={data.reservasProximas2h}
            etiqueta="Reservas próx. 2 h"
          />
          <LiveStat
            icon={<IconUserAlert />}
            valor={data.esperandoCajaTotal}
            etiqueta="Esperan a la caja"
            alerta={data.esperandoCajaTotal > 0}
          />
        </div>
      </div>

      {data.esperandoCaja.length > 0 && (
        <div className="border-t border-white/10 bg-white/[0.03] px-4 py-3">
          <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-amber-300">
            Clientes que pidieron hablar con una persona
          </p>
          <ul className="space-y-2">
            {data.esperandoCaja.map((c) => (
              <li
                key={c.conversacionId}
                className="flex flex-col gap-2 rounded-xl border border-white/10 bg-[#0F172A] px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-white">
                    {c.nombreCliente ?? `+${c.telefono}`}
                  </p>
                  <p className="text-[11px] text-slate-400">
                    {c.nombreCliente && (
                      <span className="font-mono">+{c.telefono} · </span>
                    )}
                    {haceCuanto(c.desde, ahora)}
                    {data.selectedSucursalId === "ALL" && ` · ${c.sucursalNombre}`}
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <Link
                    href={`/dashboard/chats?${branchSuffix(c.sucursalId)}&conversacionId=${encodeURIComponent(c.conversacionId)}`}
                    className="inline-flex min-h-[32px] items-center gap-1.5 rounded-xl border border-white/15 px-2.5 py-1 text-[11px] font-bold text-slate-200 transition hover:border-white/35"
                  >
                    <IconChat />
                    Ver en Voxly
                  </Link>
                  <WhatsAppChatButton telefono={c.telefono} compacto />
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

/* --------------------------------------------------------------------------
   Platos más vendidos (solo platos del menú)
   -------------------------------------------------------------------------- */
export interface PlatoMasVendidoDto {
  readonly nombre: string;
  readonly unidades: number;
  readonly ingresosGs: number;
}

export function TopDishesCard({
  platos,
  periodLabel,
  menuHref
}: {
  readonly platos: readonly PlatoMasVendidoDto[];
  readonly periodLabel: string;
  readonly menuHref: string;
}) {
  const max = Math.max(1, ...platos.map((p) => p.unidades));
  return (
    <article
      className="voxly-widget flex flex-col rounded-2xl border border-voxly-border bg-voxly-surface p-6 shadow-sm"
      style={{ animationDelay: "200ms" }}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-voxly-text">
            Platos más vendidos
          </h2>
          <p className="mt-1 text-xs text-voxly-muted">
            {periodLabel} · solo platos activos del menú
          </p>
        </div>
        <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#2EE6D6]/15 text-[#0BA5A0]">
          <svg {...svgBase}>
            <path d="M3 3v18h18" />
            <path d="M7 15h3v3H7zM12 10h3v8h-3zM17 6h3v12h-3z" />
          </svg>
        </span>
      </div>

      {platos.length === 0 ? (
        <div className="mt-5 flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-voxly-border p-6 text-center">
          <p className="text-sm font-bold text-voxly-text">
            Todavía no hay ventas en este período
          </p>
          <p className="mt-1 text-xs text-voxly-muted">
            Acá vas a ver los 5 platos que más salen, tomados de tu menú.
          </p>
          <Link
            href={menuHref}
            className="mt-3 text-xs font-bold text-[#007BFF] hover:underline"
          >
            Revisar el menú
          </Link>
        </div>
      ) : (
        <ol className="mt-5 space-y-3.5">
          {platos.map((p, i) => (
            <li key={`${p.nombre}-${i}`}>
              <div className="flex items-baseline justify-between gap-3 text-xs">
                <span className="flex min-w-0 items-center gap-2">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-voxly-elevated font-mono text-[10px] font-bold text-voxly-muted">
                    {i + 1}
                  </span>
                  <span className="truncate font-bold text-voxly-text">
                    {p.nombre}
                  </span>
                </span>
                <span className="shrink-0 font-mono text-voxly-muted">
                  <strong className="text-voxly-text">{p.unidades}</strong> u ·{" "}
                  {formatGuaranies(p.ingresosGs)}
                </span>
              </div>
              <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-voxly-elevated">
                <div
                  className="h-full rounded-full transition-all duration-500"
                  style={{
                    width: `${Math.max(6, Math.round((p.unidades / max) * 100))}%`,
                    background: VOXLY_LOGO_GRADIENT,
                    opacity: i === 0 ? 1 : 0.6
                  }}
                />
              </div>
            </li>
          ))}
        </ol>
      )}
    </article>
  );
}

/* --------------------------------------------------------------------------
   Guía para clientes nuevos
   -------------------------------------------------------------------------- */
export interface OnboardingDto {
  readonly menuCargado: boolean;
  readonly horariosConfigurados: boolean;
  readonly whatsappConectado: boolean;
  readonly planIncluyeVoz: boolean;
  readonly vozElegida: boolean;
}

export function OnboardingCard({
  onboarding,
  organizacionId,
  branchQuery
}: {
  readonly onboarding: OnboardingDto;
  readonly organizacionId: string;
  readonly branchQuery: string;
}) {
  const storageKey = `voxly:guia-inicio-oculta:${organizacionId}`;
  const [oculta, setOculta] = useState(true);

  useEffect(() => {
    try {
      setOculta(window.localStorage.getItem(storageKey) === "1");
    } catch {
      setOculta(false);
    }
  }, [storageKey]);

  const conParam = (base: string, extra?: string) => {
    const qs = branchQuery.startsWith("?") ? branchQuery.slice(1) : branchQuery;
    const partes = [qs, extra].filter(Boolean).join("&");
    return partes ? `${base}?${partes}` : base;
  };

  const pasos = [
    {
      id: "menu",
      hecho: onboarding.menuCargado,
      titulo: "Cargá tu menú",
      detalle: "Los platos y precios que el bot ofrece a tus clientes.",
      href: conParam("/dashboard/menu"),
      accion: "Ir al menú"
    },
    {
      id: "horarios",
      hecho: onboarding.horariosConfigurados,
      titulo: "Configurá tus horarios",
      detalle: "Así el bot sabe cuándo tomar pedidos y reservas.",
      href: `${conParam("/dashboard/configuracion")}#horarios`,
      accion: "Configurar"
    },
    {
      id: "whatsapp",
      hecho: onboarding.whatsappConectado,
      titulo: "Conectá tu WhatsApp",
      detalle: "Escaneá el código QR con el celular del restaurante.",
      href: conParam("/dashboard/bots"),
      accion: "Conectar"
    },
    ...(onboarding.planIncluyeVoz
      ? [
          {
            id: "voz",
            hecho: onboarding.vozElegida,
            titulo: "Elegí la voz del bot",
            detalle: "Escuchá las voces y elegí el tono: alegre, normal o serio.",
            href: conParam("/dashboard/bots", "tab=VOZ"),
            accion: "Elegir voz"
          }
        ]
      : [])
  ];

  const hechos = pasos.filter((p) => p.hecho).length;
  if (oculta || hechos === pasos.length) return null;
  const pct = Math.round((hechos / pasos.length) * 100);

  return (
    <section
      className="voxly-widget rounded-2xl border border-[#007BFF]/30 bg-voxly-surface p-5 shadow-sm"
      style={{ animationDelay: "40ms" }}
    >
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
        <div>
          <h2 className="text-base font-bold text-voxly-text">
            Dejá tu restaurante listo para atender
          </h2>
          <p className="mt-1 text-xs text-voxly-muted">
            {hechos} de {pasos.length} pasos completos. Esta guía desaparece
            sola cuando termines.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setOculta(true);
            try {
              window.localStorage.setItem(storageKey, "1");
            } catch {
              // sin almacenamiento local: solo se oculta en esta visita
            }
          }}
          className="inline-flex items-center gap-1 self-start rounded-lg px-2 py-1 text-[11px] font-bold text-voxly-muted transition hover:bg-voxly-elevated hover:text-voxly-text"
        >
          <svg {...svgBase} className="h-3.5 w-3.5">
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
          Ocultar guía
        </button>
      </div>

      <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-voxly-elevated">
        <div
          className="h-full rounded-full bg-[#007BFF] transition-all duration-500"
          style={{ width: `${pct}%` }}
        />
      </div>

      <ol className={`mt-4 grid gap-3 sm:grid-cols-2 ${pasos.length === 4 ? "xl:grid-cols-4" : "xl:grid-cols-3"}`}>
        {pasos.map((p, i) => (
          <li
            key={p.id}
            className={`flex flex-col justify-between rounded-xl border p-3.5 ${
              p.hecho
                ? "border-emerald-500/30 bg-emerald-500/[0.06]"
                : "border-voxly-border bg-voxly-elevated"
            }`}
          >
            <div className="flex items-start gap-2.5">
              <span
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-extrabold ${
                  p.hecho
                    ? "bg-emerald-500 text-white"
                    : "border border-voxly-border bg-voxly-surface text-voxly-muted"
                }`}
              >
                {p.hecho ? (
                  <svg {...svgBase} className="h-3.5 w-3.5" strokeWidth={3}>
                    <path d="M20 6 9 17l-5-5" />
                  </svg>
                ) : (
                  i + 1
                )}
              </span>
              <div>
                <p
                  className={`text-xs font-bold ${
                    p.hecho ? "text-voxly-muted line-through" : "text-voxly-text"
                  }`}
                >
                  {p.titulo}
                </p>
                <p className="mt-0.5 text-[11px] text-voxly-muted">{p.detalle}</p>
              </div>
            </div>
            {!p.hecho && (
              <Link
                href={p.href}
                className="mt-3 inline-flex items-center gap-1 self-start text-[11px] font-bold text-[#007BFF] hover:underline"
              >
                {p.accion}
                <svg {...svgBase} className="h-3 w-3">
                  <path d="M5 12h14M13 6l6 6-6 6" />
                </svg>
              </Link>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
