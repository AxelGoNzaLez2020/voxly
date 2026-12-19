import assert from "node:assert/strict";
import { test } from "node:test";
import {
  construirHorariosAtencion,
  errorDiaAtencion,
  horariosAtencionConfigurados,
  textoHorariosParaBot,
  type DiaAtencion
} from "./horarios-atencion.js";

const semana = (franjas: DiaAtencion["franjas"], cerrados: number[] = []): DiaAtencion[] =>
  [1, 2, 3, 4, 5, 6, 7].map((dia) => ({ dia, abierto: !cerrados.includes(dia), franjas: cerrados.includes(dia) ? [] : franjas }));

test("agrupa días iguales en el resumen", () => {
  const h = construirHorariosAtencion(semana([{ desde: "18:30", hasta: "23:45" }, { desde: "11:30", hasta: "15:30" }], [7]));
  assert.equal(h?.resumen, "Lunes a sábado: 11:30 a 15:30 y 18:30 a 23:45 · Domingo: cerrado");
});

test("sin días abiertos no se guarda nada", () => {
  assert.equal(construirHorariosAtencion(semana([], [1, 2, 3, 4, 5, 6, 7])), null);
  assert.equal(horariosAtencionConfigurados(null), false);
});

test("el texto de ejemplo viejo cuenta como configurado, el vacío no", () => {
  assert.equal(horariosAtencionConfigurados({ resumen: "Lunes a domingo 11 a 23" }), true);
  assert.equal(horariosAtencionConfigurados({ resumen: "  " }), false);
});

test("valida los turnos", () => {
  assert.notEqual(errorDiaAtencion({ dia: 1, abierto: true, franjas: [] }), null);
  assert.notEqual(errorDiaAtencion({ dia: 1, abierto: true, franjas: [{ desde: "10:00", hasta: "10:00" }] }), null);
  assert.equal(errorDiaAtencion({ dia: 1, abierto: true, franjas: [{ desde: "18:00", hasta: "01:00" }] }), null);
});

test("dice si está abierto ahora, incluso pasada la medianoche", () => {
  const h = construirHorariosAtencion(semana([{ desde: "18:00", hasta: "01:00" }]));
  // Sábado 2026-12-19 00:30 en Asunción (UTC-3) = 03:30 UTC: sigue el turno del viernes.
  const t1 = textoHorariosParaBot(h, { ahora: new Date("2026-12-19T03:30:00Z"), zonaHoraria: "America/Asuncion" });
  assert.match(t1 ?? "", /ABIERTO hasta las 01:00/);
  // Sábado 10:00 local: cerrado, abre hoy a las 18:00.
  const t2 = textoHorariosParaBot(h, { ahora: new Date("2026-12-19T13:00:00Z"), zonaHoraria: "America/Asuncion" });
  assert.match(t2 ?? "", /CERRADO; abre hoy a las 18:00/);
});
