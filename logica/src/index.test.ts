import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  calcularResumenPedido,
  calculateVoiceQuotaStatus,
  construirMatrizCalorHorarios,
  createTenantContext,
  DEFAULT_HORARIOS_RESERVA,
  DEFAULT_PARAGUAY_CURRENCY,
  DEFAULT_PARAGUAY_LOCALE,
  DEFAULT_PARAGUAY_TIMEZONE,
  evaluarCancelacionPedido,
  formatGuaranies,
  maskEncryptedSecret,
  normalizeEmail,
  slugifyTenantName,
  validarTransicionPedido,
  verificarDisponibilidadReserva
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

  describe("Fase 2.5: verificarDisponibilidadReserva()", () => {
    const baseConfig = {
      acepta_reservas: true,
      capacidad_maxima_reservas: 40,
      duracion_reserva_min: 90,
      horarios_reserva_json: DEFAULT_HORARIOS_RESERVA,
      zona_horaria: "America/Asuncion"
    };

    it("aprueba una reserva dentro del horario habilitado y calcula cupos ocupados y restantes", () => {
      // Viernes 20:30 en Asunción (UTC-3 => 23:30 UTC)
      const inicio = new Date("2026-11-20T23:30:00.000Z");
      const existentes = [
        {
          id: "res_1",
          fecha_hora_inicio: new Date("2026-11-20T23:00:00.000Z"),
          fecha_hora_fin: new Date("2026-11-21T00:30:00.000Z"),
          cantidad_personas: 18,
          estado: "CONFIRMADA" as const
        },
        {
          id: "res_cancelada",
          fecha_hora_inicio: new Date("2026-11-20T23:00:00.000Z"),
          fecha_hora_fin: new Date("2026-11-21T00:30:00.000Z"),
          cantidad_personas: 20,
          estado: "CANCELADA" as const
        }
      ];

      const res = verificarDisponibilidadReserva(
        existentes,
        [],
        {
          fecha_hora_inicio: inicio,
          cantidad_personas: 6
        },
        baseConfig
      );

      assert.equal(res.disponible, true);
      assert.equal(res.cuposOcupados, 18);
      assert.equal(res.cuposRestantesAntes, 22);
      assert.equal(res.cuposRestantesDespues, 16);
      assert.equal(res.porcentajeOcupacionResultante, 60);
    });

    it("rechaza una reserva si supera capacidad_maxima_reservas o si choca con un bloqueo de Google Calendar", () => {
      const inicio = new Date("2026-11-20T23:30:00.000Z");
      const existentes = [
        {
          id: "res_1",
          fecha_hora_inicio: new Date("2026-11-20T23:00:00.000Z"),
          fecha_hora_fin: new Date("2026-11-21T00:30:00.000Z"),
          cantidad_personas: 36,
          estado: "SENTADA" as const
        }
      ];

      const excedida = verificarDisponibilidadReserva(
        existentes,
        [],
        {
          fecha_hora_inicio: inicio,
          cantidad_personas: 8
        },
        baseConfig
      );
      assert.equal(excedida.disponible, false);
      assert.equal(excedida.codigo, "CAPACIDAD_EXCEDIDA");

      const bloqueadoExt = verificarDisponibilidadReserva(
        [],
        [
          {
            id: "gcal_busy_1",
            titulo: "Evento Privado Corporativo",
            fecha_hora_inicio: new Date("2026-11-20T23:00:00.000Z"),
            fecha_hora_fin: new Date("2026-11-21T02:00:00.000Z"),
            bloquea_local_completo: true
          }
        ],
        {
          fecha_hora_inicio: inicio,
          cantidad_personas: 4
        },
        baseConfig
      );
      assert.equal(bloqueadoExt.disponible, false);
      assert.equal(bloqueadoExt.codigo, "BLOQUEADO_GOOGLE_CALENDAR");
    });

    it("rechaza reservas fuera del horario habilitado en horarios_reserva_json", () => {
      // Viernes 16:30 en Asunción (UTC-3 => 19:30 UTC), fuera de 11:30-15:30 y 18:30-23:45
      const fueraHorario = verificarDisponibilidadReserva(
        [],
        [],
        {
          fecha_hora_inicio: new Date("2026-11-20T19:30:00.000Z"),
          cantidad_personas: 4
        },
        baseConfig
      );
      assert.equal(fueraHorario.disponible, false);
      assert.equal(fueraHorario.codigo, "FUERA_DE_HORARIO");
    });
  });

  describe("Fase 2.5: construirMatrizCalorHorarios()", () => {
    it("construye la matriz 7 días x 14 franjas horarias en America/Asuncion y detecta el pico máximo", () => {
      // Viernes 20:15 Asunción (23:15 UTC)
      const viernes20h = "2026-11-20T23:15:00.000Z";
      const matriz = construirMatrizCalorHorarios(
        [
          { timestamp: viernes20h, tipo: "PEDIDO", cantidad: 14 },
          { timestamp: viernes20h, tipo: "LLAMADA", cantidad: 9 },
          { timestamp: viernes20h, tipo: "WHATSAPP", cantidad: 22 }
        ],
        "America/Asuncion"
      );

      assert.equal(matriz.dias.length, 7);
      assert.equal(matriz.horas.length, 14);
      assert.equal(matriz.celdas.length, 98);
      assert.notEqual(matriz.picoMaximo, null);
      assert.equal(matriz.picoMaximo?.diaNombre, "Viernes");
      assert.equal(matriz.picoMaximo?.franjaEtiqueta, "20:00–21:00");
      assert.equal(matriz.picoMaximo?.pedidos, 14);
      assert.equal(matriz.picoMaximo?.llamadas, 9);
      assert.equal(matriz.picoMaximo?.whatsapp, 22);
      assert.equal(matriz.picoMaximo?.totalEventos, 45);
    });
  });
});
