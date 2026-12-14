"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { formatUsdCents, MICROS_POR_CENTAVO } from "@voxly/logica";
import { API_BASE_URL } from "../lib/session";
import { formatPlanLabel } from "../lib/formatters";

interface UsoSucursal {
  readonly sucursalId: string;
  readonly nombre: string;
  readonly activa: boolean;
  readonly conversaciones: number;
  readonly llamadas: number;
  readonly minutos: number;
  readonly costoMicros: number;
  readonly costoEstimadoMicros?: number;
}

interface FacturaUso {
  readonly conversacionesIncluidas: number;
  readonly conversacionesExtra: number;
  readonly montoConversacionesExtraCents: number;
  readonly minutosIncluidos: number;
  readonly minutosExtra: number;
  readonly montoMinutosExtraCents: number;
  readonly sucursalesExtra: number;
  readonly montoSucursalesExtraCents: number;
  readonly lineasExtra: number;
  readonly montoLineasExtraCents: number;
  readonly totalCents: number;
  readonly costoCents: number;
  readonly gananciaCents: number;
  readonly margenPorcentaje: number | null;
  readonly porcentajeConversaciones: number;
  readonly porcentajeMinutos: number;
}

interface UsoOrganizacion {
  readonly organizacionId: string;
  readonly nombre: string;
  readonly plan: string;
  readonly activa: boolean;
  readonly precioMensualCents: number;
  readonly precioPersonalizado?: boolean;
  readonly conversacionesPersonalizadas?: boolean;
  readonly minutosPersonalizados?: boolean;
  readonly conversaciones: number;
  readonly llamadas: number;
  readonly minutos: number;
  readonly costoMicros: number;
  readonly costoEstimadoMicros?: number;
  readonly sucursales: readonly UsoSucursal[];
  readonly factura: FacturaUso;
}

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

function nombrePeriodo(periodo: string): string {
  const [y, m] = periodo.split("-").map(Number) as [number, number];
  const mes = MESES[m - 1] ?? periodo;
  return `${mes.charAt(0).toUpperCase()}${mes.slice(1)} ${y}`;
}

/** Los últimos 6 meses, empezando por el actual. */
function ultimosPeriodos(): string[] {
  const hoy = new Date();
  return Array.from({ length: 6 }, (_, i) => {
    const f = new Date(hoy.getFullYear(), hoy.getMonth() - i, 1);
    return `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, "0")}`;
  });
}

function formatCostoMicros(micros: number): string {
  if (micros <= 0) return "US$ 0";
  if (micros < MICROS_POR_CENTAVO) return "< US$ 0,01";
  return formatUsdCents(Math.round(micros / MICROS_POR_CENTAVO));
}

const numero = (n: number) => n.toLocaleString("es-PY");

function BarraUso({
  titulo,
  usado,
  incluido,
  porcentaje,
  unidad
}: {
  readonly titulo: string;
  readonly usado: number;
  readonly incluido: number;
  readonly porcentaje: number;
  readonly unidad: string;
}) {
  const color =
    porcentaje >= 100 ? "bg-[#DC2626]" : porcentaje >= 80 ? "bg-[#F59E0B]" : "bg-[#007BFF]";
  return (
    <div>
      <div className="flex items-baseline justify-between text-xs">
        <span className="font-semibold text-voxly-text">{titulo}</span>
        <span className="text-voxly-muted">
          <strong className="text-voxly-text">{numero(usado)}</strong> de {numero(incluido)} {unidad} ·{" "}
          {porcentaje}%
        </span>
      </div>
      <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-voxly-elevated">
        <div className={`h-full ${color} transition-all duration-500`} style={{ width: `${Math.min(porcentaje, 100)}%` }} />
      </div>
    </div>
  );
}

function Tarjeta({ titulo, valor, detalle, destacado }: { titulo: string; valor: string; detalle?: string | undefined; destacado?: boolean }) {
  return (
    <div className="voxly-widget rounded-2xl border border-voxly-border bg-voxly-surface p-5 shadow-sm">
      <p className="text-xs font-medium text-voxly-muted">{titulo}</p>
      <p className={`mt-2 text-2xl font-bold ${destacado ? "text-[#16A34A]" : "text-[#007BFF]"}`}>{valor}</p>
      {detalle && <p className="mt-1 text-[11px] text-voxly-muted">{detalle}</p>}
    </div>
  );
}

function EtiquetaOrigen({ personalizado }: { readonly personalizado: boolean | undefined }) {
  return personalizado ? (
    <span className="ml-1 rounded bg-amber-400/15 px-1.5 py-0.5 text-[9px] font-bold text-amber-500">personalizado</span>
  ) : null;
}

interface UsoConsumoPanelProps {
  /** Lleva a HQ → Bots, Voces y Planes, donde se editan precios y límites de cada plan. */
  readonly onAbrirPlanes?: () => void;
}

/** HQ → Consumo: uso real, costo, ingreso y ganancia por restaurante y por sucursal. */
export function UsoConsumoPanel({ onAbrirPlanes }: UsoConsumoPanelProps = {}) {
  const periodos = useMemo(ultimosPeriodos, []);
  const [periodo, setPeriodo] = useState(periodos[0] ?? "");
  const [datos, setDatos] = useState<UsoOrganizacion[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [abiertas, setAbiertas] = useState<Record<string, boolean>>({});

  const cargar = useCallback(async () => {
    setError(null);
    setDatos(null);
    try {
      const res = await fetch(`${API_BASE_URL}/admin/uso?periodo=${periodo}`, { credentials: "include" });
      const json = (await res.json()) as { organizaciones?: UsoOrganizacion[]; message?: string };
      if (!res.ok || !json.organizaciones) {
        setError(json.message ?? "No se pudo cargar el consumo.");
        return;
      }
      setDatos(json.organizaciones);
    } catch {
      setError("Error de red al cargar el consumo.");
    }
  }, [periodo]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const activas = (datos ?? []).filter((o) => o.activa);
  const total = activas.reduce(
    (acc, o) => ({
      ingreso: acc.ingreso + o.factura.totalCents,
      costo: acc.costo + o.factura.costoCents,
      excedentes: acc.excedentes + o.factura.montoConversacionesExtraCents + o.factura.montoMinutosExtraCents,
      estimadoMicros: acc.estimadoMicros + (o.costoEstimadoMicros ?? 0)
    }),
    { ingreso: 0, costo: 0, excedentes: 0, estimadoMicros: 0 }
  );
  const ganancia = total.ingreso - total.costo;
  const esMesActual = periodo === periodos[0];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-voxly-text sm:text-2xl">Consumo y ganancias</h1>
          <p className="mt-1 text-xs text-voxly-muted">
            Uso real del bot y de las llamadas, lo que nos cuesta y lo que se cobra, por restaurante y por sucursal.
            Montos en dólares + IVA.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
        <select
          value={periodo}
          onChange={(e) => setPeriodo(e.target.value)}
          className="rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-2 text-xs font-semibold text-voxly-text"
        >
          {periodos.map((p, i) => (
            <option key={p} value={p}>
              {nombrePeriodo(p)}
              {i === 0 ? " (en curso)" : ""}
            </option>
          ))}
        </select>
        </div>
      </div>

      <div className="flex flex-col gap-2 rounded-xl border border-[#007BFF]/30 bg-[#007BFF]/5 p-3 text-xs text-voxly-muted sm:flex-row sm:items-center sm:justify-between">
        <span>
          Precios, conversaciones y minutos incluidos y precios de los extras salen de{" "}
          <strong className="text-voxly-text">Bots, Voces y Planes</strong>. Al cambiarlos ahí, este cálculo se
          actualiza para todos los restaurantes que siguen el plan.
        </span>
        {onAbrirPlanes && (
          <button
            type="button"
            onClick={onAbrirPlanes}
            className="shrink-0 rounded-lg border border-[#007BFF]/40 bg-[#007BFF]/10 px-3 py-1.5 text-[11px] font-bold text-[#007BFF] hover:bg-[#007BFF] hover:text-white"
          >
            Editar planes
          </button>
        )}
      </div>

      {error && (
        <div className="rounded-xl border border-[#DC2626]/40 bg-[#DC2626]/10 p-3 text-xs text-voxly-text">
          {error}{" "}
          <button type="button" onClick={() => void cargar()} className="font-semibold text-[#007BFF] underline">
            Reintentar
          </button>
        </div>
      )}

      {!datos && !error && <p className="text-xs text-voxly-muted">Calculando el consumo…</p>}

      {datos && (
        <>
          <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Tarjeta
              titulo={esMesActual ? "A cobrar este mes (hasta hoy)" : "Facturado del mes"}
              valor={formatUsdCents(total.ingreso)}
              detalle={`${activas.length} restaurantes activos`}
            />
            <Tarjeta
              titulo="Costo de proveedores"
              valor={formatUsdCents(total.costo)}
              detalle={
                total.estimadoMicros > 0
                  ? `IA, audios y llamadas · incluye ${formatCostoMicros(total.estimadoMicros)} estimado`
                  : "IA, audios y llamadas"
              }
            />
            <Tarjeta
              titulo="Ganancia"
              valor={formatUsdCents(ganancia)}
              detalle={total.ingreso > 0 ? `Margen ${Math.round((ganancia / total.ingreso) * 100)}%` : undefined}
              destacado
            />
            <Tarjeta
              titulo="Excedentes de uso"
              valor={formatUsdCents(total.excedentes)}
              detalle={esMesActual ? "Se cobran al cerrar el mes" : "Del cierre de este mes"}
            />
          </section>

          {datos.length === 0 && <p className="text-xs text-voxly-muted">Todavía no hay restaurantes.</p>}

          <div className="space-y-4">
            {datos.map((org) => {
              const f = org.factura;
              const abierta = abiertas[org.organizacionId] ?? false;
              const alerta = Math.max(f.porcentajeConversaciones, f.minutosIncluidos > 0 ? f.porcentajeMinutos : 0);
              return (
                <div
                  key={org.organizacionId}
                  className={`voxly-widget rounded-2xl border bg-voxly-surface p-5 shadow-sm ${
                    org.activa ? "border-voxly-border" : "border-voxly-border opacity-60"
                  }`}
                >
                  <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-start">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-base font-bold text-voxly-text">{org.nombre}</h2>
                        <span className="rounded bg-[#007BFF]/15 px-2 py-0.5 text-[10px] font-bold text-[#007BFF]">
                          Plan {formatPlanLabel(org.plan)}
                          <EtiquetaOrigen
                            personalizado={
                              org.precioPersonalizado ||
                              org.conversacionesPersonalizadas ||
                              org.minutosPersonalizados
                            }
                          />
                        </span>
                        {!org.activa && (
                          <span className="rounded bg-slate-500/20 px-2 py-0.5 text-[10px] font-bold text-voxly-muted">
                            Suspendido
                          </span>
                        )}
                        {alerta >= 100 ? (
                          <span className="rounded bg-[#DC2626]/15 px-2 py-0.5 text-[10px] font-bold text-[#DC2626]">
                            Pasó lo incluido
                          </span>
                        ) : alerta >= 80 ? (
                          <span className="rounded bg-[#F59E0B]/15 px-2 py-0.5 text-[10px] font-bold text-[#B45309]">
                            Cerca del límite
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-1 text-xs text-voxly-muted">
                        {org.sucursales.filter((s) => s.activa).length} sucursal(es) activas · {numero(org.llamadas)} llamadas
                      </p>
                    </div>
                    <div className="text-left sm:text-right">
                      <p className="text-lg font-bold text-voxly-text">{formatUsdCents(f.totalCents)}</p>
                      <p className="text-[11px] text-voxly-muted">
                        Costo {formatUsdCents(f.costoCents)}
                        {(org.costoEstimadoMicros ?? 0) > 0 ? " (en parte estimado)" : ""} · Ganancia{" "}
                        <strong className="text-[#16A34A]">{formatUsdCents(f.gananciaCents)}</strong>
                        {f.margenPorcentaje !== null ? ` (${f.margenPorcentaje}%)` : ""}
                      </p>
                    </div>
                  </div>

                  <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
                    <BarraUso
                      titulo={org.conversacionesPersonalizadas ? "Chat (límite personalizado)" : "Chat"}
                      usado={org.conversaciones}
                      incluido={f.conversacionesIncluidas}
                      porcentaje={f.porcentajeConversaciones}
                      unidad="conversaciones"
                    />
                    {f.minutosIncluidos > 0 ? (
                      <BarraUso
                        titulo={org.minutosPersonalizados ? "Llamadas (minutos personalizados)" : "Llamadas"}
                        usado={org.minutos}
                        incluido={f.minutosIncluidos}
                        porcentaje={f.porcentajeMinutos}
                        unidad="min"
                      />
                    ) : (
                      <p className="self-end text-xs text-voxly-muted">Su plan no incluye llamadas.</p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => setAbiertas({ ...abiertas, [org.organizacionId]: !abierta })}
                    className="mt-4 text-xs font-semibold text-[#007BFF]"
                  >
                    {abierta ? "Ocultar detalle" : "Ver detalle por sucursal y cobro"}
                  </button>

                  {abierta && (
                    <div className="mt-3 grid grid-cols-1 gap-4 lg:grid-cols-[1.4fr_1fr]">
                      <div className="overflow-x-auto rounded-xl border border-voxly-border">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-voxly-elevated text-[10px] uppercase tracking-wider text-voxly-muted">
                            <tr>
                              <th className="px-3 py-2">Sucursal</th>
                              <th className="px-3 py-2 text-right">Conversaciones</th>
                              <th className="px-3 py-2 text-right">Llamadas</th>
                              <th className="px-3 py-2 text-right">Minutos</th>
                              <th className="px-3 py-2 text-right">Costo</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-voxly-border">
                            {org.sucursales.map((s) => (
                              <tr key={s.sucursalId} className={s.activa ? "" : "opacity-50"}>
                                <td className="px-3 py-2 font-semibold text-voxly-text">
                                  {s.nombre}
                                  {!s.activa && <span className="ml-1 font-normal text-voxly-muted">(inactiva)</span>}
                                </td>
                                <td className="px-3 py-2 text-right font-mono">{numero(s.conversaciones)}</td>
                                <td className="px-3 py-2 text-right font-mono">{numero(s.llamadas)}</td>
                                <td className="px-3 py-2 text-right font-mono">{numero(s.minutos)}</td>
                                <td className="px-3 py-2 text-right font-mono">
                                  {formatCostoMicros(s.costoMicros)}
                                  {(s.costoEstimadoMicros ?? 0) > 0 && (
                                    <span className="ml-1 text-[9px] font-sans text-voxly-muted">est.</span>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      <div className="rounded-xl border border-voxly-border bg-voxly-elevated p-3 text-xs">
                        <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-voxly-muted">
                          Cobro del mes
                        </p>
                        {(
                          [
                            [
                              `Mensualidad plan ${formatPlanLabel(org.plan)}${
                                org.precioPersonalizado ? " (precio personalizado)" : ""
                              }`,
                              org.precioMensualCents
                            ],
                            [`${numero(f.conversacionesExtra)} conversaciones extra`, f.montoConversacionesExtraCents],
                            [`${numero(f.minutosExtra)} minutos extra`, f.montoMinutosExtraCents],
                            [`${f.sucursalesExtra} sucursal(es) extra`, f.montoSucursalesExtraCents],
                            [`${f.lineasExtra} línea(s) extra`, f.montoLineasExtraCents]
                          ] as Array<[string, number]>
                        )
                          .filter(([, monto], i) => i === 0 || monto > 0)
                          .map(([texto, monto]) => (
                            <div key={texto} className="flex justify-between py-1">
                              <span className="text-voxly-muted">{texto}</span>
                              <span className="font-mono text-voxly-text">{formatUsdCents(monto)}</span>
                            </div>
                          ))}
                        <div className="mt-1 flex justify-between border-t border-voxly-border pt-2 font-bold">
                          <span>Total (+ IVA)</span>
                          <span className="font-mono">{formatUsdCents(f.totalCents)}</span>
                        </div>
                        <div className="flex justify-between py-1 text-voxly-muted">
                          <span>Costo de proveedores</span>
                          <span className="font-mono">− {formatUsdCents(f.costoCents)}</span>
                        </div>
                        <div className="flex justify-between font-bold text-[#16A34A]">
                          <span>Ganancia</span>
                          <span className="font-mono">{formatUsdCents(f.gananciaCents)}</span>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <p className="text-[11px] text-voxly-muted">
            Conversación = un cliente que recibió respuesta del bot en un día. Los excedentes del mes se cobran solos al
            usar «Generar mensualidades» del mes siguiente, junto con la cuota de instalación y las sucursales o líneas
            extra. Si una respuesta o llamada no tiene su costo registrado (registros anteriores o sin dato del proveedor), se
            estima con las tarifas promedio y se marca como «est.».
          </p>
        </>
      )}
    </div>
  );
}
