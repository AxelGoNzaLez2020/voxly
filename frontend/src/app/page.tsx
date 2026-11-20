import {
  DEFAULT_PARAGUAY_CURRENCY,
  DEFAULT_PARAGUAY_TIMEZONE,
  formatGuaranies
} from "@voxly/logica";

/**
 * Página raíz de Fase 0 (Cimientos Mobile-First).
 * Verifica la integración limpia con @voxly/logica sin exponer jamás /apis ni BD.
 */
export default function HomePage() {
  const sampleAmount = formatGuaranies(150000);

  return (
    <main className="mx-auto flex min-h-screen max-w-5xl flex-col justify-center gap-6 p-4 sm:p-8">
      <section className="rounded-2xl border border-voxly-border bg-voxly-surface p-6 shadow-lg">
        <div className="flex flex-col gap-2">
          <span className="inline-flex w-fit items-center rounded-full bg-voxly-primary/15 px-3 py-1 text-xs font-semibold text-voxly-accent">
            FASE 0 — ARQUITECTURA BLINDADA ACTIVA
          </span>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
            Voxly Monorepo — Base Mobile-First
          </h1>
          <p className="text-sm text-voxly-muted">
            Zona Horaria Base: <code>{DEFAULT_PARAGUAY_TIMEZONE}</code> | Moneda:{" "}
            <code>{DEFAULT_PARAGUAY_CURRENCY}</code> | Ejemplo determinista:{" "}
            <strong className="text-voxly-accent">{sampleAmount}</strong>
          </p>
        </div>
      </section>
    </main>
  );
}
