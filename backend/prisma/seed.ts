import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { PrismaClient } from "@prisma/client";
import { normalizeEmail } from "@voxly/logica";
import { hashOperationalPin } from "../src/lib/pin-crypto.js";
import { runSeedDemo } from "./seed-demo.js";

const currentDir = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(currentDir, "../../.env") });
dotenv.config({ path: path.resolve(currentDir, "../.env") });

const prisma = new PrismaClient();

async function main(): Promise<void> {
  const rawList =
    process.env.SUPER_ADMIN_EMAILS ??
    process.env.SUPER_ADMIN_EMAIL ??
    process.env.SUPER_ADMIN_GOOGLE_WHITELIST ??
    "";

  const emails = rawList
    .split(",")
    .map((e) => normalizeEmail(e))
    .filter((e) => e.length > 0 && e.includes("@"));

  if (emails.length === 0) {
    throw new Error(
      "FATAL SEED: SUPER_ADMIN_EMAILS debe estar definido en .env para inicializar los desarrolladores SUPER_ADMIN."
    );
  }

  for (const email of emails) {
    const superAdmin = await prisma.usuario.upsert({
      where: { email },
      update: {
        rol: "SUPER_ADMIN",
        activo: true,
        organizacion_id: null,
        sucursal_id: null
      },
      create: {
        email,
        nombre: "Super Admin Voxly HQ",
        rol: "SUPER_ADMIN",
        activo: true,
        organizacion_id: null,
        sucursal_id: null
      }
    });

    console.log(
      `[SEED OK] SUPER_ADMIN garantizado: ${superAdmin.email} (id=${superAdmin.id})`
    );
  }

  // Organización Demo Multi-Sucursal: La Cabrera Asunción
  const demoOrg = await prisma.organizacion.upsert({
    where: { slug: "la-cabrera-asuncion" },
    update: {
      activo: true
    },
    create: {
      nombre: "La Cabrera Asunción",
      slug: "la-cabrera-asuncion",
      rubro: "GASTRONOMIA",
      ruc_empresa: "80012345-6",
      telefono_contacto: "+595981444555",
      moneda: "PYG",
      zona_horaria: "America/Asuncion",
      modo_canales: "POR_SUCURSAL",
      plan: "PRO",
      // null = precio y minutos según el plan Plus (HQ → Bots, Voces y Planes)
      precio_mensual: null,
      moneda_cobro: "USD",
      dia_vencimiento: 5,
      limite_minutos_voz: null,
      minutos_voz_usados_mes: 120,
      activo: true
    }
  });

  const pinCajaHash = hashOperationalPin("1234");
  const pinCocinaHash = hashOperationalPin("5678");

  const existingBranches = await prisma.sucursal.findMany({
    where: { organizacion_id: demoOrg.id },
    orderBy: { createdAt: "asc" }
  });

  let casaMatrizId = existingBranches[0]?.id ?? "";
  let sucursal2Id = existingBranches[1]?.id ?? "";

  if (!casaMatrizId) {
    const cm = await prisma.sucursal.create({
      data: {
        organizacion_id: demoOrg.id,
        nombre: "Casa Matriz Santa Teresa",
        codigo_acceso: "CABRERA-01",
        ciudad: "Asunción",
        direccion: "Av. Santa Teresa esq. Aviadores del Chaco",
        telefono_local: "+595981444555",
        telefono_emergencia: "+595981444555",
        es_casa_matriz: true,
        permite_cancelacion_cliente: true,
        minutos_limite_cancelacion: 5,
        pin_caja_hash: pinCajaHash,
        pin_cocina_hash: pinCocinaHash,
        activo: true
      }
    });
    casaMatrizId = cm.id;
  } else {
    await prisma.sucursal.update({
      where: { id: casaMatrizId },
      data: {
        codigo_acceso: existingBranches[0]?.codigo_acceso ?? "CABRERA-01",
        pin_caja_hash: existingBranches[0]?.pin_caja_hash ?? pinCajaHash,
        pin_cocina_hash: existingBranches[0]?.pin_cocina_hash ?? pinCocinaHash
      }
    });
  }

  if (!sucursal2Id) {
    const s2 = await prisma.sucursal.create({
      data: {
        organizacion_id: demoOrg.id,
        nombre: "Sucursal Villa Morra",
        codigo_acceso: "CABRERA-02",
        ciudad: "Asunción",
        direccion: "Senador Long c/ España",
        telefono_local: "+595981444666",
        telefono_emergencia: "+595981444666",
        es_casa_matriz: false,
        permite_cancelacion_cliente: true,
        minutos_limite_cancelacion: 5,
        pin_caja_hash: pinCajaHash,
        pin_cocina_hash: pinCocinaHash,
        activo: true
      }
    });
    sucursal2Id = s2.id;
  } else {
    await prisma.sucursal.update({
      where: { id: sucursal2Id },
      data: {
        codigo_acceso: existingBranches[1]?.codigo_acceso ?? "CABRERA-02",
        pin_caja_hash: existingBranches[1]?.pin_caja_hash ?? pinCajaHash,
        pin_cocina_hash: existingBranches[1]?.pin_cocina_hash ?? pinCocinaHash
      }
    });
  }

  // Usuarios DUENO y ENCARGADO
  const duenoDemo = await prisma.usuario.upsert({
    where: { email: "dueno@restaurante.com.py" },
    update: {
      rol: "DUENO",
      activo: true,
      organizacion_id: demoOrg.id,
      sucursal_id: null
    },
    create: {
      email: "dueno@restaurante.com.py",
      nombre: "Carlos Benítez",
      rol: "DUENO",
      activo: true,
      organizacion_id: demoOrg.id,
      sucursal_id: null
    }
  });

  const encargadoDemo = await prisma.usuario.upsert({
    where: { email: "encargado@restaurante.com.py" },
    update: {
      rol: "ENCARGADO",
      activo: true,
      organizacion_id: demoOrg.id,
      sucursal_id: sucursal2Id
    },
    create: {
      email: "encargado@restaurante.com.py",
      nombre: "Marcos Rojas",
      rol: "ENCARGADO",
      activo: true,
      organizacion_id: demoOrg.id,
      sucursal_id: sucursal2Id
    }
  });

  // Seed idempotente de Catálogo, Modificadores, Zonas y Pedidos Demo para Casa Matriz
  const existingProductsCount = await prisma.producto.count({
    where: { sucursal_id: casaMatrizId }
  });

  if (existingProductsCount === 0) {
    const p1 = await prisma.producto.create({
      data: {
        organizacion_id: demoOrg.id,
        sucursal_id: casaMatrizId,
        categoria: "Cortes & Parrilla",
        nombre: "Ojo de Bife Premium 400g",
        descripcion: "Corte seleccionado a las brasas con guarnición",
        precio_venta: 98000,
        costo_insumo: 41000,
        disponible: true,
        modificadores: {
          create: [
            {
              organizacion_id: demoOrg.id,
              sucursal_id: casaMatrizId,
              nombre: "Punto Jugoso",
              precio_extra: 0,
              obligatorio: true
            },
            {
              organizacion_id: demoOrg.id,
              sucursal_id: casaMatrizId,
              nombre: "Bien Cocido",
              precio_extra: 0,
              obligatorio: true
            }
          ]
        }
      }
    });

    const p2 = await prisma.producto.create({
      data: {
        organizacion_id: demoOrg.id,
        sucursal_id: casaMatrizId,
        categoria: "Hamburguesas & Lomitos",
        nombre: "Hamburguesa Doble Cabrera",
        descripcion: "Doble medallón a la parrilla, queso provolone y panceta",
        precio_venta: 52000,
        costo_insumo: 19000,
        disponible: true,
        modificadores: {
          create: [
            {
              organizacion_id: demoOrg.id,
              sucursal_id: casaMatrizId,
              nombre: "Extra Cheddar",
              precio_extra: 6000,
              obligatorio: false
            },
            {
              organizacion_id: demoOrg.id,
              sucursal_id: casaMatrizId,
              nombre: "Sin Cebolla",
              precio_extra: 0,
              obligatorio: false
            }
          ]
        }
      }
    });

    const zona1 = await prisma.zonaDelivery.create({
      data: {
        organizacion_id: demoOrg.id,
        sucursal_id: casaMatrizId,
        nombre_zona: "Santa Teresa / Ycua Satí",
        costo_envio: 10000,
        radio_km: 3.5
      }
    });

    await prisma.zonaDelivery.create({
      data: {
        organizacion_id: demoOrg.id,
        sucursal_id: casaMatrizId,
        nombre_zona: "Villa Morra / Carmelitas",
        costo_envio: 15000,
        radio_km: 6.0
      }
    });

    const cli1 = await prisma.cliente.upsert({
      where: {
        organizacion_id_telefono: {
          organizacion_id: demoOrg.id,
          telefono: "+595981777888"
        }
      },
      update: {},
      create: {
        organizacion_id: demoOrg.id,
        telefono: "+595981777888",
        nombre: "Roberto Giménez",
        ultima_direccion: "Av. Aviadores del Chaco 1450",
        ultima_lat: -25.2845,
        ultima_lng: -57.5621,
        ruc: "4589123-4",
        razon_social: "Roberto Giménez S.A."
      }
    });

    const now = new Date();
    const hace12Min = new Date(now.getTime() - 12 * 60 * 1000);
    const hace40Min = new Date(now.getTime() - 40 * 60 * 1000);
    const hace38Min = new Date(now.getTime() - 38 * 60 * 1000);
    const hace25Min = new Date(now.getTime() - 25 * 60 * 1000);
    const hace18Min = new Date(now.getTime() - 18 * 60 * 1000);
    const hace5Min = new Date(now.getTime() - 5 * 60 * 1000);

    // Pedido #101: ENTREGADO (Para poblar Reportes de Ventas)
    await prisma.pedido.create({
      data: {
        organizacion_id: demoOrg.id,
        sucursal_id: casaMatrizId,
        cliente_id: cli1.id,
        zona_delivery_id: zona1.id,
        numero_diario: 101,
        canal: "WHATSAPP",
        tipo_entrega: "DELIVERY",
        estado: "ENTREGADO",
        subtotal: 98000,
        costo_delivery: 10000,
        total: 108000,
        ganancia_estimada: 57000,
        metodo_pago: "TRANSFERENCIA",
        pagado: true,
        con_factura_ruc: true,
        createdAt: hace40Min,
        aceptado_at: hace38Min,
        listo_at: hace25Min,
        enviado_at: hace18Min,
        entregado_at: hace5Min,
        items: {
          create: [
            {
              organizacion_id: demoOrg.id,
              sucursal_id: casaMatrizId,
              producto_id: p1.id,
              cantidad: 1,
              precio_unitario: 98000,
              costo_unitario: 41000,
              costo_unitario_snapshot: 41000,
              subtotal: 98000,
              notas: "Con mandioca caliente",
              modificadores_json: [{ nombre: "Punto Jugoso", precio_extra: 0 }]
            }
          ]
        }
      }
    });

    // Pedido #102: EN_COCINA (Para ver en vivo en /cocina y /caja)
    await prisma.pedido.create({
      data: {
        organizacion_id: demoOrg.id,
        sucursal_id: casaMatrizId,
        cliente_id: cli1.id,
        zona_delivery_id: zona1.id,
        numero_diario: 102,
        canal: "VOZ",
        tipo_entrega: "DELIVERY",
        estado: "EN_COCINA",
        subtotal: 116000,
        costo_delivery: 10000,
        total: 126000,
        ganancia_estimada: 78000,
        metodo_pago: "EFECTIVO",
        pagado: false,
        con_factura_ruc: true,
        aceptado_at: hace12Min,
        items: {
          create: [
            {
              organizacion_id: demoOrg.id,
              sucursal_id: casaMatrizId,
              producto_id: p2.id,
              cantidad: 2,
              precio_unitario: 58000,
              costo_unitario: 19000,
              costo_unitario_snapshot: 19000,
              subtotal: 116000,
              notas: "Empacar por separado",
              modificadores_json: [
                { nombre: "Extra Cheddar", precio_extra: 6000 },
                { nombre: "Sin Cebolla", precio_extra: 0 }
              ]
            }
          ]
        }
      }
    });

    // Pedido #103: NUEVO (Para ver en la columna NUEVO IA de /caja)
    await prisma.pedido.create({
      data: {
        organizacion_id: demoOrg.id,
        sucursal_id: casaMatrizId,
        cliente_id: cli1.id,
        zona_delivery_id: zona1.id,
        numero_diario: 103,
        canal: "WHATSAPP",
        tipo_entrega: "DELIVERY",
        estado: "NUEVO",
        subtotal: 52000,
        costo_delivery: 10000,
        total: 62000,
        ganancia_estimada: 33000,
        metodo_pago: "TRANSFERENCIA",
        pagado: true,
        con_factura_ruc: true,
        items: {
          create: [
            {
              organizacion_id: demoOrg.id,
              sucursal_id: casaMatrizId,
              producto_id: p2.id,
              cantidad: 1,
              precio_unitario: 52000,
              costo_unitario: 19000,
              costo_unitario_snapshot: 19000,
              subtotal: 52000,
              modificadores_json: [{ nombre: "Sin Cebolla", precio_extra: 0 }]
            }
          ]
        }
      }
    });
  }

  await runSeedDemo();

  console.log(
    `[SEED OK] DUENO: ${duenoDemo.email} | ENCARGADO: ${encargadoDemo.email} | PINs: CABRERA-01 (Caja: 1234 / Cocina: 5678)`
  );
}

main()
  .catch((err: unknown) => {
    console.error(
      "[SEED ERROR]",
      err instanceof Error ? err.message : "Error desconocido"
    );
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
