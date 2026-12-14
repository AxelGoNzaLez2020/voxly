import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ajustesPorEstiloVoz,
  construirSystemPromptVoz,
  DEFAULT_PLANES_CONFIG_VOZ,
  etiquetaPlan,
  evaluarVozCatalogoParaOrganizacion,
  normalizarEstiloVoz,
  puedeUsarAudioWhatsApp,
  resolverCapacidadesPlan,
  resolverVozActiva,
  type ContextoSucursalVozInput,
  type VozCatalogoResolverInput
} from "./index.js";

const configGlobal = {
  voz_predeterminada_nombre: "Voz Oficial Voxly",
  voz_predeterminada_provider_id: "voice_global_01",
  voz_estabilidad: 0.55,
  voz_similitud: 0.8,
  voz_velocidad: 1.0,
  planes_config_json: DEFAULT_PLANES_CONFIG_VOZ
};

const oficialFemenina: VozCatalogoResolverInput = {
  id: "cat-oficial-f",
  nombre: "Voz Oficial Femenina",
  tipo: "OFICIAL",
  elevenlabs_voice_id: "voice_oficial_f",
  organizacion_id: null,
  estado: "ACTIVA"
};

const propiaOrgA: VozCatalogoResolverInput = {
  id: "cat-propia-a",
  nombre: "Voz de Don Carlos",
  tipo: "CLIENTE",
  elevenlabs_voice_id: "voice_propia_a",
  organizacion_id: "org-a",
  estado: "ACTIVA"
};

describe("Fase 6 — Catálogo de voces, estilos y planes (/logica)", () => {
  it("etiquetaPlan muestra los nombres comerciales sin cambiar el enum", () => {
    assert.equal(etiquetaPlan("ESENCIAL"), "Start");
    assert.equal(etiquetaPlan("PRO"), "Plus");
    assert.equal(etiquetaPlan("ENTERPRISE"), "Signature");
  });

  it("ajustesPorEstiloVoz: NORMAL respeta la base de HQ; ALEGRE más expresiva; SERIO más estable", () => {
    const base = { estabilidad: 0.55, similitud: 0.8, velocidad: 1.0 };
    const normal = ajustesPorEstiloVoz("NORMAL", base);
    const alegre = ajustesPorEstiloVoz("ALEGRE", base);
    const serio = ajustesPorEstiloVoz("SERIO", base);

    assert.deepEqual(normal, {
      estabilidad: 0.55,
      similitud: 0.8,
      expresividad: 0.15,
      velocidad: 1
    });
    assert.ok(alegre.estabilidad < normal.estabilidad);
    assert.ok(alegre.expresividad > normal.expresividad);
    assert.ok(alegre.velocidad > normal.velocidad);
    assert.ok(serio.estabilidad > normal.estabilidad);
    assert.equal(serio.expresividad, 0);
    assert.ok(serio.velocidad < normal.velocidad);

    // Valores siempre dentro de rangos válidos aunque la base venga extrema
    const extremo = ajustesPorEstiloVoz("ALEGRE", {
      estabilidad: 0.05,
      similitud: 2,
      velocidad: 5
    });
    assert.ok(extremo.estabilidad >= 0 && extremo.estabilidad <= 1);
    assert.ok(extremo.similitud <= 1);
    assert.ok(extremo.velocidad <= 1.2);
  });

  it("normalizarEstiloVoz cae a NORMAL ante valores desconocidos", () => {
    assert.equal(normalizarEstiloVoz("ALEGRE"), "ALEGRE");
    assert.equal(normalizarEstiloVoz("SERIO"), "SERIO");
    assert.equal(normalizarEstiloVoz("gritón"), "NORMAL");
    assert.equal(normalizarEstiloVoz(null), "NORMAL");
  });

  it("plan Start (ESENCIAL) no puede usar voz ni audios de WhatsApp", () => {
    const capacidades = resolverCapacidadesPlan({ plan: "ESENCIAL" }, configGlobal);
    assert.equal(puedeUsarAudioWhatsApp(capacidades), false);
    const evaluacion = evaluarVozCatalogoParaOrganizacion(
      oficialFemenina,
      { id: "org-a", plan: "ESENCIAL" },
      configGlobal
    );
    assert.equal(evaluacion.permitida, false);
    assert.match(evaluacion.motivo ?? "", /plan Start/);
  });

  it("plan Plus (PRO) usa voces oficiales del catálogo pero no voces propias", () => {
    const org = {
      id: "org-a",
      plan: "PRO" as const,
      voz_catalogo: oficialFemenina,
      estilo_voz: "ALEGRE" as const
    };
    assert.equal(puedeUsarAudioWhatsApp(resolverCapacidadesPlan(org, configGlobal)), true);

    const voz = resolverVozActiva(org, null, configGlobal, "voice_env");
    assert.equal(voz.voiceId, "voice_oficial_f");
    assert.equal(voz.tipo, "PREDETERMINADA_VOXLY");
    assert.equal(voz.vozCatalogoId, "cat-oficial-f");
    assert.equal(voz.estilo, "ALEGRE");
    assert.equal(voz.expresividad, 0.45);

    const propiaBloqueada = evaluarVozCatalogoParaOrganizacion(
      propiaOrgA,
      { id: "org-a", plan: "PRO" },
      configGlobal
    );
    assert.equal(propiaBloqueada.permitida, false);
    assert.match(propiaBloqueada.motivo ?? "", /Signature/);

    // Si de alguna forma quedó seleccionada una voz propia en plan PRO, cae a la oficial global
    const caida = resolverVozActiva(
      { ...org, voz_catalogo: propiaOrgA },
      null,
      configGlobal,
      "voice_env"
    );
    assert.equal(caida.voiceId, "voice_global_01");
    assert.equal(caida.tipo, "PREDETERMINADA_VOXLY");
  });

  it("plan Signature (ENTERPRISE) usa su voz propia; la voz de otro cliente nunca se usa", () => {
    const propia = resolverVozActiva(
      { id: "org-a", plan: "ENTERPRISE", voz_catalogo: propiaOrgA },
      null,
      configGlobal,
      "voice_env"
    );
    assert.equal(propia.voiceId, "voice_propia_a");
    assert.equal(propia.tipo, "PERSONALIZADA_CLIENTE");
    assert.equal(propia.estilo, "NORMAL");

    const ajena = resolverVozActiva(
      { id: "org-b", plan: "ENTERPRISE", voz_catalogo: propiaOrgA },
      null,
      configGlobal,
      "voice_env"
    );
    assert.notEqual(ajena.voiceId, "voice_propia_a");
    assert.equal(
      evaluarVozCatalogoParaOrganizacion(
        propiaOrgA,
        { id: "org-b", plan: "ENTERPRISE" },
        configGlobal
      ).permitida,
      false
    );
  });

  it("voces en PROCESANDO o ARCHIVADA no se usan", () => {
    const voz = resolverVozActiva(
      {
        id: "org-a",
        plan: "ENTERPRISE",
        voz_catalogo: { ...propiaOrgA, estado: "PROCESANDO" }
      },
      null,
      configGlobal,
      "voice_env"
    );
    assert.equal(voz.voiceId, "voice_global_01");
  });

  it("cada restaurante se presenta con su propio nombre y el estilo agrega su tono", () => {
    const base: ContextoSucursalVozInput = {
      organizacionNombre: "",
      sucursalNombre: "Centro",
      nivelFormalidad: "PROFESIONAL_CERCANO",
      tieneMenuPdf: false,
      aceptaDelivery: true,
      aceptaRetiro: true,
      emiteFacturaRuc: false,
      permiteCancelacionCliente: false,
      minutosLimiteCancelacion: 5,
      aceptaReservas: false,
      capacidadMaximaReservas: 0,
      duracionReservaMin: 90,
      puentePdfEnLlamada: false,
      puenteGpsEnLlamada: false,
      puenteResumenAliasWhatsapp: false,
      platosDisponibles: []
    };
    const pizzeria = construirSystemPromptVoz({
      ...base,
      organizacionNombre: "Pizzería Lambaré",
      estiloVoz: "ALEGRE"
    });
    const sushi = construirSystemPromptVoz({
      ...base,
      organizacionNombre: "Sushi Bar Villa Morra",
      estiloVoz: "SERIO"
    });

    assert.ok(pizzeria.includes("gracias por llamar a Pizzería Lambaré"));
    assert.ok(!pizzeria.includes("Sushi Bar Villa Morra"));
    assert.ok(sushi.includes("gracias por llamar a Sushi Bar Villa Morra"));
    assert.ok(!sushi.includes("Pizzería Lambaré"));
    assert.ok(pizzeria.includes("ESTILO DE VOZ [ALEGRE]"));
    assert.ok(sushi.includes("ESTILO DE VOZ [SERIO]"));
  });
});
