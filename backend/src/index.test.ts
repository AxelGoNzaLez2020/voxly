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

        // El dueño da de baja al empleado -> Su PIN 2468 queda inutilizado en el acto (403 EMPLOYEE_PIN_REVOKED)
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
        assert.equal(empLoginRevoked.statusCode, 403);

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
