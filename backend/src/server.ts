import Fastify, { type FastifyInstance } from "fastify";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import { DEFAULT_PARAGUAY_TIMEZONE } from "@voxly/logica";
import type { LLMProvider, VoiceProvider, WhatsAppProvider } from "@voxly/apis";
import type { AppEnv } from "./config/env.js";
import { registerHealthRoutes } from "./routes/health.js";

/**
 * Registro de tipos de la capa privada /apis exclusivamente dentro de /backend.
 * Garantiza en tiempo de compilación que /backend puede orquestar los contratos de /apis.
 */
export interface BackendPrivateProviders {
  readonly whatsapp?: WhatsAppProvider;
  readonly voice?: VoiceProvider;
  readonly llm?: LLMProvider;
}

/**
 * Construye el servidor Fastify blindado bajo políticas Zero-Trust (AGENT_SECURITY_DB.md).
 */
export async function buildServer(env: AppEnv): Promise<FastifyInstance> {
  process.env.TZ = env.TZ || DEFAULT_PARAGUAY_TIMEZONE;

  const app = Fastify({
    logger: {
      level: env.NODE_ENV === "production" ? "info" : "debug",
      // Sanitización obligatoria de logs (AGENT_SECURITY_DB.md Sección 4)
      redact: {
        paths: [
          "req.headers.authorization",
          "req.headers.cookie",
          "req.headers['x-api-key']",
          "*.password",
          "*.pin",
          "*.token",
          "*.apiKey",
          "*.secret",
          "*.ruc",
          "*.DATABASE_URL",
          "*.REDIS_PASSWORD",
          "*.OPENAI_API_KEY",
          "*.EVOLUTION_API_KEY"
        ],
        censor: "[REDACTED_ZERO_TRUST]"
      }
    },
    trustProxy: true
  });

  // 1. Helmet: Cabeceras de seguridad HTTP estrictas
  await app.register(helmet, {
    global: true,
    contentSecurityPolicy: false
  });

  // 2. CORS Estricto: Solo permite el origen explícito configurado en .env
  const allowedOrigins = env.CORS_ORIGIN.split(",").map((o) => o.trim());
  await app.register(cors, {
    origin: allowedOrigins,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    credentials: true
  });

  // 3. Rate Limiting Global contra abuso y fuerza bruta
  await app.register(rateLimit, {
    max: 100,
    timeWindow: "1 minute"
  });

  // 4. Manejador Global de Errores Opaco:
  // PROHIBIDO exponer stack traces, headers, tokens ni URLs internas provenientes de /apis o BD.
  app.setErrorHandler((error, request, reply) => {
    request.log.error(
      {
        errCode: (error as { code?: string }).code ?? "UNHANDLED_ERROR",
        statusCode: (error as { statusCode?: number }).statusCode ?? 500
      },
      "Error interceptado por la barrera de seguridad de /backend"
    );

    const statusCode =
      typeof (error as { statusCode?: number }).statusCode === "number" &&
      (error as { statusCode: number }).statusCode >= 400 &&
      (error as { statusCode: number }).statusCode < 500
        ? (error as { statusCode: number }).statusCode
        : 500;

    return reply.code(statusCode).send({
      status: "error",
      code: statusCode === 429 ? "RATE_LIMIT_EXCEEDED" : "INTERNAL_ERROR",
      message:
        statusCode === 429
          ? "Demasiadas solicitudes. Intente nuevamente más tarde."
          : "La solicitud no pudo ser procesada."
    });
  });

  // 5. Rutas de Fase 0: Smoke Test (/health)
  await registerHealthRoutes(app, env);

  return app;
}
