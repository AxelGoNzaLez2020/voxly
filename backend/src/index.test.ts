import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { loadAndValidateEnv } from "./config/env.js";
import {
  extractCookieValue,
  SESSION_COOKIE_NAME,
  signSessionJwt,
  verifySessionJwt
} from "./lib/jwt.js";
import { closeDatabaseConnection, getPrismaClient } from "./lib/prisma.js";
import { closeRedisConnection } from "./lib/redis.js";
import { detectCrossTenantAttempt } from "./middleware/auth.js";
import { buildServer } from "./server.js";

const TEST_SECRET = "voxly_unit_test_secret_key_minimum_32_characters_long";

describe("@voxly/backend — Seguridad JWT HttpOnly, Aislamiento Multi-Sucursal y Flujo HQ E2E", () => {
  it("firma y verifica correctamente un JWT de sesión Multi-Sucursal válido", () => {
    const token = signSessionJwt(
      {
        sub: "user_uuid_001",
        email: "encargado@restaurante.com.py",
        nombre: "Juan Pérez",
        rol: "ENCARGADO",
        organizacionId: "org_uuid_001",
        sucursalId: "suc_uuid_001"
      },
      TEST_SECRET
    );

    const verified = verifySessionJwt(token, TEST_SECRET);
    assert.notEqual(verified, null);
    assert.equal(verified?.sub, "user_uuid_001");
    assert.equal(verified?.rol, "ENCARGADO");
    assert.equal(verified?.organizacionId, "org_uuid_001");
    assert.equal(verified?.sucursalId, "suc_uuid_001");
  });

  it("rechaza inmediatamente un JWT cuya firma o payload haya sido adulterado", () => {
    const token = signSessionJwt(
      {
        sub: "user_uuid_001",
        email: "dueno@restaurante.com.py",
        nombre: "Juan Pérez",
        rol: "DUENO",
        organizacionId: "org_uuid_001",
        sucursalId: null
      },
      TEST_SECRET
    );

    const tampered = token.slice(0, -4) + "AAAA";
    assert.equal(verifySessionJwt(tampered, TEST_SECRET), null);
    assert.equal(
      verifySessionJwt(token, "otro_secreto_distinto_1234567890"),
      null
    );
  });

  it("extrae correctamente la cookie voxly_session desde el header Cookie", () => {
    const cookieHeader = `theme=dark; ${SESSION_COOKIE_NAME}=jwt_val_123; Path=/`;
    assert.equal(extractCookieValue(cookieHeader), "jwt_val_123");
    assert.equal(extractCookieValue(undefined), null);
  });

  it("detecta intentos de inyección cruzada de organizacion_id / restaurante_id", () => {
    const sessionOrgId = "org_legitima_001";

    assert.equal(
      detectCrossTenantAttempt(sessionOrgId, {
        organizacion_id: "org_ajena_999"
      }),
      true
    );
    assert.equal(
      detectCrossTenantAttempt(sessionOrgId, {
        restauranteId: "org_ajena_999"
      }),
      true
    );
    assert.equal(
      detectCrossTenantAttempt(sessionOrgId, {
        organizacion_id: "org_legitima_001"
      }),
      false
    );
  });

  it("valida E2E contra PostgreSQL (voxly_db): Lista Blanca, Alta Multi-Sucursal, Billing SaaS, AES-256-GCM, QR, RBAC Encargado y Kill Switch", async () => {
    const env = loadAndValidateEnv();
    const app = await buildServer(env);
    const prisma = getPrismaClient();

    try {
      // 1. Correo NO autorizado en Lista Blanca -> 403 sin crear usuario
      const unauthRes = await app.inject({
        method: "POST",
        url: "/auth/google/login",
        payload: { email: "intruso.no.autorizado@gmail.com" }
      });
      assert.equal(unauthRes.statusCode, 403);
      const intrusoInDb = await prisma.usuario.findUnique({
        where: { email: "intruso.no.autorizado@gmail.com" }
      });
      assert.equal(intrusoInDb, null);

      // 2. Login exitoso como SUPER_ADMIN -> Cookie HttpOnly + SameSite=Lax -> /admin
      const adminEmail =
        env.SUPER_ADMIN_EMAILS.split(",")[0]?.trim() || env.SUPER_ADMIN_EMAIL;
      const adminLogin = await app.inject({
        method: "POST",
        url: "/auth/google/login",
        payload: { email: adminEmail }
      });
      assert.equal(adminLogin.statusCode, 200);
      const setCookieHeader = String(adminLogin.headers["set-cookie"] ?? "");
      assert.equal(setCookieHeader.includes("HttpOnly"), true);
      assert.equal(setCookieHeader.includes("SameSite=Lax"), true);
      const adminToken = extractCookieValue(setCookieHeader.split(";")[0]);
      assert.ok(adminToken);

      // 3. Alta transaccional: Organizacion + Sucursal ("Casa Matriz") + Usuario (DUENO) + PagoSaaS (SETUP_INICIAL) + AuditLog
      const ownerEmail = `dueno.multisuc.${Date.now()}@gmail.com`;
      const managerEmail = `encargado.suc2.${Date.now()}@gmail.com`;

      const createRes = await app.inject({
        method: "POST",
        url: "/admin/organizaciones",
        headers: { cookie: `voxly_session=${adminToken}` },
        payload: {
          nombre: "Grupo Gastronómico Voxly E2E",
          rubro: "GASTRONOMIA",
          telefono_contacto: "+595981999888",
          plan: "PRO",
          precio_mensual: 450000,
          dia_vencimiento: 5,
          limite_minutos_voz: 300,
          sucursal_nombre: "Casa Matriz Centro",
          sucursal_ciudad: "Asunción",
          nombre_dueno: "Dueño Grupo E2E",
          email_dueno: ownerEmail,
          crear_pago_setup: true,
          monto_setup: 500000
        }
      });
      assert.equal(createRes.statusCode, 201);
      const { organizacionId } = JSON.parse(createRes.body) as {
        organizacionId: string;
      };

      try {
        // 4. Agregar segunda Sucursal ("Sucursal Villa Morra")
        const suc2Res = await app.inject({
          method: "POST",
          url: `/admin/organizaciones/${organizacionId}/sucursales`,
          headers: { cookie: `voxly_session=${adminToken}` },
          payload: {
            nombre: "Sucursal Villa Morra",
            ciudad: "Asunción",
            telefono_emergencia: "+595981111222"
          }
        });
        assert.equal(suc2Res.statusCode, 201);
        const suc2Id = (
          JSON.parse(suc2Res.body) as { sucursal: { id: string } }
        ).sucursal.id;

        const orgDetailRes = await app.inject({
          method: "GET",
          url: `/admin/organizaciones/${organizacionId}`,
          headers: { cookie: `voxly_session=${adminToken}` }
        });
        assert.equal(orgDetailRes.statusCode, 200);
        const orgDetail = (
          JSON.parse(orgDetailRes.body) as {
            organizacion: {
              sucursales: Array<{ id: string; esCasaMatriz: boolean }>;
            };
          }
        ).organizacion;
        assert.equal(orgDetail.sucursales.length, 2);
        const casaMatrizId =
          orgDetail.sucursales.find((s) => s.esCasaMatriz)?.id ?? "";
        assert.ok(casaMatrizId);

        // 5. Autorizar ENCARGADO asignado exclusivamente a Sucursal 2
        const addManagerRes = await app.inject({
          method: "POST",
          url: `/admin/organizaciones/${organizacionId}/usuarios`,
          headers: { cookie: `voxly_session=${adminToken}` },
          payload: {
            email: managerEmail,
            nombre: "Encargado Villa Morra",
            rol: "ENCARGADO",
            sucursal_id: suc2Id
          }
        });
        assert.equal(addManagerRes.statusCode, 201);

        // 6. Vinculación WhatsApp por Sucursal + Cifrado AES-256-GCM en reposo
        const waRes = await app.inject({
          method: "POST",
          url: `/admin/sucursales/${casaMatrizId}/whatsapp/connect`,
          headers: { cookie: `voxly_session=${adminToken}` }
        });
        assert.equal(waRes.statusCode, 200);
        const waBody = (
          JSON.parse(waRes.body) as {
            whatsapp: { qrBase64: string; maskedToken: string };
          }
        ).whatsapp;
        assert.equal(waBody.qrBase64.startsWith("data:image/"), true);
        assert.equal(waBody.maskedToken.startsWith("••••••••"), true);

        const dbBranch = await prisma.sucursal.findUnique({
          where: { id: casaMatrizId }
        });
        assert.equal(dbBranch?.evolution_token_enc?.startsWith("v1:"), true);

        // 7. Login como ENCARGADO: puede ver su sucursal (suc2Id), pero 403 si intenta consultar Casa Matriz
        const managerLogin = await app.inject({
          method: "POST",
          url: "/auth/google/login",
          payload: { email: managerEmail }
        });
        assert.equal(managerLogin.statusCode, 200);
        const managerCookie =
          String(managerLogin.headers["set-cookie"] ?? "").split(";")[0] ?? "";

        const managerDashOk = await app.inject({
          method: "GET",
          url: `/tenant/dashboard-summary?sucursalId=${suc2Id}`,
          headers: { cookie: managerCookie }
        });
        assert.equal(managerDashOk.statusCode, 200);

        const managerCrossBranch = await app.inject({
          method: "GET",
          url: `/tenant/dashboard-summary?sucursalId=${casaMatrizId}`,
          headers: { cookie: managerCookie }
        });
        assert.equal(managerCrossBranch.statusCode, 403);

        // 8. Kill Switch Global de Organización bloquea al DUENO en el acto
        const ownerLogin = await app.inject({
          method: "POST",
          url: "/auth/google/login",
          payload: { email: ownerEmail }
        });
        assert.equal(ownerLogin.statusCode, 200);
        const ownerCookie =
          String(ownerLogin.headers["set-cookie"] ?? "").split(";")[0] ?? "";

        await app.inject({
          method: "PATCH",
          url: `/admin/organizaciones/${organizacionId}/kill-switch`,
          headers: { cookie: `voxly_session=${adminToken}` },
          payload: { activo: false }
        });

        const ownerSuspended = await app.inject({
          method: "GET",
          url: "/tenant/dashboard-summary",
          headers: { cookie: ownerCookie }
        });
        assert.equal(ownerSuspended.statusCode, 403);
      } finally {
        await prisma.auditLog.deleteMany({
          where: { organizacion_id: organizacionId }
        });
        await prisma.pagoSaaS.deleteMany({
          where: { organizacion_id: organizacionId }
        });
        await prisma.usuario.deleteMany({
          where: { organizacion_id: organizacionId }
        });
        await prisma.sucursal.deleteMany({
          where: { organizacion_id: organizacionId }
        });
        await prisma.organizacion.delete({ where: { id: organizacionId } });
      }
    } finally {
      await app.close();
      await closeDatabaseConnection();
      await closeRedisConnection();
    }
  });
});
