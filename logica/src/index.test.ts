import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  calculateVoiceQuotaStatus,
  createTenantContext,
  DEFAULT_PARAGUAY_CURRENCY,
  DEFAULT_PARAGUAY_LOCALE,
  DEFAULT_PARAGUAY_TIMEZONE,
  formatGuaranies,
  maskEncryptedSecret,
  normalizeEmail,
  slugifyTenantName
} from "./index.js";
import {
  decryptSecretAes256Gcm,
  encryptSecretAes256Gcm
} from "./crypto.js";

const SAMPLE_MASTER_KEY =
  "8f4b2e91c7a6d5031e4f8a92b6c3d7e05a1f4c8b9d2e6a730c1b5e8f4a2d9c61";

describe("@voxly/logica — Helpers Deterministas Multi-Sucursal y Criptografía Zero-Trust", () => {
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

  describe("createTenantContext() & Helpers Multi-Sucursal", () => {
    it("crea un contexto inmutable con organizacionId, sucursalId y localización de Paraguay", () => {
      const ctx = createTenantContext({
        organizacionId: "org_001",
        sucursalId: "suc_matriz_001",
        slug: "asado-central"
      });

      assert.equal(ctx.organizacionId, "org_001");
      assert.equal(ctx.restauranteId, "org_001");
      assert.equal(ctx.sucursalId, "suc_matriz_001");
      assert.equal(ctx.slug, "asado-central");
      assert.equal(ctx.rubro, "GASTRONOMIA");
      assert.equal(ctx.timezone, DEFAULT_PARAGUAY_TIMEZONE);
      assert.equal(ctx.currency, DEFAULT_PARAGUAY_CURRENCY);
      assert.equal(ctx.locale, DEFAULT_PARAGUAY_LOCALE);
      assert.equal(Object.isFrozen(ctx), true);
    });

    it("rechaza la creación de TenantContext sin organizacionId", () => {
      assert.throws(
        () =>
          createTenantContext({
            organizacionId: "   ",
            slug: "local-invalido"
          }),
        /VIOLACIÓN ZERO-TRUST/
      );
    });

    it("normaliza emails en minúsculas, genera slugs limpios y evalúa cuotas de voz (>80% y >=100%)", () => {
      assert.equal(
        normalizeEmail("  Axel.Admin@Gmail.COM "),
        "axel.admin@gmail.com"
      );
      assert.equal(
        slugifyTenantName("Lomitería & Pizzería Ñemby #1"),
        "lomiteria-pizzeria-nemby-1"
      );
      assert.deepEqual(calculateVoiceQuotaStatus(150, 300), {
        percentage: 50,
        level: "NORMAL"
      });
      assert.deepEqual(calculateVoiceQuotaStatus(255, 300), {
        percentage: 85,
        level: "ALERTA_80"
      });
      assert.deepEqual(calculateVoiceQuotaStatus(310, 300), {
        percentage: 103,
        level: "LIMITE_100"
      });
    });
  });

  describe("AES-256-GCM Cifrado Autenticado en Reposo", () => {
    it("encripta y desencripta un token generando IVs distintos en cada ejecución", () => {
      const secretToken = "evo_tok_paraguay_2026_super_secret";
      const enc1 = encryptSecretAes256Gcm(secretToken, SAMPLE_MASTER_KEY);
      const enc2 = encryptSecretAes256Gcm(secretToken, SAMPLE_MASTER_KEY);

      assert.notEqual(enc1, enc2);
      assert.equal(enc1.startsWith("v1:"), true);
      assert.equal(decryptSecretAes256Gcm(enc1, SAMPLE_MASTER_KEY), secretToken);
      assert.equal(decryptSecretAes256Gcm(enc2, SAMPLE_MASTER_KEY), secretToken);
    });

    it("detecta manipulación del ciphertext o authTag y aborta la desencriptación", () => {
      const enc = encryptSecretAes256Gcm(
        "token_integro_123",
        SAMPLE_MASTER_KEY
      );
      const parts = enc.split(":");
      const tamperedCipher =
        parts[3]?.slice(0, -2) + (parts[3]?.endsWith("aa") ? "bb" : "aa");
      const tamperedPayload = `${parts[0]}:${parts[1]}:${parts[2]}:${tamperedCipher}`;

      assert.throws(() =>
        decryptSecretAes256Gcm(tamperedPayload, SAMPLE_MASTER_KEY)
      );
    });

    it("enmascara el payload cifrado sin exponer el token original", () => {
      const enc = encryptSecretAes256Gcm("mi_token_secreto", SAMPLE_MASTER_KEY);
      const masked = maskEncryptedSecret(enc);
      assert.equal(masked?.startsWith("••••••••"), true);
      assert.equal(masked?.includes("mi_token_secreto"), false);
    });
  });
});
