"use client";

import React, { useEffect, useId, useRef } from "react";

export type ChoiceDialogIcon = "menu" | "bot" | "trash" | "warning";

export interface ChoiceDialogOption {
  readonly id: string;
  readonly label: string;
  readonly description?: string;
  /** primary: acción recomendada (azul). danger: acción que borra (rojo). neutral: alternativa. */
  readonly tone?: "primary" | "danger" | "neutral";
}

export interface ChoiceDialogProps {
  readonly open: boolean;
  readonly title: string;
  readonly message: React.ReactNode;
  readonly icon?: ChoiceDialogIcon;
  readonly options: readonly ChoiceDialogOption[];
  readonly onSelect: (optionId: string) => void;
  readonly onClose: () => void;
  /** Texto del botón para salir sin elegir (por defecto "Cancelar"). null lo oculta. */
  readonly cancelLabel?: string | null;
  readonly busy?: boolean;
}

function DialogIcon({ icon }: { icon: ChoiceDialogIcon }) {
  const common = {
    className: "h-5 w-5",
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 2,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true
  };
  switch (icon) {
    case "bot":
      return (
        <svg {...common}>
          <rect x="3" y="8" width="18" height="12" rx="3" />
          <path d="M12 8V4" />
          <circle cx="12" cy="3" r="1" />
          <line x1="9" y1="13" x2="9" y2="15" />
          <line x1="15" y1="13" x2="15" y2="15" />
        </svg>
      );
    case "trash":
      return (
        <svg {...common}>
          <polyline points="3 6 5 6 21 6" />
          <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
          <path d="M10 11v6" />
          <path d="M14 11v6" />
          <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
        </svg>
      );
    case "warning":
      return (
        <svg {...common}>
          <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
          <line x1="12" y1="9" x2="12" y2="13" />
          <line x1="12" y1="17" x2="12.01" y2="17" />
        </svg>
      );
    case "menu":
    default:
      return (
        <svg {...common}>
          <path d="M4 4h12a4 4 0 0 1 4 4v12H8a4 4 0 0 1-4-4z" />
          <line x1="8" y1="9" x2="16" y2="9" />
          <line x1="8" y1="13" x2="16" y2="13" />
          <line x1="8" y1="17" x2="12" y2="17" />
        </svg>
      );
  }
}

const TONE_CLASSES: Record<NonNullable<ChoiceDialogOption["tone"]>, string> = {
  primary:
    "border-[#007BFF] bg-[#007BFF] text-white hover:bg-[#0069D9] [&_.choice-desc]:text-white/80",
  danger:
    "border-rose-500/50 bg-rose-500/10 text-rose-500 hover:bg-rose-500/15 [&_.choice-desc]:text-rose-500/80",
  neutral:
    "border-voxly-border bg-voxly-elevated text-voxly-text hover:border-[#007BFF]/60 [&_.choice-desc]:text-voxly-muted"
};

const ICON_CLASSES: Record<ChoiceDialogIcon, string> = {
  menu: "bg-[#007BFF]/12 text-[#007BFF]",
  bot: "bg-[#14B8A6]/15 text-[#0D9488]",
  trash: "bg-rose-500/12 text-rose-500",
  warning: "bg-amber-500/15 text-amber-500"
};

/**
 * Diálogo de decisión con estilo Voxly (reemplaza a `window.confirm`): título, explicación y
 * 2 o 3 opciones grandes con descripción. Se cierra con Escape o tocando afuera.
 */
export function ChoiceDialog({
  open,
  title,
  message,
  icon = "menu",
  options,
  onSelect,
  onClose,
  cancelLabel = "Cancelar",
  busy = false
}: ChoiceDialogProps) {
  const titleId = useId();
  const firstButtonRef = useRef<HTMLButtonElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const busyRef = useRef(busy);
  busyRef.current = busy;

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const timer = window.setTimeout(() => firstButtonRef.current?.focus(), 30);
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !busyRef.current) onCloseRef.current();
    }
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.clearTimeout(timer);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end justify-center bg-[#050811]/70 p-4 backdrop-blur-sm sm:items-center"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="w-full max-w-md rounded-3xl border border-voxly-border bg-voxly-surface p-6 shadow-2xl"
      >
        <div className="flex items-start gap-3.5">
          <span
            className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${ICON_CLASSES[icon]}`}
          >
            <DialogIcon icon={icon} />
          </span>
          <div className="min-w-0">
            <h2 id={titleId} className="text-base font-bold leading-snug text-voxly-text">
              {title}
            </h2>
            <div className="mt-1.5 text-xs leading-relaxed text-voxly-muted">
              {message}
            </div>
          </div>
        </div>

        <div className="mt-5 space-y-2.5">
          {options.map((opt, idx) => (
            <button
              key={opt.id}
              ref={idx === 0 ? firstButtonRef : undefined}
              type="button"
              disabled={busy}
              onClick={() => onSelect(opt.id)}
              className={`block w-full rounded-2xl border px-4 py-3 text-left transition active:scale-[0.99] disabled:opacity-60 ${
                TONE_CLASSES[opt.tone ?? "neutral"]
              }`}
            >
              <span className="block text-sm font-bold">{opt.label}</span>
              {opt.description && (
                <span className="choice-desc mt-0.5 block text-[11px] leading-snug">
                  {opt.description}
                </span>
              )}
            </button>
          ))}
        </div>

        {cancelLabel !== null && (
          <div className="mt-3 flex justify-center">
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              className="rounded-xl px-4 py-2 text-xs font-semibold text-voxly-muted transition hover:text-voxly-text disabled:opacity-60"
            >
              {cancelLabel}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
