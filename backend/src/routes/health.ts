import type { FastifyInstance } from "fastify";
import type { AppEnv } from "../config/env.js";
import { checkDatabaseConnection } from "../lib/prisma.js";
import { checkRedisConnection } from "../lib/redis.js";

export interface HealthResponsePayload {
  readonly status: "ok" | "degraded";
  readonly services: {
    readonly db: "connected" | "disconnected";
    readonly redis: "connected" | "disconnected";
  };
  readonly timestamp: string;
}

/**
 * Smoke Test de Fase 0: GET /health
 * Prueba conectividad real contra el PostgreSQL existente y el contenedor Redis 7.
 * Devuelve únicamente la estructura estricta aprobada sin filtrar metadatos internos.
 */
export async function registerHealthRoutes(
  app: FastifyInstance,
  env: AppEnv
): Promise<void> {
  app.get("/health", async (_request, reply) => {
    const [dbStatus, redisStatus] = await Promise.all([
      checkDatabaseConnection(),
      checkRedisConnection(env)
    ]);

    const isHealthy = dbStatus === "connected" && redisStatus === "connected";

    const payload: HealthResponsePayload = {
      status: isHealthy ? "ok" : "degraded",
      services: {
        db: dbStatus,
        redis: redisStatus
      },
      timestamp: new Date().toISOString()
    };

    return reply.code(isHealthy ? 200 : 503).send(payload);
  });
}
