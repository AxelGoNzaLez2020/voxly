import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { PrismaClient } from "@prisma/client";
import { DEFAULT_HORARIOS_RESERVA } from "@voxly/logica";
import { hashOperationalPin } from "../src/lib/pin-crypto.js";

const currentDir = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(currentDir, "../../.env") });
dotenv.config({ path: path.resolve(currentDir, "../.env") });

const prisma = new PrismaClient();

/**
 * Script idempotente `seed:demo` (Fase 2.5):
 * Carga datos realistas de los últimos 14 días para La Cabrera Asunción
 * (Pedidos por Voz, WhatsApp y Manual en horarios pico de almuerzo y cena,
 * llamadas de Voz IA con duraciones variadas, mensajes de WhatsApp y
 * Reservas de hoy, mañana y esta semana con Google Calendar activo).
 */
export async function runSeedDemo(): Promise<void> {
  const demoOrg = await prisma.organizacion.findUnique({
    where: { slug: "la-cabrera-asuncion" },
    include: {
      sucursales: {
        orderBy: [{ es_casa_matriz: "desc" }, { createdAt: "asc" }]
      },
      productos: true,
      zonas_delivery: true
    }
  });

  if (!demoOrg || demoOrg.sucursales.length === 0) {
    console.log(
      "[SEED:DEMO] Ejecutando primero seed base para crear La Cabrera Asunción..."
    );
    return;
  }

  const casaMatriz = demoOrg.sucursales[0];
  if (!casaMatriz) return;
  const villaMorra = demoOrg.sucursales[1] ?? casaMatriz;

  // 1. Asegurar configuración de reservas y horarios en ambas sucursales
  await prisma.sucursal.update({
    where: { id: casaMatriz.id },
    data: {
      acepta_reservas: true,
      capacidad_maxima_reservas: 44,
      duracion_reserva_min: 90,
      horarios_reserva_json: DEFAULT_HORARIOS_RESERVA,
      google_calendar_id: "primary",
      google_calendar_conectado: true
    }
  });

  if (villaMorra.id !== casaMatriz.id) {
    await prisma.sucursal.update({
      where: { id: villaMorra.id },
      data: {
        acepta_reservas: true,
        capacidad_maxima_reservas: 36,
        duracion_reserva_min: 90,
        horarios_reserva_json: DEFAULT_HORARIOS_RESERVA
      }
    });
  }

  // 2. Asegurar productos en Sucursal Villa Morra si aún no tiene
  const prodCountVm = await prisma.producto.count({
    where: { sucursal_id: villaMorra.id }
  });
  if (prodCountVm === 0 && villaMorra.id !== casaMatriz.id) {
    await prisma.producto.createMany({
      data: [
        {
          organizacion_id: demoOrg.id,
          sucursal_id: villaMorra.id,
          categoria: "Cortes & Parrilla",
          nombre: "Bife de Chorizo 400g",
          descripcion: "Corte parrillero a las brasas",
          precio_venta: 92000,
          costo_insumo: 38000,
          disponible: true
        },
        {
          organizacion_id: demoOrg.id,
          sucursal_id: villaMorra.id,
          categoria: "Hamburguesas & Lomitos",
          nombre: "Hamburguesa Doble Cabrera",
          descripcion: "Doble medallón a la parrilla con panceta",
          precio_venta: 52000,
          costo_insumo: 19000,
          disponible: true
        }
      ]
    });
  }

  const allProductsCm = await prisma.producto.findMany({
    where: { sucursal_id: casaMatriz.id }
  });
  const prodPrincipal = allProductsCm[0];
  const prodSecundario = allProductsCm[1] ?? allProductsCm[0];
  if (!prodPrincipal || !prodSecundario) return;

  // 3. Crear clientes frecuentes realistas
  const demoClientsData = [
    {
      telefono: "+595981777888",
      nombre: "Roberto Giménez",
      ruc: "4589123-4",
      razon_social: "Roberto Giménez S.A.",
      direccion: "Av. Aviadores del Chaco 1450"
    },
    {
      telefono: "+595981321654",
      nombre: "Valeria Duarte",
      ruc: "5120987-1",
      razon_social: "Valeria Duarte",
      direccion: "Campos Cervera 880 c/ San Martín"
    },
    {
      telefono: "+595971888999",
      nombre: "Alejandro Villalba",
      ruc: "80098712-3",
      razon_social: "Grupo Villalba S.R.L.",
      direccion: "Av. Santa Teresa 2100"
    },
    {
      telefono: "+595982555444",
      nombre: "Camila Ferreira",
      ruc: null,
      razon_social: null,
      direccion: "Senador Long 640"
    },
    {
      telefono: "+595991222333",
      nombre: "Martín Ocampos",
      ruc: "3918273-0",
      razon_social: "Martín Ocampos",
      direccion: "Dr. Morra 420"
    }
  ];

  const clientes = [];
  for (const c of demoClientsData) {
    const upserted = await prisma.cliente.upsert({
      where: {
        organizacion_id_telefono: {
          organizacion_id: demoOrg.id,
          telefono: c.telefono
        }
      },
      update: { nombre: c.nombre },
      create: {
        organizacion_id: demoOrg.id,
        telefono: c.telefono,
        nombre: c.nombre,
        ruc: c.ruc,
        razon_social: c.razon_social,
        ultima_direccion: c.direccion
      }
    });
    clientes.push(upserted);
  }

  // 4. Poblar Conversaciones (Llamadas Voz IA + WhatsApp IA) de los últimos 14 días (idempotente)
  const existingConvCount = await prisma.conversacion.count({
    where: { organizacion_id: demoOrg.id }
  });

  if (existingConvCount < 15) {
    const now = new Date();
    // Distribución de horarios pico reales en restaurantes (12h-14h almuerzo, 19h-22h cena)
    const callTemplates = [
      { daysAgo: 0, hourLocal: 12, durSec: 112, canal: "VOZ" as const, closed: true },
      { daysAgo: 0, hourLocal: 13, durSec: 94, canal: "VOZ" as const, closed: true },
      { daysAgo: 0, hourLocal: 19, durSec: 148, canal: "VOZ" as const, closed: true },
      { daysAgo: 0, hourLocal: 20, durSec: 85, canal: "VOZ" as const, closed: true },
      { daysAgo: 0, hourLocal: 20, durSec: 45, canal: "VOZ" as const, closed: false },
      { daysAgo: 0, hourLocal: 12, durSec: null, canal: "WHATSAPP" as const, closed: true },
      { daysAgo: 0, hourLocal: 13, durSec: null, canal: "WHATSAPP" as const, closed: true },
      { daysAgo: 0, hourLocal: 20, durSec: null, canal: "WHATSAPP" as const, closed: true },
      { daysAgo: 0, hourLocal: 21, durSec: null, canal: "WHATSAPP" as const, closed: true },
      { daysAgo: 1, hourLocal: 13, durSec: 125, canal: "VOZ" as const, closed: true },
      { daysAgo: 1, hourLocal: 20, durSec: 162, canal: "VOZ" as const, closed: true },
      { daysAgo: 1, hourLocal: 21, durSec: 215, canal: "VOZ" as const, closed: true },
      { daysAgo: 1, hourLocal: 20, durSec: null, canal: "WHATSAPP" as const, closed: true },
      { daysAgo: 2, hourLocal: 12, durSec: 98, canal: "VOZ" as const, closed: true },
      { daysAgo: 2, hourLocal: 21, durSec: 320, canal: "VOZ" as const, closed: true },
      { daysAgo: 2, hourLocal: 21, durSec: null, canal: "WHATSAPP" as const, closed: true },
      { daysAgo: 3, hourLocal: 13, durSec: 52, canal: "VOZ" as const, closed: false },
      { daysAgo: 3, hourLocal: 20, durSec: 118, canal: "VOZ" as const, closed: true },
      { daysAgo: 3, hourLocal: 20, durSec: null, canal: "WHATSAPP" as const, closed: true },
      { daysAgo: 4, hourLocal: 12, durSec: 104, canal: "VOZ" as const, closed: true },
      { daysAgo: 4, hourLocal: 21, durSec: 140, canal: "VOZ" as const, closed: true },
      { daysAgo: 4, hourLocal: 22, durSec: null, canal: "WHATSAPP" as const, closed: true },
      { daysAgo: 5, hourLocal: 13, durSec: 115, canal: "VOZ" as const, closed: true },
      { daysAgo: 5, hourLocal: 20, durSec: 175, canal: "VOZ" as const, closed: true },
      { daysAgo: 5, hourLocal: 21, durSec: null, canal: "WHATSAPP" as const, closed: true },
      { daysAgo: 6, hourLocal: 12, durSec: 88, canal: "VOZ" as const, closed: true },
      { daysAgo: 6, hourLocal: 20, durSec: 132, canal: "VOZ" as const, closed: true },
      { daysAgo: 6, hourLocal: 21, durSec: null, canal: "WHATSAPP" as const, closed: true }
    ];

    for (let i = 0; i < callTemplates.length; i++) {
      const tpl = callTemplates[i];
      const cli = clientes[i % clientes.length];
      if (!tpl || !cli) continue;
      const targetBranch = i % 3 === 0 ? villaMorra : casaMatriz;
      const d = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() - tpl.daysAgo,
        tpl.hourLocal,
        15 + (i % 40),
        0
      );

      await prisma.conversacion.create({
        data: {
          organizacion_id: demoOrg.id,
          sucursal_id: targetBranch.id,
          cliente_id: cli.id,
          canal: tpl.canal,
          duracion_segundos: tpl.durSec,
          termino_en_pedido: tpl.closed,
          sentimiento: "POSITIVO",
          resumen_ia:
            tpl.canal === "VOZ"
              ? "Llamada atendida por IA de Voz con confirmación de pedido y dirección."
              : "Interacción por WhatsApp con consulta de carta y cierre de pedido.",
          createdAt: d
        }
      });
    }
  }

  // 5. Poblar Pedidos Históricos de los últimos 10 días para el Heatmap y Conciliación
  const existingOrdersCount = await prisma.pedido.count({
    where: { organizacion_id: demoOrg.id }
  });

  if (existingOrdersCount < 14) {
    const now = new Date();
    const historicalSpec = [
      { daysAgo: 0, hour: 12, canal: "VOZ" as const, pago: "EFECTIVO", qty1: 1, qty2: 1 },
      { daysAgo: 0, hour: 13, canal: "WHATSAPP" as const, pago: "TRANSFERENCIA", qty1: 2, qty2: 0 },
      { daysAgo: 0, hour: 19, canal: "VOZ" as const, pago: "TARJETA", qty1: 1, qty2: 2 },
      { daysAgo: 0, hour: 20, canal: "WHATSAPP" as const, pago: "TRANSFERENCIA", qty1: 2, qty2: 1 },
      { daysAgo: 1, hour: 12, canal: "WHATSAPP" as const, pago: "EFECTIVO", qty1: 1, qty2: 1 },
      { daysAgo: 1, hour: 20, canal: "VOZ" as const, pago: "TRANSFERENCIA", qty1: 2, qty2: 2 },
      { daysAgo: 1, hour: 21, canal: "WHATSAPP" as const, pago: "TARJETA", qty1: 1, qty2: 2 },
      { daysAgo: 2, hour: 13, canal: "VOZ" as const, pago: "EFECTIVO", qty1: 1, qty2: 1 },
      { daysAgo: 2, hour: 20, canal: "WHATSAPP" as const, pago: "TRANSFERENCIA", qty1: 3, qty2: 1 },
      { daysAgo: 3, hour: 21, canal: "VOZ" as const, pago: "TARJETA", qty1: 2, qty2: 1 },
      { daysAgo: 4, hour: 20, canal: "WHATSAPP" as const, pago: "TRANSFERENCIA", qty1: 1, qty2: 2 },
      { daysAgo: 5, hour: 21, canal: "VOZ" as const, pago: "EFECTIVO", qty1: 2, qty2: 2 },
      { daysAgo: 6, hour: 13, canal: "WHATSAPP" as const, pago: "TRANSFERENCIA", qty1: 2, qty2: 1 }
    ];

    for (let idx = 0; idx < historicalSpec.length; idx++) {
      const sp = historicalSpec[idx];
      const cli = clientes[idx % clientes.length];
      if (!sp || !cli) continue;
      const created = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() - sp.daysAgo,
        sp.hour,
        10 + (idx * 3) % 40,
        0
      );
      const accepted = new Date(created.getTime() + 2 * 60 * 1000);
      const ready = new Date(accepted.getTime() + 13 * 60 * 1000);
      const sent = new Date(ready.getTime() + 3 * 60 * 1000);
      const delivered = new Date(sent.getTime() + 19 * 60 * 1000);

      const sub1 = sp.qty1 * prodPrincipal.precio_venta;
      const cost1 = sp.qty1 * prodPrincipal.costo_insumo;
      const sub2 = sp.qty2 * prodSecundario.precio_venta;
      const cost2 = sp.qty2 * prodSecundario.costo_insumo;
      const subtotal = sub1 + sub2;
      const delivery = 10000;
      const total = subtotal + delivery;
      const ganancia = subtotal - (cost1 + cost2);

      const itemsToCreate = [];
      if (sp.qty1 > 0) {
        itemsToCreate.push({
          organizacion_id: demoOrg.id,
          sucursal_id: casaMatriz.id,
          producto_id: prodPrincipal.id,
          cantidad: sp.qty1,
          precio_unitario: prodPrincipal.precio_venta,
          costo_unitario: prodPrincipal.costo_insumo,
          costo_unitario_snapshot: prodPrincipal.costo_insumo,
          subtotal: sub1
        });
      }
      if (sp.qty2 > 0) {
        itemsToCreate.push({
          organizacion_id: demoOrg.id,
          sucursal_id: casaMatriz.id,
          producto_id: prodSecundario.id,
          cantidad: sp.qty2,
          precio_unitario: prodSecundario.precio_venta,
          costo_unitario: prodSecundario.costo_insumo,
          costo_unitario_snapshot: prodSecundario.costo_insumo,
          subtotal: sub2
        });
      }

      await prisma.pedido.create({
        data: {
          organizacion_id: demoOrg.id,
          sucursal_id: casaMatriz.id,
          cliente_id: cli.id,
          numero_diario: 110 + idx,
          canal: sp.canal,
          tipo_entrega: "DELIVERY",
          estado: "ENTREGADO",
          subtotal,
          costo_delivery: delivery,
          total,
          ganancia_estimada: ganancia,
          metodo_pago: sp.pago,
          pagado: true,
          con_factura_ruc: Boolean(cli.ruc),
          createdAt: created,
          aceptado_at: accepted,
          listo_at: ready,
          enviado_at: sent,
          entregado_at: delivered,
          items: {
            create: itemsToCreate
          }
        }
      });
    }
  }

  // 6. Poblar Reservas de Hoy, Mañana y Próximos Días (Idempotente)
  const existingReservasCount = await prisma.reserva.count({
    where: { organizacion_id: demoOrg.id }
  });

  if (existingReservasCount === 0) {
    const now = new Date();
    const reservasDemo = [
      {
        dayOffset: 0,
        hour: 12,
        minute: 30,
        nombre: "Valeria Duarte",
        telefono: "+595981321654",
        personas: 4,
        zona: "Salón Principal · Mesa 4",
        canal: "VOZ" as const,
        estado: "CONFIRMADA" as const,
        notas: "Almuerzo ejecutivo",
        gcalId: "gcal_evt_demo_001"
      },
      {
        dayOffset: 0,
        hour: 13,
        minute: 15,
        nombre: "Alejandro Villalba",
        telefono: "+595971888999",
        personas: 6,
        zona: "Salón VIP",
        canal: "WHATSAPP" as const,
        estado: "SENTADA" as const,
        notas: "Reunión empresarial · Vino Malbec",
        gcalId: "gcal_evt_demo_002"
      },
      {
        dayOffset: 0,
        hour: 20,
        minute: 0,
        nombre: "Roberto Giménez",
        telefono: "+595981777888",
        personas: 8,
        zona: "Terraza Climatizada",
        canal: "VOZ" as const,
        estado: "CONFIRMADA" as const,
        notas: "Cumpleaños familiar",
        gcalId: "gcal_evt_demo_003"
      },
      {
        dayOffset: 0,
        hour: 21,
        minute: 0,
        nombre: "Camila Ferreira",
        telefono: "+595982555444",
        personas: 2,
        zona: "Salón Principal · Mesa 9",
        canal: "WHATSAPP" as const,
        estado: "PENDIENTE" as const,
        notas: "Cena aniversario",
        gcalId: null
      },
      {
        dayOffset: 1,
        hour: 13,
        minute: 0,
        nombre: "Martín Ocampos",
        telefono: "+595991222333",
        personas: 5,
        zona: "Salón Principal",
        canal: "VOZ" as const,
        estado: "CONFIRMADA" as const,
        notas: "Silla para bebé solicitada",
        gcalId: "gcal_evt_demo_004"
      },
      {
        dayOffset: 1,
        hour: 20,
        minute: 30,
        nombre: "Lucía Santacruz",
        telefono: "+595981600700",
        personas: 10,
        zona: "Salón VIP",
        canal: "MANUAL" as const,
        estado: "CONFIRMADA" as const,
        notas: "Cena de directorio",
        gcalId: "gcal_evt_demo_005"
      }
    ];

    for (const r of reservasDemo) {
      const inicio = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() + r.dayOffset,
        r.hour,
        r.minute,
        0
      );
      const fin = new Date(inicio.getTime() + 90 * 60 * 1000);

      await prisma.reserva.create({
        data: {
          organizacion_id: demoOrg.id,
          sucursal_id: casaMatriz.id,
          nombre_cliente: r.nombre,
          telefono_cliente: r.telefono,
          cantidad_personas: r.personas,
          fecha_hora_inicio: inicio,
          fecha_hora_fin: fin,
          zona_o_mesa: r.zona,
          canal: r.canal,
          estado: r.estado,
          notas: r.notas,
          google_event_id: r.gcalId
        }
      });
    }
  }

  // 7. Poblar Empleados con PIN Individual (Activos + 1 Dado de Baja para demostración)
  const existingEmpCount = await prisma.empleadoPin.count({
    where: { sucursal_id: casaMatriz.id }
  });
  if (existingEmpCount === 0) {
    await prisma.empleadoPin.createMany({
      data: [
        {
          organizacion_id: demoOrg.id,
          sucursal_id: casaMatriz.id,
          nombre: "Juan Vera",
          cargo: "Cajero Turno Noche",
          puesto: "CAJA",
          pin_hash: hashOperationalPin("2468"),
          activo: true,
          ultimo_acceso_at: new Date()
        },
        {
          organizacion_id: demoOrg.id,
          sucursal_id: casaMatriz.id,
          nombre: "María López",
          cargo: "Jefa de Cocina KDS",
          puesto: "COCINA",
          pin_hash: hashOperationalPin("1357"),
          activo: true,
          ultimo_acceso_at: new Date()
        },
        {
          organizacion_id: demoOrg.id,
          sucursal_id: casaMatriz.id,
          nombre: "Diego Ayala",
          cargo: "Ex-Cajero (Dado de Baja)",
          puesto: "CAJA",
          pin_hash: hashOperationalPin("9999"),
          activo: false,
          ultimo_acceso_at: null
        }
      ]
    });
  }

  // 8. Fase 3: Datos Operativos del Dueño que alimentan al Bot + Conversaciones WhatsApp en vivo
  await prisma.sucursal.update({
    where: { id: casaMatriz.id },
    data: {
      whatsapp_numero: "+595 981 555 100",
      whatsapp_conectado: true,
      menu_pdf_url: "/uploads/menus/Menu_La_Cabrera_Asuncion.pdf",
      acepta_delivery: true,
      acepta_retiro: true,
      emite_factura_ruc: true,
      datos_transferencia:
        "Banco Itaú Paraguay • Alias: CABRERA.PY • Titular: Gastronomía Asunción S.A. • RUC: 80094512-1",
      horarios_atencion_json: {
        dias: "Lunes a Domingo",
        almuerzo: "11:30 a 15:30",
        cena: "18:30 a 23:45"
      },
      instrucciones_extra_local:
        "Tiempo estimado de delivery: 30 a 40 minutos en Villa Morra y Santa Teresa. Contamos con estacionamiento propio con valet parking sin costo."
    }
  });

  const existingMsgCount = await prisma.mensajeConversacion.count({
    where: { sucursal_id: casaMatriz.id }
  });
  const clientesDemo = await prisma.cliente.findMany({
    where: { organizacion_id: demoOrg.id },
    orderBy: { createdAt: "asc" },
    take: 2
  });

  if (existingMsgCount === 0 && clientesDemo.length >= 2) {
    const c1 = clientesDemo[0];
    const c2 = clientesDemo[1];

    if (c1) {
      await prisma.cliente.update({
        where: { id: c1.id },
        data: {
          ultima_lat: -25.28482,
          ultima_lng: -57.56294
        }
      });

      const conv1 = await prisma.conversacion.create({
        data: {
          organizacion_id: demoOrg.id,
          sucursal_id: casaMatriz.id,
          cliente_id: c1.id,
          canal: "WHATSAPP",
          whatsapp_jid: `${c1.telefono.replace(/[^0-9]/g, "")}@s.whatsapp.net`,
          bot_pausado: false,
          termino_en_pedido: true,
          ultimo_mensaje_at: new Date()
        }
      });

      await prisma.mensajeConversacion.createMany({
        data: [
          {
            organizacion_id: demoOrg.id,
            sucursal_id: casaMatriz.id,
            conversacion_id: conv1.id,
            direccion: "ENTRANTE",
            tipo: "AUDIO",
            contenido_texto:
              "Buenas noches, ¿me podés pasar la carta en PDF y decirme si tienen Hamburguesa Doble Cabrera?",
            transcripcion:
              "Buenas noches, ¿me podés pasar la carta en PDF y decirme si tienen Hamburguesa Doble Cabrera?",
            createdAt: new Date(Date.now() - 8 * 60 * 1000)
          },
          {
            organizacion_id: demoOrg.id,
            sucursal_id: casaMatriz.id,
            conversacion_id: conv1.id,
            direccion: "SALIENTE_IA",
            tipo: "DOCUMENTO",
            contenido_texto: "Menu_Casa_Matriz_Santa_Teresa.pdf",
            media_url: "/uploads/menus/Menu_La_Cabrera_Asuncion.pdf",
            createdAt: new Date(Date.now() - 7 * 60 * 1000)
          },
          {
            organizacion_id: demoOrg.id,
            sucursal_id: casaMatriz.id,
            conversacion_id: conv1.id,
            direccion: "SALIENTE_IA",
            tipo: "AUDIO",
            contenido_texto:
              "Buenas noches Roberto. Te acabo de enviar nuestra carta oficial en PDF. Sí tenemos disponible la Hamburguesa Doble Cabrera por Gs. 52.000. ¿Te gustaría que la enviemos a tu ubicación guardada en Av. Aviadores del Chaco 1450 y con factura a tu RUC 4589123-4?",
            transcripcion:
              "Buenas noches Roberto. Te acabo de enviar nuestra carta oficial en PDF. Sí tenemos disponible la Hamburguesa Doble Cabrera por Gs. 52.000. ¿Te gustaría que la enviemos a tu ubicación guardada en Av. Aviadores del Chaco 1450 y con factura a tu RUC 4589123-4?",
            createdAt: new Date(Date.now() - 6 * 60 * 1000)
          },
          {
            organizacion_id: demoOrg.id,
            sucursal_id: casaMatriz.id,
            conversacion_id: conv1.id,
            direccion: "ENTRANTE",
            tipo: "UBICACION",
            contenido_texto:
              "[Cliente compartió su ubicación GPS: -25.28482, -57.56294]",
            lat: -25.28482,
            lng: -57.56294,
            createdAt: new Date(Date.now() - 4 * 60 * 1000)
          },
          {
            organizacion_id: demoOrg.id,
            sucursal_id: casaMatriz.id,
            conversacion_id: conv1.id,
            direccion: "SALIENTE_IA",
            tipo: "TEXTO",
            contenido_texto:
              "Confirmado. Tu pedido #103 por Gs. 62.000 con envío a Santa Teresa ya está en cocina.",
            createdAt: new Date(Date.now() - 3 * 60 * 1000)
          }
        ]
      });
    }

    if (c2) {
      const conv2 = await prisma.conversacion.create({
        data: {
          organizacion_id: demoOrg.id,
          sucursal_id: casaMatriz.id,
          cliente_id: c2.id,
          canal: "WHATSAPP",
          whatsapp_jid: `${c2.telefono.replace(/[^0-9]/g, "")}@s.whatsapp.net`,
          bot_pausado: false,
          requiere_atencion_humana: true,
          termino_en_pedido: true,
          ultimo_mensaje_at: new Date(Date.now() - 2 * 60 * 1000)
        }
      });

      await prisma.mensajeConversacion.createMany({
        data: [
          {
            organizacion_id: demoOrg.id,
            sucursal_id: casaMatriz.id,
            conversacion_id: conv2.id,
            direccion: "ENTRANTE",
            tipo: "TEXTO",
            contenido_texto:
              "Hola, ¿me pasan el alias para transferir el pedido #111?",
            createdAt: new Date(Date.now() - 5 * 60 * 1000)
          },
          {
            organizacion_id: demoOrg.id,
            sucursal_id: casaMatriz.id,
            conversacion_id: conv2.id,
            direccion: "SALIENTE_IA",
            tipo: "TEXTO",
            contenido_texto:
              "Con gusto Valeria. Podés transferir a Banco Itaú Paraguay, Alias: CABRERA.PY a nombre de Gastronomía Asunción S.A. por Gs. 206.000.",
            createdAt: new Date(Date.now() - 2 * 60 * 1000)
          }
        ]
      });
    }
  }

  // 9. Fase 4: ConfiguracionGlobalVoz + Infraestructura de Voz y 10 Llamadas Realistas
  await prisma.configuracionGlobalVoz.upsert({
    where: { id: "default" },
    update: {},
    create: {
      id: "default",
      proveedor_telefonia: "VAPI",
      voz_predeterminada_nombre: "Voz Oficial Voxly",
      voz_predeterminada_provider_id: null,
      voz_estabilidad: 0.55,
      voz_similitud: 0.8,
      voz_velocidad: 1.0,
      planes_config_json: {
        ESENCIAL: {
          vozTelefonica: false,
          vozPersonalizada: false,
          minutosIncluidos: 0,
          maxLlamadasSimultaneas: 0
        },
        PRO: {
          vozTelefonica: true,
          vozPersonalizada: false,
          minutosIncluidos: 300,
          maxLlamadasSimultaneas: 1
        },
        ENTERPRISE: {
          vozTelefonica: true,
          vozPersonalizada: true,
          minutosIncluidos: 1000,
          maxLlamadasSimultaneas: 5
        }
      }
    }
  });

  await prisma.sucursal.update({
    where: { id: casaMatriz.id },
    data: {
      bot_whatsapp_activo: true,
      saludo_whatsapp_personalizado:
        "Buenas, gracias por escribir a La Cabrera Santa Teresa. Contame qué te gustaría pedir o reservar hoy.",
      notif_whatsapp_pedidos: true,
      notif_whatsapp_reservas: true,
      bot_voz_activo: true,
      telefono_voz_ia: "+595 21 664 200",
      saludo_voz_personalizado:
        "Hola, gracias por llamar a La Cabrera Santa Teresa. ¿Querés hacer un pedido o reservar una mesa?",
      despedida_voz_personalizada:
        "Muchísimas gracias por llamar a La Cabrera. Que tengas una excelente jornada.",
      puente_pdf_en_llamada: true,
      puente_gps_en_llamada: true,
      puente_resumen_alias_whatsapp: true
    }
  });

  const existingCallsCount = await prisma.llamadaVoz.count({
    where: { organizacion_id: demoOrg.id }
  });

  if (existingCallsCount === 0) {
    const [clientesList, pedidosList, reservasList] = await Promise.all([
      prisma.cliente.findMany({
        where: { organizacion_id: demoOrg.id },
        orderBy: { createdAt: "asc" },
        take: 6
      }),
      prisma.pedido.findMany({
        where: { organizacion_id: demoOrg.id, sucursal_id: casaMatriz.id },
        orderBy: { createdAt: "desc" },
        take: 4
      }),
      prisma.reserva.findMany({
        where: { organizacion_id: demoOrg.id, sucursal_id: casaMatriz.id },
        orderBy: { createdAt: "desc" },
        take: 3
      })
    ]);

    const nowMs = Date.now();
    const hourMs = 3600 * 1000;

    const demoCalls = [
      {
        provider_call_id: "seed_vapi_call_01",
        cliente: clientesList[0],
        telefono: clientesList[0]?.telefono ?? "+595981777888",
        estado: "COMPLETADA" as const,
        sentimiento: "POSITIVO" as const,
        duracion: 142,
        offsetHours: 1,
        pedidoId: pedidosList[0]?.id ?? null,
        reservaId: null,
        motivo: "cliente_colgo",
        resumen:
          "Cliente realizó un pedido de parrilla con envío a Santa Teresa, confirmó su RUC guardado y recibió el resumen con alias bancario por WhatsApp.",
        puente: [
          {
            tipo: "RESUMEN_ALIAS_ENVIADO",
            detalle: "Resumen de pedido y Alias CABRERA.PY enviados",
            timestamp: new Date(nowMs - 1 * hourMs).toISOString()
          }
        ],
        transcripcion: [
          {
            rol: "IA",
            texto:
              "Hola, gracias por llamar a La Cabrera Santa Teresa. ¿Querés hacer un pedido o reservar una mesa?",
            segundo: 1
          },
          {
            rol: "CLIENTE",
            texto:
              "Buenas noches, quiero pedir dos hamburguesas dobles con extra cheddar para delivery.",
            segundo: 8
          },
          {
            rol: "IA",
            texto:
              "Perfecto Roberto, el total con envío a Santa Teresa es ciento veintiséis mil guaraníes. ¿Lo mandamos a tu ubicación de Avenida Aviadores del Chaco con tu RUC habitual?",
            segundo: 19
          },
          {
            rol: "CLIENTE",
            texto: "Sí por favor, te pago por transferencia.",
            segundo: 33
          },
          {
            rol: "IA",
            texto:
              "Confirmado, tu pedido ya pasó a cocina y te acabo de mandar el resumen con el alias bancario a tu WhatsApp.",
            segundo: 44
          }
        ]
      },
      {
        provider_call_id: "seed_vapi_call_02",
        cliente: clientesList[1],
        telefono: clientesList[1]?.telefono ?? "+595981321654",
        estado: "COMPLETADA" as const,
        sentimiento: "POSITIVO" as const,
        duracion: 118,
        offsetHours: 2.5,
        pedidoId: null,
        reservaId: reservasList[0]?.id ?? null,
        motivo: "cliente_colgo",
        resumen:
          "Cliente reservó mesa para 4 personas en el Salón Principal sincronizada con Google Calendar y recibió confirmación limpia por WhatsApp.",
        puente: [
          {
            tipo: "RESUMEN_ALIAS_ENVIADO",
            detalle: "Confirmación de reserva enviada por WhatsApp",
            timestamp: new Date(nowMs - 2.5 * hourMs).toISOString()
          }
        ],
        transcripcion: [
          {
            rol: "IA",
            texto:
              "Hola, gracias por llamar a La Cabrera Santa Teresa. ¿En qué te puedo ayudar?",
            segundo: 1
          },
          {
            rol: "CLIENTE",
            texto:
              "Quisiera reservar una mesa para cuatro personas hoy a las veinte treinta.",
            segundo: 9
          },
          {
            rol: "IA",
            texto:
              "Tenemos disponibilidad en el salón principal a las veinte treinta. ¿La confirmamos a nombre de Valeria Duarte?",
            segundo: 18
          },
          {
            rol: "CLIENTE",
            texto: "Sí, genial, gracias.",
            segundo: 27
          }
        ]
      },
      {
        provider_call_id: "seed_vapi_call_03",
        cliente: clientesList[2],
        telefono: clientesList[2]?.telefono ?? "+595971888999",
        estado: "DESBORDADA_CONCURRENCIA" as const,
        sentimiento: "NEUTRO" as const,
        duracion: 0,
        offsetHours: 3,
        pedidoId: null,
        reservaId: null,
        motivo: "limite_llamadas_simultaneas",
        resumen:
          "Segunda llamada simultánea en hora pico (límite actual del plan: 1 llamada a la vez). Desviada automáticamente al teléfono del encargado.",
        puente: [],
        transcripcion: []
      },
      {
        provider_call_id: "seed_vapi_call_04",
        cliente: clientesList[3],
        telefono: clientesList[3]?.telefono ?? "+595982555444",
        estado: "COMPLETADA" as const,
        sentimiento: "POSITIVO" as const,
        duracion: 165,
        offsetHours: 5,
        pedidoId: pedidosList[1]?.id ?? null,
        reservaId: null,
        motivo: "cliente_colgo",
        resumen:
          "Cliente pidió la carta en PDF por WhatsApp durante la llamada, compartió su pin GPS y confirmó pedido de cortes de parrilla.",
        puente: [
          {
            tipo: "PDF_ENVIADO",
            detalle: "Menu_Casa_Matriz_Santa_Teresa.pdf",
            timestamp: new Date(nowMs - 5 * hourMs).toISOString()
          },
          {
            tipo: "GPS_SOLICITADO",
            detalle: "Pin GPS solicitado por WhatsApp para delivery",
            timestamp: new Date(nowMs - 4.98 * hourMs).toISOString()
          }
        ],
        transcripcion: [
          {
            rol: "CLIENTE",
            texto:
              "Hola, ¿me podés pasar el menú a mi WhatsApp para ver los cortes?",
            segundo: 5
          },
          {
            rol: "IA",
            texto:
              "Enseguida, ya te envié nuestra carta en PDF a tu WhatsApp. También te escribí para que nos compartas tu ubicación GPS.",
            segundo: 15
          }
        ]
      },
      {
        provider_call_id: "seed_vapi_call_05",
        cliente: clientesList[0],
        telefono: "+595985441200",
        estado: "DERIVADA_HUMANO" as const,
        sentimiento: "NEGATIVO" as const,
        duracion: 84,
        offsetHours: 8,
        pedidoId: null,
        reservaId: null,
        motivo: "transferido_emergencia",
        resumen:
          "Cliente consultó por un pedido corporativo para 28 personas y solicitó factura diferenciada; el bot derivó en vivo al encargado de turno.",
        puente: [],
        transcripcion: [
          {
            rol: "CLIENTE",
            texto:
              "Necesito cotizar un evento empresarial para veintiocho personas el viernes.",
            segundo: 7
          },
          {
            rol: "IA",
            texto:
              "Con gusto, para grupos corporativos te comunico ahora mismo con el encargado de nuestra sucursal.",
            segundo: 18
          }
        ]
      },
      {
        provider_call_id: "seed_vapi_call_06",
        cliente: clientesList[1],
        telefono: "+595984312900",
        estado: "DESBORDADA_CONCURRENCIA" as const,
        sentimiento: "NEUTRO" as const,
        duracion: 0,
        offsetHours: 14,
        pedidoId: null,
        reservaId: null,
        motivo: "limite_llamadas_simultaneas",
        resumen:
          "Llamada simultánea durante pico de cena del sábado. Superó la concurrencia contratada (1 línea) y fue desviada al teléfono local.",
        puente: [],
        transcripcion: []
      },
      {
        provider_call_id: "seed_vapi_call_07",
        cliente: clientesList[2],
        telefono: "+595991200340",
        estado: "COMPLETADA" as const,
        sentimiento: "POSITIVO" as const,
        duracion: 96,
        offsetHours: 22,
        pedidoId: pedidosList[2]?.id ?? null,
        reservaId: null,
        motivo: "cliente_colgo",
        resumen:
          "Pedido para retiro en local confirmado en menos de 2 minutos. Sin costo de envío.",
        puente: [
          {
            tipo: "RESUMEN_ALIAS_ENVIADO",
            detalle: "Resumen de retiro en local enviado por WhatsApp",
            timestamp: new Date(nowMs - 22 * hourMs).toISOString()
          }
        ],
        transcripcion: [
          {
            rol: "CLIENTE",
            texto: "Quiero un Ojo de Bife punto jugoso para pasar a retirar.",
            segundo: 6
          },
          {
            rol: "IA",
            texto:
              "Perfecto, queda en noventa y ocho mil guaraníes sin costo de envío. En veinte minutos podés retirar por Casa Matriz.",
            segundo: 18
          }
        ]
      },
      {
        provider_call_id: "seed_vapi_call_08",
        cliente: clientesList[3],
        telefono: "+595972118800",
        estado: "COMPLETADA" as const,
        sentimiento: "POSITIVO" as const,
        duracion: 109,
        offsetHours: 29,
        pedidoId: null,
        reservaId: reservasList[1]?.id ?? null,
        motivo: "cliente_colgo",
        resumen:
          "Reserva para 6 personas en Terraza confirmada y agendada automáticamente en Google Calendar.",
        puente: [],
        transcripcion: [
          {
            rol: "CLIENTE",
            texto: "Hola, ¿tienen lugar en la terraza para seis personas mañana a la noche?",
            segundo: 5
          },
          {
            rol: "IA",
            texto:
              "Sí, contamos con cupo en la terraza. Te dejo reservada la mesa para las veintiuna horas.",
            segundo: 17
          }
        ]
      },
      {
        provider_call_id: "seed_vapi_call_09",
        cliente: clientesList[0],
        telefono: "+595981600712",
        estado: "COMPLETADA" as const,
        sentimiento: "NEUTRO" as const,
        duracion: 54,
        offsetHours: 40,
        pedidoId: null,
        reservaId: null,
        motivo: "cliente_colgo",
        resumen:
          "Consulta rápida de horarios de atención y disponibilidad de estacionamiento con valet parking.",
        puente: [
          {
            tipo: "PDF_ENVIADO",
            detalle: "Menu_Casa_Matriz_Santa_Teresa.pdf",
            timestamp: new Date(nowMs - 40 * hourMs).toISOString()
          }
        ],
        transcripcion: [
          {
            rol: "CLIENTE",
            texto: "¿Hasta qué hora atienden hoy y tienen estacionamiento?",
            segundo: 4
          },
          {
            rol: "IA",
            texto:
              "Atendemos hasta las veintitrés cuarenta y cinco y contamos con estacionamiento propio con valet parking sin costo.",
            segundo: 14
          }
        ]
      },
      {
        provider_call_id: "seed_vapi_call_10",
        cliente: clientesList[1],
        telefono: "+595986701234",
        estado: "COMPLETADA" as const,
        sentimiento: "POSITIVO" as const,
        duracion: 131,
        offsetHours: 52,
        pedidoId: pedidosList[3]?.id ?? null,
        reservaId: null,
        motivo: "cliente_colgo",
        resumen:
          "Cliente pidió delivery con pago POS en puerta. Se envió solicitud de pin GPS y resumen por WhatsApp.",
        puente: [
          {
            tipo: "GPS_SOLICITADO",
            detalle: "Solicitud de ubicación GPS enviada",
            timestamp: new Date(nowMs - 52 * hourMs).toISOString()
          },
          {
            tipo: "RESUMEN_ALIAS_ENVIADO",
            detalle: "Resumen de pedido con pago POS enviado",
            timestamp: new Date(nowMs - 51.9 * hourMs).toISOString()
          }
        ],
        transcripcion: [
          {
            rol: "CLIENTE",
            texto:
              "Buenas, quiero pedir una milanesa napolitana con papas para delivery y pago con tarjeta en puerta.",
            segundo: 6
          },
          {
            rol: "IA",
            texto:
              "Anotado, enviamos el POS con el delivery y te acabo de mandar el resumen por WhatsApp.",
            segundo: 20
          }
        ]
      }
    ];

    for (const c of demoCalls) {
      const start = new Date(nowMs - c.offsetHours * hourMs);
      const end = new Date(start.getTime() + c.duracion * 1000);
      await prisma.llamadaVoz.create({
        data: {
          organizacion_id: demoOrg.id,
          sucursal_id: casaMatriz.id,
          cliente_id: c.cliente?.id ?? null,
          provider_call_id: c.provider_call_id,
          telefono_origen: c.telefono,
          telefono_destino: "+595 21 664 200",
          estado: c.estado,
          voz_utilizada_tipo: "PREDETERMINADA_VOXLY",
          iniciada_at: start,
          finalizada_at: end,
          duracion_segundos: c.duracion,
          audio_url: null,
          transcripcion_json: c.transcripcion,
          resumen_ia: c.resumen,
          sentimiento: c.sentimiento,
          motivo_fin: c.motivo,
          pedido_id: c.pedidoId,
          reserva_id: c.reservaId,
          acciones_puente_whatsapp_json: c.puente
        }
      });
    }
  }

  console.log(
    "[SEED:DEMO OK] Datos ejecutivos de 14 días (Pedidos, Llamadas IA Fase 4, Heatmap, Reservas con Google Calendar, Empleados con PIN individual y Chats de WhatsApp IA) listos."
  );
}

const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]) ===
    path.resolve(fileURLToPath(import.meta.url));

if (isDirectRun) {
  runSeedDemo()
    .catch((err: unknown) => {
      console.error(
        "[SEED:DEMO ERROR]",
        err instanceof Error ? err.message : "Error desconocido"
      );
      process.exit(1);
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
