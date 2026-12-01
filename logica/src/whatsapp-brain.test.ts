import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  calcularDelayHumano,
  construirSystemPromptWhatsApp,
  sanitizarRespuestaHumana
} from "./index.js";

describe("Fase 3 — Cerebro Humano Determinista de WhatsApp (/logica)", () => {
  it("sanitizarRespuestaHumana elimina el 100% de los emojis y Markdown cuando nivelEmojis === 'NINGUNO'", () => {
    const raw =
      "### ¡Hola! 👋🍔 Confirmado tu **Lomito Árabe** por **Gs. 45.000** 🚀🔥. ¿Con factura? 😊";
    const sanitized = sanitizarRespuestaHumana(raw, "NINGUNO");

    assert.equal(
      sanitized,
      "¡Hola! Confirmado tu Lomito Árabe por Gs. 45.000 . ¿Con factura?"
    );
    assert.equal(/👋|🍔|🚀|🔥|😊/u.test(sanitized), false);
    assert.equal(sanitized.includes("**"), false);
    assert.equal(sanitized.includes("###"), false);
  });

  it("sanitizarRespuestaHumana permite máximo 1 emoji cuando nivelEmojis === 'MINIMO'", () => {
    const raw = "Perfecto 🙌 tu pedido ya entró a cocina 🍔🔥";
    const sanitized = sanitizarRespuestaHumana(raw, "MINIMO");

    assert.equal(sanitized.includes("🙌"), true);
    assert.equal(sanitized.includes("🍔"), false);
    assert.equal(sanitized.includes("🔥"), false);
  });

  it("calcularDelayHumano mantiene el delay realista dentro del rango [1800ms, 5000ms]", () => {
    const corto = calcularDelayHumano("Hola, ¿qué tal?", 2);
    const largo = calcularDelayHumano(
      "Confirmado. Tu pedido de 2 Hamburguesas Doble Cabrera con Extra Cheddar y envío a Villa Morra tiene un total de Gs. 126.000. Ya pasó a cocina.",
      4
    );

    assert.equal(corto.delayMs >= 1800 && corto.delayMs <= 5000, true);
    assert.equal(largo.delayMs >= 1800 && largo.delayMs <= 5000, true);
    assert.equal(largo.delayMs > corto.delayMs, true);
  });

  it("construirSystemPromptWhatsApp inyecta nivel de formalidad, reglas cero emojis, menú Redis y memoria del cliente", () => {
    const prompt = construirSystemPromptWhatsApp({
      organizacionNombre: "La Cabrera Asunción",
      sucursalNombre: "Casa Matriz Santa Teresa",
      nivelFormalidad: "FORMAL_EJECUTIVO",
      nivelEmojis: "NINGUNO",
      nombreAsistente: "Sofía",
      tieneMenuPdf: true,
      aceptaDelivery: true,
      aceptaRetiro: true,
      emiteFacturaRuc: true,
      datosTransferencia: "Banco Itaú - Alias: CABRERA.PY - RUC 80012345-6",
      horariosAtencionTexto: "Lunes a Domingo de 11:30 a 23:30",
      instruccionesExtraLocal: "Tiempo estimado de delivery 35 minutos.",
      permiteCancelacionCliente: true,
      minutosLimiteCancelacion: 5,
      aceptaReservas: true,
      capacidadMaximaReservas: 44,
      duracionReservaMin: 90,
      platosDisponibles: [
        {
          id: "prod-1",
          categoria: "Cortes & Parrilla",
          nombre: "Ojo de Bife Premium 400g",
          precioVenta: 98000,
          modificadores: [
            {
              id: "mod-1",
              nombre: "Punto Jugoso",
              precioExtra: 0,
              obligatorio: true
            }
          ]
        }
      ],
      zonasDelivery: [
        {
          id: "zona-1",
          nombreZona: "Villa Morra / Santa Teresa",
          costoEnvio: 10000
        }
      ],
      cliente: {
        telefono: "+595981777888",
        nombre: "Roberto Giménez",
        ultimaDireccion: "Av. Aviadores del Chaco 1450",
        ultimaLat: -25.28219,
        ultimaLng: -57.56312,
        ruc: "4589123-4",
        razonSocial: "Roberto Giménez S.A."
      }
    });

    assert.equal(prompt.includes("Sofía"), true);
    assert.equal(prompt.includes('Tratá al cliente siempre de "usted"'), true);
    assert.equal(prompt.includes("REGLA ESTRICTA CERO EMOJIS [NINGUNO]"), true);
    assert.equal(prompt.includes("enviarMenuPDF"), true);
    assert.equal(prompt.includes("Gs. 98.000"), true);
    assert.equal(prompt.includes("Roberto Giménez S.A."), true);
    assert.equal(prompt.includes("Banco Itaú - Alias: CABRERA.PY"), true);
  });
});
