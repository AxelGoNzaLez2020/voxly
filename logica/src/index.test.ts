import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  createTenantContext,
  DEFAULT_PARAGUAY_CURRENCY,
  DEFAULT_PARAGUAY_LOCALE,
  DEFAULT_PARAGUAY_TIMEZONE,
  formatGuaranies
} from "./index.js";

describe("@voxly/logica — Fase 0: Helpers Base Deterministas", () => {
  describe("formatGuaranies()", () => {
    it("formatea montos positivos con separador de miles '.' y prefijo 'Gs. '", () => {
      assert.equal(formatGuaranies(150000), "Gs. 150.000");
      assert.equal(formatGuaranies(1250000), "Gs. 1.250.000");
      assert.equal(formatGuaranies(0), "Gs. 0");
      assert.equal(formatGuaranies(999), "Gs. 999");
    });

    it("formatea montos negativos y redondea decimales al entero más cercano", () => {
      assert.equal(formatGuaranies(-25500), "-Gs. 25.500");
      assert.equal(formatGuaranies(15000.6), "Gs. 15.001");
      assert.equal(formatGuaranies(BigInt(5000000)), "Gs. 5.000.000");
    });

    it("permite omitir el símbolo monetario cuando includeSymbol es false", () => {
      assert.equal(
        formatGuaranies(380000, { includeSymbol: false }),
        "380.000"
      );
    });

    it("lanza RangeError ante valores NaN o Infinity", () => {
      assert.throws(() => formatGuaranies(Number.NaN), RangeError);
      assert.throws(() => formatGuaranies(Number.POSITIVE_INFINITY), RangeError);
    });
  });

  describe("createTenantContext()", () => {
    it("crea un contexto inmutable con localización por defecto de Paraguay", () => {
      const ctx = createTenantContext({
        restauranteId: "tenant_rest_001",
        slug: "asado-central"
      });

      assert.equal(ctx.restauranteId, "tenant_rest_001");
      assert.equal(ctx.slug, "asado-central");
      assert.equal(ctx.rubro, "RESTAURANTE");
      assert.equal(ctx.timezone, DEFAULT_PARAGUAY_TIMEZONE);
      assert.equal(ctx.currency, DEFAULT_PARAGUAY_CURRENCY);
      assert.equal(ctx.locale, DEFAULT_PARAGUAY_LOCALE);
      assert.equal(Object.isFrozen(ctx), true);
    });

    it("rechaza la creación de TenantContext sin restauranteId", () => {
      assert.throws(
        () =>
          createTenantContext({
            restauranteId: "   ",
            slug: "local-invalido"
          }),
        /VIOLACIÓN ZERO-TRUST/
      );
    });
  });
});
