import { PrismaClient } from "@prisma/client";

let prismaInstance: PrismaClient | null = null;

/**
 * Obtiene la instancia singleton de PrismaClient con logs sanitizados.
 * Prohibido habilitar el log de parámetros de consulta con datos sensibles en producción.
 */
export function getPrismaClient(): PrismaClient {
  if (!prismaInstance) {
    prismaInstance = new PrismaClient({
      log: ["error", "warn"]
    });
  }
  return prismaInstance;
}

/**
 * Ejecuta un ping real (`SELECT 1`) contra la base de datos PostgreSQL existente
 * sin modificar ni consultar tablas de negocio.
 */
export async function checkDatabaseConnection(): Promise<
  "connected" | "disconnected"
> {
  try {
    const prisma = getPrismaClient();
    await prisma.$queryRaw`SELECT 1`;
    return "connected";
  } catch {
    // ⚠️ SEGURIDAD: Nunca exponemos el stack trace ni la cadena DATABASE_URL
    return "disconnected";
  }
}

export async function closeDatabaseConnection(): Promise<void> {
  if (prismaInstance) {
    await prismaInstance.$disconnect();
    prismaInstance = null;
  }
}
