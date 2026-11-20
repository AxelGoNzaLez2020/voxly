import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { PrismaClient } from "@prisma/client";
import { normalizeEmail } from "@voxly/logica";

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

  let primaryAdminId = "";

  // 1. Seed idempotente de SUPER_ADMIN(s)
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

    if (!primaryAdminId) {
      primaryAdminId = superAdmin.id;
    }

    console.log(
      `[SEED OK] SUPER_ADMIN garantizado: ${superAdmin.email} (id=${superAdmin.id})`
    );
  }

  // 2. Seed idempotente de Organización Demo Multi-Sucursal + DUENO + ENCARGADO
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
      precio_mensual: 450000,
      dia_vencimiento: 5,
      limite_minutos_voz: 300,
      minutos_voz_usados_mes: 120,
      activo: true
    }
  });

  // Casa Matriz y Sucursal 2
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
        ciudad: "Asunción",
        direccion: "Av. Santa Teresa esq. Aviadores del Chaco",
        telefono_local: "+595981444555",
        telefono_emergencia: "+595981444555",
        es_casa_matriz: true,
        activo: true
      }
    });
    casaMatrizId = cm.id;
  }

  if (!sucursal2Id) {
    const s2 = await prisma.sucursal.create({
      data: {
        organizacion_id: demoOrg.id,
        nombre: "Sucursal Villa Morra",
        ciudad: "Asunción",
        direccion: "Senador Long c/ España",
        telefono_local: "+595981444666",
        telefono_emergencia: "+595981444666",
        es_casa_matriz: false,
        activo: true
      }
    });
    sucursal2Id = s2.id;
  }

  // Usuario DUENO demo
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
      nombre: "Carlos Benítez (Dueño La Cabrera)",
      rol: "DUENO",
      activo: true,
      organizacion_id: demoOrg.id,
      sucursal_id: null
    }
  });

  // Usuario ENCARGADO demo (fijo en Sucursal Villa Morra)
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
      nombre: "Marcos Rojas (Encargado Villa Morra)",
      rol: "ENCARGADO",
      activo: true,
      organizacion_id: demoOrg.id,
      sucursal_id: sucursal2Id
    }
  });

  console.log(
    `[SEED OK] DUENO demo garantizado: ${duenoDemo.email} -> /dashboard (Multi-Sucursal)`
  );
  console.log(
    `[SEED OK] ENCARGADO demo garantizado: ${encargadoDemo.email} -> /dashboard (Sucursal Villa Morra)`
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
