"use client";

import {
  errorDiaAtencion,
  MAX_FRANJAS_POR_DIA,
  NOMBRES_DIAS_ATENCION,
  resumenHorariosAtencion,
  type DiaAtencion
} from "@voxly/logica";

/** Semana vacía: todos los días cerrados (así no se guarda un horario que nadie cargó). */
export const SEMANA_VACIA: readonly DiaAtencion[] = [1, 2, 3, 4, 5, 6, 7].map((dia) => ({ dia, abierto: false, franjas: [] }));

/** Horario típico de restaurante, para cargar con un toque y después ajustar. */
export const SEMANA_SUGERIDA: readonly DiaAtencion[] = [1, 2, 3, 4, 5, 6, 7].map((dia) => ({
  dia,
  abierto: true,
  franjas: [
    { desde: "11:30", hasta: "15:30" },
    { desde: "18:30", hasta: "23:45" }
  ]
}));

/** Primer problema de la semana para mostrar antes de guardar, o null. */
export function errorSemana(dias: readonly DiaAtencion[]): string | null {
  for (const d of dias) {
    const e = errorDiaAtencion(d);
    if (e) return `${NOMBRES_DIAS_ATENCION[d.dia - 1] ?? ""}: ${e}`;
  }
  return null;
}

const HORAS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, "0"));
const MINUTOS = Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, "0"));

/** Hora en 24 h con dos selectores (hora y minutos): se ve igual en cualquier celular, sin AM/PM. */
function CampoHora({
  valor,
  onChange,
  etiqueta
}: {
  readonly valor: string;
  readonly onChange: (v: string) => void;
  readonly etiqueta: string;
}) {
  const [hh = "00", mm = "00"] = valor.split(":");
  const minutos = MINUTOS.includes(mm) ? MINUTOS : [...MINUTOS, mm].sort();
  const estilo =
    "h-full min-w-0 flex-1 appearance-none bg-transparent text-center font-mono text-sm font-bold text-voxly-text outline-none focus-visible:rounded-md focus-visible:ring-2 focus-visible:ring-[#007BFF]";
  return (
    <div
      role="group"
      aria-label={etiqueta}
      className="flex min-h-[44px] w-full min-w-0 items-center rounded-xl border border-voxly-border bg-voxly-surface px-1.5 sm:w-[6.5rem]"
    >
      <select aria-label={`${etiqueta}, hora`} value={hh} onChange={(e) => onChange(`${e.target.value}:${mm}`)} className={estilo}>
        {HORAS.map((h) => (
          <option key={h} value={h}>
            {h}
          </option>
        ))}
      </select>
      <span className="font-mono text-sm font-bold text-voxly-muted" aria-hidden="true">
        :
      </span>
      <select aria-label={`${etiqueta}, minutos`} value={mm} onChange={(e) => onChange(`${hh}:${e.target.value}`)} className={estilo}>
        {minutos.map((m) => (
          <option key={m} value={m}>
            {m}
          </option>
        ))}
      </select>
    </div>
  );
}

export function HorariosSemana({
  dias,
  onChange,
  textoAntiguo
}: {
  readonly dias: readonly DiaAtencion[];
  readonly onChange: (dias: readonly DiaAtencion[]) => void;
  readonly textoAntiguo: string | null;
}) {
  const cambiarDia = (dia: number, cambio: (d: DiaAtencion) => DiaAtencion) =>
    onChange(dias.map((d) => (d.dia === dia ? cambio(d) : d)));

  const alternar = (d: DiaAtencion) =>
    cambiarDia(d.dia, (x) => ({
      ...x,
      abierto: !x.abierto,
      franjas: !x.abierto && x.franjas.length === 0 ? [{ desde: "11:30", hasta: "23:00" }] : x.franjas
    }));

  const copiarATodos = (origen: DiaAtencion) =>
    onChange(dias.map((d) => ({ ...d, abierto: origen.abierto, franjas: origen.franjas.map((f) => ({ ...f })) })));

  const hayAbiertos = dias.some((d) => d.abierto);
  const resumen = resumenHorariosAtencion(dias);

  return (
    <div className="rounded-2xl border border-voxly-border bg-voxly-elevated p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold text-voxly-text">Horarios de atención y toma de pedidos</p>
          <p className="mt-0.5 text-[11px] text-voxly-muted">
            El bot de WhatsApp y el de llamadas los usan para saber si el local está abierto.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onChange(SEMANA_SUGERIDA.map((d) => ({ ...d, franjas: d.franjas.map((f) => ({ ...f })) })))}
          className="min-h-[36px] rounded-xl border border-voxly-border px-3 text-[11px] font-bold text-voxly-text hover:border-[#007BFF] hover:text-[#007BFF]"
        >
          Usar horario sugerido
        </button>
      </div>

      {textoAntiguo && (
        <p className="mt-3 rounded-xl border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-[11px] text-voxly-text">
          Antes tenías escrito: <strong>“{textoAntiguo}”</strong>. Cargalo con las horas de abajo y guardá.
        </p>
      )}

      <ul className="mt-3 divide-y divide-voxly-border">
        {dias.map((d) => {
          const nombre = NOMBRES_DIAS_ATENCION[d.dia - 1] ?? "";
          const error = errorDiaAtencion(d);
          return (
            <li key={d.dia} className="flex flex-col gap-2 py-2.5 sm:flex-row sm:items-start">
              <div className="flex items-center gap-3 sm:w-40 sm:pt-1.5">
                <button
                  type="button"
                  role="switch"
                  aria-checked={d.abierto}
                  aria-label={`${nombre}: ${d.abierto ? "abierto" : "cerrado"}`}
                  onClick={() => alternar(d)}
                  className={`relative h-6 w-11 flex-none rounded-full transition-colors ${d.abierto ? "bg-[#007BFF]" : "bg-voxly-border"}`}
                >
                  <span
                    className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-[left] ${d.abierto ? "left-[22px]" : "left-0.5"}`}
                  />
                </button>
                <span className="text-xs font-bold text-voxly-text">{nombre}</span>
              </div>

              <div className="flex-1">
                {!d.abierto ? (
                  <p className="text-xs text-voxly-muted sm:pt-1.5">Cerrado</p>
                ) : (
                  <div className="flex flex-col gap-2">
                    {d.franjas.map((f, i) => (
                      <div key={i} className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 sm:flex sm:flex-wrap">
                        <CampoHora
                          valor={f.desde}
                          etiqueta={`${nombre}, turno ${i + 1}, desde`}
                          onChange={(v) =>
                            cambiarDia(d.dia, (x) => ({
                              ...x,
                              franjas: x.franjas.map((g, j) => (j === i ? { ...g, desde: v } : g))
                            }))
                          }
                        />
                        <span className="text-xs text-voxly-muted">a</span>
                        <CampoHora
                          valor={f.hasta}
                          etiqueta={`${nombre}, turno ${i + 1}, hasta`}
                          onChange={(v) =>
                            cambiarDia(d.dia, (x) => ({
                              ...x,
                              franjas: x.franjas.map((g, j) => (j === i ? { ...g, hasta: v } : g))
                            }))
                          }
                        />
                        <button
                          type="button"
                          onClick={() => cambiarDia(d.dia, (x) => ({ ...x, franjas: x.franjas.filter((_, j) => j !== i) }))}
                          aria-label={`Quitar turno ${i + 1} del ${nombre.toLowerCase()}`}
                          className="inline-flex h-11 w-11 items-center justify-center rounded-xl text-voxly-muted hover:bg-red-500/10 hover:text-red-500"
                        >
                          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
                            <path d="M6 6l12 12M18 6L6 18" />
                          </svg>
                        </button>
                        {f.hasta && f.desde && f.hasta < f.desde && (
                          <span className="col-span-4 text-[10px] font-semibold text-voxly-muted">Cierra al día siguiente</span>
                        )}
                      </div>
                    ))}
                    <div className="flex flex-wrap gap-3">
                      {d.franjas.length < MAX_FRANJAS_POR_DIA && (
                        <button
                          type="button"
                          onClick={() =>
                            cambiarDia(d.dia, (x) => ({ ...x, franjas: [...x.franjas, { desde: "18:30", hasta: "23:30" }] }))
                          }
                          className="min-h-[32px] text-[11px] font-bold text-[#007BFF]"
                        >
                          + Agregar turno
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => copiarATodos(d)}
                        className="min-h-[32px] text-[11px] font-semibold text-voxly-muted hover:text-voxly-text"
                      >
                        Copiar a todos los días
                      </button>
                    </div>
                    {error && <p className="text-[11px] font-semibold text-red-500">{error}</p>}
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      <p className="mt-3 text-[11px] text-voxly-muted">
        {hayAbiertos && resumen ? (
          <>
            Así lo dice el bot: <span className="font-semibold text-voxly-text">{resumen}</span>
          </>
        ) : (
          "Marcá los días que abrís y poné las horas."
        )}
      </p>
    </div>
  );
}
