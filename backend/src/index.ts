import { loadAndValidateEnv } from "./config/env.js";
import { closeDatabaseConnection } from "./lib/prisma.js";
import { closeRedisConnection } from "./lib/redis.js";
import { buildServer } from "./server.js";

async function bootstrap(): Promise<void> {
  // 1. Validación Fail-Fast de variables de entorno con Zod antes de levantar el servidor
  const env = loadAndValidateEnv();

  // 2. Inicialización del servidor Fastify blindado
  const app = await buildServer(env, { startBackgroundJobs: true });

  // 3. Cierre limpio de conexiones (Graceful Shutdown)
  const shutdown = async (signal: string) => {
    app.log.info(`Recibida señal ${signal}. Cerrando conexiones de forma segura...`);
    await app.close();
    await Promise.all([closeDatabaseConnection(), closeRedisConnection()]);
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));

  try {
    await app.listen({ port: env.PORT, host: env.HOST });
    app.log.info(
      `Voxly Backend (Fase 0) escuchando en http://${env.HOST}:${env.PORT} [TZ=${env.TZ}]`
    );
  } catch {
    app.log.error("Fallo crítico al iniciar el servidor HTTP.");
    process.exit(1);
  }
}

void bootstrap();
