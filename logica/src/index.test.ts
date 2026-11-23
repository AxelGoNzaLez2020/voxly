import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  calcularResumenPedido,
  calculateVoiceQuotaStatus,
  createTenantContext,
  DEFAULT_PARAGUAY_CURRENCY,
  DEFAULT_PARAGUAY_LOCALE,
  DEFAULT_PARAGUAY_TIMEZONE,
  evaluarCancelacionPedido,
  formatGuaranies,
  maskEncryptedSecret,
  normalizeEmail,
  slugifyTenantName,
  validarTransicionPedido
} from "./index.js";
import {
  decryptSecretAes256Gcm,
  encryptSecretAes256Gcm
} from "./crypto.js";

const SAMPLE_MASTER_KEY =
  "8f4b2e91c7a6d5031e4f8a92b6c3d7e05a1f4c8b9d2e6a730c1b5e8f4a2d9c61";

describe("@voxly/logica — Motor Determinista Fase 0, 1 y 2", () => {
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

    it("normaliza emails en minúsculas, genera slugs limpios y evalúa cuotas de voz", () => {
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

  describe("Fase 2: calcularResumenPedido()", () => {
    it("calcula subtotal, modificadores, delivery, total y ganancia_estimada con snapshot de costo", () => {
      const res = calcularResumenPedido({
        tipo_entrega: "DELIVERY",
        costo_envio_zona: 12000,
        items: [
          {
            producto_id: "prod_1",
            nombre: "Hamburguesa Doble",
            cantidad: 2,
            precio_venta: 45000,
            costo_insumo: 18000,
            notas: "Bien cocido",
            modificadores: [
              { nombre: "Extra Cheddar", precio_extra: 5000 },
              { nombre: "Sin Cebolla", precio_extra: 0 }
            ]
          },
          {
            producto_id: "prod_2",
            nombre: "Papas Fritas Grandes",
            cantidad: 1,
            precio_venta: 20000,
            costo_insumo: 6000
          }
        ]
      });

      // Item 1: (45.000 + 5.000) * 2 = 100.000 | Costo: 18.000 * 2 = 36.000
      // Item 2: 20.000 * 1 = 20.000 | Costo: 6.000
      assert.equal(res.subtotal, 120000);
      assert.equal(res.costo_delivery, 12000);
      assert.equal(res.total, 132000);
      assert.equal(res.costo_total_insumos, 42000);
      assert.equal(res.ganancia_estimada, 78000);
      assert.equal(res.items[0]?.costo_unitario_snapshot, 18000);
      assert.equal(res.items[0]?.precio_unitario, 50000);
    });

    it("asigna costo_delivery = 0 cuando el tipo de entrega es RETIRO o MOSTRADOR", () => {
      const res = calcularResumenPedido({
        tipo_entrega: "MOSTRADOR",
        costo_envio_zona: 15000,
        items: [
          {
            producto_id: "prod_1",
            nombre: "Lomito Árabe",
            cantidad: 1,
            precio_venta: 38000,
            costo_insumo: 14000
          }
        ]
      });

      assert.equal(res.costo_delivery, 0);
      assert.equal(res.total, 38000);
      assert.equal(res.ganancia_estimada, 24000);
    });
  });

  describe("Fase 2: validarTransicionPedido()", () => {
    it("permite transiciones válidas y bloquea pasar de CANCELADO a ENTREGADO", () => {
      assert.equal(validarTransicionPedido("NUEVO", "EN_COCINA").valido, true);
      assert.equal(validarTransicionPedido("EN_COCINA", "LISTO").valido, true);
      assert.equal(validarTransicionPedido("LISTO", "EN_CAMINO").valido, true);
      assert.equal(
        validarTransicionPedido("EN_CAMINO", "ENTREGADO").valido,
        true
      );
      assert.equal(
        validarTransicionPedido("CANCELADO", "ENTREGADO").valido,
        false
      );
      assert.equal(
        validarTransicionPedido("ENTREGADO", "CANCELADO").valido,
        false
      );
    });
  });

  describe("Fase 2: evaluarCancelacionPedido()", () => {
    it("permite cancelar un pedido NUEVO sin disparar alerta en cocina", () => {
      const ev = evaluarCancelacionPedido(
        {
          estado: "NUEVO",
          aceptado_at: null,
          pagado: false,
          metodo_pago: "EFECTIVO"
        },
        {
          permite_cancelacion_cliente: true,
          minutos_limite_cancelacion: 5
        }
      );

      assert.equal(ev.permitido, true);
      assert.equal(ev.alertaCocina, false);
      assert.equal(ev.requiereDevolucion, false);
    });

    it("permite cancelar EN_COCINA dentro del límite de minutos y activa alertaCocina + requiereDevolucion si fue TRANSFERENCIA pagada", () => {
      const ahora = new Date("2026-11-23T14:10:00.000Z");
      const aceptadoHace3Min = new Date("2026-11-23T14:07:00.000Z");

      const ev = evaluarCancelacionPedido(
        {
          estado: "EN_COCINA",
          aceptado_at: aceptadoHace3Min,
          pagado: true,
          metodo_pago: "TRANSFERENCIA"
        },
        {
          permite_cancelacion_cliente: true,
          minutos_limite_cancelacion: 5
        },
        ahora
      );

      assert.equal(ev.permitido, true);
      assert.equal(ev.alertaCocina, true);
      assert.equal(ev.requiereDevolucion, true);
    });

    it("rechaza cancelación automática cuando supera los minutos límite en cocina o ya está LISTO", () => {
      const ahora = new Date("2026-11-23T14:20:00.000Z");
      const aceptadoHace8Min = new Date("2026-11-23T14:12:00.000Z");

      const ev = evaluarCancelacionPedido(
        {
          estado: "EN_COCINA",
          aceptado_at: aceptadoHace8Min,
          pagado: false,
          metodo_pago: "EFECTIVO"
        },
        {
          permite_cancelacion_cliente: true,
          minutos_limite_cancelacion: 5
        },
        ahora
      );

      assert.equal(ev.permitido, false);
      assert.equal(ev.requiereAtencionHumana, true);
    });
  });
});
