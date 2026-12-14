import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  calcularFacturaUso,
  costoLlamadaMicros,
  costoTurnoChatMicros,
  DEFAULT_PLANES_CONFIG_VOZ,
  formatUsdCents,
  montoCuotaInstalacionCents,
  normalizarMatrizPlanesVoz,
  periodoAnterior
} from "./index.js";

describe("Facturación por uso en dólares", () => {
  it("formatea dólares al estilo de Paraguay", () => {
    assert.equal(formatUsdCents(22900), "US$ 229");
    assert.equal(formatUsdCents(5), "US$ 0,05");
    assert.equal(formatUsdCents(123450), "US$ 1.234,50");
  });

  it("calcula el período anterior, incluso en enero", () => {
    assert.equal(periodoAnterior("2026-12"), "2026-11");
    assert.equal(periodoAnterior("2027-01"), "2026-12");
  });

  it("reparte la instalación en cuotas sin perder centavos", () => {
    assert.equal(montoCuotaInstalacionCents(45000, 3, 1), 15000);
    assert.equal(montoCuotaInstalacionCents(10000, 3, 1), 3333);
    assert.equal(montoCuotaInstalacionCents(10000, 3, 3), 3334);
    assert.equal(montoCuotaInstalacionCents(10000, 3, 4), 0);
  });

  it("estima el costo de una respuesta del bot y de una llamada", () => {
    // 40.000 tokens de entrada + 1.600 de salida ≈ US$ 0,007
    assert.equal(
      costoTurnoChatMicros({ promptTokens: 40000, completionTokens: 1600, caracteresAudio: 0, audioEntrante: false }),
      6960
    );
    assert.equal(costoLlamadaMicros(0.42, 120), 420000);
    assert.equal(costoLlamadaMicros(null, 120), 300000);
  });

  it("cobra excedentes, sucursales y líneas extra del plan Plus", () => {
    const f = calcularFacturaUso({
      plan: DEFAULT_PLANES_CONFIG_VOZ.PRO,
      precioMensualCents: 22900,
      limiteConversaciones: null,
      minutosIncluidos: 300,
      conversacionesUsadas: 3200,
      minutosUsados: 350,
      sucursalesActivas: 2,
      lineasExtra: 1,
      costoProveedoresMicros: 120 * 1_000_000
    });
    assert.equal(f.conversacionesExtra, 200);
    assert.equal(f.montoConversacionesExtraCents, 1000); // 200 × US$ 0,05
    assert.equal(f.minutosExtra, 50);
    assert.equal(f.montoMinutosExtraCents, 2250); // 50 × US$ 0,45
    assert.equal(f.montoSucursalesExtraCents, 2900);
    assert.equal(f.montoLineasExtraCents, 2500);
    assert.equal(f.totalCents, 22900 + 1000 + 2250 + 2900 + 2500);
    assert.equal(f.costoCents, 12000);
    assert.equal(f.gananciaCents, f.totalCents - 12000);
  });

  it("el plan Start no cobra minutos aunque figuren llamadas", () => {
    const f = calcularFacturaUso({
      plan: DEFAULT_PLANES_CONFIG_VOZ.ESENCIAL,
      precioMensualCents: 5900,
      limiteConversaciones: null,
      minutosIncluidos: 0,
      conversacionesUsadas: 500,
      minutosUsados: 10,
      sucursalesActivas: 1,
      lineasExtra: 0,
      costoProveedoresMicros: 0
    });
    assert.equal(f.minutosExtra, 0);
    assert.equal(f.totalCents, 5900);
    assert.equal(f.porcentajeConversaciones, 50);
  });

  it("una configuración vieja sin precios hereda los de lista", () => {
    const m = normalizarMatrizPlanesVoz({
      PRO: { vozTelefonica: true, vozPersonalizada: false, minutosIncluidos: 500, maxLlamadasSimultaneas: 2 }
    });
    assert.equal(m.PRO.minutosIncluidos, 500);
    assert.equal(m.PRO.precioMensualCents, 22900);
    assert.equal(m.PRO.conversacionesIncluidas, 3000);
  });
});
