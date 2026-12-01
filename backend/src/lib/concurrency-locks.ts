import crypto from "node:crypto";
import {
  DEFAULT_PLANES_CONFIG_VOZ,
  type ConfigGlobalVozInput
} from "@voxly/logica";
import type { Prisma } from "@prisma/client";
import type { AppEnv } from "../config/env.js";
import { getPrismaClient } from "./prisma.js";
import { getRedisClient } from "./redis.js";

const ACTIVE_CALL_TTL_SECONDS = 30 * 60; // 30 minutos de TTL de seguridad anti-fugas

// Fallback en memoria si Redis local no está corriendo en desarrollo
const localActiveCalls = new Map<string, Map<string, number>>();
const localResourceLocks = new Map<string, number>();

export function getActiveCallsRedisKey(organizacionId: string): string {
  return `calls:active:${organizacionId}`;
}

export function getReservationLockRedisKey(
  sucursalId: string,
  fechaHoraInicio: Date
): string {
  const bucket = `${fechaHoraInicio.getUTCFullYear()}-${String(
    fechaHoraInicio.getUTCMonth() + 1
  ).padStart(2, "0")}-${String(fechaHoraInicio.getUTCDate()).padStart(
    2,
    "0"
  )}T${String(fechaHoraInicio.getUTCHours()).padStart(2, "0")}`;
  return `lock:reserva:${sucursalId}:${bucket}`;
}

function pruneLocalCalls(organizacionId: string): Map<string, number> {
  const now = Date.now();
  let setMap = localActiveCalls.get(organizacionId);
  if (!setMap) {
    setMap = new Map<string, number>();
    localActiveCalls.set(organizacionId, setMap);
  }
  for (const [callId, exp] of setMap.entries()) {
    if (exp <= now) {
      setMap.delete(callId);
    }
  }
  return setMap;
}

/**
 * Obtiene el número de llamadas simultáneas activas en Redis (`calls:active:{organizacion_id}`)
 * con respaldo automático en memoria.
 */
export async function countActiveCalls(
  env: AppEnv,
  organizacionId: string
): Promise<number> {
  const key = getActiveCallsRedisKey(organizacionId);
  try {
    const redis = getRedisClient(env);
    if (redis.status === "ready") {
      const count = await redis.scard(key);
      return Math.max(0, count);
    }
  } catch {
    // Fallback local
  }
  return pruneLocalCalls(organizacionId).size;
}

/**
 * Registra atómicamente una llamada activa en Redis con TTL de seguridad de 30 minutos.
 */
export async function acquireActiveCallSlot(
  env: AppEnv,
  organizacionId: string,
  providerCallId: string
): Promise<number> {
  const key = getActiveCallsRedisKey(organizacionId);
  const localMap = pruneLocalCalls(organizacionId);
  localMap.set(providerCallId, Date.now() + ACTIVE_CALL_TTL_SECONDS * 1000);

  try {
    const redis = getRedisClient(env);
    if (redis.status === "ready") {
      await redis.sadd(key, providerCallId);
      await redis.expire(key, ACTIVE_CALL_TTL_SECONDS);
      return await redis.scard(key);
    }
  } catch {
    // Fallback local
  }

  return localMap.size;
}

/**
 * Libera el cupo concurrente de una llamada al colgar o fallar.
 */
export async function releaseActiveCallSlot(
  env: AppEnv,
  organizacionId: string,
  providerCallId: string
): Promise<number> {
  const key = getActiveCallsRedisKey(organizacionId);
  const localMap = pruneLocalCalls(organizacionId);
  localMap.delete(providerCallId);

  try {
    const redis = getRedisClient(env);
    if (redis.status === "ready") {
      await redis.srem(key, providerCallId);
      return await redis.scard(key);
    }
  } catch {
    // Fallback local
  }

  return localMap.size;
}

/**
 * Lock corto distribuido en Redis (`SET key token PX ttlMs NX`) con reintentos cortos
 * y liberación segura para operaciones críticas compartidas entre múltiples llamadas
 * telefónicas y chats de WhatsApp (reservas por franja y validación de stock).
 */
export async function withDistributedResourceLock<T>(
  env: AppEnv,
  lockKey: string,
  ttlMs: number,
  fn: () => Promise<T>
): Promise<T> {
  const ownerToken = crypto.randomBytes(12).toString("hex");
  const maxAttempts = 12;
  const retryDelayMs = 120;
  let acquiredInRedis = false;

  try {
    const redis = getRedisClient(env);
    if (redis.status === "ready") {
      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        const res = await redis.set(lockKey, ownerToken, "PX", ttlMs, "NX");
        if (res === "OK") {
          acquiredInRedis = true;
          break;
        }
        await new Promise((r) => setTimeout(r, retryDelayMs));
      }
    }
  } catch {
    acquiredInRedis = false;
  }

  if (!acquiredInRedis) {
    // Fallback mutex local en proceso
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const now = Date.now();
      const exp = localResourceLocks.get(lockKey);
      if (!exp || exp <= now) {
        localResourceLocks.set(lockKey, now + ttlMs);
        break;
      }
      await new Promise((r) => setTimeout(r, retryDelayMs));
    }
  }

  try {
    return await fn();
  } finally {
    if (acquiredInRedis) {
      try {
        const redis = getRedisClient(env);
        if (redis.status === "ready") {
          const currentOwner = await redis.get(lockKey);
          if (currentOwner === ownerToken) {
            await redis.del(lockKey);
          }
        }
      } catch {
        // Silencioso
      }
    } else {
      localResourceLocks.delete(lockKey);
    }
  }
}

/**
 * Obtiene o crea el registro singleton `ConfiguracionGlobalVoz` ("default") en PostgreSQL.
 */
export async function getOrCreateGlobalVoiceConfig(): Promise<
  ConfigGlobalVozInput & {
    readonly id: string;
    readonly proveedor_telefonia: "VAPI" | "RETELL";
    readonly voz_predeterminada_nombre: string;
    readonly voz_predeterminada_provider_id: string | null;
    readonly voz_estabilidad: number;
    readonly voz_similitud: number;
    readonly voz_velocidad: number;
    readonly planes_config_json: Prisma.JsonValue;
    readonly updatedAt: Date;
  }
> {
  const prisma = getPrismaClient();
  const existing = await prisma.configuracionGlobalVoz.findUnique({
    where: { id: "default" }
  });
  if (existing) {
    return existing;
  }

  return prisma.configuracionGlobalVoz.create({
    data: {
      id: "default",
      proveedor_telefonia: "VAPI",
      voz_predeterminada_nombre: "Voz Oficial Voxly",
      voz_predeterminada_provider_id: null,
      voz_estabilidad: 0.55,
      voz_similitud: 0.8,
      voz_velocidad: 1.0,
      planes_config_json:
        DEFAULT_PLANES_CONFIG_VOZ as unknown as Prisma.InputJsonValue
    }
  });
}
