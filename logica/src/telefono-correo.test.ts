import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  digitosFaltantesTelefonoPY,
  digitosLocalesTelefonoPY,
  esServidorCorreoGoogle,
  formatearDigitosTelefonoPY,
  normalizarTelefonoPY,
  revisarCorreoGoogle
} from "./index.js";

describe("Teléfonos de Paraguay", () => {
  it("acepta celulares escritos de distintas formas", () => {
    assert.equal(normalizarTelefonoPY("0981 123 456"), "+595981123456");
    assert.equal(normalizarTelefonoPY("+595 981-123-456"), "+595981123456");
    assert.equal(normalizarTelefonoPY("595981123456"), "+595981123456");
    assert.equal(normalizarTelefonoPY("981123456"), "+595981123456");
  });

  it("acepta líneas fijas de 8 y 9 números", () => {
    assert.equal(normalizarTelefonoPY("021 234 5678"), "+595212345678");
    assert.equal(normalizarTelefonoPY("061 512 345"), "+59561512345");
  });

  it("rechaza números incompletos o de otro país", () => {
    assert.equal(normalizarTelefonoPY("+595981"), null);
    assert.equal(normalizarTelefonoPY("+595981123"), null);
    assert.equal(normalizarTelefonoPY("+54 11 2345 6789"), null);
    assert.equal(normalizarTelefonoPY(""), null);
  });

  it("cuenta lo que falta y formatea mientras se escribe", () => {
    assert.equal(digitosLocalesTelefonoPY("+595981"), "981");
    assert.equal(digitosFaltantesTelefonoPY("981"), 6);
    assert.equal(digitosFaltantesTelefonoPY("981123456"), 0);
    assert.equal(formatearDigitosTelefonoPY("98112"), "981 12");
    assert.equal(formatearDigitosTelefonoPY("981123456"), "981 123 456");
    assert.equal(digitosLocalesTelefonoPY("98112345678"), "981123456");
  });
});

describe("Correo de Google para entrar a Voxly", () => {
  it("acepta un Gmail bien escrito", () => {
    assert.deepEqual(revisarCorreoGoogle(" Juan.Perez@Gmail.com "), {
      estado: "GMAIL",
      email: "juan.perez@gmail.com"
    });
  });

  it("detecta errores de tipeo y sugiere la corrección", () => {
    const r = revisarCorreoGoogle("juanperez@gmial.com");
    assert.equal(r.estado, "INVALIDO");
    assert.equal(r.estado === "INVALIDO" ? r.sugerencia : null, "juanperez@gmail.com");
  });

  it("rechaza Gmail imposibles, alias con + y correos que no son de Google", () => {
    assert.equal(revisarCorreoGoogle("ana@gmail.com").estado, "INVALIDO");
    assert.equal(revisarCorreoGoogle("juanperez+voxly@gmail.com").estado, "INVALIDO");
    assert.equal(revisarCorreoGoogle("juanperez@hotmail.com").estado, "INVALIDO");
    assert.equal(revisarCorreoGoogle("juanperez@").estado, "INVALIDO");
  });

  it("deja pasar dominios propios para comprobarlos por DNS", () => {
    assert.equal(revisarCorreoGoogle("axel@empresa.com.py").estado, "DOMINIO_PROPIO");
    assert.ok(esServidorCorreoGoogle("aspmx.l.google.com."));
    assert.ok(esServidorCorreoGoogle("smtp.google.com"));
    assert.ok(!esServidorCorreoGoogle("mx.zoho.com"));
  });
});
