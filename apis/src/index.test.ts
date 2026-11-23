import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  EvolutionWhatsAppProvider,
  OpenAIMenuExtractorClient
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
});
