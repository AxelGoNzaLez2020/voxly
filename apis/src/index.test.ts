import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  EvolutionWhatsAppProvider,
  GoogleCalendarClient,
  OpenAIMenuExtractorClient,
  VapiTelephonyClient
} from "./index.js";

describe("@voxly/apis — Adaptadores Privados Evolution API y OpenAI Menu Extractor", () => {
  it("inicializa instancia con QR Base64 seguro sin exponer URL ni API Key interna", async () => {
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
    assert.equal(created.status, "PENDIENTE_QR");
    assert.equal(
      created.qrBase64?.startsWith("data:image/svg+xml;base64,"),
      true
    );
    assert.equal(
      JSON.stringify(created).includes("super_secret_evolution_key"),
      false
    );
  });

  it("extrae platos desde CSV o fallback asistido cuando OPENAI_API_KEY es placeholder sin romper el servidor", async () => {
    const extractor = new OpenAIMenuExtractorClient({
      apiKey: "sk-proj-local-placeholder-phase-0"
    });

    const resPdf = await extractor.extractMenuFromUpload({
      fileName: "carta_parrilla_2026.pdf",
      mimeType: "application/pdf"
    });

    assert.equal(resPdf.ok, true);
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
});
