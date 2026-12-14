"use client";

import { useMemo, useState } from "react";
import { formatGuaranies, formatUsdCents } from "@voxly/logica";
import { API_BASE_URL } from "../lib/session";
import {
  formatDatePy,
  formatPaymentConceptLabel,
  formatPaymentMethodLabel,
  formatPlanLabel
} from "../lib/formatters";

/**
 * HQ → Cobros y pagos.
 * - Cargo: lo que un restaurante debe (mensualidad, cuota de instalación, extras…).
 * - Pago: lo que nos pagó. Un pago puede cubrir varios cargos a la vez.
 */

export interface CargoSaaS {
  readonly id: string;
  readonly organizacionId: string;
  readonly organizacionNombre: string;
  readonly organizacionPlan: string;
  readonly concepto: string;
  readonly periodoMes: string;
  readonly monto: number;
  readonly moneda: string;
  readonly estado: "PENDIENTE" | "PAGADO" | "VENCIDO" | "ANULADO";
  readonly metodoPago: string | null;
  readonly comprobanteRef: string | null;
  readonly fechaVencimiento: string;
  readonly fechaPago: string | null;
  readonly registradoPor: string;
  readonly notas: string | null;
  readonly createdAt: string;
}

interface OrganizacionResumen {
  readonly id: string;
  readonly nombre: string;
  readonly plan: string;
  readonly activo: boolean;
}

type Metodo = "TRANSFERENCIA" | "EFECTIVO" | "TARJETA" | "OTRO";
type Pestana = "por_cobrar" | "recibidos" | "historial";

const METODOS: ReadonlyArray<[Metodo, string]> = [
  ["TRANSFERENCIA", "Transferencia"],
  ["EFECTIVO", "Efectivo"],
  ["TARJETA", "Tarjeta"],
  ["OTRO", "Otro"]
];

const ZONA = "America/Asuncion";

function hoyAsuncion(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: ZONA }).format(new Date());
}

/** Mes (AAAA-MM) de una fecha, en hora de Paraguay. */
function periodoDe(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: ZONA }).format(new Date(iso)).slice(0, 7);
}

function formatMonto(monto: number, moneda: string): string {
  return moneda === "PYG" ? formatGuaranies(monto) : formatUsdCents(monto);
}

/** Suma por moneda: "US$ 529" o "US$ 229 + Gs. 350.000" si hay cargos viejos en guaraníes. */
function formatTotal(cargos: readonly CargoSaaS[]): string {
  const porMoneda = new Map<string, number>();
  for (const c of cargos) porMoneda.set(c.moneda, (porMoneda.get(c.moneda) ?? 0) + c.monto);
  if (porMoneda.size === 0) return formatUsdCents(0);
  return [...porMoneda.entries()]
    .sort(([a], [b]) => (a === "USD" ? -1 : b === "USD" ? 1 : 0))
    .map(([moneda, monto]) => formatMonto(monto, moneda))
    .join(" + ");
}

function estaVencido(c: CargoSaaS): boolean {
  if (c.estado === "VENCIDO") return true;
  return c.estado === "PENDIENTE" && new Date(c.fechaVencimiento).getTime() < Date.now();
}

const esAbierto = (c: CargoSaaS) => c.estado === "PENDIENTE" || c.estado === "VENCIDO";

function nombreMes(periodo: string): string {
  const [y, m] = periodo.split("-").map(Number) as [number, number];
  const nombre = new Intl.DateTimeFormat("es-PY", { month: "long", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, 15)));
  return `${nombre.charAt(0).toUpperCase()}${nombre.slice(1)} ${y}`;
}

function EstadoChip({ cargo }: { readonly cargo: CargoSaaS }) {
  if (cargo.estado === "PAGADO")
    return <span className="rounded-full bg-[#16A34A]/15 px-2.5 py-0.5 text-[10px] font-bold text-[#16A34A]">Pagado</span>;
  if (cargo.estado === "ANULADO")
    return <span className="rounded-full bg-slate-500/20 px-2.5 py-0.5 text-[10px] font-bold text-voxly-muted">Anulado</span>;
  if (estaVencido(cargo))
    return <span className="rounded-full bg-[#DC2626]/15 px-2.5 py-0.5 text-[10px] font-bold text-[#DC2626]">Vencido</span>;
  return <span className="rounded-full bg-[#F59E0B]/15 px-2.5 py-0.5 text-[10px] font-bold text-[#B45309]">Pendiente</span>;
}

function Kpi({ titulo, valor, detalle, tono }: { titulo: string; valor: string; detalle: string; tono: "azul" | "rojo" | "verde" | "neutro" }) {
  const color = { azul: "text-[#007BFF]", rojo: "text-[#DC2626]", verde: "text-[#16A34A]", neutro: "text-voxly-text" }[tono];
  return (
    <div className="voxly-widget rounded-2xl border border-voxly-border bg-voxly-surface p-5 shadow-sm">
      <p className="text-xs font-medium text-voxly-muted">{titulo}</p>
      <p className={`mt-2 text-2xl font-bold ${color}`}>{valor}</p>
      <p className="mt-1 text-[11px] text-voxly-muted">{detalle}</p>
    </div>
  );
}

const claseCampo =
  "mt-1 w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-2 text-xs text-voxly-text";

/* -------------------------------------------------------------------------- */
/* Modal: registrar un pago recibido                                           */
/* -------------------------------------------------------------------------- */

function RegistrarPagoModal({
  organizaciones,
  cargos,
  organizacionInicial,
  onCerrar,
  onRegistrado,
  onAgregarCargo
}: {
  readonly organizaciones: readonly OrganizacionResumen[];
  readonly cargos: readonly CargoSaaS[];
  readonly organizacionInicial: string | null;
  readonly onCerrar: () => void;
  readonly onRegistrado: (mensaje: string) => Promise<void>;
  readonly onAgregarCargo: (organizacionId: string) => void;
}) {
  const abiertosPorOrg = useMemo(() => {
    const m = new Map<string, CargoSaaS[]>();
    for (const c of cargos.filter(esAbierto)) {
      const lista = m.get(c.organizacionId) ?? [];
      lista.push(c);
      m.set(c.organizacionId, lista);
    }
    for (const lista of m.values()) {
      lista.sort((a, b) => a.fechaVencimiento.localeCompare(b.fechaVencimiento));
    }
    return m;
  }, [cargos]);

  // Primero los restaurantes que deben algo.
  const opciones = useMemo(
    () =>
      [...organizaciones].sort((a, b) => {
        const da = abiertosPorOrg.has(a.id) ? 0 : 1;
        const db = abiertosPorOrg.has(b.id) ? 0 : 1;
        return da - db || a.nombre.localeCompare(b.nombre);
      }),
    [organizaciones, abiertosPorOrg]
  );

  const [orgId, setOrgId] = useState(organizacionInicial ?? opciones[0]?.id ?? "");
  const pendientes = abiertosPorOrg.get(orgId) ?? [];
  const [elegidos, setElegidos] = useState<Set<string>>(() => new Set(pendientes.map((c) => c.id)));
  const [metodo, setMetodo] = useState<Metodo>("TRANSFERENCIA");
  const [fecha, setFecha] = useState(hoyAsuncion());
  const [comprobante, setComprobante] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const seleccionados = pendientes.filter((c) => elegidos.has(c.id));
  const org = organizaciones.find((o) => o.id === orgId);

  function cambiarOrg(id: string) {
    setOrgId(id);
    setElegidos(new Set((abiertosPorOrg.get(id) ?? []).map((c) => c.id)));
    setError(null);
  }

  function alternar(id: string) {
    const nuevo = new Set(elegidos);
    if (nuevo.has(id)) nuevo.delete(id);
    else nuevo.add(id);
    setElegidos(nuevo);
  }

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    if (seleccionados.length === 0) {
      setError("Elegí al menos un cargo.");
      return;
    }
    setGuardando(true);
    setError(null);
    try {
      const res = await fetch(`${API_BASE_URL}/admin/pagos/registrar-cobro`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          organizacion_id: orgId,
          pago_ids: seleccionados.map((c) => c.id),
          metodo_pago: metodo,
          fecha_pago: fecha,
          ...(comprobante.trim() ? { comprobante_ref: comprobante.trim() } : {})
        })
      });
      const data = (await res.json()) as { message?: string };
      if (!res.ok) {
        setError(data.message ?? "No se pudo registrar el pago.");
        return;
      }
      await onRegistrado(
        `Pago de ${org?.nombre ?? "el restaurante"} registrado: ${formatTotal(seleccionados)} (${seleccionados.length} ${
          seleccionados.length === 1 ? "cargo" : "cargos"
        }).`
      );
    } catch {
      setError("Error de red al registrar el pago.");
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#050811]/80 p-4">
      <div className="voxly-widget voxly-scroll max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-voxly-border bg-voxly-surface p-6 text-voxly-text shadow-2xl">
        <div className="flex items-start justify-between border-b border-voxly-border pb-3">
          <div>
            <h2 className="text-base font-bold">Registrar pago recibido</h2>
            <p className="mt-0.5 text-xs text-voxly-muted">Elegí el restaurante y marcá qué cargos cubre este pago.</p>
          </div>
          <button type="button" onClick={onCerrar} className="rounded-lg p-1.5 text-voxly-muted hover:text-voxly-text" aria-label="Cerrar">
            ✕
          </button>
        </div>

        <form onSubmit={(e) => void guardar(e)} className="mt-4 space-y-4 text-xs">
          <div>
            <label className="font-medium text-voxly-muted">Restaurante</label>
            <select value={orgId} onChange={(e) => cambiarOrg(e.target.value)} className={claseCampo}>
              {opciones.map((o) => {
                const lista = abiertosPorOrg.get(o.id);
                return (
                  <option key={o.id} value={o.id}>
                    {o.nombre} — {lista ? `debe ${formatTotal(lista)}` : "al día"}
                  </option>
                );
              })}
            </select>
          </div>

          <div>
            <div className="flex items-baseline justify-between">
              <label className="font-medium text-voxly-muted">Cargos pendientes</label>
              {pendientes.length > 1 && (
                <button
                  type="button"
                  onClick={() =>
                    setElegidos(
                      seleccionados.length === pendientes.length ? new Set() : new Set(pendientes.map((c) => c.id))
                    )
                  }
                  className="text-[11px] font-semibold text-[#007BFF]"
                >
                  {seleccionados.length === pendientes.length ? "Quitar todos" : "Elegir todos"}
                </button>
              )}
            </div>

            {pendientes.length === 0 ? (
              <div className="mt-1 rounded-xl border border-dashed border-voxly-border p-4 text-center text-voxly-muted">
                {org?.nombre ?? "Este restaurante"} no tiene cargos pendientes.
                <button
                  type="button"
                  onClick={() => onAgregarCargo(orgId)}
                  className="mt-2 block w-full font-semibold text-[#007BFF]"
                >
                  + Agregar un cargo primero
                </button>
              </div>
            ) : (
              <div className="mt-1 divide-y divide-voxly-border overflow-hidden rounded-xl border border-voxly-border">
                {pendientes.map((c) => (
                  <label
                    key={c.id}
                    className={`flex cursor-pointer items-center gap-3 px-3 py-2.5 transition ${
                      elegidos.has(c.id) ? "bg-[#007BFF]/5" : "bg-voxly-surface hover:bg-voxly-elevated"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={elegidos.has(c.id)}
                      onChange={() => alternar(c.id)}
                      className="h-4 w-4 shrink-0 accent-[#007BFF]"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-1.5">
                        <strong className="text-voxly-text">{formatPaymentConceptLabel(c.concepto)}</strong>
                        <span className="text-voxly-muted">· {nombreMes(c.periodoMes)}</span>
                        <EstadoChip cargo={c} />
                      </span>
                      {c.notas && <span className="block truncate text-[11px] text-voxly-muted">{c.notas}</span>}
                      <span className="block text-[11px] text-voxly-muted">Vence {formatDatePy(c.fechaVencimiento)}</span>
                    </span>
                    <span className="shrink-0 font-mono text-sm font-bold text-voxly-text">{formatMonto(c.monto, c.moneda)}</span>
                  </label>
                ))}
              </div>
            )}
          </div>

          {pendientes.length > 0 && (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="font-medium text-voxly-muted">Cómo pagó</label>
                  <div className="mt-1 grid grid-cols-2 gap-1.5">
                    {METODOS.map(([valor, texto]) => (
                      <button
                        key={valor}
                        type="button"
                        onClick={() => setMetodo(valor)}
                        className={`rounded-lg border px-2 py-1.5 text-xs font-semibold transition ${
                          metodo === valor
                            ? "border-[#007BFF] bg-[#007BFF]/10 text-[#007BFF]"
                            : "border-voxly-border bg-voxly-elevated text-voxly-muted hover:text-voxly-text"
                        }`}
                      >
                        {texto}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="space-y-3">
                  <div>
                    <label className="font-medium text-voxly-muted">Fecha del pago</label>
                    <input
                      type="date"
                      required
                      max={hoyAsuncion()}
                      value={fecha}
                      onChange={(e) => setFecha(e.target.value)}
                      className={claseCampo}
                    />
                  </div>
                  <div>
                    <label className="font-medium text-voxly-muted">Comprobante (opcional)</label>
                    <input
                      type="text"
                      maxLength={120}
                      value={comprobante}
                      onChange={(e) => setComprobante(e.target.value)}
                      placeholder="N.º de transferencia o recibo"
                      className={claseCampo}
                    />
                  </div>
                </div>
              </div>

              {error && (
                <p className="rounded-lg border border-[#DC2626]/40 bg-[#DC2626]/10 px-3 py-2 text-voxly-text">{error}</p>
              )}

              <div className="flex flex-col-reverse gap-3 border-t border-voxly-border pt-4 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-voxly-muted">
                  {seleccionados.length} de {pendientes.length} cargos ·{" "}
                  <strong className="text-base text-voxly-text">{formatTotal(seleccionados)}</strong>
                </p>
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={onCerrar} className="rounded-xl border border-voxly-border px-4 py-2 text-voxly-muted">
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={guardando || seleccionados.length === 0}
                    className="rounded-xl bg-[#007BFF] px-5 py-2 font-semibold text-white disabled:opacity-50"
                  >
                    {guardando ? "Registrando…" : `Registrar pago de ${formatTotal(seleccionados)}`}
                  </button>
                </div>
              </div>
            </>
          )}
        </form>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Panel                                                                      */
/* -------------------------------------------------------------------------- */

export function PagosPanel({
  cargos,
  organizaciones,
  onReload,
  onAgregarCargo
}: {
  readonly cargos: readonly CargoSaaS[];
  readonly organizaciones: readonly OrganizacionResumen[];
  readonly onReload: () => Promise<void>;
  /** Abre el formulario para crear un cargo manual (opcionalmente para un restaurante). */
  readonly onAgregarCargo: (organizacionId?: string) => void;
}) {
  const [pestana, setPestana] = useState<Pestana>("por_cobrar");
  const [busqueda, setBusqueda] = useState("");
  const [modalPago, setModalPago] = useState<{ organizacionId: string | null } | null>(null);
  const [aviso, setAviso] = useState<{ tipo: "ok" | "error"; texto: string } | null>(null);
  const [generando, setGenerando] = useState(false);
  const [anulando, setAnulando] = useState<string | null>(null);
  const [confirmarAnular, setConfirmarAnular] = useState<string | null>(null);
  const [filtroHistorial, setFiltroHistorial] = useState<"TODOS" | "ABIERTOS" | "PAGADO" | "ANULADO">("TODOS");

  const periodoActual = hoyAsuncion().slice(0, 7);
  const coincide = (c: CargoSaaS) =>
    !busqueda.trim() || c.organizacionNombre.toLowerCase().includes(busqueda.trim().toLowerCase());

  const abiertos = cargos.filter(esAbierto);
  const vencidos = abiertos.filter(estaVencido);
  const alDia = abiertos.filter((c) => !estaVencido(c));
  const cobradosMes = cargos.filter((c) => c.estado === "PAGADO" && c.fechaPago && periodoDe(c.fechaPago) === periodoActual);
  const restaurantesConSaldo = new Set(abiertos.map((c) => c.organizacionId)).size;

  // Por cobrar, agrupado por restaurante (primero el que tiene deuda vencida más vieja)
  const grupos = useMemo(() => {
    const m = new Map<string, CargoSaaS[]>();
    for (const c of abiertos.filter(coincide)) {
      const lista = m.get(c.organizacionId) ?? [];
      lista.push(c);
      m.set(c.organizacionId, lista);
    }
    return [...m.entries()]
      .map(([organizacionId, lista]) => ({
        organizacionId,
        nombre: lista[0]?.organizacionNombre ?? "",
        plan: lista[0]?.organizacionPlan ?? "",
        cargos: lista.sort((a, b) => a.fechaVencimiento.localeCompare(b.fechaVencimiento)),
        vencidos: lista.filter(estaVencido).length
      }))
      .sort((a, b) => b.vencidos - a.vencidos || (a.cargos[0]?.fechaVencimiento ?? "").localeCompare(b.cargos[0]?.fechaVencimiento ?? ""));
  }, [cargos, busqueda]);

  const recibidos = cargos
    .filter((c) => c.estado === "PAGADO" && coincide(c))
    .sort((a, b) => (b.fechaPago ?? "").localeCompare(a.fechaPago ?? ""));

  const historial = cargos
    .filter(coincide)
    .filter((c) =>
      filtroHistorial === "TODOS" ? true : filtroHistorial === "ABIERTOS" ? esAbierto(c) : c.estado === filtroHistorial
    )
    .sort((a, b) => b.periodoMes.localeCompare(a.periodoMes) || b.createdAt.localeCompare(a.createdAt));

  async function generarCierre() {
    setGenerando(true);
    setAviso(null);
    try {
      const res = await fetch(`${API_BASE_URL}/admin/pagos/generar-mensualidades`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({})
      });
      const r = (await res.json()) as Record<string, number | string | undefined>;
      if (!res.ok) {
        setAviso({ tipo: "error", texto: String(r["message"] ?? "No se pudo generar el cierre del mes.") });
        return;
      }
      const partes = (
        [
          ["mensualidades", "mensualidades"],
          ["cuotasInstalacion", "cuotas de instalación"],
          ["sucursalesExtra", "cargos de sucursales extra"],
          ["lineasExtra", "cargos de líneas extra"],
          ["excedentes", "cargos de excedente del mes anterior"]
        ] as const
      )
        .filter(([k]) => Number(r[k] ?? 0) > 0)
        .map(([k, texto]) => `${r[k]} ${texto}`);
      setAviso({
        tipo: "ok",
        texto: partes.length ? `Cierre de ${nombreMes(periodoActual)}: ${partes.join(", ")}.` : "El cierre de este mes ya estaba generado."
      });
      await onReload();
    } catch {
      setAviso({ tipo: "error", texto: "Error de red al generar el cierre del mes." });
    } finally {
      setGenerando(false);
    }
  }

  async function anular(cargo: CargoSaaS) {
    setAnulando(cargo.id);
    try {
      const res = await fetch(`${API_BASE_URL}/admin/pagos/${cargo.id}/estado`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ estado: "ANULADO" })
      });
      setAviso(
        res.ok
          ? { tipo: "ok", texto: `Cargo anulado: ${formatPaymentConceptLabel(cargo.concepto)} de ${cargo.organizacionNombre}.` }
          : { tipo: "error", texto: "No se pudo anular el cargo." }
      );
      setConfirmarAnular(null);
      await onReload();
    } finally {
      setAnulando(null);
    }
  }

  const pestanas: ReadonlyArray<[Pestana, string, number]> = [
    ["por_cobrar", "Por cobrar", abiertos.length],
    ["recibidos", "Pagos recibidos", cargos.filter((c) => c.estado === "PAGADO").length],
    ["historial", "Historial de cargos", cargos.length]
  ];

  return (
    <div className="space-y-6">
      {/* Encabezado */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-xl font-bold text-voxly-text sm:text-2xl">Cobros y pagos</h1>
          <p className="mt-1 text-xs text-voxly-muted">
            Lo que debe cada restaurante y lo que ya pagó. Montos en dólares + IVA.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void generarCierre()}
            disabled={generando}
            className="inline-flex min-h-[40px] items-center rounded-xl border border-voxly-border bg-voxly-surface px-4 py-2 text-xs font-semibold text-voxly-text shadow-sm hover:border-[#007BFF]/50 disabled:opacity-60"
            title="Genera mensualidades, cuotas de instalación, extras y excedentes del mes anterior. No duplica."
          >
            {generando ? "Generando…" : `Generar cierre de ${nombreMes(periodoActual)}`}
          </button>
          <button
            type="button"
            onClick={() => onAgregarCargo()}
            className="inline-flex min-h-[40px] items-center rounded-xl border border-voxly-border bg-voxly-surface px-4 py-2 text-xs font-semibold text-voxly-text shadow-sm hover:border-[#007BFF]/50"
          >
            + Agregar cargo
          </button>
          <button
            type="button"
            onClick={() => setModalPago({ organizacionId: null })}
            className="inline-flex min-h-[40px] items-center rounded-xl bg-[#007BFF] px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-[#0069D9]"
          >
            Registrar pago recibido
          </button>
        </div>
      </div>

      {aviso && (
        <div
          className={`flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${
            aviso.tipo === "ok" ? "border-[#16A34A]/40 bg-[#16A34A]/10" : "border-[#DC2626]/40 bg-[#DC2626]/10"
          } text-voxly-text`}
        >
          <span>{aviso.texto}</span>
          <button type="button" onClick={() => setAviso(null)} className="text-voxly-muted hover:text-voxly-text" aria-label="Cerrar aviso">
            ✕
          </button>
        </div>
      )}

      {/* Indicadores */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi titulo="Por cobrar" valor={formatTotal(alDia)} detalle={`${alDia.length} cargos todavía en plazo`} tono="azul" />
        <Kpi titulo="Vencido" valor={formatTotal(vencidos)} detalle={`${vencidos.length} cargos pasados de fecha`} tono={vencidos.length ? "rojo" : "neutro"} />
        <Kpi titulo={`Cobrado en ${nombreMes(periodoActual)}`} valor={formatTotal(cobradosMes)} detalle={`${cobradosMes.length} cargos pagados`} tono="verde" />
        <Kpi
          titulo="Restaurantes con saldo"
          valor={String(restaurantesConSaldo)}
          detalle={`de ${organizaciones.filter((o) => o.activo).length} activos`}
          tono="neutro"
        />
      </section>

      {/* Pestañas + búsqueda */}
      <div className="flex flex-col gap-3 border-b border-voxly-border sm:flex-row sm:items-end sm:justify-between">
        <div className="flex gap-1 overflow-x-auto">
          {pestanas.map(([clave, texto, cantidad]) => (
            <button
              key={clave}
              type="button"
              onClick={() => setPestana(clave)}
              className={`-mb-px whitespace-nowrap border-b-2 px-4 py-2.5 text-xs font-semibold transition ${
                pestana === clave ? "border-[#007BFF] text-[#007BFF]" : "border-transparent text-voxly-muted hover:text-voxly-text"
              }`}
            >
              {texto}
              <span className="ml-1.5 rounded-full bg-voxly-elevated px-1.5 py-0.5 text-[10px] text-voxly-muted">{cantidad}</span>
            </button>
          ))}
        </div>
        <input
          type="search"
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
          placeholder="Buscar restaurante…"
          className="mb-2 w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-2 text-xs text-voxly-text sm:w-64"
        />
      </div>

      {/* POR COBRAR */}
      {pestana === "por_cobrar" &&
        (grupos.length === 0 ? (
          <div className="voxly-widget rounded-2xl border border-voxly-border bg-voxly-surface p-10 text-center">
            <p className="text-sm font-bold text-voxly-text">Todo cobrado ✓</p>
            <p className="mt-1 text-xs text-voxly-muted">
              {busqueda ? "Ningún restaurante con saldo coincide con la búsqueda." : "Ningún restaurante tiene cargos pendientes."}
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {grupos.map((g) => (
              <div key={g.organizacionId} className="voxly-widget overflow-hidden rounded-2xl border border-voxly-border bg-voxly-surface shadow-sm">
                <div className="flex flex-col gap-3 border-b border-voxly-border p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-bold text-voxly-text">{g.nombre}</h3>
                      <span className="rounded bg-[#007BFF]/15 px-2 py-0.5 text-[10px] font-bold text-[#007BFF]">
                        Plan {formatPlanLabel(g.plan)}
                      </span>
                      {g.vencidos > 0 && (
                        <span className="rounded bg-[#DC2626]/15 px-2 py-0.5 text-[10px] font-bold text-[#DC2626]">
                          {g.vencidos} vencido{g.vencidos > 1 ? "s" : ""}
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-voxly-muted">
                      Debe <strong className="text-voxly-text">{formatTotal(g.cargos)}</strong> en {g.cargos.length} cargo
                      {g.cargos.length > 1 ? "s" : ""}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => onAgregarCargo(g.organizacionId)}
                      className="rounded-xl border border-voxly-border px-3 py-1.5 text-xs font-semibold text-voxly-muted hover:text-voxly-text"
                    >
                      + Cargo
                    </button>
                    <button
                      type="button"
                      onClick={() => setModalPago({ organizacionId: g.organizacionId })}
                      className="rounded-xl bg-[#007BFF] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0069D9]"
                    >
                      Registrar pago
                    </button>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-voxly-elevated text-[10px] uppercase tracking-wider text-voxly-muted">
                      <tr>
                        <th className="px-4 py-2">Concepto</th>
                        <th className="px-4 py-2">Mes</th>
                        <th className="px-4 py-2">Vence</th>
                        <th className="px-4 py-2">Estado</th>
                        <th className="px-4 py-2 text-right">Monto</th>
                        <th className="px-4 py-2" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-voxly-border">
                      {g.cargos.map((c) => (
                        <tr key={c.id}>
                          <td className="px-4 py-2.5">
                            <p className="font-semibold text-voxly-text">{formatPaymentConceptLabel(c.concepto)}</p>
                            {c.notas && <p className="text-[11px] text-voxly-muted">{c.notas}</p>}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-voxly-muted">{nombreMes(c.periodoMes)}</td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-voxly-muted">{formatDatePy(c.fechaVencimiento)}</td>
                          <td className="px-4 py-2.5">
                            <EstadoChip cargo={c} />
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono font-bold text-voxly-text">
                            {formatMonto(c.monto, c.moneda)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-right">
                            {confirmarAnular === c.id ? (
                              <span className="inline-flex items-center gap-2">
                                <span className="text-voxly-muted">¿Anular?</span>
                                <button
                                  type="button"
                                  disabled={anulando === c.id}
                                  onClick={() => void anular(c)}
                                  className="font-semibold text-[#DC2626]"
                                >
                                  Sí
                                </button>
                                <button type="button" onClick={() => setConfirmarAnular(null)} className="font-semibold text-voxly-muted">
                                  No
                                </button>
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmarAnular(c.id)}
                                className="text-[11px] font-semibold text-voxly-muted hover:text-[#DC2626]"
                              >
                                Anular
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>
        ))}

      {/* PAGOS RECIBIDOS */}
      {pestana === "recibidos" && (
        <div className="voxly-widget overflow-hidden rounded-2xl border border-voxly-border bg-voxly-surface shadow-sm">
          {recibidos.length === 0 ? (
            <p className="p-10 text-center text-xs text-voxly-muted">Todavía no hay pagos registrados.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-voxly-elevated text-[10px] uppercase tracking-wider text-voxly-muted">
                  <tr>
                    <th className="px-4 py-2">Fecha</th>
                    <th className="px-4 py-2">Restaurante</th>
                    <th className="px-4 py-2">Qué pagó</th>
                    <th className="px-4 py-2">Método</th>
                    <th className="px-4 py-2">Comprobante</th>
                    <th className="px-4 py-2 text-right">Monto</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-voxly-border">
                  {recibidos.map((c) => (
                    <tr key={c.id}>
                      <td className="whitespace-nowrap px-4 py-2.5 text-voxly-muted">{formatDatePy(c.fechaPago)}</td>
                      <td className="px-4 py-2.5 font-semibold text-voxly-text">{c.organizacionNombre}</td>
                      <td className="px-4 py-2.5">
                        <p className="text-voxly-text">
                          {formatPaymentConceptLabel(c.concepto)} · {nombreMes(c.periodoMes)}
                        </p>
                        {c.notas && <p className="text-[11px] text-voxly-muted">{c.notas}</p>}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-voxly-muted">
                        {c.metodoPago ? formatPaymentMethodLabel(c.metodoPago) : "—"}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-voxly-muted">{c.comprobanteRef ?? "—"}</td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono font-bold text-[#16A34A]">
                        {formatMonto(c.monto, c.moneda)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-voxly-elevated">
                  <tr>
                    <td colSpan={5} className="px-4 py-2.5 text-right font-semibold text-voxly-muted">
                      Total recibido
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono font-bold text-voxly-text">{formatTotal(recibidos)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>
      )}

      {/* HISTORIAL DE CARGOS */}
      {pestana === "historial" && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {(
              [
                ["TODOS", "Todos"],
                ["ABIERTOS", "Pendientes"],
                ["PAGADO", "Pagados"],
                ["ANULADO", "Anulados"]
              ] as const
            ).map(([valor, texto]) => (
              <button
                key={valor}
                type="button"
                onClick={() => setFiltroHistorial(valor)}
                className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
                  filtroHistorial === valor
                    ? "bg-[#007BFF] text-white"
                    : "border border-voxly-border bg-voxly-surface text-voxly-muted hover:text-voxly-text"
                }`}
              >
                {texto}
              </button>
            ))}
          </div>
          <div className="voxly-widget overflow-hidden rounded-2xl border border-voxly-border bg-voxly-surface shadow-sm">
            {historial.length === 0 ? (
              <p className="p-10 text-center text-xs text-voxly-muted">No hay cargos con este filtro.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-voxly-elevated text-[10px] uppercase tracking-wider text-voxly-muted">
                    <tr>
                      <th className="px-4 py-2">Mes</th>
                      <th className="px-4 py-2">Restaurante</th>
                      <th className="px-4 py-2">Concepto</th>
                      <th className="px-4 py-2">Vence</th>
                      <th className="px-4 py-2">Estado</th>
                      <th className="px-4 py-2 text-right">Monto</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-voxly-border">
                    {historial.map((c) => (
                      <tr key={c.id} className={c.estado === "ANULADO" ? "opacity-60" : ""}>
                        <td className="whitespace-nowrap px-4 py-2.5 text-voxly-muted">{nombreMes(c.periodoMes)}</td>
                        <td className="px-4 py-2.5 font-semibold text-voxly-text">{c.organizacionNombre}</td>
                        <td className="px-4 py-2.5">
                          <p className="text-voxly-text">{formatPaymentConceptLabel(c.concepto)}</p>
                          {c.notas && <p className="text-[11px] text-voxly-muted">{c.notas}</p>}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-voxly-muted">{formatDatePy(c.fechaVencimiento)}</td>
                        <td className="px-4 py-2.5">
                          <EstadoChip cargo={c} />
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono font-bold text-voxly-text">
                          {formatMonto(c.monto, c.moneda)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {modalPago && (
        <RegistrarPagoModal
          organizaciones={organizaciones}
          cargos={cargos}
          organizacionInicial={modalPago.organizacionId}
          onCerrar={() => setModalPago(null)}
          onAgregarCargo={(id) => {
            setModalPago(null);
            onAgregarCargo(id);
          }}
          onRegistrado={async (mensaje) => {
            setModalPago(null);
            setAviso({ tipo: "ok", texto: mensaje });
            await onReload();
          }}
        />
      )}
    </div>
  );
}
