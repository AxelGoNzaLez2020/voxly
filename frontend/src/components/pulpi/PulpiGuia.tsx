"use client";

import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { API_BASE_URL } from "../../lib/session";
import { usePanelSession } from "../../lib/panel-session";
import { PulpiFigura } from "./PulpiFigura";
import { PULPI_POSES, type PulpiPose } from "./pulpi-poses";
import {
  RECORRIDO_COMPLETO,
  buscarObjetivo,
  recorridoDePantalla,
  rectanguloDe,
  type PasoRecorrido,
  type Recorrido
} from "./pulpi-recorridos";

/* ==========================================================================
   Pulpi: la mascota que guía al cliente por el panel.
   - Botón fijo abajo a la derecha con su menú de ayuda.
   - Bienvenida la primera vez, recorrido completo y recorridos por pantalla.
   - Avisos breves con lo que pasa en el local (clientes esperando, pedidos, reservas).
   ========================================================================== */

const VERSION = "v1";
const clave = (uid: string, que: string) => `voxly:pulpi:${VERSION}:${que}:${uid}`;

function leer(k: string): string | null {
  try {
    return window.localStorage.getItem(k);
  } catch {
    return null;
  }
}

function guardar(k: string, v: string): void {
  try {
    window.localStorage.setItem(k, v);
  } catch {
    // Sin almacenamiento local: vale solo para esta visita.
  }
}

function leerLista(k: string): string[] {
  const crudo = leer(k);
  if (!crudo) return [];
  try {
    const valor: unknown = JSON.parse(crudo);
    return Array.isArray(valor) ? valor.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function usePrefiereQuieto(): boolean {
  const [quieto, setQuieto] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const actualizar = () => setQuieto(mq.matches);
    actualizar();
    mq.addEventListener("change", actualizar);
    return () => mq.removeEventListener("change", actualizar);
  }, []);
  return quieto;
}

const limitar = (v: number, min: number, max: number) => Math.min(Math.max(v, min), Math.max(min, max));

/** Alto de una pose para un ancho dado, según su viewBox. */
function altoPose(pose: PulpiPose, ancho: number): number {
  const partes = PULPI_POSES[pose].viewBox.split(/\s+/).map(Number);
  const w = partes[2] ?? 1;
  const h = partes[3] ?? 1;
  return (ancho * h) / w;
}

/* --------------------------------------------------------------------------
   Íconos chicos del menú
   -------------------------------------------------------------------------- */
const trazo = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true
};

function IconoPantalla() {
  return (
    <svg {...trazo} className="h-[18px] w-[18px]">
      <rect x="3" y="4" width="18" height="14" rx="2" />
      <path d="M8 21h8M12 18v3" />
      <circle cx="12" cy="11" r="2.5" />
    </svg>
  );
}
function IconoRecorrido() {
  return (
    <svg {...trazo} className="h-[18px] w-[18px]">
      <path d="M3 12a9 9 0 1 0 3-6.7" />
      <path d="M3 4v5h5" />
      <path d="M12 8v4l3 2" />
    </svg>
  );
}
function IconoPregunta() {
  return (
    <svg {...trazo} className="h-[18px] w-[18px]">
      <circle cx="12" cy="12" r="9" />
      <path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6" />
      <path d="M12 17h.01" />
    </svg>
  );
}
function IconoSoporte() {
  return (
    <svg {...trazo} className="h-[18px] w-[18px]">
      <path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 8.6 8.6 0 0 1-3.8-.9L3 21l1.9-5.2A8.4 8.4 0 1 1 21 11.5z" />
    </svg>
  );
}
function IconoFlecha({ girada = false }: { readonly girada?: boolean }) {
  return (
    <svg {...trazo} className={`h-4 w-4 transition-transform duration-300 ${girada ? "rotate-90" : ""}`}>
      <path d="m9 6 6 6-6 6" />
    </svg>
  );
}
function IconoCerrar() {
  return (
    <svg {...trazo} className="h-4 w-4">
      <path d="M18 6 6 18M6 6l12 12" />
    </svg>
  );
}
function IconoListo() {
  return (
    <svg {...trazo} strokeWidth={3} className="h-3.5 w-3.5">
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

/* --------------------------------------------------------------------------
   Recorrido guiado
   -------------------------------------------------------------------------- */
interface Caja {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

interface Disposicion {
  readonly foco: Caja;
  readonly burbuja: { readonly x: number; readonly y: number; readonly w: number };
  readonly figura: { readonly x: number; readonly y: number; readonly w: number; readonly espejo: boolean };
}

const MARGEN_FOCO = 8;
const ANCHO_BURBUJA = 330;
const ANCHO_FIGURA_LADO = 112;
const ANCHO_FIGURA_ENCIMA = 96;
const SOLAPE_ENCIMA = 26;

function disponer(r: DOMRect, altoBurbuja: number, pose: PulpiPose): Disposicion {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const foco: Caja = {
    x: Math.max(4, r.left - MARGEN_FOCO),
    y: Math.max(4, r.top - MARGEN_FOCO),
    w: Math.min(vw - 8, r.width + MARGEN_FOCO * 2),
    h: Math.min(vh - 8, r.height + MARGEN_FOCO * 2)
  };
  const bh = altoBurbuja;

  // Celular y tablet chica: la burbuja va abajo, a lo ancho, y Pulpi se asoma encima.
  if (vw < 768) {
    const w = vw - 24;
    const y = vh - bh - 12;
    const fw = 84;
    return {
      foco,
      burbuja: { x: 12, y, w },
      figura: { x: 22, y: y - altoPose(pose, fw) + SOLAPE_ENCIMA, w: fw, espejo: false }
    };
  }

  const bw = ANCHO_BURBUJA;
  const centroY = foco.y + foco.h / 2;
  const fwLado = ANCHO_FIGURA_LADO;
  const fhLado = altoPose(pose, fwLado);

  // A la derecha de lo señalado, con Pulpi en el medio mirando hacia allá.
  if (foco.x + foco.w + fwLado + bw + 16 <= vw) {
    return {
      foco,
      burbuja: { x: foco.x + foco.w + fwLado, y: limitar(centroY - bh / 2, 16, vh - bh - 16), w: bw },
      figura: { x: foco.x + foco.w + 2, y: limitar(centroY - fhLado / 2, 8, vh - fhLado - 8), w: fwLado - 6, espejo: true }
    };
  }
  // A la izquierda.
  if (foco.x - fwLado - bw - 16 >= 0) {
    return {
      foco,
      burbuja: { x: foco.x - fwLado - bw, y: limitar(centroY - bh / 2, 16, vh - bh - 16), w: bw },
      figura: { x: foco.x - fwLado + 4, y: limitar(centroY - fhLado / 2, 8, vh - fhLado - 8), w: fwLado - 6, espejo: false }
    };
  }

  const fw = ANCHO_FIGURA_ENCIMA;
  const fh = altoPose(pose, fw);
  const x = limitar(foco.x + foco.w / 2 - bw / 2, 16, vw - bw - 16);
  // Debajo, con Pulpi asomado sobre la burbuja.
  if (foco.y + foco.h + fh - SOLAPE_ENCIMA + 12 + bh + 16 <= vh) {
    const y = foco.y + foco.h + fh - SOLAPE_ENCIMA + 12;
    return { foco, burbuja: { x, y, w: bw }, figura: { x: x + 20, y: y - fh + SOLAPE_ENCIMA, w: fw, espejo: false } };
  }
  // Arriba.
  if (foco.y - bh - 20 - fh + SOLAPE_ENCIMA >= 8) {
    const y = foco.y - bh - 20;
    return { foco, burbuja: { x, y, w: bw }, figura: { x: x + 20, y: y - fh + SOLAPE_ENCIMA, w: fw, espejo: false } };
  }
  // No hay lugar afuera: abajo a la derecha, encima de lo señalado.
  const y = vh - bh - 24;
  const xd = vw - bw - 24;
  return { foco, burbuja: { x: xd, y, w: bw }, figura: { x: xd + 20, y: y - fh + SOLAPE_ENCIMA, w: fw, espejo: false } };
}

function RecorridoGuiado({
  recorrido,
  quieto,
  onTerminar,
  onCerrar
}: {
  readonly recorrido: Recorrido;
  readonly quieto: boolean;
  readonly onTerminar: () => void;
  readonly onCerrar: () => void;
}) {
  const [pasos, setPasos] = useState<readonly PasoRecorrido[] | null>(null);
  const [indice, setIndice] = useState(0);
  const [disp, setDisp] = useState<Disposicion | null>(null);
  const [colocada, setColocada] = useState(false);
  const burbujaRef = useRef<HTMLDivElement>(null);
  const siguienteRef = useRef<HTMLButtonElement>(null);
  const ultimaFirma = useRef("");

  // Solo los pasos cuya parte está en esta pantalla (según plan, rol o pestaña).
  useEffect(() => {
    const disponibles = recorrido.pasos.filter((p) => buscarObjetivo(p.objetivo).length > 0);
    if (disponibles.length === 0) {
      onCerrar();
      return;
    }
    setPasos(disponibles);
    setIndice(0);
  }, [recorrido, onCerrar]);

  const paso = pasos?.[indice] ?? null;
  const total = pasos?.length ?? 0;
  const ultimo = indice >= total - 1;

  const ir = useCallback(
    (delta: number) => {
      if (!pasos) return;
      const siguiente = indice + delta;
      if (siguiente >= pasos.length) {
        onTerminar();
        return;
      }
      setIndice(Math.max(0, siguiente));
    },
    [indice, pasos, onTerminar]
  );

  // Traer la parte señalada a la vista, solo si no se ve entera.
  useEffect(() => {
    if (!paso) return;
    const el = buscarObjetivo(paso.objetivo)[0];
    if (!el) return;
    const r = el.getBoundingClientRect();
    const vh = window.innerHeight;
    const movil = window.innerWidth < 768;
    const reservaAbajo = movil ? (burbujaRef.current?.offsetHeight ?? 200) + 110 : 24;
    const reservaArriba = movil ? 70 : 84;
    const seVe = r.top >= reservaArriba && r.bottom <= vh - reservaAbajo;
    if (seVe) return;
    if (getComputedStyle(el).position === "fixed") return;
    const anterior = { top: el.style.scrollMarginTop, bottom: el.style.scrollMarginBottom };
    el.style.scrollMarginTop = `${reservaArriba}px`;
    el.style.scrollMarginBottom = `${reservaAbajo}px`;
    const cabe = r.height < vh - reservaArriba - reservaAbajo;
    el.scrollIntoView({
      block: movil || !cabe ? "start" : "center",
      inline: "center",
      behavior: quieto ? "auto" : "smooth"
    });
    const t = window.setTimeout(() => {
      el.style.scrollMarginTop = anterior.top;
      el.style.scrollMarginBottom = anterior.bottom;
    }, 900);
    return () => window.clearTimeout(t);
  }, [paso, quieto]);

  // Seguir la parte señalada en cada cuadro (scroll, cambios de tamaño, contenido que carga).
  useLayoutEffect(() => {
    if (!paso) return;
    let cuadro = 0;
    const medir = () => {
      const rect = rectanguloDe(buscarObjetivo(paso.objetivo));
      const bh = burbujaRef.current?.offsetHeight ?? 190;
      if (rect) {
        const firma = [rect.left, rect.top, rect.width, rect.height, bh, window.innerWidth, window.innerHeight]
          .map((n) => Math.round(n))
          .join(",");
        if (firma !== ultimaFirma.current) {
          ultimaFirma.current = firma;
          setDisp(disponer(rect, bh, paso.pose));
        }
      }
      cuadro = window.requestAnimationFrame(medir);
    };
    medir();
    return () => window.cancelAnimationFrame(cuadro);
  }, [paso]);

  // Teclado: flechas para moverse, Escape para salir.
  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCerrar();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        ir(1);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        ir(-1);
      }
    };
    window.addEventListener("keydown", alTeclear);
    return () => window.removeEventListener("keydown", alTeclear);
  }, [ir, onCerrar]);

  useEffect(() => {
    siguienteRef.current?.focus({ preventScroll: true });
  }, [indice, pasos]);

  // La primera vez aparece en su lugar; desde ahí, cada cambio de paso se anima.
  useEffect(() => {
    if (!disp || colocada) return;
    const c = window.requestAnimationFrame(() => setColocada(true));
    return () => window.cancelAnimationFrame(c);
  }, [disp, colocada]);

  if (!paso) return null;
  const pct = Math.round(((indice + 1) / Math.max(1, total)) * 100);
  const lista = disp !== null;

  return (
    <div className="no-print">
      <div className="pulpi-capa" aria-hidden="true" />
      {disp && (
        <div
          className={`pulpi-foco ${colocada ? "" : "pulpi-sin-transicion"}`}
          style={{ left: disp.foco.x, top: disp.foco.y, width: disp.foco.w, height: disp.foco.h }}
          aria-hidden="true"
        />
      )}

      {disp && (
        <div
          className={`pulpi-figura ${colocada ? "" : "pulpi-sin-transicion"}`}
          style={{
            transform: `translate3d(${disp.figura.x}px, ${disp.figura.y}px, 0)`,
            width: disp.figura.w
          }}
          aria-hidden="true"
        >
          <div key={paso.id} className="pulpi-salto">
            <PulpiFigura pose={paso.pose} espejo={disp.figura.espejo} className="pulpi-anima" />
          </div>
        </div>
      )}

      <div
        ref={burbujaRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="pulpi-paso-titulo"
        aria-describedby="pulpi-paso-texto"
        className={`pulpi-burbuja ${lista ? "" : "pulpi-burbuja--midiendo"} ${colocada ? "" : "pulpi-sin-transicion"}`}
        style={
          disp
            ? { transform: `translate3d(${disp.burbuja.x}px, ${disp.burbuja.y}px, 0)`, width: disp.burbuja.w }
            : { width: ANCHO_BURBUJA }
        }
      >
        <div className="flex items-center justify-between gap-3">
          <span className="pulpi-etiqueta">
            {indice + 1} de {total} · {recorrido.nombre}
          </span>
          <button type="button" onClick={onCerrar} className="pulpi-x" aria-label="Salir del recorrido">
            <IconoCerrar />
          </button>
        </div>
        <div key={paso.id} className="pulpi-burbuja__contenido" aria-live="polite">
          <h3 id="pulpi-paso-titulo" className="pulpi-titulo">
            {paso.titulo}
          </h3>
          <p id="pulpi-paso-texto" className="pulpi-texto">
            {paso.texto}
          </p>
        </div>
        <div className="pulpi-barra" aria-hidden="true">
          <span style={{ width: `${pct}%` }} />
        </div>
        <div className="mt-3 flex items-center justify-end gap-2">
          {indice > 0 && (
            <button type="button" onClick={() => ir(-1)} className="pulpi-btn pulpi-btn--sec">
              Atrás
            </button>
          )}
          <button ref={siguienteRef} type="button" onClick={() => ir(1)} className="pulpi-btn pulpi-btn--principal">
            {ultimo ? "Terminar" : "Siguiente"}
          </button>
        </div>
      </div>
    </div>
  );
}

/* --------------------------------------------------------------------------
   Bienvenida y cierre
   -------------------------------------------------------------------------- */
function Bienvenida({
  nombre,
  onEmpezar,
  onLuego
}: {
  readonly nombre: string;
  readonly onEmpezar: () => void;
  readonly onLuego: () => void;
}) {
  const botonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    botonRef.current?.focus({ preventScroll: true });
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key === "Escape") onLuego();
    };
    window.addEventListener("keydown", alTeclear);
    return () => window.removeEventListener("keydown", alTeclear);
  }, [onLuego]);

  return (
    <div className="pulpi-modal-capa no-print">
      <div role="dialog" aria-modal="true" aria-labelledby="pulpi-hola" className="pulpi-modal">
        <div className="pulpi-modal__figura" aria-hidden="true">
          <PulpiFigura pose="saluda" className="pulpi-anima" />
        </div>
        <p className="pulpi-etiqueta">Bienvenido a Voxly</p>
        <h2 id="pulpi-hola" className="pulpi-modal__titulo">
          ¡Hola{nombre ? `, ${nombre}` : ""}! Soy Pulpi
        </h2>
        <p className="pulpi-texto">Te muestro el panel en un minuto.</p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <button ref={botonRef} type="button" onClick={onEmpezar} className="pulpi-btn pulpi-btn--principal">
            Mostrame
          </button>
          <button type="button" onClick={onLuego} className="pulpi-btn pulpi-btn--sec">
            Ahora no
          </button>
        </div>
        <p className="pulpi-nota">Si querés verlo después, tocame abajo a la derecha.</p>
      </div>
    </div>
  );
}

interface EstadoInicio {
  readonly menuCargado: boolean;
  readonly horariosConfigurados: boolean;
  readonly whatsappConectado: boolean;
  readonly planIncluyeVoz: boolean;
  readonly vozElegida: boolean;
}

type PasoInicio = "menu" | "horarios" | "whatsapp" | "voz";

/** Por qué aparece Pulpi festejando: terminó el recorrido, completó pasos o completó todo. */
type MotivoFinal =
  | { readonly tipo: "recorrido" }
  | { readonly tipo: "paso"; readonly nuevos: readonly PasoInicio[]; readonly inicio: EstadoInicio }
  | { readonly tipo: "todo"; readonly nuevos: readonly PasoInicio[]; readonly inicio: EstadoInicio };

const LOGRO: Record<PasoInicio, string> = {
  menu: "¡Bien! Ya cargaste tu carta",
  horarios: "¡Bien! Ya pusiste tus horarios",
  whatsapp: "¡Bien! Ya conectaste tu WhatsApp",
  voz: "¡Bien! Ya elegiste la voz"
};

function pasosHechos(i: EstadoInicio): Record<PasoInicio, boolean> {
  return { menu: i.menuCargado, horarios: i.horariosConfigurados, whatsapp: i.whatsappConectado, voz: i.vozElegida };
}

function pasosDelPlan(i: EstadoInicio): readonly PasoInicio[] {
  return i.planIncluyeVoz ? ["menu", "horarios", "whatsapp", "voz"] : ["menu", "horarios", "whatsapp"];
}

function Final({
  sucursalId,
  conParam,
  motivo,
  onCerrar
}: {
  readonly sucursalId: string;
  readonly conParam: (base: string, extra?: string) => string;
  readonly motivo: MotivoFinal;
  readonly onCerrar: () => void;
}) {
  const precargado = motivo.tipo === "recorrido" ? null : motivo.inicio;
  const nuevos: readonly PasoInicio[] = motivo.tipo === "recorrido" ? [] : motivo.nuevos;
  const [inicio, setInicio] = useState<EstadoInicio | null>(precargado);
  const [cargando, setCargando] = useState(precargado === null);
  const botonRef = useRef<HTMLAnchorElement & HTMLButtonElement>(null);

  useEffect(() => {
    if (precargado) return;
    let vivo = true;
    void (async () => {
      try {
        const res = await fetch(
          `${API_BASE_URL}/tenant/dashboard-summary?sucursalId=${encodeURIComponent(sucursalId || "ALL")}&periodo=HOY`,
          { credentials: "include" }
        );
        if (!res.ok) return;
        const json = (await res.json()) as { dashboard?: { onboarding?: EstadoInicio; user?: { rol?: string } } };
        if (vivo && json.dashboard?.onboarding && json.dashboard.user?.rol === "DUENO") {
          setInicio(json.dashboard.onboarding);
        }
      } catch {
        // Sin datos: se muestra solo el festejo.
      } finally {
        if (vivo) setCargando(false);
      }
    })();
    return () => {
      vivo = false;
    };
  }, [sucursalId, precargado]);

  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCerrar();
    };
    window.addEventListener("keydown", alTeclear);
    return () => window.removeEventListener("keydown", alTeclear);
  }, [onCerrar]);

  const pendientes: readonly { readonly id: PasoInicio; readonly hecho: boolean; readonly texto: string; readonly href: string; readonly accion: string }[] = inicio
    ? [
        { id: "menu" as const, hecho: inicio.menuCargado, texto: "Cargar tu carta", href: conParam("/dashboard/menu"), accion: "Cargar mi carta" },
        { id: "horarios" as const, hecho: inicio.horariosConfigurados, texto: "Poner tus horarios", href: `${conParam("/dashboard/configuracion")}#horarios`, accion: "Poner horarios" },
        { id: "whatsapp" as const, hecho: inicio.whatsappConectado, texto: "Conectar tu WhatsApp", href: conParam("/dashboard/bots"), accion: "Conectar WhatsApp" },
        ...(inicio.planIncluyeVoz
          ? [{ id: "voz" as const, hecho: inicio.vozElegida, texto: "Elegir la voz", href: conParam("/dashboard/bots", "tab=VOZ"), accion: "Elegir la voz" }]
          : [])
      ]
    : [];
  const proximo = pendientes.find((p) => !p.hecho) ?? null;

  useEffect(() => {
    if (!cargando) botonRef.current?.focus({ preventScroll: true });
  }, [cargando]);

  return (
    <div className="pulpi-modal-capa no-print">
      <div role="dialog" aria-modal="true" aria-labelledby="pulpi-listo" className="pulpi-modal">
        <div className="pulpi-confeti" aria-hidden="true">
          {Array.from({ length: 16 }, (_, i) => (
            <i key={i} style={{ "--i": i } as React.CSSProperties} />
          ))}
        </div>
        <div className="pulpi-modal__figura pulpi-modal__figura--festeja" aria-hidden="true">
          <PulpiFigura pose="hola" className="pulpi-anima" />
        </div>
        <p className="pulpi-etiqueta">
          {motivo.tipo === "recorrido" ? "Recorrido terminado" : motivo.tipo === "todo" ? "Todo listo" : "Paso completado"}
        </p>
        <h2 id="pulpi-listo" className="pulpi-modal__titulo">
          {motivo.tipo === "recorrido"
            ? "¡Listo, ya conocés el panel!"
            : motivo.tipo === "todo"
              ? "¡Voxly ya está listo para atender!"
              : LOGRO[nuevos[nuevos.length - 1] ?? "menu"]}
        </h2>
        {inicio && (
          <p className="pulpi-texto">
            {proximo
              ? motivo.tipo === "paso"
                ? "Seguimos con lo que falta:"
                : "Te falta poco para que Voxly empiece a atender:"
              : motivo.tipo === "todo"
                ? "Completaste todos los pasos. Ya atiende tus mensajes y llamadas."
                : "Tu local ya está listo para atender."}
          </p>
        )}

        <ul className="pulpi-checklist">
          {motivo.tipo === "recorrido" && (
            <li className="is-hecho" style={{ animationDelay: "120ms" }}>
              <span className="pulpi-check">
                <IconoListo />
              </span>
              Conocer el panel
            </li>
          )}
          {pendientes.map((p, i) => (
            <li
              key={p.id}
              className={`${p.hecho ? "is-hecho" : ""} ${nuevos.includes(p.id) ? "is-nuevo" : ""}`}
              style={{ animationDelay: `${200 + i * 80}ms` }}
            >
              <span className="pulpi-check">{p.hecho ? <IconoListo /> : i + (motivo.tipo === "recorrido" ? 2 : 1)}</span>
              {p.texto}
            </li>
          ))}
          {cargando && <li className="pulpi-checklist__cargando" aria-hidden="true" />}
        </ul>

        <div className="mt-5 flex flex-wrap justify-center gap-2">
          {proximo ? (
            <>
              <Link ref={botonRef} href={proximo.href} onClick={onCerrar} className="pulpi-btn pulpi-btn--principal">
                {proximo.accion}
              </Link>
              <button type="button" onClick={onCerrar} className="pulpi-btn pulpi-btn--sec">
                Después
              </button>
            </>
          ) : (
            <button ref={botonRef} type="button" onClick={onCerrar} className="pulpi-btn pulpi-btn--principal">
              ¡Genial!
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/* --------------------------------------------------------------------------
   Avisos de lo que pasa en el local
   -------------------------------------------------------------------------- */
interface EnVivo {
  readonly inicio?: EstadoInicio | null;
  readonly pedidosNuevos: number;
  readonly reservasProximas2h: number;
  readonly esperandoCajaTotal: number;
  readonly esperandoCaja: readonly { readonly nombreCliente?: string | null; readonly telefono?: string }[];
}

interface Aviso {
  readonly id: number;
  readonly titulo: string;
  readonly texto: string;
  readonly href: string;
  readonly accion: string;
  readonly alerta: boolean;
}

// Sobrevive al cambio de pantalla (cada pantalla vuelve a montar el menú lateral).
let ultimoEnVivo: { readonly sucursal: string; readonly datos: EnVivo } | null = null;
let siguienteAvisoId = 1;

/**
 * Cuando el panel guarda algo (carta, horarios, voz…), Pulpi revisa los pasos enseguida en vez de
 * esperar a la próxima consulta. Se envuelve fetch una sola vez y se avisa con un evento.
 */
const EVENTO_REVISAR = "voxly:pulpi-revisar";
let fetchVigilado = false;
function vigilarGuardados(): void {
  if (fetchVigilado || typeof window === "undefined") return;
  fetchVigilado = true;
  const original = window.fetch.bind(window);
  window.fetch = async (entrada: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const res = await original(entrada, init);
    const metodo = (init?.method ?? (entrada instanceof Request ? entrada.method : "GET")).toUpperCase();
    const url = typeof entrada === "string" ? entrada : entrada instanceof URL ? entrada.href : entrada.url;
    if (res.ok && metodo !== "GET" && url.includes(`${API_BASE_URL}/`)) {
      window.dispatchEvent(new Event(EVENTO_REVISAR));
    }
    return res;
  };
}
const DURACION_AVISO = 9000;

function TarjetaAviso({ aviso, onCerrar }: { readonly aviso: Aviso; readonly onCerrar: (id: number) => void }) {
  const [saliendo, setSaliendo] = useState(false);
  const [pausado, setPausado] = useState(false);
  const restante = useRef(DURACION_AVISO);
  const inicio = useRef(Date.now());

  const cerrar = useCallback(() => {
    setSaliendo(true);
    window.setTimeout(() => onCerrar(aviso.id), 260);
  }, [aviso.id, onCerrar]);

  useEffect(() => {
    if (pausado) return;
    inicio.current = Date.now();
    const t = window.setTimeout(cerrar, restante.current);
    return () => {
      window.clearTimeout(t);
      restante.current = Math.max(800, restante.current - (Date.now() - inicio.current));
    };
  }, [pausado, cerrar]);

  return (
    <div
      role="status"
      className={`pulpi-aviso ${aviso.alerta ? "pulpi-aviso--alerta" : ""} ${saliendo ? "is-saliendo" : ""} ${pausado ? "is-pausado" : ""}`}
      onMouseEnter={() => setPausado(true)}
      onMouseLeave={() => setPausado(false)}
      onFocus={() => setPausado(true)}
      onBlur={() => setPausado(false)}
    >
      <span className="pulpi-aviso__cara" aria-hidden="true">
        <PulpiFigura pose="cabeza" className="pulpi-anima" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="pulpi-aviso__titulo">{aviso.titulo}</p>
        <p className="pulpi-aviso__texto">{aviso.texto}</p>
        <Link href={aviso.href} onClick={cerrar} className="pulpi-aviso__accion">
          {aviso.accion}
        </Link>
      </div>
      <button type="button" onClick={cerrar} className="pulpi-aviso__x" aria-label="Cerrar aviso">
        <IconoCerrar />
      </button>
      <span className="pulpi-aviso__tiempo" style={{ animationDuration: `${DURACION_AVISO}ms` }} aria-hidden="true" />
    </div>
  );
}

/* --------------------------------------------------------------------------
   Componente principal
   -------------------------------------------------------------------------- */
const PREGUNTAS: readonly { readonly p: string; readonly r: string }[] = [
  { p: "¿Puedo responder yo un chat?", r: "Sí. En Chats, abrí la conversación y tocá «Pausar IA / Tomar control»." },
  { p: "¿Cómo cambio un precio?", r: "En Carta, editá el plato y guardá. Voxly usa el precio nuevo al instante." },
  { p: "¿Dónde veo lo que vendí hoy?", r: "En Resumen, y con todo el detalle en Reportes." },
  { p: "¿Cómo conecto mi WhatsApp?", r: "En Bots IA: escaneás el código QR con el celular del local." }
];

type Modo = "nada" | "bienvenida" | "recorrido" | "final";

interface Sugerencia {
  readonly texto: string;
  readonly recorrido: Recorrido | null;
}

export function PulpiGuia({
  sucursalId,
  consultaSucursal
}: {
  /** Sucursal elegida en el menú ("ALL" o vacío = todas). */
  readonly sucursalId: string;
  /** "?sucursalId=..." para los enlaces, o vacío. */
  readonly consultaSucursal: string;
}) {
  const sesion = usePanelSession();
  const ruta = usePathname() ?? "/dashboard";
  const quieto = usePrefiereQuieto();
  const uid = sesion?.email ?? "";
  const nombre = (sesion?.nombre ?? "").trim().split(/\s+/)[0] ?? "";

  const [modo, setModo] = useState<Modo>("nada");
  const [recorrido, setRecorrido] = useState<Recorrido | null>(null);
  const [panelAbierto, setPanelAbierto] = useState(false);
  const [verPreguntas, setVerPreguntas] = useState(false);
  const [pregunta, setPregunta] = useState<number | null>(null);
  const [avisosActivos, setAvisosActivos] = useState(true);
  const [avisos, setAvisos] = useState<readonly Aviso[]>([]);
  const [sugerencia, setSugerencia] = useState<Sugerencia | null>(null);
  const [saludando, setSaludando] = useState(false);
  const [escondido, setEscondido] = useState(false);
  const [motivoFinal, setMotivoFinal] = useState<MotivoFinal>({ tipo: "recorrido" });
  const [festejoPendiente, setFestejoPendiente] = useState<MotivoFinal | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const fabRef = useRef<HTMLButtonElement>(null);

  const pantalla = useMemo(() => recorridoDePantalla(ruta), [ruta]);

  const conParam = useCallback(
    (base: string, extra?: string) => {
      const qs = consultaSucursal.startsWith("?") ? consultaSucursal.slice(1) : consultaSucursal;
      const partes = [qs, extra].filter(Boolean).join("&");
      return partes ? `${base}?${partes}` : base;
    },
    [consultaSucursal]
  );

  const marcarPantallaVista = useCallback(
    (id: string) => {
      if (!uid) return;
      const k = clave(uid, "pantallas");
      const vistas = leerLista(k);
      if (!vistas.includes(id)) guardar(k, JSON.stringify([...vistas, id]));
    },
    [uid]
  );

  /** Compara los pasos con lo último que vio Pulpi y festeja los que se completaron. */
  const revisarPasos = useCallback(
    (sucursal: string, inicio: EstadoInicio) => {
      if (!uid) return;
      const k = clave(uid, `inicio:${sucursal}`);
      const ahora = pasosHechos(inicio);
      const previo = leer(k);
      guardar(k, JSON.stringify(ahora));
      let antes: Partial<Record<PasoInicio, boolean>>;
      if (previo) {
        try {
          antes = JSON.parse(previo) as Partial<Record<PasoInicio, boolean>>;
        } catch {
          return;
        }
      } else if (leer(clave(uid, "bienvenida"))) {
        // Ya conocía a Pulpi pero todavía no había nada guardado: festeja lo último que hizo.
        antes = {};
      } else {
        return; // Primera vez: solo se guarda, la bienvenida ya saluda.
      }
      const delPlan = pasosDelPlan(inicio);
      const nuevos = delPlan.filter((p) => ahora[p] && !antes[p]);
      if (nuevos.length === 0) return;
      const todo = delPlan.every((p) => ahora[p]);
      setFestejoPendiente(todo ? { tipo: "todo", nuevos, inicio } : { tipo: "paso", nuevos, inicio });
    },
    [uid]
  );

  const empezar = useCallback(
    (r: Recorrido) => {
      setPanelAbierto(false);
      setSugerencia(null);
      // Los avisos que lleguen durante el recorrido esperan y se muestran al terminar.
      setRecorrido(r);
      setModo("recorrido");
      if (r.id !== RECORRIDO_COMPLETO.id) marcarPantallaVista(r.id);
    },
    [marcarPantallaVista]
  );

  // Preferencias guardadas y bienvenida de la primera vez.
  useEffect(() => {
    if (!uid) return;
    setAvisosActivos(leer(clave(uid, "avisos")) !== "off");
    if (leer(clave(uid, "bienvenida"))) return;
    const t = window.setTimeout(() => setModo((m) => (m === "nada" ? "bienvenida" : m)), 900);
    return () => window.clearTimeout(t);
  }, [uid]);

  // Al entrar por primera vez a una pantalla, Pulpi ofrece mostrarla.
  useEffect(() => {
    if (!uid || !pantalla || modo !== "nada") return;
    if (!leer(clave(uid, "bienvenida"))) return;
    if (leerLista(clave(uid, "pantallas")).includes(pantalla.id)) return;
    const t = window.setTimeout(() => {
      marcarPantallaVista(pantalla.id);
      setSugerencia({ texto: `¿Primera vez en ${pantalla.nombre}? Te la muestro en segundos.`, recorrido: pantalla });
    }, 1400);
    return () => window.clearTimeout(t);
  }, [uid, pantalla, modo, marcarPantallaVista]);

  // La sugerencia se va sola.
  useEffect(() => {
    if (!sugerencia) return;
    setSaludando(true);
    const t1 = window.setTimeout(() => setSaludando(false), 1600);
    const t2 = window.setTimeout(() => setSugerencia(null), sugerencia.recorrido ? 12000 : 5000);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [sugerencia]);

  // Avisos: consulta liviana cada 45 s, solo con la pestaña visible.
  useEffect(() => {
    if (!uid) return;
    const sucursal = sucursalId || "ALL";
    let vivo = true;

    const consultar = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const res = await fetch(`${API_BASE_URL}/tenant/en-vivo?sucursalId=${encodeURIComponent(sucursal)}`, {
          credentials: "include"
        });
        if (!res.ok || !vivo) return;
        const json = (await res.json()) as { data?: EnVivo };
        const datos = json.data;
        if (!datos) return;
        if (datos.inicio) revisarPasos(sucursal, datos.inicio);
        const antes = ultimoEnVivo && ultimoEnVivo.sucursal === sucursal ? ultimoEnVivo.datos : null;
        ultimoEnVivo = { sucursal, datos };
        if (!avisosActivos) return;
        const nuevos: Aviso[] = [];

        if (datos.esperandoCajaTotal > (antes?.esperandoCajaTotal ?? 0)) {
          const c = datos.esperandoCaja[0];
          const quien = c?.nombreCliente || (c?.telefono ? `+${c.telefono}` : "Un cliente");
          nuevos.push({
            id: siguienteAvisoId++,
            titulo: datos.esperandoCajaTotal > 1 ? `${datos.esperandoCajaTotal} clientes quieren hablar con alguien` : "Un cliente quiere hablar con alguien",
            texto: `${quien} pidió atención de una persona.`,
            href: conParam("/dashboard/chats"),
            accion: "Ver el chat",
            alerta: true
          });
        }
        if (antes && datos.pedidosNuevos > antes.pedidosNuevos) {
          const n = datos.pedidosNuevos - antes.pedidosNuevos;
          nuevos.push({
            id: siguienteAvisoId++,
            titulo: n > 1 ? `Entraron ${n} pedidos nuevos` : "Entró un pedido nuevo",
            texto: "Ya está en la caja.",
            href: conParam("/caja"),
            accion: "Abrir la caja",
            alerta: false
          });
        }
        if (antes && datos.reservasProximas2h > antes.reservasProximas2h) {
          nuevos.push({
            id: siguienteAvisoId++,
            titulo:
              datos.reservasProximas2h > 1
                ? `Tenés ${datos.reservasProximas2h} reservas en las próximas 2 horas`
                : "Tenés una reserva en las próximas 2 horas",
            texto: "Fijate que la mesa esté lista.",
            href: conParam("/dashboard/reservas"),
            accion: "Ver reservas",
            alerta: false
          });
        }
        if (nuevos.length > 0) setAvisos((a) => [...nuevos, ...a].slice(0, 3));
      } catch {
        // Los avisos son un extra: si falla la red, no se muestra nada.
      }
    };

    const primera = window.setTimeout(() => void consultar(), 1200);
    const intervalo = window.setInterval(() => void consultar(), 15000);
    // Algo se guardó en el panel: revisa ya (con un respiro para que la base termine de escribir).
    vigilarGuardados();
    let tras: number | undefined;
    const alGuardar = () => {
      window.clearTimeout(tras);
      tras = window.setTimeout(() => void consultar(), 250);
    };
    window.addEventListener(EVENTO_REVISAR, alGuardar);
    // Al volver a la pestaña (por ejemplo, después de escanear el QR), revisa enseguida.
    const alVolver = () => {
      if (document.visibilityState === "visible") void consultar();
    };
    document.addEventListener("visibilitychange", alVolver);
    return () => {
      vivo = false;
      window.clearTimeout(primera);
      window.clearInterval(intervalo);
      document.removeEventListener("visibilitychange", alVolver);
      window.removeEventListener(EVENTO_REVISAR, alGuardar);
      window.clearTimeout(tras);
    };
  }, [uid, avisosActivos, sucursalId, conParam, revisarPasos]);

  // El festejo espera a que no haya otra cosa de Pulpi en pantalla.
  useEffect(() => {
    if (!festejoPendiente || modo !== "nada" || panelAbierto) return;
    const t = window.setTimeout(() => {
      setSugerencia(null);
      setMotivoFinal(festejoPendiente);
      setFestejoPendiente(null);
      setModo("final");
    }, 350);
    return () => window.clearTimeout(t);
  }, [festejoPendiente, modo, panelAbierto]);

  // En pantallas chicas el botón se corre al bajar (no tapa lo de abajo) y vuelve al subir.
  useEffect(() => {
    let ultimoY = window.scrollY;
    const alDesplazar = () => {
      const y = window.scrollY;
      if (window.innerWidth >= 1024) {
        setEscondido(false);
      } else if (y > ultimoY + 8 && y > 120) {
        setEscondido(true);
      } else if (y < ultimoY - 8) {
        setEscondido(false);
      }
      ultimoY = y;
    };
    window.addEventListener("scroll", alDesplazar, { passive: true });
    return () => window.removeEventListener("scroll", alDesplazar);
  }, []);

  // El panel se cierra al tocar afuera o con Escape.
  useEffect(() => {
    if (!panelAbierto) return;
    const alTocar = (e: PointerEvent) => {
      const t = e.target as Node;
      if (panelRef.current?.contains(t) || fabRef.current?.contains(t)) return;
      setPanelAbierto(false);
    };
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setPanelAbierto(false);
        fabRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", alTocar);
    window.addEventListener("keydown", alTeclear);
    const primero = panelRef.current?.querySelector<HTMLElement>("button, a");
    primero?.focus({ preventScroll: true });
    return () => {
      document.removeEventListener("pointerdown", alTocar);
      window.removeEventListener("keydown", alTeclear);
    };
  }, [panelAbierto]);

  const cerrarRecorrido = useCallback(() => {
    setRecorrido(null);
    setModo("nada");
    fabRef.current?.focus({ preventScroll: true });
  }, []);

  const terminarRecorrido = useCallback(() => {
    const r = recorrido;
    setRecorrido(null);
    if (r?.id === RECORRIDO_COMPLETO.id) {
      setMotivoFinal({ tipo: "recorrido" });
      setModo("final");
    } else {
      setModo("nada");
      setSugerencia({ texto: `¡Listo! Ya conocés ${r?.nombre ?? "esta pantalla"}.`, recorrido: null });
    }
  }, [recorrido]);

  const cerrarAviso = useCallback((id: number) => setAvisos((a) => a.filter((x) => x.id !== id)), []);

  const alternarAvisos = () => {
    const nuevo = !avisosActivos;
    setAvisosActivos(nuevo);
    if (uid) guardar(clave(uid, "avisos"), nuevo ? "on" : "off");
    if (!nuevo) setAvisos([]);
  };

  return (
    <>
      {/* Avisos */}
      {modo === "nada" && avisos.length > 0 && (
        <div className="pulpi-avisos no-print" aria-live="polite">
          {avisos.map((a) => (
            <TarjetaAviso key={a.id} aviso={a} onCerrar={cerrarAviso} />
          ))}
        </div>
      )}

      {/* Sugerencia junto al botón */}
      {modo === "nada" && sugerencia && !panelAbierto && (
        <div className="pulpi-sugerencia no-print" role="status">
          <p className="pulpi-sugerencia__texto">{sugerencia.texto}</p>
          {sugerencia.recorrido && (
            <div className="mt-2.5 flex gap-2">
              <button
                type="button"
                onClick={() => sugerencia.recorrido && empezar(sugerencia.recorrido)}
                className="pulpi-btn pulpi-btn--principal pulpi-btn--chico"
              >
                Mostrame
              </button>
              <button type="button" onClick={() => setSugerencia(null)} className="pulpi-btn pulpi-btn--sec pulpi-btn--chico">
                No, gracias
              </button>
            </div>
          )}
        </div>
      )}

      {/* Menú de ayuda */}
      {panelAbierto && (
        <div ref={panelRef} role="dialog" aria-label="Ayuda de Pulpi" className="pulpi-panel no-print">
          <div className="pulpi-panel__cabecera">
            <span className="pulpi-panel__cara" aria-hidden="true">
              <PulpiFigura pose="cabeza" className="pulpi-anima" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[15px] font-bold">Pulpi</p>
              <p className="text-[12.5px] text-voxly-muted">¿En qué te ayudo{nombre ? `, ${nombre}` : ""}?</p>
            </div>
            <button type="button" onClick={() => setPanelAbierto(false)} className="pulpi-x" aria-label="Cerrar ayuda">
              <IconoCerrar />
            </button>
          </div>

          <div className="pulpi-panel__opciones">
            {pantalla && (
              <button type="button" onClick={() => empezar(pantalla)} className="pulpi-opcion pulpi-opcion--destacada" style={{ animationDelay: "40ms" }}>
                <span className="pulpi-opcion__icono">
                  <IconoPantalla />
                </span>
                <span className="pulpi-opcion__textos">
                  <b>Cómo funciona esta pantalla</b>
                  <span>{pantalla.nombre} · {pantalla.pasos.length} pasos</span>
                </span>
                <IconoFlecha />
              </button>
            )}
            <button type="button" onClick={() => empezar(RECORRIDO_COMPLETO)} className="pulpi-opcion" style={{ animationDelay: "90ms" }}>
              <span className="pulpi-opcion__icono">
                <IconoRecorrido />
              </span>
              <span className="pulpi-opcion__textos">
                <b>Ver el recorrido de nuevo</b>
                <span>Todo el panel · 1 minuto</span>
              </span>
              <IconoFlecha />
            </button>
            <button
              type="button"
              onClick={() => setVerPreguntas((v) => !v)}
              aria-expanded={verPreguntas}
              className="pulpi-opcion"
              style={{ animationDelay: "140ms" }}
            >
              <span className="pulpi-opcion__icono">
                <IconoPregunta />
              </span>
              <span className="pulpi-opcion__textos">
                <b>Preguntas rápidas</b>
                <span>Respuestas en una línea</span>
              </span>
              <IconoFlecha girada={verPreguntas} />
            </button>
            {verPreguntas && (
              <ul className="pulpi-preguntas">
                {PREGUNTAS.map((q, i) => (
                  <li key={q.p}>
                    <button
                      type="button"
                      aria-expanded={pregunta === i}
                      onClick={() => setPregunta((x) => (x === i ? null : i))}
                      className="pulpi-pregunta"
                    >
                      {q.p}
                      <span className={`pulpi-pregunta__mas ${pregunta === i ? "is-abierta" : ""}`} aria-hidden="true" />
                    </button>
                    {pregunta === i && <p className="pulpi-respuesta">{q.r}</p>}
                  </li>
                ))}
              </ul>
            )}
            <Link
              href={conParam("/dashboard/soporte")}
              onClick={() => setPanelAbierto(false)}
              className="pulpi-opcion"
              style={{ animationDelay: "190ms" }}
            >
              <span className="pulpi-opcion__icono">
                <IconoSoporte />
              </span>
              <span className="pulpi-opcion__textos">
                <b>Hablar con soporte</b>
                <span>Te respondemos por WhatsApp</span>
              </span>
              <IconoFlecha />
            </Link>
          </div>

          <div className="pulpi-panel__pie">
            <span id="pulpi-avisos-etiqueta">Avisos de Pulpi</span>
            <button
              type="button"
              role="switch"
              aria-checked={avisosActivos}
              aria-labelledby="pulpi-avisos-etiqueta"
              onClick={alternarAvisos}
              className={`pulpi-interruptor ${avisosActivos ? "is-on" : ""}`}
            >
              <span />
            </button>
          </div>
        </div>
      )}

      {/* Botón de Pulpi */}
      <div className={`pulpi-fab-zona no-print ${escondido && !panelAbierto && modo === "nada" ? "is-oculto" : ""}`}>
        {(avisos.length > 0 || sugerencia) && modo === "nada" && <span className="pulpi-fab__onda" aria-hidden="true" />}
        <button
          ref={fabRef}
          type="button"
          data-tour="pulpi"
          onClick={() => {
            setSugerencia(null);
            setPanelAbierto((v) => !v);
          }}
          aria-expanded={panelAbierto}
          aria-label="Ayuda de Pulpi"
          className={`pulpi-fab ${saludando ? "is-saludando" : ""}`}
        >
          <span className="pulpi-fab__cara" aria-hidden="true">
            <PulpiFigura pose="cabeza" className="pulpi-anima" />
          </span>
        </button>
      </div>

      {modo === "bienvenida" && (
        <Bienvenida
          nombre={nombre}
          onEmpezar={() => {
            if (uid) guardar(clave(uid, "bienvenida"), "1");
            if (pantalla) marcarPantallaVista(pantalla.id);
            empezar(RECORRIDO_COMPLETO);
          }}
          onLuego={() => {
            if (uid) guardar(clave(uid, "bienvenida"), "1");
            if (pantalla) marcarPantallaVista(pantalla.id);
            setModo("nada");
            setSugerencia({ texto: "Cuando quieras, tocame y te muestro todo.", recorrido: null });
          }}
        />
      )}

      {modo === "recorrido" && recorrido && (
        <RecorridoGuiado recorrido={recorrido} quieto={quieto} onTerminar={terminarRecorrido} onCerrar={cerrarRecorrido} />
      )}

      {modo === "final" && (
        <Final sucursalId={sucursalId} conParam={conParam} motivo={motivoFinal} onCerrar={() => setModo("nada")} />
      )}
    </>
  );
}
