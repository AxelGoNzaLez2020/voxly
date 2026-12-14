import Fastify, { type FastifyInstance } from "fastify";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import { DEFAULT_PARAGUAY_TIMEZONE } from "@voxly/logica";
import {
  ElevenLabsClient,
  EvolutionWhatsAppProvider,
  GoogleCalendarClient,
  OpenAIMenuExtractorClient,
  OpenAIWhatsAppAgentClient,
  VapiTelephonyClient,
  type LLMProvider,
  type VoiceProvider,
  type WhatsAppProvider
} from "@voxly/apis";
import type { AppEnv } from "./config/env.js";
import { registerAdminRoutes } from "./routes/admin.js";
import { registerAuthRoutes } from "./routes/auth.js";
import { registerHealthRoutes } from "./routes/health.js";
import { registerOperacionRoutes } from "./routes/operacion.js";
import { registerReservasRoutes } from "./routes/reservas.js";
import { registerTenantRoutes } from "./routes/tenant.js";
import { registerVozLlamadasRoutes } from "./routes/voz-llamadas.js";
import { registerWhatsAppChatsRoutes } from "./routes/whatsapp-chats.js";
import { startWhatsAppStatusReconciler } from "./lib/whatsapp-status.js";

export interface BackendPrivateProviders {
  readonly whatsapp?: WhatsAppProvider;
  readonly voice?: VoiceProvider;
  readonly llm?: LLMProvider;
}

/**
 * Construye el servidor Fastify blindado bajo políticas Zero-Trust (AGENT_SECURITY_DB.md).
 */
export interface BuildServerOptions {
  /** Tareas en segundo plano (reconciliador de estado WhatsApp). Solo en el proceso real, no en tests. */
  readonly startBackgroundJobs?: boolean;
}

/** Censura `?secret=` (y similares) en las URLs que se escriben en los logs. */
/** "true"/"false", una cantidad de saltos ("1") o una lista de IPs/CIDR/palabras clave. */
export function resolverTrustProxy(
  valor: string
): boolean | string[] | ((addr: string, hop: number) => boolean) {
  const limpio = valor.trim();
  if (limpio === "true") return true;
  if (limpio === "false" || limpio === "") return false;
  if (/^\d+$/.test(limpio)) {
    const saltos = Number(limpio);
    return (_addr: string, hop: number) => hop < saltos;
  }
  return limpio
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
}

function redactUrlSecrets(rawUrl: string): string {
  return rawUrl.replace(
    /([?&](?:secret|token|apikey|api_key)=)[^&#]*/gi,
    "$1[REDACTED_ZERO_TRUST]"
  );
}

export async function buildServer(
  env: AppEnv,
  options: BuildServerOptions = {}
): Promise<FastifyInstance> {
  process.env.TZ = env.TZ || DEFAULT_PARAGUAY_TIMEZONE;

  const app = Fastify({
    // 2 MB por defecto. Las rutas que reciben archivos (carta, logos, audios, webhook de
    // WhatsApp) declaran su propio bodyLimit. Un límite chico protege de cuerpos gigantes
    // que agotan memoria al validar (zod 3 no tiene arreglo para ese caso).
    bodyLimit: 2 * 1024 * 1024,
    logger: {
      level: env.NODE_ENV === "production" ? "info" : "debug",
      serializers: {
        req(req) {
          return {
            method: req.method,
            url: redactUrlSecrets(req.url),
            hostname: req.hostname,
            remoteAddress: req.ip
          };
        }
      },
      redact: {
        paths: [
          "req.headers.authorization",
          "req.headers.cookie",
          "req.headers['x-api-key']",
          "req.headers['x-vapi-secret']",
          "req.headers['x-webhook-secret']",
          "req.headers['x-voxly-webhook-secret']",
          "*.password",
          "*.pin",
          "*.pin_caja_hash",
          "*.pin_cocina_hash",
          "*.token",
          "*.apiKey",
          "*.secret",
          "*.ruc",
          "*.evolution_token_enc",
          "*.DATABASE_URL",
          "*.REDIS_PASSWORD",
          "*.OPENAI_API_KEY",
          "*.EVOLUTION_API_KEY",
          "*.EVOLUTION_WEBHOOK_SECRET",
          "*.VAPI_API_KEY",
          "*.VAPI_WEBHOOK_SECRET",
          "*.ELEVENLABS_API_KEY",
          "*.RETELL_API_KEY"
        ],
        censor: "[REDACTED_ZERO_TRUST]"
      }
    },
    // Solo se cree X-Forwarded-For si viene de un proxy de confianza: con `true`, cualquier
    // cliente podría inventar su IP y saltarse los límites de intentos (PIN, login).
    trustProxy: resolverTrustProxy(env.TRUST_PROXY)
  });

  await app.register(helmet, {
    global: true,
    contentSecurityPolicy: false,
    frameguard: { action: "deny" },
    noSniff: true,
    referrerPolicy: { policy: "strict-origin-when-cross-origin" }
  });

  const allowedOrigins = env.CORS_ORIGIN.split(",").map((o) => o.trim());
  await app.register(cors, {
    origin: allowedOrigins,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    credentials: true
  });

  await app.register(rateLimit, {
    max: 300,
    timeWindow: "1 minute"
  });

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

  // Adaptadores Privados 100% Server-Side (@voxly/apis)
  const whatsappProvider = new EvolutionWhatsAppProvider({
    baseUrl: env.EVOLUTION_API_URL,
    apiKey: env.EVOLUTION_API_KEY
  });

  const menuExtractor = new OpenAIMenuExtractorClient({
    apiKey: env.OPENAI_API_KEY
  });

  const whatsappAgentClient = new OpenAIWhatsAppAgentClient({
    apiKey: env.OPENAI_API_KEY
  });

  const elevenLabsClient = new ElevenLabsClient({
    apiKey: env.ELEVENLABS_API_KEY ?? env.VOICE_PROVIDER_API_KEY,
    defaultVoiceId: env.VOXLY_DEFAULT_VOICE_ID
  });

  const vapiTelephonyClient = new VapiTelephonyClient({
    apiKey: env.VAPI_API_KEY,
    elevenLabsApiKey: env.ELEVENLABS_API_KEY ?? env.VOICE_PROVIDER_API_KEY,
    webhookSecret: env.VAPI_WEBHOOK_SECRET
  });

  const googleCalendarClient = new GoogleCalendarClient({
    clientId: env.GOOGLE_CLIENT_ID,
    clientSecret: env.GOOGLE_CLIENT_SECRET,
    redirectUri: new URL(
      "/reservas/google-calendar/callback",
      env.GOOGLE_CALLBACK_URL
    ).toString()
  });

  await registerHealthRoutes(app, env);
  await registerAuthRoutes(app, env);
  await registerAdminRoutes(
    app,
    env,
    whatsappProvider,
    elevenLabsClient,
    vapiTelephonyClient
  );
  await registerTenantRoutes(app, env, whatsappProvider);
  await registerOperacionRoutes(app, env, menuExtractor, whatsappProvider);
  await registerReservasRoutes(app, env, googleCalendarClient, whatsappProvider);
  await registerWhatsAppChatsRoutes(app, env, {
    whatsappProvider,
    whatsappAgentClient,
    elevenLabsClient,
    googleCalendarClient
  });
  await registerVozLlamadasRoutes(app, env, {
    vapiClient: vapiTelephonyClient,
    whatsappProvider,
    elevenLabsClient,
    googleCalendarClient
  });

  if (options.startBackgroundJobs) {
    const stopReconciler = startWhatsAppStatusReconciler(
      whatsappProvider,
      app.log
    );
    app.addHook("onClose", async () => {
      stopReconciler();
    });
  }

  return app;
}
