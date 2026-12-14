import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildAuthenticatedWebhookUrl,
  ElevenLabsClient,
  EvolutionWhatsAppProvider,
  GoogleCalendarClient,
  OpenAIMenuExtractorClient,
  parsearCartaEnTexto,
  parsearPrecioGuaranies,
  VapiTelephonyClient
} from "./index.js";

describe("@voxly/apis — Adaptadores Privados Evolution API y OpenAI Menu Extractor", () => {
  it("reporta Evolution caído como error explícito (sin QR falso) y sin exponer URL ni API Key interna", async () => {
    const provider = new EvolutionWhatsAppProvider({
      baseUrl: "http://localhost:59999",
      apiKey: "super_secret_evolution_key",
      timeoutMs: 250
    });

    const created = await provider.createInstance({
      restauranteId: "rest_123",
      instanceName: "voxly_asado_central",
      instanceToken: "token_instancia_123"
    });

    assert.equal(created.instanceName, "voxly_asado_central");
    assert.equal(created.status, "DESCONECTADO");
    assert.equal(created.qrBase64, null);
    assert.equal(created.errorCode, "PROVEEDOR_NO_DISPONIBLE");

    const status = await provider.getConnectionStatus(
      "rest_123",
      "voxly_asado_central"
    );
    assert.equal(status.normalizedStatus, "DESCONECTADO");
    assert.equal(status.verified, false);
    assert.equal(status.errorCode, "PROVEEDOR_NO_DISPONIBLE");

    const serialized = JSON.stringify({ created, status });
    assert.equal(serialized.includes("super_secret_evolution_key"), false);
    assert.equal(serialized.includes("59999"), false);
  });

  it("agrega el secreto del webhook en la query para Evolution v1.8", () => {
    const url = buildAuthenticatedWebhookUrl(
      "http://host.docker.internal:4000/api/webhooks/whatsapp",
      "secreto_de_prueba_123"
    );
    assert.equal(
      url,
      "http://host.docker.internal:4000/api/webhooks/whatsapp?secret=secreto_de_prueba_123"
    );
  });

  it("extrae platos desde CSV o fallback asistido cuando OPENAI_API_KEY es placeholder sin romper el servidor", async () => {
    const extractor = new OpenAIMenuExtractorClient({
      apiKey: "sk-proj-local-placeholder-phase-0"
    });

    // Sin archivo ni texto no hay nada que leer: no inventa platos
    const resVacio = await extractor.extractMenuFromUpload({
      fileName: "carta_parrilla_2026.pdf",
      mimeType: "application/pdf"
    });
    assert.equal(resVacio.ok, false);
    assert.equal(resVacio.platos.length, 0);

    // Con un PDF pero sin clave real: platos de ejemplo, avisados como modo de prueba
    const resPdf = await extractor.extractMenuFromUpload({
      fileName: "carta_parrilla_2026.pdf",
      mimeType: "application/pdf",
      fileBase64: Buffer.from("%PDF-1.4 carta de prueba").toString("base64")
    });

    assert.equal(resPdf.ok, true);
    assert.equal(resPdf.usedOpenAI, false);
    assert.match(resPdf.warningMessage ?? "", /Modo de prueba/);
    assert.equal(resPdf.platos.length > 0, true);
    assert.equal(
      resPdf.platos.some((p) => p.confianza_baja),
      true
    );

    const resCsv = await extractor.extractMenuFromUpload({
      fileName: "menu.csv",
      mimeType: "text/csv",
      rawTextOrCsv:
        "Hamburguesas,Burger Clásica,45000,Con papas\nBebidas,Coca Cola 500ml,12000,Fría"
    });

    assert.equal(resCsv.ok, true);
    assert.equal(resCsv.platos.length, 2);
    assert.equal(resCsv.platos[0]?.precio_venta, 45000);
  });

  it("sincroniza reservas con GoogleCalendarClient en modo tolerante a fallos sin exponer tokens OAuth", async () => {
    const gcal = new GoogleCalendarClient({
      clientId: "placeholder_client_id",
      clientSecret: "placeholder_client_secret",
      redirectUri: "http://localhost:4000/reservas/google-calendar/callback"
    });

    const authInfo = gcal.buildBranchAuthUrl({
      sucursalId: "suc_01",
      stateToken: "state_123"
    });
    assert.equal(authInfo.mode, "local_simulated");

    const tokens = await gcal.exchangeCodeForTokens("sim_gcal_suc_01");
    assert.equal(tokens.mode, "local_simulated");

    const createdEvt = await gcal.createCalendarEvent(tokens, "primary", {
      reservaId: "8d3e4f5a-1111-2222-3333-444455556666",
      sucursalNombre: "Casa Matriz Santa Teresa",
      restauranteNombre: "La Cabrera Asunción",
      nombreCliente: "Valeria Gómez",
      telefonoCliente: "+595981444555",
      cantidadPersonas: 4,
      fechaHoraInicio: new Date("2026-11-23T23:00:00.000Z"),
      fechaHoraFin: new Date("2026-11-24T00:30:00.000Z"),
      zonaOMesa: "Terraza",
      canal: "VOZ",
      estado: "CONFIRMADA",
      notas: "Aniversario"
    });

    assert.equal(createdEvt.ok, true);
    assert.equal(createdEvt.googleEventId?.startsWith("gcal_evt_"), true);
  });

  it("VapiTelephonyClient opera plug-and-play sin API keys y valida/normaliza webhooks de voz", async () => {
    const vapi = new VapiTelephonyClient({
      apiKey: "placeholder_vapi_key",
      elevenLabsApiKey: "placeholder_11labs_key",
      webhookSecret: "secret_vapi_test_2026"
    });

    const syncRes = await vapi.syncAssistant({
      organizacion: { id: "org-1", nombre: "La Cabrera Asunción" },
      sucursal: { id: "suc-1", nombre: "Casa Matriz Santa Teresa" },
      voiceConfig: {
        voiceId: "JBFqnCBsd6RMkjVDRZzb",
        estabilidad: 0.55,
        similitud: 0.8,
        velocidad: 1.0
      },
      systemPrompt: "Sos la recepcionista de La Cabrera.",
      webhookUrl: "http://localhost:4000/api/webhooks/voz",
      webhookSecret: "secret_vapi_test_2026",
      tools: []
    });

    assert.equal(syncRes.ok, true);
    assert.equal(syncRes.configured, false);
    assert.equal(syncRes.missingKeys.includes("VAPI_API_KEY"), true);
    assert.equal(syncRes.missingKeys.includes("ELEVENLABS_API_KEY"), true);

    const badWebhook = vapi.parseIncomingWebhook(
      { "x-vapi-secret": "wrong_secret" },
      { message: { type: "call-started" } }
    );
    assert.equal(badWebhook.authorized, false);

    const okWebhook = vapi.parseIncomingWebhook(
      { "x-vapi-secret": "secret_vapi_test_2026" },
      {
        message: {
          type: "end-of-call-report",
          durationSeconds: 94,
          summary: "Cliente pidió 2 hamburguesas.",
          call: {
            id: "vapi_call_001",
            customer: { number: "+595981777888" }
          }
        }
      }
    );
    assert.equal(okWebhook.authorized, true);
    assert.equal(okWebhook.eventType, "end-of-call-report");
    assert.equal(okWebhook.providerCallId, "vapi_call_001");
    assert.equal(okWebhook.durationSeconds, 94);
  });

  it("ElevenLabs sin clave real no intenta clonar y devuelve un error claro sin exponer secretos", async () => {
    const client = new ElevenLabsClient({
      apiKey: "your_elevenlabs_placeholder",
      defaultVoiceId: "voice_default_01"
    });
    assert.equal(client.isConfigured(), false);
    const result = await client.createInstantVoiceClone({
      nombre: "Voz de prueba",
      archivos: [
        { data: Buffer.from("RIFF"), filename: "a.wav", mimeType: "audio/wav" }
      ]
    });
    assert.equal(result.ok, false);
    assert.equal(result.voiceId, null);
    assert.equal(result.errorCode, "NO_CONFIGURADO");
    assert.equal(result.errorMessage?.includes("placeholder"), false);
    assert.equal(await client.deleteVoice("voice_x_123"), false);
  });
});

describe("@voxly/apis — Lectura local de cartas en texto", () => {
  it("parsearPrecioGuaranies entiende los formatos de precio comunes", () => {
    assert.equal(parsearPrecioGuaranies("45.000"), 45000);
    assert.equal(parsearPrecioGuaranies("Gs. 45.000"), 45000);
    assert.equal(parsearPrecioGuaranies("45 mil"), 45000);
    assert.equal(parsearPrecioGuaranies("₲12000"), 12000);
    assert.equal(parsearPrecioGuaranies("consultar"), 0);
  });

  it("lee líneas 'Plato - precio' con títulos de categoría, incluidas bebidas y aderezos", () => {
    const platos = parsearCartaEnTexto(
      [
        "PARRILLA",
        "Bife de chorizo 400g - Gs. 95.000",
        "Combo 2 45.000",
        "BEBIDAS",
        "Coca Cola 500ml - 8.000",
        "Jugo de naranja: 15 mil",
        "ADEREZOS",
        "Chimichurri extra 3.000"
      ].join("\n")
    );
    assert.deepEqual(
      platos.map((p) => [p.categoria, p.nombre, p.precio_venta]),
      [
        ["PARRILLA", "Bife de chorizo 400g", 95000],
        ["PARRILLA", "Combo 2", 45000],
        ["BEBIDAS", "Coca Cola 500ml", 8000],
        ["BEBIDAS", "Jugo de naranja", 15000],
        ["ADEREZOS", "Chimichurri extra", 3000]
      ]
    );
    // No inventa modificadores ni marca como dudosos los que tienen precio
    assert.ok(platos.every((p) => p.modificadores.length === 0));
    assert.ok(platos.every((p) => !p.confianza_baja));
  });

  it("lee CSV categoria;nombre;precio;descripcion y marca precios faltantes para revisar", () => {
    const platos = parsearCartaEnTexto(
      [
        "categoria;nombre;precio;descripcion",
        "Pizzas;Muzzarella grande;65.000;8 porciones",
        "Cafetería;Cortado;;"
      ].join("\n")
    );
    assert.equal(platos.length, 2);
    assert.equal(platos[0]?.categoria, "Pizzas");
    assert.equal(platos[0]?.precio_venta, 65000);
    assert.equal(platos[0]?.descripcion, "8 porciones");
    assert.equal(platos[0]?.costo_insumo, 22800);
    assert.equal(platos[1]?.precio_venta, 0);
    assert.equal(platos[1]?.confianza_baja, true);
  });
});
