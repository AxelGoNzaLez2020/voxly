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
import { construirCorreoBienvenida } from "./lib/correo-bienvenida.js";
import { construirAvisoAdmin } from "./lib/correo-avisos-admin.js";

// Los tests nunca mandan correos reales (crean restaurantes y usuarios de prueba).
process.env.SMTP_USER = "";
process.env.SMTP_PASS = "";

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

  it("arma el correo de bienvenida con el nombre del restaurante y sin HTML inyectado", () => {
    const correo = construirCorreoBienvenida({
      nombre: "Ana <script>alert(1)</script> Gómez",
      email: "ana@gmail.com",
      rol: "DUENO",
      organizacionNombre: "Parrilla <b>Don</b> Pepe",
      loginUrl: "https://app.voxly.com.py/login"
    });
    assert.match(correo.asunto, /Parrilla <b>Don<\/b> Pepe/);
    assert.equal(correo.html.includes("<script>"), false);
    assert.equal(correo.html.includes("<b>Don</b>"), false);
    assert.ok(correo.html.includes("Parrilla &lt;b&gt;Don&lt;/b&gt; Pepe"));
    assert.ok(correo.html.includes("https://app.voxly.com.py/login"));
    // El logo va dibujado en HTML: no depende de imágenes que Gmail pueda bloquear.
    assert.equal(correo.html.toLowerCase().includes("<img"), false);
    assert.ok(correo.html.includes(">xly</span>"));
    assert.ok(correo.texto.includes("ana@gmail.com"));

    const encargado = construirCorreoBienvenida({
      nombre: "Luis",
      email: "luis@gmail.com",
      rol: "ENCARGADO",
      organizacionNombre: "Parrilla Don Pepe",
      sucursalNombre: "Villa Morra",
      loginUrl: "http://localhost:3000/login"
    });
    assert.ok(encargado.html.includes("encargado"));
    assert.ok(encargado.html.includes("Villa Morra"));
  });

  it("arma el aviso a HQ en segunda persona para quien lo hizo y en tercera para el resto", () => {
    const aviso = {
      tipo: "USUARIO_HABILITADO" as const,
      organizacionNombre: "Parrilla <Don> Pepe",
      usuarioNombre: "Luis",
      usuarioEmail: "luis@gmail.com",
      rol: "ENCARGADO" as const,
      sucursalNombre: "Villa Morra",
      bienvenida: "ENVIADO" as const
    };
    const propio = construirAvisoAdmin(aviso, { esQuienLoHizo: true, actorNombre: "Axel González", hqUrl: "http://localhost:3000/admin" });
    assert.ok(propio.html.includes("Acabás de habilitar la cuenta de luis@gmail.com"));
    assert.equal(propio.asunto, "Cuenta habilitada: luis@gmail.com · Parrilla <Don> Pepe");
    assert.ok(propio.html.includes("Parrilla &lt;Don&gt; Pepe"));
    assert.equal(propio.html.includes("<Don>"), false);
    assert.ok(propio.html.includes("Villa Morra"));

    const otro = construirAvisoAdmin(aviso, { esQuienLoHizo: false, actorNombre: "Axel González", hqUrl: "http://localhost:3000/admin" });
    assert.ok(otro.html.includes("Axel habilitó la cuenta de luis@gmail.com"));

    const sucursal = construirAvisoAdmin(
      { tipo: "SUCURSAL_AGREGADA", organizacionNombre: "Parrilla Don Pepe", sucursalNombre: "San Lorenzo", ciudad: "San Lorenzo", totalSucursales: 3, duenos: [{ nombre: "Ana Gómez", email: "ana@gmail.com" }] },
      { esQuienLoHizo: true, actorNombre: "Axel", hqUrl: "http://localhost:3000/admin" }
    );
    assert.equal(sucursal.asunto, "Nueva sucursal: San Lorenzo · Parrilla Don Pepe");
    assert.ok(sucursal.html.includes("Ana Gómez (ana@gmail.com)"));
  });

  it("en producción no deja entrar con solo un correo y exige el state de Google", async () => {
    const baseEnv = loadAndValidateEnv();
    const env = {
      ...baseEnv,
      NODE_ENV: "production" as const,
      GOOGLE_CLIENT_ID: "cliente-de-prueba.apps.googleusercontent.com",
      GOOGLE_CLIENT_SECRET: "secreto-de-prueba"
    };
    const adminEmail =
      env.SUPER_ADMIN_EMAILS.split(",")[0]?.trim() || env.SUPER_ADMIN_EMAIL;
    const app = await buildServer(env);
    try {
      // El atajo de desarrollo (POST con un correo) no existe en producción.
      const directo = await app.inject({
        method: "POST",
        url: "/auth/google/login",
        payload: { email: adminEmail }
      });
      assert.equal(directo.statusCode, 404);
      assert.equal(String(directo.headers["set-cookie"] ?? "").includes("voxly_session="), false);

      // Pasar ?email= ya no salta Google: se va a Google con un state nuevo.
      const conEmail = await app.inject({
        method: "GET",
        url: `/auth/google?email=${encodeURIComponent(adminEmail)}`
      });
      assert.equal(conEmail.statusCode, 302);
      assert.equal(String(conEmail.headers["set-cookie"] ?? "").includes("voxly_session="), false);
      assert.match(String(conEmail.headers.location), /\/login\?error=unauthorized$/);

      const inicio = await app.inject({ method: "GET", url: "/auth/google" });
      assert.equal(inicio.statusCode, 302);
      const destino = new URL(String(inicio.headers.location));
      assert.equal(destino.hostname, "accounts.google.com");
      const state = destino.searchParams.get("state");
      assert.ok(state && state.length >= 20);
      assert.match(String(inicio.headers["set-cookie"]), /voxly_oauth_state=.*HttpOnly.*Secure/);

      // La vuelta de Google sin el state correcto se rechaza sin crear sesión.
      const cookiesInvalidas: Array<Record<string, string>> = [
        {},
        { cookie: "voxly_oauth_state=otro_valor_distinto" }
      ];
      for (const headers of cookiesInvalidas) {
        const vuelta: Awaited<ReturnType<typeof app.inject>> = await app.inject({
          method: "GET",
          url: `/auth/google/callback?code=codigo_falso&state=${state}`,
          headers
        });
        assert.equal(vuelta.statusCode, 302);
        assert.match(String(vuelta.headers.location), /\/login\?error=unauthorized$/);
        assert.equal(String(vuelta.headers["set-cookie"] ?? "").includes("voxly_session="), false);
      }

      // El callback con ?email= tampoco sirve en producción.
      const callbackEmail = await app.inject({
        method: "GET",
        url: `/auth/google/callback?email=${encodeURIComponent(adminEmail)}`
      });
      assert.match(String(callbackEmail.headers.location), /\/login\?error=unauthorized$/);

      // La lista de cuentas de prueba no se publica en producción.
      const preview = await app.inject({ method: "GET", url: "/auth/whitelist-preview" });
      assert.equal(preview.statusCode, 404);
    } finally {
      await app.close();
    }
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
          dia_vencimiento: 5,
          limite_minutos_voz: 300,
          sucursal_nombre: "Casa Matriz Centro",
          sucursal_ciudad: "Asunción",
          nombre_dueno: "Dueño Grupo E2E",
          email_dueno: ownerEmail
        }
      });
      assert.equal(createRes.statusCode, 201);
      const { organizacionId, correoBienvenida } = JSON.parse(createRes.body) as {
        organizacionId: string;
        correoBienvenida?: string;
      };
      // Sin SMTP en los tests: no sale ningún correo real.
      assert.equal(correoBienvenida, "NO_CONFIGURADO");

      // Plan Plus en dólares: US$ 229 por mes y la instalación (US$ 300) en 2 cuotas.
      const orgCreada = await prisma.organizacion.findUniqueOrThrow({
        where: { id: organizacionId },
        include: { pagos_saas: true }
      });
      assert.equal(orgCreada.moneda_cobro, "USD");
      // Sin precio ni minutos propios: sigue la matriz de planes (null = según el plan).
      assert.equal(orgCreada.precio_mensual, null);
      assert.equal(orgCreada.limite_minutos_voz, null);
      assert.equal(orgCreada.instalacion_total, 30000);
      assert.equal(orgCreada.instalacion_cuotas, 2);
      assert.equal(orgCreada.pagos_saas.length, 1);
      assert.equal(orgCreada.pagos_saas[0]?.concepto, "SETUP_INICIAL");
      assert.equal(orgCreada.pagos_saas[0]?.monto, 15000);
      assert.equal(orgCreada.pagos_saas[0]?.estado, "PENDIENTE");

      // El módulo de consumo responde con el restaurante nuevo (todavía sin uso).
      const usoRes = await app.inject({
        method: "GET",
        url: "/admin/uso",
        headers: { cookie: `voxly_session=${adminToken}` }
      });
      assert.equal(usoRes.statusCode, 200);
      const usoOrg = (
        JSON.parse(usoRes.body) as {
          organizaciones: Array<{ organizacionId: string; conversaciones: number; factura: { totalCents: number } }>;
        }
      ).organizaciones.find((o) => o.organizacionId === organizacionId);
      assert.ok(usoOrg);
      assert.equal(usoOrg.conversaciones, 0);
      assert.equal(usoOrg.factura.totalCents, 22900);

      // Precio personalizado y vuelta al precio del plan.
      const personalizarRes = await app.inject({
        method: "PATCH",
        url: `/admin/organizaciones/${organizacionId}/plan-voz-concurrencia`,
        headers: { cookie: `voxly_session=${adminToken}` },
        payload: { precio_mensual: 19900 }
      });
      assert.equal(personalizarRes.statusCode, 200);
      const personalizado = JSON.parse(personalizarRes.body) as {
        efectivo: { precioMensual: number; precioPersonalizado: boolean };
      };
      assert.equal(personalizado.efectivo.precioMensual, 19900);
      assert.equal(personalizado.efectivo.precioPersonalizado, true);
      const volverRes = await app.inject({
        method: "PATCH",
        url: `/admin/organizaciones/${organizacionId}/plan-voz-concurrencia`,
        headers: { cookie: `voxly_session=${adminToken}` },
        payload: { precio_mensual: null }
      });
      const vuelto = JSON.parse(volverRes.body) as {
        efectivo: { precioMensual: number; precioPersonalizado: boolean };
      };
      assert.equal(vuelto.efectivo.precioMensual, 22900);
      assert.equal(vuelto.efectivo.precioPersonalizado, false);

      // Registrar el pago de la cuota 1: queda PAGADO con método y comprobante; repetirlo da conflicto.
      const cuota1Id = orgCreada.pagos_saas[0]?.id ?? "";
      const cobroPayload = {
        organizacion_id: organizacionId,
        pago_ids: [cuota1Id],
        metodo_pago: "TRANSFERENCIA",
        comprobante_ref: "TRF-E2E-1"
      };
      const cobroRes = await app.inject({
        method: "POST",
        url: "/admin/pagos/registrar-cobro",
        headers: { cookie: `voxly_session=${adminToken}` },
        payload: cobroPayload
      });
      assert.equal(cobroRes.statusCode, 200);
      const cuotaPagada = await prisma.pagoSaaS.findUniqueOrThrow({ where: { id: cuota1Id } });
      assert.equal(cuotaPagada.estado, "PAGADO");
      assert.equal(cuotaPagada.metodo_pago, "TRANSFERENCIA");
      assert.equal(cuotaPagada.comprobante_ref, "TRF-E2E-1");
      assert.ok(cuotaPagada.fecha_pago);
      const cobroRepetido = await app.inject({
        method: "POST",
        url: "/admin/pagos/registrar-cobro",
        headers: { cookie: `voxly_session=${adminToken}` },
        payload: cobroPayload
      });
      assert.equal(cobroRepetido.statusCode, 409);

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
            whatsapp: {
              qrBase64: string | null;
              maskedToken: string;
              connectionStatus: string;
              errorCode: string | null;
            };
          }
        ).whatsapp;
        // Con Evolution activo llega un QR real; si está caído se reporta el error (nunca un QR falso)
        if (waBody.qrBase64) {
          assert.equal(waBody.qrBase64.startsWith("data:image/"), true);
        } else {
          assert.equal(waBody.connectionStatus, "ERROR");
          assert.notEqual(waBody.errorCode, null);
        }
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

        // 8. FASE 2 E2E: Importador IA + Caché Redis + PIN Caja/Cocina + KDS Cero Precios + Reportes
        const ownerLogin = await app.inject({
          method: "POST",
          url: "/auth/google/login",
          payload: { email: ownerEmail }
        });
        assert.equal(ownerLogin.statusCode, 200);
        const ownerCookie =
          String(ownerLogin.headers["set-cookie"] ?? "").split(";")[0] ?? "";

        // 8.1 Confirmar importación de platos con modificadores y costos -> reconstruye caché Redis
        const importConfirmRes = await app.inject({
          method: "POST",
          url: "/operacion/menu/import-confirm",
          headers: { cookie: ownerCookie },
          payload: {
            sucursal_id: casaMatrizId,
            reemplazar_catalogo: true,
            platos: [
              {
                nombre: "Bife de Chorizo 400g",
                descripcion: "Corte premium a las brasas",
                categoria: "Cortes a la Parrilla",
                precio_gs: 95000,
                costo_insumo_gs: 42000,
                modificadores: [
                  {
                    nombre: "Extra Chimichurri",
                    precio_extra: 5000,
                    obligatorio: false
                  }
                ]
              }
            ]
          }
        });
        assert.equal(importConfirmRes.statusCode, 201);

        // 8.2 Configurar código de acceso y PIN de Caja (1234) y Cocina (5678)
        const testAccessCode = `E2E-${Date.now().toString().slice(-5)}`;
        await app.inject({
          method: "PUT",
          url: "/operacion/configuracion/reglas",
          headers: { cookie: ownerCookie },
          payload: {
            sucursal_id: casaMatrizId,
            codigo_acceso: testAccessCode,
            permite_cancelacion_cliente: true,
            minutos_limite_cancelacion: 5
          }
        });

        const pinCajaGen = await app.inject({
          method: "POST",
          url: "/operacion/configuracion/pins",
          headers: { cookie: ownerCookie },
          payload: {
            sucursal_id: casaMatrizId,
            rol_operativo: "CAJA",
            pin: "1234"
          }
        });
        assert.equal(pinCajaGen.statusCode, 200);

        const pinCocinaGen = await app.inject({
          method: "POST",
          url: "/operacion/configuracion/pins",
          headers: { cookie: ownerCookie },
          payload: {
            sucursal_id: casaMatrizId,
            rol_operativo: "COCINA",
            pin: "5678"
          }
        });
        assert.equal(pinCocinaGen.statusCode, 200);

        // 8.3 Login por PIN de Caja y verificación de bloqueo 403 hacia /operacion/reportes y /tenant/dashboard-summary
        const pinCajaLogin = await app.inject({
          method: "POST",
          url: "/auth/pin/login",
          payload: {
            codigo_acceso: testAccessCode,
            rol_operativo: "CAJA",
            pin: "1234"
          }
        });
        assert.equal(pinCajaLogin.statusCode, 200);
        const pinCajaCookie =
          String(pinCajaLogin.headers["set-cookie"] ?? "").split(";")[0] ?? "";

        const pinCajaBlockedReports = await app.inject({
          method: "GET",
          url: "/operacion/reportes",
          headers: { cookie: pinCajaCookie }
        });
        assert.equal(pinCajaBlockedReports.statusCode, 403);

        const pinCajaBlockedDash = await app.inject({
          method: "GET",
          url: "/tenant/dashboard-summary",
          headers: { cookie: pinCajaCookie }
        });
        assert.equal(pinCajaBlockedDash.statusCode, 403);

        // 8.4 Crear pedido manual desde Caja y verificar privacidad CERO PRECIOS en Cocina KDS
        const menuRes = await app.inject({
          method: "GET",
          url: `/operacion/menu?sucursalId=${casaMatrizId}`,
          headers: { cookie: ownerCookie }
        });
        assert.equal(menuRes.statusCode, 200);
        const firstProdId =
          (
            JSON.parse(menuRes.body) as {
              productos: Array<{ id: string }>;
            }
          ).productos[0]?.id ?? "";
        assert.ok(firstProdId);

        const manualOrderRes = await app.inject({
          method: "POST",
          url: "/operacion/caja/pedidos-manual",
          headers: { cookie: pinCajaCookie },
          payload: {
            sucursal_id: casaMatrizId,
            tipo_entrega: "MOSTRADOR",
            metodo_pago: "EFECTIVO",
            pagado: true,
            cliente_nombre: "Cliente E2E",
            ruc_factura: "80012345-6",
            razon_social: "Cliente E2E S.A.",
            enviar_directo_a_cocina: true,
            items: [
              {
                producto_id: firstProdId,
                cantidad: 2,
                notas_item: "Termino medio",
                modificadores: [
                  { nombre: "Extra Chimichurri", precio_extra: 5000 }
                ]
              }
            ]
          }
        });
        assert.equal(manualOrderRes.statusCode, 201);

        // Login por PIN de Cocina y consulta de comandas KDS -> CERO PRECIOS en el payload JSON
        const pinCocinaLogin = await app.inject({
          method: "POST",
          url: "/auth/pin/login",
          payload: {
            codigo_acceso: testAccessCode,
            rol_operativo: "COCINA",
            pin: "5678"
          }
        });
        assert.equal(pinCocinaLogin.statusCode, 200);
        const pinCocinaCookie =
          String(pinCocinaLogin.headers["set-cookie"] ?? "").split(";")[0] ??
          "";

        const kdsRes = await app.inject({
          method: "GET",
          url: "/operacion/cocina/pedidos",
          headers: { cookie: pinCocinaCookie }
        });
        assert.equal(kdsRes.statusCode, 200);
        assert.equal(kdsRes.body.includes("precioUnitario"), false);
        assert.equal(kdsRes.body.includes("subtotal"), false);
        assert.equal(kdsRes.body.includes("costoDelivery"), false);
        assert.equal(kdsRes.body.includes("95000"), false);

        // 8.5 Reportes de Ventas y Cierre de Caja para el Dueño
        const reportesRes = await app.inject({
          method: "GET",
          url: `/operacion/reportes?sucursalId=${casaMatrizId}&preset=HOY`,
          headers: { cookie: ownerCookie }
        });
        assert.equal(reportesRes.statusCode, 200);
        const reportesData = (
          JSON.parse(reportesRes.body) as {
            reportes: {
              kpis: {
                ventasTotalesGs: number;
                gananciaBrutaRealGs: number | null;
              };
            };
          }
        ).reportes;
        assert.equal(reportesData.kpis.ventasTotalesGs, 200000);
        assert.equal(reportesData.kpis.gananciaBrutaRealGs, 116000);

        // 8.6 FASE 2.5 E2E: Dashboard Ejecutivo + Heatmap + Reservas + Google Calendar AES-256-GCM
        const gcalConnectRes = await app.inject({
          method: "POST",
          url: "/reservas/google-calendar/connect",
          headers: { cookie: ownerCookie },
          payload: {
            sucursal_id: casaMatrizId,
            calendar_id: "primary"
          }
        });
        assert.equal(gcalConnectRes.statusCode, 200);
        const gcalData = JSON.parse(gcalConnectRes.body) as {
          googleCalendarConectado: boolean;
          maskedGoogleToken: string;
        };
        assert.equal(gcalData.googleCalendarConectado, true);
        assert.equal(gcalData.maskedGoogleToken.startsWith("••••••••"), true);

        const dbBranchGcal = await prisma.sucursal.findUnique({
          where: { id: casaMatrizId }
        });
        assert.equal(
          dbBranchGcal?.google_calendar_token_enc?.startsWith("v1:"),
          true
        );

        // PIN_CAJA tiene bloqueado el acceso a /reservas (403)
        const pinCajaBlockedReservas = await app.inject({
          method: "GET",
          url: `/reservas?sucursalId=${casaMatrizId}`,
          headers: { cookie: pinCajaCookie }
        });
        assert.equal(pinCajaBlockedReservas.statusCode, 403);

        // Crear reserva dentro de horario válido (Viernes 20:30 Asunción = 23:30 UTC) y verificar sincronización Google Calendar
        const reservaRes = await app.inject({
          method: "POST",
          url: "/reservas",
          headers: { cookie: ownerCookie },
          payload: {
            sucursal_id: casaMatrizId,
            nombre_cliente: "Valeria E2E",
            telefono_cliente: "+595981555666",
            cantidad_personas: 30,
            fecha_hora_inicio: "2026-11-20T23:30:00.000Z",
            zona_o_mesa: "Terraza",
            canal: "VOZ"
          }
        });
        assert.equal(reservaRes.statusCode, 201);
        const createdReserva = (
          JSON.parse(reservaRes.body) as {
            reserva: {
              id: string;
              googleEventId: string | null;
              sincronizadoGoogleCalendar: boolean;
            };
          }
        ).reserva;
        assert.equal(createdReserva.sincronizadoGoogleCalendar, true);
        assert.equal(
          createdReserva.googleEventId?.startsWith("gcal_evt_"),
          true
        );

        // Intentar otra reserva de 15 personas en la misma franja (30 + 15 = 45 > 40 capacidad máxima) -> 409 CAPACIDAD_EXCEDIDA
        const overCapacityRes = await app.inject({
          method: "POST",
          url: "/reservas",
          headers: { cookie: ownerCookie },
          payload: {
            sucursal_id: casaMatrizId,
            nombre_cliente: "Grupo Excedido",
            telefono_cliente: "+595981999000",
            cantidad_personas: 15,
            fecha_hora_inicio: "2026-11-20T23:45:00.000Z",
            zona_o_mesa: "Salón Principal",
            canal: "WHATSAPP"
          }
        });
        assert.equal(overCapacityRes.statusCode, 409);

        // Verificar que /tenant/dashboard-summary devuelve executiveKpis, heatmapHorarios y conciliacionRapidaHoy
        const execDashRes = await app.inject({
          method: "GET",
          url: `/tenant/dashboard-summary?sucursalId=${casaMatrizId}&periodo=7D`,
          headers: { cookie: ownerCookie }
        });
        assert.equal(execDashRes.statusCode, 200);
        const execDash = (
          JSON.parse(execDashRes.body) as {
            dashboard: {
              executiveKpis: {
                dineroRecaudado: { totalFacturadoGs: number };
              };
              heatmapHorarios: { celdas: unknown[] };
            };
          }
        ).dashboard;
        assert.equal(
          execDash.executiveKpis.dineroRecaudado.totalFacturadoGs,
          200000
        );
        assert.equal(execDash.heatmapHorarios.celdas.length, 98);

        // 8.7 PIN Individual por Empleado + Baja/Revocación Instantánea (inutiliza PIN al despedir o dar de baja)
        const createEmpPinRes = await app.inject({
          method: "POST",
          url: "/operacion/configuracion/empleados-pin",
          headers: { cookie: ownerCookie },
          payload: {
            sucursal_id: casaMatrizId,
            nombre: "Lucas Cajero E2E",
            cargo: "Cajero Turno Noche",
            puesto: "CAJA",
            pin: "2468"
          }
        });
        assert.equal(createEmpPinRes.statusCode, 201);
        const empId = (
          JSON.parse(createEmpPinRes.body) as {
            empleado: { id: string };
          }
        ).empleado.id;

        const empLoginOk = await app.inject({
          method: "POST",
          url: "/auth/pin/login",
          payload: {
            codigo_acceso: testAccessCode,
            rol_operativo: "CAJA",
            pin: "2468"
          }
        });
        assert.equal(empLoginOk.statusCode, 200);
        const empCookie =
          String(empLoginOk.headers["set-cookie"] ?? "").split(";")[0] ?? "";
        const empMenuAntes = await app.inject({
          method: "GET",
          url: `/operacion/caja/pedidos?sucursalId=${casaMatrizId}`,
          headers: { cookie: empCookie }
        });
        assert.equal(empMenuAntes.statusCode, 200);

        // El dueño da de baja al empleado -> Su PIN 2468 queda inutilizado en el acto
        // y la sesión que ya tenía abierta deja de servir en el siguiente request.
        const revokeEmpRes = await app.inject({
          method: "PATCH",
          url: `/operacion/configuracion/empleados-pin/${empId}/estado`,
          headers: { cookie: ownerCookie },
          payload: { activo: false }
        });
        assert.equal(revokeEmpRes.statusCode, 200);

        const empLoginRevoked = await app.inject({
          method: "POST",
          url: "/auth/pin/login",
          payload: {
            codigo_acceso: testAccessCode,
            rol_operativo: "CAJA",
            pin: "2468"
          }
        });
        // Respuesta genérica: no revela si el PIN existía y fue dado de baja.
        assert.equal(empLoginRevoked.statusCode, 401);
        assert.equal(
          (JSON.parse(empLoginRevoked.body) as { code: string }).code,
          "INVALID_PIN"
        );

        const empMenuDespues = await app.inject({
          method: "GET",
          url: `/operacion/caja/pedidos?sucursalId=${casaMatrizId}`,
          headers: { cookie: empCookie }
        });
        assert.equal(empMenuDespues.statusCode, 401);
        assert.equal(
          (JSON.parse(empMenuDespues.body) as { code: string }).code,
          "PIN_REVOKED"
        );

        // 8.9 FASE 6: Catálogo de voces por plan (oficiales, voz propia, estilos y audios)
        const globalAntes = await prisma.configuracionGlobalVoz.findUnique({
          where: { id: "default" }
        });
        const e2eVoiceId = `e2e_voice_${Date.now()}`;
        const vocesCreadas: string[] = [];
        try {
          const oficialRes = await app.inject({
            method: "POST",
            url: "/admin/voces/oficiales",
            headers: { cookie: `voxly_session=${adminToken}` },
            payload: {
              nombre: "Voz Oficial E2E",
              genero: "FEMENINA",
              elevenlabs_voice_id: e2eVoiceId
            }
          });
          assert.equal(oficialRes.statusCode, 201);
          const oficialId = (JSON.parse(oficialRes.body) as { vozId: string })
            .vozId;
          vocesCreadas.push(oficialId);

          // El restaurante ve la voz, pero jamás el Voice ID interno de ElevenLabs
          const vocesRes = await app.inject({
            method: "GET",
            url: `/bots/voces?sucursalId=${casaMatrizId}`,
            headers: { cookie: ownerCookie }
          });
          assert.equal(vocesRes.statusCode, 200);
          assert.equal(vocesRes.body.includes(e2eVoiceId), false);
          assert.equal(vocesRes.body.includes(oficialId), true);

          // Plan Plus (PRO): elige la voz oficial y el estilo SERIO
          const elegirRes = await app.inject({
            method: "PATCH",
            url: "/bots/configuracion",
            headers: { cookie: ownerCookie },
            payload: {
              sucursal_id: casaMatrizId,
              voz_catalogo_id: oficialId,
              estilo_voz: "SERIO"
            }
          });
          assert.equal(elegirRes.statusCode, 200);
          const orgVoz = await prisma.organizacion.findUnique({
            where: { id: organizacionId }
          });
          assert.equal(orgVoz?.voz_catalogo_id, oficialId);
          assert.equal(orgVoz?.estilo_voz, "SERIO");

          // Plan Plus (PRO) no puede usar una voz propia (exclusiva de Signature)
          const propia = await prisma.vozCatalogo.create({
            data: {
              nombre: "Voz Propia E2E",
              genero: "MASCULINA",
              tipo: "CLIENTE",
              elevenlabs_voice_id: `${e2eVoiceId}_propia`,
              organizacion_id: organizacionId
            }
          });
          vocesCreadas.push(propia.id);
          const propiaRes = await app.inject({
            method: "PATCH",
            url: "/bots/configuracion",
            headers: { cookie: ownerCookie },
            payload: { sucursal_id: casaMatrizId, voz_catalogo_id: propia.id }
          });
          assert.equal(propiaRes.statusCode, 403);

          // Plan Start (ESENCIAL): sin audios de WhatsApp ni elección de voz
          await prisma.organizacion.update({
            where: { id: organizacionId },
            data: { plan: "ESENCIAL" }
          });
          const audioRes = await app.inject({
            method: "PATCH",
            url: "/bots/configuracion",
            headers: { cookie: ownerCookie },
            payload: {
              sucursal_id: casaMatrizId,
              modo_audio_whatsapp: "ESPEJO_AUDIO"
            }
          });
          assert.equal(audioRes.statusCode, 400);
          const textoRes = await app.inject({
            method: "PATCH",
            url: "/bots/configuracion",
            headers: { cookie: ownerCookie },
            payload: {
              sucursal_id: casaMatrizId,
              modo_audio_whatsapp: "SOLO_TEXTO"
            }
          });
          assert.equal(textoRes.statusCode, 200);
          const vocesChat = JSON.parse(
            (
              await app.inject({
                method: "GET",
                url: `/bots/voces?sucursalId=${casaMatrizId}`,
                headers: { cookie: ownerCookie }
              })
            ).body
          ) as { puedeUsarVoz: boolean; voces: { bloqueada: boolean }[] };
          assert.equal(vocesChat.puedeUsarVoz, false);
          assert.ok(vocesChat.voces.every((v) => v.bloqueada));
        } finally {
          await prisma.organizacion.update({
            where: { id: organizacionId },
            data: { plan: "PRO", voz_catalogo_id: null }
          });
          await prisma.vozCatalogo.deleteMany({
            where: { id: { in: vocesCreadas } }
          });
          if (globalAntes) {
            await prisma.configuracionGlobalVoz.update({
              where: { id: "default" },
              data: {
                voz_predeterminada_provider_id:
                  globalAntes.voz_predeterminada_provider_id,
                voz_predeterminada_nombre: globalAntes.voz_predeterminada_nombre
              }
            });
          }
        }

        // 9. Kill Switch Global de Organización bloquea al DUENO en el acto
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
        await prisma.empleadoPin.deleteMany({
          where: { organizacion_id: organizacionId }
        });
        await prisma.reserva.deleteMany({
          where: { organizacion_id: organizacionId }
        });
        await prisma.itemPedido.deleteMany({
          where: { organizacion_id: organizacionId }
        });
        await prisma.pedido.deleteMany({
          where: { organizacion_id: organizacionId }
        });
        await prisma.cliente.deleteMany({
          where: { organizacion_id: organizacionId }
        });
        await prisma.modificadorProducto.deleteMany({
          where: { organizacion_id: organizacionId }
        });
        await prisma.producto.deleteMany({
          where: { organizacion_id: organizacionId }
        });
        await prisma.zonaDelivery.deleteMany({
          where: { organizacion_id: organizacionId }
        });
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
