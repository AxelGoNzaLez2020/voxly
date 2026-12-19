"use client";

import React, { useId, useMemo } from "react";
import { PULPI_POSES, type PulpiPose } from "./pulpi-poses";

/**
 * Dibujo de Pulpi. Cada instancia renombra los ids internos del SVG (degradados) para que
 * varias copias en la misma pantalla no se pisen entre sí.
 */
export function PulpiFigura({
  pose,
  className = "",
  espejo = false
}: {
  readonly pose: PulpiPose;
  readonly className?: string;
  /** Lo da vuelta para que mire (y señale) hacia la izquierda. */
  readonly espejo?: boolean;
}) {
  const crudo = useId();
  const prefijo = `pp${crudo.replace(/[^a-zA-Z0-9]/g, "")}`;
  const dibujo = PULPI_POSES[pose];

  const html = useMemo(
    () =>
      dibujo.inner
        .replace(/id="([^"]+)"/g, `id="${prefijo}$1"`)
        .replace(/url\(#/g, `url(#${prefijo}`)
        .replace(/href="#/g, `href="#${prefijo}`),
    [dibujo, prefijo]
  );

  return (
    <svg
      viewBox={dibujo.viewBox}
      aria-hidden="true"
      focusable="false"
      className={`pulpi-svg ${espejo ? "pulpi-espejo" : ""} ${className}`}
      // Dibujo fijo de la mascota, sin datos del usuario.
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
