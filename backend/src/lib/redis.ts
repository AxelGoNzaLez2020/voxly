import { Redis } from "ioredis";
import type { AppEnv } from "../config/env.js";

let redisInstance: Redis | null = null;

/**
 * Obtiene la instancia singleton de Redis configurada con contraseña desde .env.
 */
export function getRedisClient(env: AppEnv): Redis {
  if (!redisInstance) {
    redisInstance = new Redis({
      host: env.REDIS_HOST,
      port: env.REDIS_PORT,
      password: env.REDIS_PASSWORD,
      lazyConnect: true,
      connectTimeout: 2500,
      maxRetriesPerRequest: 1,
      retryStrategy: () => null
    });

    // Evita que errores de reconexión impriman credenciales o tumben el proceso
    redisInstance.on("error", () => {
      // Silenciado intencionalmente en listener global; el estado se reporta de forma segura en /health
    });
  }
  return redisInstance;
}

/**
 * Verifica conectividad real contra Redis 7 mediante comando PING.
 */
export async function checkRedisConnection(
  env: AppEnv
): Promise<"connected" | "disconnected"> {
  try {
    const client = getRedisClient(env);
    if (client.status === "wait" || client.status === "end") {
      await client.connect();
    }
    const pong = await client.ping();
    return pong === "PONG" ? "connected" : "disconnected";
  } catch {
    return "disconnected";
  }
}

export async function closeRedisConnection(): Promise<void> {
  if (redisInstance) {
    try {
      await redisInstance.quit();
    } catch {
      redisInstance.disconnect();
    }
    redisInstance = null;
  }
}
