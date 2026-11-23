import type { AppEnv } from "../config/env.js";
import { getPrismaClient } from "./prisma.js";
import { getRedisClient } from "./redis.js";

export interface CachedBranchMenuPayload {
  readonly organizacionId: string;
  readonly sucursalId: string;
  readonly sucursalNombre: string;
  readonly menuPdfUrl: string | null;
  readonly updatedAt: string;
  readonly categorias: ReadonlyArray<{
    readonly nombre: string;
    readonly productos: ReadonlyArray<{
      readonly id: string;
      readonly nombre: string;
      readonly descripcion: string | null;
      readonly precioVenta: number;
      readonly modificadores: ReadonlyArray<{
        readonly id: string;
        readonly nombre: string;
        readonly precioExtra: number;
        readonly obligatorio: boolean;
      }>;
    }>;
  }>;
}

// Respaldo en memoria RAM local para lecturas <1ms si el contenedor Redis está apagado en desarrollo
const memoryMenuCache = new Map<string, CachedBranchMenuPayload>();

export function getBranchMenuRedisKey(sucursalId: string): string {
  return `menu:sucursal:${sucursalId}`;
}

/**
 * Regenera e indexa el catálogo disponible (`disponible: true`) de una sucursal específica
 * en Redis (`menu:sucursal:{sucursal_id}`) sin afectar a las demás sucursales.
 */
export async function invalidateAndRebuildBranchMenuCache(
  env: AppEnv,
  sucursalId: string
): Promise<CachedBranchMenuPayload | null> {
  const prisma = getPrismaClient();
  const key = getBranchMenuRedisKey(sucursalId);

  const sucursal = await prisma.sucursal.findUnique({
    where: { id: sucursalId },
    include: {
      productos: {
        where: { disponible: true },
        orderBy: [{ categoria: "asc" }, { nombre: "asc" }],
        include: {
          modificadores: {
            where: { disponible: true },
            orderBy: { nombre: "asc" }
          }
        }
      }
    }
  });

  if (!sucursal) {
    memoryMenuCache.delete(key);
    try {
      const redis = getRedisClient(env);
      if (redis.status === "ready") {
        await redis.del(key);
      }
    } catch {
      // Silencioso
    }
    return null;
  }

  const categoryMap = new Map<
    string,
    Array<{
      id: string;
      nombre: string;
      descripcion: string | null;
      precioVenta: number;
      modificadores: Array<{
        id: string;
        nombre: string;
        precioExtra: number;
        obligatorio: boolean;
      }>;
    }>
  >();

  for (const prod of sucursal.productos) {
    const list = categoryMap.get(prod.categoria) ?? [];
    list.push({
      id: prod.id,
      nombre: prod.nombre,
      descripcion: prod.descripcion,
      precioVenta: prod.precio_venta,
      modificadores: prod.modificadores.map((m) => ({
        id: m.id,
        nombre: m.nombre,
        precioExtra: m.precio_extra,
        obligatorio: m.obligatorio
      }))
    });
    categoryMap.set(prod.categoria, list);
  }

  const payload: CachedBranchMenuPayload = {
    organizacionId: sucursal.organizacion_id,
    sucursalId: sucursal.id,
    sucursalNombre: sucursal.nombre,
    menuPdfUrl: sucursal.menu_pdf_url,
    updatedAt: new Date().toISOString(),
    categorias: Array.from(categoryMap.entries()).map(([nombre, productos]) => ({
      nombre,
      productos
    }))
  };

  memoryMenuCache.set(key, payload);

  try {
    const redis = getRedisClient(env);
    if (redis.status === "wait" || redis.status === "end") {
      await redis.connect();
    }
    await redis.set(key, JSON.stringify(payload), "EX", 60 * 60 * 6);
  } catch {
    // Si Redis local está apagado, memoryMenuCache mantiene el contrato <1ms operativo
  }

  return payload;
}

/**
 * Lee el menú vivo de una sucursal en <5ms desde Redis (o caché en memoria) y lo reconstruye si no existe.
 */
export async function getCachedBranchMenu(
  env: AppEnv,
  sucursalId: string
): Promise<CachedBranchMenuPayload | null> {
  const key = getBranchMenuRedisKey(sucursalId);

  try {
    const redis = getRedisClient(env);
    if (redis.status === "ready") {
      const raw = await redis.get(key);
      if (raw) {
        return JSON.parse(raw) as CachedBranchMenuPayload;
      }
    }
  } catch {
    // Fallback a memoryMenuCache
  }

  const inMem = memoryMenuCache.get(key);
  if (inMem) {
    return inMem;
  }

  return invalidateAndRebuildBranchMenuCache(env, sucursalId);
}
