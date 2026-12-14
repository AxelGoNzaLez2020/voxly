import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  calcularVariacionPorcentual,
  claveDiaLocal,
  construirSerieDiaria,
  rankingPlatosMasVendidos
} from "./index.js";

describe("Fase 6 — Analítica del Resumen del Restaurante (/logica)", () => {
  it("calcularVariacionPorcentual: sube, baja y devuelve null sin período anterior", () => {
    assert.equal(calcularVariacionPorcentual(112, 100), 12);
    assert.equal(calcularVariacionPorcentual(96, 100), -4);
    assert.equal(calcularVariacionPorcentual(50, 0), null);
    assert.equal(calcularVariacionPorcentual(0, 0), null);
    assert.equal(calcularVariacionPorcentual(0, 40), -100);
  });

  it("claveDiaLocal respeta la zona horaria del restaurante (Asunción)", () => {
    // 02:00 UTC del 5 de diciembre = 23:00 del 4 de diciembre en Asunción (UTC-3)
    assert.equal(
      claveDiaLocal(new Date("2026-12-05T02:00:00Z"), "America/Asuncion"),
      "2026-12-04"
    );
  });

  it("construirSerieDiaria rellena huecos en cero y agrupa montos, clientes únicos y llamadas", () => {
    const ahora = new Date("2026-12-04T18:00:00Z");
    const serie = construirSerieDiaria(
      [
        { timestamp: new Date("2026-12-04T15:00:00Z"), montoGs: 50000, clienteId: "c1" },
        { timestamp: new Date("2026-12-04T16:00:00Z"), montoGs: 30000, clienteId: "c1" },
        { timestamp: new Date("2026-12-02T15:00:00Z"), montoGs: 10000, clienteId: "c2" },
        { timestamp: new Date("2026-12-02T15:30:00Z"), esLlamada: true, clienteId: "c3" },
        { timestamp: new Date("2026-11-01T15:00:00Z"), montoGs: 99999 }
      ],
      7,
      ahora
    );
    assert.equal(serie.length, 7);
    assert.equal(serie[6]?.fecha, "2026-12-04");
    assert.equal(serie[6]?.montoGs, 80000);
    assert.equal(serie[6]?.clientes, 1);
    const dia2 = serie.find((p) => p.fecha === "2026-12-02");
    assert.equal(dia2?.montoGs, 10000);
    assert.equal(dia2?.clientes, 2);
    assert.equal(dia2?.llamadas, 1);
    assert.equal(serie.reduce((a, p) => a + p.montoGs, 0), 90000);
  });

  it("rankingPlatosMasVendidos solo cuenta platos que siguen en la carta y agrupa por nombre entre sucursales", () => {
    const items = [
      { productoId: "p1", nombre: "Bife de Chorizo", enMenu: true, cantidad: 3, subtotalGs: 285000 },
      { productoId: "p1b", nombre: "bife de chorizo ", enMenu: true, cantidad: 2, subtotalGs: 190000 },
      { productoId: "p2", nombre: "Empanadas", enMenu: true, cantidad: 4, subtotalGs: 60000 },
      { productoId: "p3", nombre: "Plato dado de baja", enMenu: false, cantidad: 50, subtotalGs: 999999 }
    ];
    const porSucursal = rankingPlatosMasVendidos(items);
    assert.equal(porSucursal[0]?.nombre, "Empanadas");
    assert.equal(porSucursal.some((p) => p.nombre === "Plato dado de baja"), false);

    const todas = rankingPlatosMasVendidos(items, { agruparPorNombre: true });
    assert.equal(todas[0]?.nombre, "Bife de Chorizo");
    assert.equal(todas[0]?.unidades, 5);
    assert.equal(todas[0]?.ingresosGs, 475000);
    assert.equal(todas.length, 2);
  });
});
