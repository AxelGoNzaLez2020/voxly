import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  calcularRangoReporte,
  deduplicarPlatosImportados,
  inicioDiaLocalUtc,
  planificarImportacionCarta,
  sumarDiasLocal
} from "./index.js";

const existentes = [
  {
    id: "p-bife",
    nombre: "Bife de Chorizo",
    descripcion: "Corte a la parrilla",
    costoInsumoGs: 41000,
    modificadores: [{ id: "m-jugoso", nombre: "Punto jugoso" }]
  },
  {
    id: "p-coca",
    nombre: "Coca-Cola 500 ml",
    descripcion: null,
    costoInsumoGs: 0,
    modificadores: []
  }
];

const importados = [
  {
    nombre: "bife de chorizo ",
    descripcion: "",
    categoria: "Parrilla",
    precioGs: 105000,
    costoInsumoGs: 36750,
    modificadores: [
      { nombre: "Punto Jugoso", precioExtraGs: 0, obligatorio: true },
      { nombre: "Chimichurri", precioExtraGs: 3000, obligatorio: false }
    ]
  },
  {
    nombre: "Coca-Cola 500 ml",
    descripcion: null,
    categoria: "Bebidas sin alcohol",
    precioGs: 13000,
    costoInsumoGs: 4550,
    modificadores: []
  },
  {
    nombre: "Jugo de naranja",
    descripcion: "Exprimido",
    categoria: "Jugos y licuados",
    precioGs: 15000,
    costoInsumoGs: 5250,
    modificadores: []
  }
];

describe("Fase 6b — Importación de carta (/logica)", () => {
  it("REEMPLAZAR quita todos los platos actuales y crea los del menú nuevo", () => {
    const plan = planificarImportacionCarta(existentes, importados, "REEMPLAZAR");
    assert.deepEqual(plan.quitarIds, ["p-bife", "p-coca"]);
    assert.equal(plan.crear.length, 3);
    assert.equal(plan.actualizar.length, 0);
  });

  it("SUMAR_ACTUALIZAR actualiza por nombre, respeta el costo del dueño y agrega los nuevos", () => {
    const plan = planificarImportacionCarta(
      existentes,
      importados,
      "SUMAR_ACTUALIZAR"
    );
    assert.equal(plan.quitarIds.length, 0);
    assert.deepEqual(
      plan.crear.map((p) => p.nombre),
      ["Jugo de naranja"]
    );
    const bife = plan.actualizar.find((a) => a.id === "p-bife");
    assert.ok(bife);
    assert.equal(bife.precioGs, 105000);
    assert.equal(bife.costoInsumoGs, 41000, "conserva el costo cargado");
    assert.equal(bife.descripcion, "Corte a la parrilla", "sin descripción nueva queda la anterior");
    assert.equal(bife.categoria, "Parrilla");
    assert.deepEqual(bife.modificadoresActualizar, [
      { id: "m-jugoso", precioExtraGs: 0, obligatorio: true }
    ]);
    assert.deepEqual(
      bife.modificadoresCrear.map((m) => m.nombre),
      ["Chimichurri"]
    );
    const coca = plan.actualizar.find((a) => a.id === "p-coca");
    assert.equal(coca?.costoInsumoGs, 4550, "sin costo previo toma el sugerido");
  });

  it("deduplicarPlatosImportados une repetidos y descarta filas vacías", () => {
    const jugo = importados[2];
    assert.ok(jugo);
    const limpio = deduplicarPlatosImportados([
      { ...jugo, precioGs: 14000 },
      { ...jugo, nombre: "JUGO DE NARANJA", precioGs: 15000 },
      { ...jugo, nombre: "   " }
    ]);
    assert.equal(limpio.length, 1);
    assert.equal(limpio[0]?.precioGs, 15000);
  });
});

describe("Fase 6b — Rangos de reportes en la zona horaria del restaurante (/logica)", () => {
  // 2026-12-04 01:30 UTC = 2026-12-03 22:30 en Asunción (UTC-3)
  const ahora = new Date("2026-12-04T01:30:00.000Z");

  it("inicioDiaLocalUtc respeta UTC-3 de Asunción", () => {
    assert.equal(
      inicioDiaLocalUtc("2026-12-03", "America/Asuncion").toISOString(),
      "2026-12-03T03:00:00.000Z"
    );
    assert.equal(sumarDiasLocal("2026-12-31", 1), "2027-01-01");
  });

  it("HOY usa el día local aunque en UTC ya sea mañana", () => {
    const r = calcularRangoReporte({ preset: "HOY", ahora, zonaHoraria: "America/Asuncion" });
    assert.equal(r.desdeDia, "2026-12-03");
    assert.equal(r.desde.toISOString(), "2026-12-03T03:00:00.000Z");
    assert.equal(r.hasta.toISOString(), "2026-12-04T02:59:59.999Z");
  });

  it("7D son 7 días contando hoy; MES arranca el día 1", () => {
    const siete = calcularRangoReporte({ preset: "7D", ahora, zonaHoraria: "America/Asuncion" });
    assert.equal(siete.desdeDia, "2026-11-27");
    assert.equal(siete.hastaDia, "2026-12-03");
    const mes = calcularRangoReporte({ preset: "MES", ahora, zonaHoraria: "America/Asuncion" });
    assert.equal(mes.desdeDia, "2026-12-01");
  });

  it("CUSTOM ordena fechas invertidas y cae en HOY si faltan", () => {
    const r = calcularRangoReporte({
      preset: "CUSTOM",
      ahora,
      desde: "2026-12-02",
      hasta: "2026-11-28"
    });
    assert.equal(r.desdeDia, "2026-11-28");
    assert.equal(r.hastaDia, "2026-12-02");
    const incompleto = calcularRangoReporte({ preset: "CUSTOM", ahora, desde: "2026-12-02" });
    assert.equal(incompleto.preset, "HOY");
    const invalido = calcularRangoReporte({ preset: "CUSTOM", ahora, desde: "2026-02-30", hasta: "2026-03-01" });
    assert.equal(invalido.preset, "HOY");
  });
});
