import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  construirSystemPromptVoz,
  DEFAULT_PLANES_CONFIG_VOZ,
  evaluarAdmisionLlamada,
  resolverCapacidadesPlan,
  resolverVozActiva
} from "./index.js";

describe("Fase 4 — Lógica Pura de Planes, Concurrencia y Voz IA (/logica)", () => {
  it("resolverCapacidadesPlan hereda ESENCIAL/PRO/ENTERPRISE y respeta overrides comerciales de Organizacion", () => {
    const esencial = resolverCapacidadesPlan(
      {
        plan: "ESENCIAL",
        limite_minutos_voz: 300,
        minutos_voz_usados_mes: 0
      },
      { planes_config_json: DEFAULT_PLANES_CONFIG_VOZ }
    );
    assert.equal(esencial.puedeUsarVozTelefonica, false);
    assert.equal(esencial.maxLlamadasSimultaneas, 0);
    assert.equal(esencial.puedeUsarVozPersonalizada, false);

    const proBase = resolverCapacidadesPlan(
      {
        plan: "PRO",
        limite_minutos_voz: 300,
        minutos_voz_usados_mes: 120
      },
      { planes_config_json: DEFAULT_PLANES_CONFIG_VOZ }
    );
    assert.equal(proBase.puedeUsarVozTelefonica, true);
    assert.equal(proBase.maxLlamadasSimultaneas, 1);
    assert.equal(proBase.minutosRestantes, 180);
    assert.equal(proBase.cuotaAgotada, false);

    const proConOverride = resolverCapacidadesPlan(
      {
        plan: "PRO",
        habilitar_voz_telefonica: true,
        max_llamadas_simultaneas: 3,
        usa_voz_personalizada: true,
        limite_minutos_voz: 500,
        minutos_voz_usados_mes: 500
      },
      { planes_config_json: DEFAULT_PLANES_CONFIG_VOZ }
    );
    assert.equal(proConOverride.maxLlamadasSimultaneas, 3);
    assert.equal(proConOverride.puedeUsarVozPersonalizada, true);
    assert.equal(proConOverride.cuotaAgotada, true);
    assert.equal(proConOverride.tieneOverrideConcurrencia, true);
  });

  it("evaluarAdmisionLlamada bloquea por canal inactivo, cuota agotada y desborde de concurrencia", () => {
    const capacidadesPro1 = resolverCapacidadesPlan(
      {
        plan: "PRO",
        limite_minutos_voz: 300,
        minutos_voz_usados_mes: 100
      },
      { planes_config_json: DEFAULT_PLANES_CONFIG_VOZ }
    );

    // 1. Primera llamada admitida en plan de 1 llamada simultánea
    const primera = evaluarAdmisionLlamada({
      capacidades: capacidadesPro1,
      llamadasActivasActuales: 0,
      orgActiva: true,
      sucursalActiva: true,
      botVozActivo: true,
      politicaExceso: "DESVIAR_HUMANO",
      politicaDesborde: "DESVIAR_HUMANO"
    });
    assert.equal(primera.admitida, true);
    assert.equal(primera.estadoRegistro, "EN_CURSO");

    // 2. Segunda llamada simultánea desborda concurrencia
    const desborde = evaluarAdmisionLlamada({
      capacidades: capacidadesPro1,
      llamadasActivasActuales: 1,
      orgActiva: true,
      sucursalActiva: true,
      botVozActivo: true,
      politicaExceso: "DESVIAR_HUMANO",
      politicaDesborde: "DESVIAR_HUMANO"
    });
    assert.equal(desborde.admitida, false);
    assert.equal(desborde.estadoRegistro, "DESBORDADA_CONCURRENCIA");
    assert.equal(desborde.accion, "DESVIAR_HUMANO");
    assert.equal(desborde.motivo, "limite_llamadas_simultaneas");

    // 3. Cuota agotada con política DESVIAR_HUMANO rechaza por cuota
    const capAgotada = resolverCapacidadesPlan(
      {
        plan: "PRO",
        limite_minutos_voz: 300,
        minutos_voz_usados_mes: 305
      },
      { planes_config_json: DEFAULT_PLANES_CONFIG_VOZ }
    );
    const cuotaRes = evaluarAdmisionLlamada({
      capacidades: capAgotada,
      llamadasActivasActuales: 0,
      orgActiva: true,
      sucursalActiva: true,
      botVozActivo: true,
      politicaExceso: "DESVIAR_HUMANO",
      politicaDesborde: "DESVIAR_HUMANO"
    });
    assert.equal(cuotaRes.admitida, false);
    assert.equal(cuotaRes.estadoRegistro, "RECHAZADA_CUOTA");
    assert.equal(cuotaRes.motivo, "cuota_agotada");

    // 4. Bot de voz apagado deriva a humano con canal_inactivo
    const inactivoRes = evaluarAdmisionLlamada({
      capacidades: capacidadesPro1,
      llamadasActivasActuales: 0,
      orgActiva: true,
      sucursalActiva: true,
      botVozActivo: false,
      politicaExceso: "DESVIAR_HUMANO",
      politicaDesborde: "DESVIAR_HUMANO"
    });
    assert.equal(inactivoRes.admitida, false);
    assert.equal(inactivoRes.estadoRegistro, "DERIVADA_HUMANO");
    assert.equal(inactivoRes.motivo, "canal_inactivo");
  });

  it("resolverVozActiva prioriza Sucursal -> Organizacion -> Global Voxly -> .env fallback", () => {
    const configGlobal = {
      voz_predeterminada_nombre: "Voz Oficial Voxly",
      voz_predeterminada_provider_id: "voice_global_voxly_01",
      planes_config_json: DEFAULT_PLANES_CONFIG_VOZ
    };

    // Plan PRO sin add-on: usa la voz global predeterminada de Voxly
    const standardVoice = resolverVozActiva(
      { plan: "PRO", usa_voz_personalizada: false },
      { usa_voz_personalizada_sucursal: false },
      configGlobal,
      "voice_env_fallback"
    );
    assert.equal(standardVoice.tipo, "PREDETERMINADA_VOXLY");
    assert.equal(standardVoice.voiceId, "voice_global_voxly_01");
    assert.equal(standardVoice.origen, "GLOBAL_VOXLY");

    // Plan ENTERPRISE con voz personalizada en Sucursal: prioridad a Sucursal
    const branchVoice = resolverVozActiva(
      {
        plan: "ENTERPRISE",
        usa_voz_personalizada: true,
        elevenlabs_voice_id_org: "voice_org_01"
      },
      {
        usa_voz_personalizada_sucursal: true,
        voz_personalizada_nombre: "Voz Recepción Santa Teresa",
        elevenlabs_voice_id: "voice_branch_01"
      },
      configGlobal,
      "voice_env_fallback"
    );
    assert.equal(branchVoice.tipo, "PERSONALIZADA_CLIENTE");
    assert.equal(branchVoice.voiceId, "voice_branch_01");
    assert.equal(branchVoice.nombre, "Voz Recepción Santa Teresa");
    assert.equal(branchVoice.origen, "SUCURSAL");
  });

  it("construirSystemPromptVoz inyecta saludo, despedida, reglas habladas y condiciona el Puente WhatsApp", () => {
    const promptConPuente = construirSystemPromptVoz(
      {
        organizacionNombre: "La Cabrera Asunción",
        sucursalNombre: "Casa Matriz Santa Teresa",
        nivelFormalidad: "PROFESIONAL_CERCANO",
        nombreAsistente: "Sofía",
        saludoVozPersonalizado: "Buenas noches, bienvenido a La Cabrera Santa Teresa.",
        despedidaVozPersonalizada: "Gracias por llamar a La Cabrera, hasta pronto.",
        telefonoEmergencia: "+595981555100",
        tieneMenuPdf: true,
        aceptaDelivery: true,
        aceptaRetiro: true,
        emiteFacturaRuc: true,
        datosTransferencia: "Itaú Alias CABRERA.PY",
        permiteCancelacionCliente: true,
        minutosLimiteCancelacion: 5,
        aceptaReservas: true,
        capacidadMaximaReservas: 44,
        duracionReservaMin: 90,
        puentePdfEnLlamada: true,
        puenteGpsEnLlamada: false,
        puenteResumenAliasWhatsapp: true,
        platosDisponibles: [
          {
            id: "prod-1",
            categoria: "Parrilla",
            nombre: "Ojo de Bife Premium 400g",
            precioVenta: 98000
          }
        ]
      },
      {
        telefono: "+595981777888",
        nombre: "Roberto Giménez",
        ruc: "4589123-4",
        razonSocial: "Roberto Giménez S.A."
      }
    );

    assert.equal(promptConPuente.includes("Buenas noches, bienvenido a La Cabrera Santa Teresa."), true);
    assert.equal(promptConPuente.includes("enviarMenuPdfPorWhatsapp"), true);
    assert.equal(promptConPuente.includes("solicitarUbicacionPorWhatsapp"), false);
    assert.equal(promptConPuente.includes("enviarResumenYAliasPorWhatsapp"), true);
    assert.equal(promptConPuente.includes("Roberto Giménez"), true);
    assert.equal(promptConPuente.includes("JAMÁS leas en voz alta símbolos raros"), true);
  });
});
