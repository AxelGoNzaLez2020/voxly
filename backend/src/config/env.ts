import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { z } from "zod";

const currentDir = path.dirname(fileURLToPath(import.meta.url));

dotenv.config({ path: path.resolve(currentDir, "../../../.env") });
dotenv.config({ path: path.resolve(currentDir, "../../.env") });

/**
 * Esquema Zod para validación Fail-Fast de variables de entorno al arrancar /backend.
 * Garantiza que ninguna credencial de BD, Redis o /apis falte o tenga formato inválido.
 */
const EnvSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  HOST: z.string().min(1).default("0.0.0.0"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  CORS_ORIGIN: z
    .string()
    .url("CORS_ORIGIN debe ser una URL válida (ej. http://localhost:3000)"),
  FRONTEND_URL: z
    .string()
    .url("FRONTEND_URL debe ser una URL válida")
    .default("http://localhost:3000"),
  TZ: z.string().min(1).default("America/Asuncion"),
  DEFAULT_CURRENCY: z.enum(["PYG", "USD", "BRL", "ARS"]).default("PYG"),

  // Base de datos PostgreSQL existente
  DATABASE_URL: z
    .string()
    .min(1, "DATABASE_URL es obligatorio")
    .refine(
      (val) =>
        val.startsWith("postgresql://") || val.startsWith("postgres://"),
      "DATABASE_URL debe iniciar con postgresql:// o postgres://"
    ),

  // Infraestructura Redis 7
  REDIS_HOST: z.string().min(1).default("localhost"),
  REDIS_PORT: z.coerce.number().int().min(1).max(65535).default(6379),
  REDIS_PASSWORD: z
    .string()
    .min(8, "REDIS_PASSWORD debe tener al menos 8 caracteres"),

  // Seguridad Zero-Trust y Lista Blanca Google
  ENCRYPTION_MASTER_KEY: z
    .string()
    .regex(
      /^[0-9a-fA-F]{64}$/,
      "ENCRYPTION_MASTER_KEY debe ser una cadena hexadecimal de 64 caracteres (32 bytes para AES-256-GCM)"
    ),
  SESSION_SECRET: z
    .string()
    .min(32, "SESSION_SECRET debe tener al menos 32 caracteres"),
  SUPER_ADMIN_EMAILS: z
    .string()
    .min(3)
    .default("axelmega4050@gmail.com"),
  SUPER_ADMIN_EMAIL: z
    .string()
    .email("SUPER_ADMIN_EMAIL debe ser un correo válido")
    .default("axelmega4050@gmail.com"),
  SUPER_ADMIN_GOOGLE_WHITELIST: z
    .string()
    .min(3, "SUPER_ADMIN_GOOGLE_WHITELIST debe contener al menos un email"),

  // Google OAuth 2.0
  GOOGLE_CLIENT_ID: z.string().default("GOOGLE_OAUTH_CLIENT_ID_OPCIONAL_EN_DEV"),
  GOOGLE_CLIENT_SECRET: z
    .string()
    .default("GOOGLE_OAUTH_CLIENT_SECRET_OPCIONAL_EN_DEV"),
  GOOGLE_CALLBACK_URL: z
    .string()
    .url()
    .default("http://localhost:4000/auth/google/callback"),

  // Capa Privada /apis (100% Server-Side Only)
  EVOLUTION_API_URL: z
    .string()
    .url("EVOLUTION_API_URL debe ser una URL válida"),
  EVOLUTION_API_KEY: z
    .string()
    .min(8, "EVOLUTION_API_KEY es obligatoria para la capa privada /apis"),
  OPENAI_API_KEY: z
    .string()
    .min(1, "OPENAI_API_KEY es obligatoria para la capa privada /apis"),
  VOICE_PROVIDER_API_KEY: z
    .string()
    .min(1, "VOICE_PROVIDER_API_KEY es obligatoria para la capa privada /apis"),
  ELEVENLABS_API_KEY: z.string().optional(),
  VOXLY_DEFAULT_VOICE_ID: z
    .string()
    .min(3)
    .default("JBFqnCBsd6RMkjVDRZzb"),
  WHATSAPP_WEBHOOK_SECRET: z
    .string()
    .min(6)
    .default("voxly_webhook_secret_2026"),
  EVOLUTION_WEBHOOK_SECRET: z.string().min(6).optional(),
  EVOLUTION_WEBHOOK_URL: z.string().url().optional(),
  VAPI_API_KEY: z.string().optional(),
  VAPI_WEBHOOK_SECRET: z
    .string()
    .min(6)
    .default("voxly_vapi_webhook_secret_2026"),
  RETELL_API_KEY: z.string().optional(),
  BACKEND_PUBLIC_URL: z
    .string()
    .url()
    .default("http://localhost:4000"),

  // Correos de bienvenida (opcional). Sin SMTP_USER/SMTP_PASS no se envía nada.
  // Gratis con un Gmail de Voxly + "contraseña de aplicación".
  SMTP_HOST: z.string().default("smtp.gmail.com"),
  SMTP_PORT: z.coerce.number().int().positive().default(465),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  MAIL_FROM_NAME: z.string().default("Voxly"),

  /**
   * Qué proxies son de confianza para leer la IP real del cliente (X-Forwarded-For).
   * Por defecto solo el mismo equipo y redes privadas (Next.js local, Docker).
   * En producción detrás de un balanceador, poner su IP/CIDR o la cantidad de saltos ("1").
   */
  TRUST_PROXY: z.string().default("loopback,uniquelocal")
});

const SECRETOS_DE_EJEMPLO = new Set([
  "voxly_webhook_secret_2026",
  "voxly_vapi_webhook_secret_2026"
]);

/** Valores de relleno de .env.example que nunca deben llegar a producción. */
const PLACEHOLDER = /CHANGE_ME|REEMPLAZAR/i;

function esUrlLocal(url: string): boolean {
  try {
    const host = new URL(url).hostname;
    return host === "localhost" || host === "127.0.0.1" || host === "::1";
  } catch {
    return false;
  }
}

/** Reglas que solo se pueden comprobar con todas las variables juntas. */
function problemasDeSeguridad(env: z.infer<typeof EnvSchema>): string[] {
  const problemas: string[] = [];
  const esProduccion = env.NODE_ENV === "production";

  // Falla cerrado: un despliegue en un dominio real sin NODE_ENV=production dejaría
  // activo el login de desarrollo por email y las cookies sin Secure.
  if (!esProduccion && !(esUrlLocal(env.FRONTEND_URL) && esUrlLocal(env.CORS_ORIGIN))) {
    problemas.push(
      "[NODE_ENV]: FRONTEND_URL/CORS_ORIGIN no son locales pero NODE_ENV no es 'production'."
    );
  }

  if (esProduccion) {
    const secretos: Array<[string, string | undefined]> = [
      ["WHATSAPP_WEBHOOK_SECRET", env.WHATSAPP_WEBHOOK_SECRET],
      ["VAPI_WEBHOOK_SECRET", env.VAPI_WEBHOOK_SECRET],
      ["EVOLUTION_WEBHOOK_SECRET", env.EVOLUTION_WEBHOOK_SECRET]
    ];
    for (const [nombre, valor] of secretos) {
      if (valor === undefined) continue;
      if (SECRETOS_DE_EJEMPLO.has(valor) || valor.length < 32 || PLACEHOLDER.test(valor)) {
        problemas.push(`[${nombre}]: en producción debe ser un secreto propio de al menos 32 caracteres.`);
      }
    }
    if (PLACEHOLDER.test(env.SESSION_SECRET)) {
      problemas.push("[SESSION_SECRET]: todavía tiene el valor de ejemplo.");
    }
    // Una clave maestra de un solo carácter repetido (p. ej. la de .env.example)
    // dejaría descifrables los tokens de WhatsApp, Google y voz guardados.
    if (/^(.)\1+$/.test(env.ENCRYPTION_MASTER_KEY)) {
      problemas.push("[ENCRYPTION_MASTER_KEY]: es la clave de ejemplo; generá una con openssl rand -hex 32.");
    }
    if (env.REDIS_PASSWORD !== undefined && PLACEHOLDER.test(env.REDIS_PASSWORD)) {
      problemas.push("[REDIS_PASSWORD]: todavía tiene el valor de ejemplo.");
    }
  }
  return problemas;
}

export type AppEnv = z.infer<typeof EnvSchema>;

export function loadAndValidateEnv(
  rawEnv: NodeJS.ProcessEnv = process.env
): AppEnv {
  const parsed = EnvSchema.safeParse(rawEnv);

  if (!parsed.success) {
    const formattedIssues = parsed.error.issues
      .map((issue) => `  - [${issue.path.join(".")}]: ${issue.message}`)
      .join("\n");

    console.error(
      `\n[FATAL][ZERO-TRUST ENV VALIDATION] Falló la validación Fail-Fast de variables de entorno en /backend:\n${formattedIssues}\n`
    );
    process.exit(1);
  }

  const problemas = problemasDeSeguridad(parsed.data);
  if (problemas.length > 0) {
    const detalle = problemas.map((p) => `  - ${p}`).join("\n");
    console.error(
      `\n[FATAL][ZERO-TRUST ENV VALIDATION] Configuración insegura, el backend no arranca:\n${detalle}\n`
    );
    process.exit(1);
  }

  return Object.freeze(parsed.data);
}
