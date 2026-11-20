import { PrismaClient } from "@prisma/client";

let prismaInstance: PrismaClient | null = null;


export function getPrismaClient(): PrismaClient {
  if (!prismaInstance) {
    prismaInstance = new PrismaClient({
      log: ["error", "warn"]
    });
  }
  return prismaInstance;
}


export async function checkDatabaseConnection(): Promise<
  "connected" | "disconnected"
> {
  try {
    const prisma = getPrismaClient();
    await prisma.$queryRaw`SELECT 1`;
    return "connected";
  } catch {

    return "disconnected";
  }
}

export async function closeDatabaseConnection(): Promise<void> {
  if (prismaInstance) {
    await prismaInstance.$disconnect();
    prismaInstance = null;
  }
}
