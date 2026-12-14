import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { loadAndValidateEnv } from "./config/env.js";
import { SESSION_COOKIE_NAME, signSessionJwt } from "./lib/jwt.js";
import { closeDatabaseConnection, getPrismaClient } from "./lib/prisma.js";
import { closeRedisConnection } from "./lib/redis.js";
import { buildServer } from "./server.js";

// Los tests nunca mandan correos reales (crean restaurantes y usuarios de prueba).
process.env.SMTP_USER = "";
process.env.SMTP_PASS = "";

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(currentDir, "../..");

function collectFilesRecursive(dir: string): string[] {
  const results: string[] = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFilesRecursive(fullPath));
    } else if (/\.(ts|tsx|js|jsx|mjs|cjs)$/.test(entry.name)) {
      results.push(fullPath);
    }
  }
  return results;
}

describe("@voxly/backend — Fase 5: Suite Automatizada de Seguridad, Privacidad y Aislamiento", () => {
  it("Test 1, 2 y 3 — Aislamiento Multi-Tenant/Sucursal, Privacidad Financiera de /cocina y Bloqueo de PINs en rutas admin", async () => {
    const env = loadAndValidateEnv();
    const app = await buildServer(env);
    const prisma = getPrismaClient();

    const suffix = `sec5_${Date.now()}`;
    let orgAId: string | null = null;
    let orgBId: string | null = null;

    try {
      // Crear Org A (2 sucursales) y Org B (1 sucursal) aisladas
      const orgA = await prisma.organizacion.create({
        data: {
          nombre: `Org A ${suffix}`,
          slug: `org-a-${suffix}`,
          telefono_contacto: "+595981000101",
          plan: "PRO",
          activo: true
        }
      });
      orgAId = orgA.id;

      const sucA1 = await prisma.sucursal.create({
        data: {
          organizacion_id: orgA.id,
          nombre: "Sucursal A1",
          ciudad: "Asunción",
          es_casa_matriz: true,
          activo: true
        }
      });

      const sucA2 = await prisma.sucursal.create({
        data: {
          organizacion_id: orgA.id,
          nombre: "Sucursal A2",
          ciudad: "Luque",
          es_casa_matriz: false,
          activo: true
        }
      });

      const orgB = await prisma.organizacion.create({
        data: {
          nombre: `Org B ${suffix}`,
          slug: `org-b-${suffix}`,
          telefono_contacto: "+595981000202",
          plan: "PRO",
          activo: true
        }
      });
      orgBId = orgB.id;

      const sucB1 = await prisma.sucursal.create({
        data: {
          organizacion_id: orgB.id,
          nombre: "Sucursal B1",
          ciudad: "Encarnación",
          es_casa_matriz: true,
          activo: true
        }
      });

      const duenoA = await prisma.usuario.create({
        data: {
          email: `dueno.a.${suffix}@test.voxly.py`,
          nombre: "Dueño A",
          rol: "DUENO",
          activo: true,
          organizacion_id: orgA.id
        }
      });

      const encargadoA1 = await prisma.usuario.create({
        data: {
          email: `encargado.a1.${suffix}@test.voxly.py`,
          nombre: "Encargado A1",
          rol: "ENCARGADO",
          activo: true,
          organizacion_id: orgA.id,
          sucursal_id: sucA1.id
        }
      });

      // Crear un pedido EN_COCINA con montos reales en Sucursal A1 para auditar privacidad de /cocina
      const prodA1 = await prisma.producto.create({
        data: {
          organizacion_id: orgA.id,
          sucursal_id: sucA1.id,
          categoria: "Parrilla",
          nombre: "Bife de Chorizo 400g",
          precio_venta: 98000,
          costo_insumo: 42000,
          disponible: true
        }
      });
      const clienteA = await prisma.cliente.create({
        data: {
          organizacion_id: orgA.id,
          telefono: `+595981${String(Date.now()).slice(-6)}`,
          nombre: "Cliente Privacidad KDS"
        }
      });
      await prisma.pedido.create({
        data: {
          organizacion_id: orgA.id,
          sucursal_id: sucA1.id,
          cliente_id: clienteA.id,
          numero_diario: 777,
          canal: "WHATSAPP",
          tipo_entrega: "DELIVERY",
          estado: "EN_COCINA",
          subtotal: 98000,
          costo_delivery: 12000,
          total: 110000,
          ganancia_estimada: 56000,
          metodo_pago: "TRANSFERENCIA",
          pagado: true,
          items: {
            create: [
              {
                organizacion_id: orgA.id,
                sucursal_id: sucA1.id,
                producto_id: prodA1.id,
                cantidad: 1,
                precio_unitario: 98000,
                costo_unitario: 42000,
                costo_unitario_snapshot: 42000,
                modificadores_json: [],
                subtotal: 98000
              }
            ]
          }
        }
      });

      // Firmar tokens JWT válidos de cada rol
      const cookieDuenoA = `${SESSION_COOKIE_NAME}=${signSessionJwt(
        {
          sub: duenoA.id,
          email: duenoA.email,
          nombre: duenoA.nombre,
          rol: "DUENO",
          organizacionId: orgA.id,
          sucursalId: null
        },
        env.SESSION_SECRET
      )}`;

      const cookieEncargadoA1 = `${SESSION_COOKIE_NAME}=${signSessionJwt(
        {
          sub: encargadoA1.id,
          email: encargadoA1.email,
          nombre: encargadoA1.nombre,
          rol: "ENCARGADO",
          organizacionId: orgA.id,
          sucursalId: sucA1.id
        },
        env.SESSION_SECRET
      )}`;

      const cookiePinCajaA1 = `${SESSION_COOKIE_NAME}=${signSessionJwt(
        {
          sub: `pin:caja:${sucA1.id}`,
          email: `caja@${sucA1.id}.voxly.local`,
          nombre: "Terminal Caja A1",
          rol: "PIN_CAJA",
          organizacionId: orgA.id,
          sucursalId: sucA1.id
        },
        env.SESSION_SECRET
      )}`;

      const cookiePinCocinaA1 = `${SESSION_COOKIE_NAME}=${signSessionJwt(
        {
          sub: `pin:cocina:${sucA1.id}`,
          email: `cocina@${sucA1.id}.voxly.local`,
          nombre: "Monitor Cocina A1",
          rol: "PIN_COCINA",
          organizacionId: orgA.id,
          sucursalId: sucA1.id
        },
        env.SESSION_SECRET
      )}`;

      // =====================================================================
      // TEST 1: AISLAMIENTO MULTI-TENANT (DUENO Org A -> recursos Org B = 403)
      //         Y MULTI-SUCURSAL (ENCARGADO A1 -> Sucursal A2 = 403)
      // =====================================================================
      const crossTenantChecks = [
        `/operacion/caja/pedidos?sucursalId=${sucB1.id}`,
        `/operacion/menu?sucursalId=${sucB1.id}`,
        `/reservas?sucursalId=${sucB1.id}`,
        `/chats/conversaciones?sucursalId=${sucB1.id}`,
        `/llamadas?sucursalId=${sucB1.id}`
      ];

      for (const url of crossTenantChecks) {
        const res = await app.inject({
          method: "GET",
          url,
          headers: { cookie: cookieDuenoA }
        });
        assert.equal(
          res.statusCode,
          403,
          `DUENO de Org A debe recibir 403 en ${url}, recibió ${res.statusCode}`
        );
      }

      const crossBranchChecks = [
        `/operacion/caja/pedidos?sucursalId=${sucA2.id}`,
        `/operacion/menu?sucursalId=${sucA2.id}`,
        `/reservas?sucursalId=${sucA2.id}`,
        `/chats/conversaciones?sucursalId=${sucA2.id}`,
        `/llamadas?sucursalId=${sucA2.id}`
      ];

      for (const url of crossBranchChecks) {
        const res = await app.inject({
          method: "GET",
          url,
          headers: { cookie: cookieEncargadoA1 }
        });
        assert.equal(
          res.statusCode,
          403,
          `ENCARGADO de Sucursal A1 debe recibir 403 en ${url}, recibió ${res.statusCode}`
        );
      }

      // =====================================================================
      // TEST 2: PRIVACIDAD ABSOLUTA DE /cocina (PIN_COCINA cero campos financieros)
      // =====================================================================
      const kdsRes = await app.inject({
        method: "GET",
        url: "/operacion/cocina/pedidos",
        headers: { cookie: cookiePinCocinaA1 }
      });
      assert.equal(kdsRes.statusCode, 200);
      const kdsRaw = kdsRes.body;
      const forbiddenFinancialKeys = [
        '"total"',
        '"subtotal"',
        '"subtotalComida"',
        '"costoDelivery"',
        '"precio_venta"',
        '"precioVenta"',
        '"precioUnitario"',
        '"costo_insumo"',
        '"costoInsumo"',
        '"ganancia_estimada"',
        '"gananciaEstimada"',
        '"metodo_pago"',
        '"metodoPago"'
      ];
      for (const forbidden of forbiddenFinancialKeys) {
        assert.equal(
          kdsRaw.includes(forbidden),
          false,
          `El payload de /operacion/cocina/comandas NO debe contener ${forbidden}`
        );
      }

      // =====================================================================
      // TEST 3: BLOQUEO DE PIN_CAJA Y PIN_COCINA EN RUTAS ADMINISTRATIVAS
      // =====================================================================
      const adminOnlyRoutes = [
        { method: "GET" as const, url: "/admin/resumen" },
        { method: "GET" as const, url: "/operacion/reportes" },
        { method: "GET" as const, url: "/bots/configuracion" },
        { method: "GET" as const, url: "/llamadas" },
        {
          method: "POST" as const,
          url: "/bot/simular-mensaje",
          payload: { sucursalId: sucA1.id, mensaje: "Hola" }
        }
      ];

      for (const cookie of [cookiePinCajaA1, cookiePinCocinaA1]) {
        for (const route of adminOnlyRoutes) {
          const res = await app.inject({
            method: route.method,
            url: route.url,
            headers: { cookie },
            ...(route.payload ? { payload: route.payload } : {})
          });
          assert.equal(
            res.statusCode,
            403,
            `Rol PIN debe recibir 403 en ${route.method} ${route.url}, recibió ${res.statusCode}`
          );
        }
      }
    } finally {
      if (orgAId) {
        await prisma.itemPedido.deleteMany({ where: { organizacion_id: orgAId } });
        await prisma.pedido.deleteMany({ where: { organizacion_id: orgAId } });
        await prisma.cliente.deleteMany({ where: { organizacion_id: orgAId } });
        await prisma.producto.deleteMany({ where: { organizacion_id: orgAId } });
        await prisma.usuario.deleteMany({ where: { organizacion_id: orgAId } });
        await prisma.sucursal.deleteMany({ where: { organizacion_id: orgAId } });
        await prisma.organizacion.deleteMany({ where: { id: orgAId } });
      }
      if (orgBId) {
        await prisma.sucursal.deleteMany({ where: { organizacion_id: orgBId } });
        await prisma.organizacion.deleteMany({ where: { id: orgBId } });
      }
      await app.close();
      await closeRedisConnection();
      await closeDatabaseConnection();
    }
  });

  it("Test 4 — Frontera /frontend <-> /apis, Cabeceras Helmet y Rechazo de Webhooks sin secreto válido", async () => {
    // 4.1 Frontera estática: ningún archivo en frontend/src puede importar /apis
    const frontendSrcDir = path.join(repoRoot, "frontend", "src");
    const files = collectFilesRecursive(frontendSrcDir);
    assert.ok(files.length > 0, "Debe existir código fuente en frontend/src");

    const forbiddenImportRegex =
      /(?:from\s+["'](?:@voxly\/apis|\.\.?\/.*apis)|import\s*\(\s*["'](?:@voxly\/apis|\.\.?\/.*apis))/;

    for (const filePath of files) {
      const content = fs.readFileSync(filePath, "utf8");
      assert.equal(
        forbiddenImportRegex.test(content),
        false,
        `Violación de frontera /frontend -> /apis detectada en ${filePath}`
      );
    }

    // 4.2 Cabeceras Helmet y rechazo 401 en webhooks con secreto inválido
    const env = loadAndValidateEnv();
    const app = await buildServer(env);
    try {
      const healthRes = await app.inject({ method: "GET", url: "/health" });
      assert.equal(healthRes.headers["x-content-type-options"], "nosniff");
      assert.equal(
        String(healthRes.headers["x-frame-options"] ?? "").toUpperCase(),
        "DENY"
      );

      const badWaWebhook = await app.inject({
        method: "POST",
        url: "/api/webhooks/whatsapp",
        headers: { "x-webhook-secret": "secreto_incorrecto" },
        payload: { instance: "fake" }
      });
      assert.equal(badWaWebhook.statusCode, 401);

      const badVoiceWebhook = await app.inject({
        method: "POST",
        url: "/api/webhooks/voz",
        headers: { "x-vapi-secret": "secreto_incorrecto" },
        payload: { message: { type: "call-started" } }
      });
      assert.equal(badVoiceWebhook.statusCode, 401);
    } finally {
      await app.close();
      await closeRedisConnection();
      await closeDatabaseConnection();
    }
  });
});
