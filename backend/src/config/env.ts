import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { z } from "zod";

const currentDir = path.dirname(fileURLToPath(import.meta.url));

// Carga .env desde la raíz del monorepo primero y luego desde /backend si existiera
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

  // Seguridad Zero-Trust
  ENCRYPTION_MASTER_KEY: z
    .string()
    .regex(
      /^[0-9a-fA-F]{64}$/,
      "ENCRYPTION_MASTER_KEY debe ser una cadena hexadecimal de 64 caracteres (32 bytes para AES-256-GCM)"
    ),
  SESSION_SECRET: z
    .string()
    .min(32, "SESSION_SECRET debe tener al menos 32 caracteres"),
  SUPER_ADMIN_GOOGLE_WHITELIST: z
    .string()
    .min(3, "SUPER_ADMIN_GOOGLE_WHITELIST debe contener al menos un email"),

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
    .min(1, "VOICE_PROVIDER_API_KEY es obligatoria para la capa privada /apis")
});

export type AppEnv = z.infer<typeof EnvSchema>;

/**
 * Valida las variables de entorno en modo Fail-Fast.
 * ⚠️ SEGURIDAD: En caso de error, solo imprime el nombre de la variable y el motivo,
 * JAMÁS el valor recibido para evitar fugas en logs.
 */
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

  return Object.freeze(parsed.data);
}
