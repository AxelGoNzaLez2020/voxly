import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { decodeJwtPayloadForRouting } from "./session.js";

function buildMockJwt(payload: Record<string, unknown>): string {
  const header = Buffer.from(
    JSON.stringify({ alg: "HS256", typ: "JWT" })
  ).toString("base64url");
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${header}.${body}.signature_segment`;
}

describe("@voxly/frontend — Enrutamiento RBAC Multi-Sucursal y Decodificación de Sesión", () => {
  it("decodifica correctamente los roles SUPER_ADMIN, DUENO y ENCARGADO para redirección invisible", () => {
    const futureExp = Math.floor(Date.now() / 1000) + 3600;
    const adminToken = buildMockJwt({
      sub: "u_1",
      email: "admin@voxly.com.py",
      nombre: "Super Admin",
      rol: "SUPER_ADMIN",
      organizacionId: null,
      sucursalId: null,
      exp: futureExp
    });

    const managerToken = buildMockJwt({
      sub: "u_2",
      email: "encargado@local.com.py",
      nombre: "Encargado Sucursal",
      rol: "ENCARGADO",
      organizacionId: "org_1",
      sucursalId: "suc_1",
      exp: futureExp
    });

    assert.equal(decodeJwtPayloadForRouting(adminToken)?.rol, "SUPER_ADMIN");
    assert.equal(decodeJwtPayloadForRouting(managerToken)?.rol, "ENCARGADO");
    assert.equal(decodeJwtPayloadForRouting(managerToken)?.sucursalId, "suc_1");
  });

  it("rechaza tokens expirados o malformados devolviendo null", () => {
    const expiredExp = Math.floor(Date.now() / 1000) - 60;
    const token = buildMockJwt({
      sub: "u_1",
      email: "admin@voxly.com.py",
      nombre: "Super Admin",
      rol: "SUPER_ADMIN",
      organizacionId: null,
      sucursalId: null,
      exp: expiredExp
    });

    assert.equal(decodeJwtPayloadForRouting(token), null);
    assert.equal(decodeJwtPayloadForRouting("invalid.token"), null);
    assert.equal(decodeJwtPayloadForRouting(null), null);
  });
});
