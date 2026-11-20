import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { EvolutionWhatsAppProvider } from "./index.js";

describe("@voxly/apis — Adaptador Privado EvolutionWhatsAppProvider", () => {
  it("inicializa instancia con QR Base64 seguro sin exponer URL ni API Key interna", async () => {
    const provider = new EvolutionWhatsAppProvider({
      baseUrl: "http://localhost:59999", // Puerto cerrado simulado para verificar resiliencia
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

    const statusBefore = await provider.getConnectionStatus(
      "rest_123",
      "voxly_asado_central"
    );
    assert.equal(statusBefore.normalizedStatus, "PENDIENTE_QR");

    const connected = provider.markInstanceConnected("voxly_asado_central");
    assert.equal(connected.normalizedStatus, "CONECTADO");

    const loggedOut = await provider.logoutInstance(
      "rest_123",
      "voxly_asado_central"
    );
    assert.equal(loggedOut.loggedOut, true);
  });
});
