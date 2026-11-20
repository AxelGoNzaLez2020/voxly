import crypto from "node:crypto";

/**
 * Prefijo de versión del esquema de cifrado en reposo (AGENT_SECURITY_DB.md Sección 2).
 * Formato almacenado en BD: v1:<iv_hex_24_chars>:<auth_tag_hex_32_chars>:<ciphertext_hex>
 */
export const ENCRYPTION_SCHEME_VERSION = "v1" as const;

const AES_ALGORITHM = "aes-256-gcm" as const;
const IV_BYTE_LENGTH = 12; // 96 bits recomendados por NIST para AES-GCM
const AUTH_TAG_BYTE_LENGTH = 16; // 128 bits de etiqueta de autenticación
const MASTER_KEY_HEX_REGEX = /^[0-9a-fA-F]{64}$/;

function parseMasterKey(masterKeyHex: string): Buffer {
  if (!MASTER_KEY_HEX_REGEX.test(masterKeyHex)) {
    throw new Error(
      "VIOLACIÓN CRIPTOGRÁFICA: ENCRYPTION_MASTER_KEY debe ser una cadena hexadecimal de 64 caracteres (32 bytes)."
    );
  }
  return Buffer.from(masterKeyHex, "hex");
}

/**
 * Encripta un secreto en texto plano utilizando AES-256-GCM (AEAD) con un IV único
 * generado mediante CSPRNG por cada operación.
 *
 * @returns Cadena serializada en formato `v1:<iv_hex>:<auth_tag_hex>:<ciphertext_hex>`
 */
export function encryptSecretAes256Gcm(
  plaintext: string,
  masterKeyHex: string
): string {
  if (plaintext.trim().length === 0) {
    throw new Error(
      "VIOLACIÓN CRIPTOGRÁFICA: No se puede encriptar un secreto vacío."
    );
  }

  const keyBuffer = parseMasterKey(masterKeyHex);
  const iv = crypto.randomBytes(IV_BYTE_LENGTH);

  const cipher = crypto.createCipheriv(AES_ALGORITHM, keyBuffer, iv, {
    authTagLength: AUTH_TAG_BYTE_LENGTH
  });

  const encryptedBuffer = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final()
  ]);
  const authTag = cipher.getAuthTag();

  return `${ENCRYPTION_SCHEME_VERSION}:${iv.toString("hex")}:${authTag.toString("hex")}:${encryptedBuffer.toString("hex")}`;
}

/**
 * Desencripta y verifica la autenticidad (Auth Tag de 128 bits) de un secreto cifrado con AES-256-GCM.
 * Lanza error inmediato si el texto cifrado, el IV o el Auth Tag fueron alterados.
 */
export function decryptSecretAes256Gcm(
  encryptedPayload: string,
  masterKeyHex: string
): string {
  const keyBuffer = parseMasterKey(masterKeyHex);
  const parts = encryptedPayload.split(":");

  if (parts.length !== 4 || parts[0] !== ENCRYPTION_SCHEME_VERSION) {
    throw new Error(
      "VIOLACIÓN CRIPTOGRÁFICA: Formato de payload AES-256-GCM inválido o versión no soportada."
    );
  }

  const [, ivHex, authTagHex, ciphertextHex] = parts;

  if (
    !ivHex ||
    !authTagHex ||
    !ciphertextHex ||
    ivHex.length !== IV_BYTE_LENGTH * 2 ||
    authTagHex.length !== AUTH_TAG_BYTE_LENGTH * 2
  ) {
    throw new Error(
      "VIOLACIÓN CRIPTOGRÁFICA: Longitud de IV o Auth Tag corrupta en payload cifrado."
    );
  }

  const iv = Buffer.from(ivHex, "hex");
  const authTag = Buffer.from(authTagHex, "hex");
  const ciphertext = Buffer.from(ciphertextHex, "hex");

  const decipher = crypto.createDecipheriv(AES_ALGORITHM, keyBuffer, iv, {
    authTagLength: AUTH_TAG_BYTE_LENGTH
  });
  decipher.setAuthTag(authTag);

  const decryptedBuffer = Buffer.concat([
    decipher.update(ciphertext),
    decipher.final()
  ]);

  return decryptedBuffer.toString("utf8");
}

/**
 * Devuelve una máscara segura (`••••••••9f3a`) a partir del payload cifrado
 * para mostrar en la interfaz de /admin sin desencriptar ni exponer el secreto real.
 */
export function maskEncryptedSecret(
  encryptedPayload: string | null | undefined
): string | null {
  if (!encryptedPayload) {
    return null;
  }
  const parts = encryptedPayload.split(":");
  const cipherPart = parts[3];
  if (!cipherPart || cipherPart.length < 4) {
    return "••••••••";
  }
  return `••••••••${cipherPart.slice(-4)}`;
}
