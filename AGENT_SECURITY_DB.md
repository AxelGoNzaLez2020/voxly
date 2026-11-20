# AGENT_SECURITY_DB.md — Políticas Zero-Trust de Base de Datos y Seguridad (VOXLY)

> **Estado:** Vigente desde Fase 0 y de aplicación obligatoria en todas las tablas, migraciones, endpoints y workers desde Fase 1 en adelante.
> **Estándares Base:** OWASP API Security Top 10, Principio de Mínimo Privilegio (PoLP) y Aislamiento Multi-Tenant Estricto.

---

## 1. Aislamiento Multi-Tenant Estricto (`restaurante_id`)

En Voxly, múltiples comercios/tenants coexisten en la misma base de datos PostgreSQL. Una fuga de datos entre tenants (**Cross-Tenant Data Leakage / IDOR**) se considera un incidente crítico de severidad máxima (P0).

### Reglas Inquebrantables de Base de Datos y Prisma
1. **Columna `restaurante_id` Obligatoria:**
   - Toda tabla operativa del negocio (productos, categorías, pedidos, detalles, clientes, conversaciones, turnos de caja, comandas de cocina, integraciones, auditoría) **DEBE** incluir la columna `restaurante_id` (`UUID` o `TEXT/CUID`, `NOT NULL`) con clave foránea hacia la tabla maestra de tenants (`restaurantes.id`) y política `ON DELETE RESTRICT`.
2. **Indexación Compuesta Obligatoria:**
   - Ningún índice en tablas operativas debe crearse sin incluir `restaurante_id` como columna líder del índice compuesto:
     - `@@index([restaurante_id, created_at])`
     - `@@index([restaurante_id, estado])`
     - `@@unique([restaurante_id, codigo_interno])`
   - Esto garantiza tanto el aislamiento lógico como planes de ejecución `Index Scan` óptimos en PostgreSQL por cada tenant.
3. **Origen Único del `restaurante_id` (Prohibido confiar en el cliente):**
   - **PROHIBICIÓN ABSOLUTA:** Ningún controlador o servicio de `/backend` puede leer `restaurante_id` desde `req.body`, `req.query`, `req.params` ni headers no firmados para determinar a qué tenant pertenece una operación.
   - El `restaurante_id` se obtiene **única y exclusivamente** de la sesión o token autenticado y verificado criptográficamente en el servidor (`request.authContext.restauranteId`), o, en el caso de webhooks entrantes de WhatsApp, de la resolución verificada por firma/instancia registrada en servidor.
4. **Prisma Client Extension para Scoping Automático:**
   - A partir de la Fase 1, toda consulta de negocio en `/backend` debe ejecutarse a través de un helper o Prisma Client Extension que inyecte y verifique obligatoriamente `where: { restaurante_id: tenantContext.restauranteId }` en operaciones `findMany`, `findFirst`, `findUnique`, `update`, `delete` y `count`.

---

## 2. Encriptación en Reposo (`AES-256-GCM`) para Credenciales por Tenant

Cada tenant puede poseer credenciales sensibles propias (tokens de instancia de Evolution API/WhatsApp, webhooks secretos, API keys específicas o certificados de facturación).

### Especificación Criptográfica Obligatoria
1. **Algoritmo:** `aes-256-gcm` (Cifrado Autenticado con Datos Asociados — AEAD) mediante el módulo nativo `node:crypto`.
2. **Clave Maestra (`ENCRYPTION_MASTER_KEY`):**
   - Clave de 256 bits (32 bytes / 64 caracteres hexadecimales) inyectada exclusivamente por variable de entorno en `/backend`. Jamás se almacena en PostgreSQL ni en el código fuente.
3. **Vector de Inicialización (IV) y Auth Tag:**
   - Por cada valor que se encripta, se genera un **IV único y aleatorio de 96 bits (12 bytes)** usando `crypto.randomBytes(12)`. **Jamás se reutiliza un IV con la misma clave.**
   - Se extrae el **Authentication Tag de 128 bits (16 bytes)** (`cipher.getAuthTag()`) para detectar cualquier manipulación o corrupción del texto cifrado antes de desencriptar.
4. **Formato de Almacenamiento Serializado en Columna:**
   - Los campos encriptados en PostgreSQL se guardan con prefijo de versión para permitir rotación futura de claves sin tiempo de inactividad:
     ```text
     v1:<iv_hex_24_chars>:<auth_tag_hex_32_chars>:<ciphertext_hex>
     ```
5. **Desencriptación Just-in-Time:**
   - Los secretos solo se desencriptan en memoria RAM dentro de `/backend` en el instante exacto de invocar a `/apis`, y jamás se cachean en texto plano en Redis ni se devuelven en respuestas HTTP hacia `/frontend` (la UI solo recibe máscaras como `••••••••9f3a`).

---

## 3. Autenticación y Autorización por Roles (Principio de Mínimo Privilegio)

Voxly separa estrictamente la autenticación administrativa/ejecutiva de la autenticación operativa en planta (`/caja` y `/cocina`).

### A) Dueños de Local y `SUPER_ADMIN` (Google OAuth + Whitelist)
1. **Autenticación con Google OAuth 2.0 / OIDC:**
   - Solo se aceptan tokens de identidad de Google verificados criptográficamente contra las claves públicas de Google.
2. **Validación por Whitelist Estricta:**
   - Para el rol `SUPER_ADMIN`, el email verificado (`email_verified === true`) debe coincidir exactamente con la lista blanca configurada en servidor (`SUPER_ADMIN_GOOGLE_WHITELIST` / tabla maestra autorizada).
   - Para el rol `OWNER` (Dueño de Tenant), el email debe estar previamente dado de alta y activo en el registro del `restaurante_id` correspondiente. Un login exitoso con Google de un correo no registrado es rechazado con `403 Forbidden` y registrado en el log de auditoría de seguridad.
3. **Sesiones Seguras:**
   - Tokens emitidos en cookies `HttpOnly`, `Secure` (en HTTPS), `SameSite=Strict`, con expiración corta y revocación inmediata en Redis.

### B) Operadores de `/caja` y `/cocina` (PINs Hasheados + Alcance Mínimo)
1. **Hashing Criptográfico de PINs:**
   - Los PINs de operadores jamás se almacenan en texto plano, ni con hashes rápidos vulnerables a GPU (`MD5`, `SHA-256`).
   - **Obligatorio:** Hashear con **`argon2id`** (configuración recomendada OWASP: `memoryCost >= 19456 KiB`, `timeCost >= 2`, `parallelism: 1`) o **`bcrypt`** con factor de costo `>= 12`.
2. **Protección Anti-Fuerza Bruta:**
   - Dado que los PINs tienen menor entropía que una contraseña larga, el endpoint de validación de PIN debe aplicar **Rate Limiting estricto** (máximo 5 intentos fallidos por dispositivo/IP/operador en 15 minutos, seguidos de bloqueo temporal en Redis y alerta de auditoría).
3. **Permisos Mínimos por Rol (Scope Isolation):**
   - Una sesión autenticada por PIN para `/cocina` (`ROLE_COCINA`) **solo** tiene permiso para leer comandas activas de su `restaurante_id` y actualizar el estado de preparación (`EN_PREPARACION`, `LISTO`). Tiene bloqueado por middleware cualquier acceso a `/admin`, `/dashboard`, precios, facturación o configuración.
   - Una sesión autenticada por PIN para `/caja` (`ROLE_CAJA`) **solo** puede operar cobros, apertura/arqueo de su turno y pedidos de su `restaurante_id`, sin acceso a configuración de tenants ni credenciales de `/apis`.

---

## 4. Sanitización de Logs y Blindaje contra Fugas de Información

1. **Prohibición Absoluta en Consola y Logs:**
   - Queda terminantemente prohibido hacer `console.log` o registrar en el logger de producción cualquiera de los siguientes datos:
     - Contraseñas o PINs (en texto plano o sus hashes).
     - `DATABASE_URL`, `REDIS_PASSWORD`, `ENCRYPTION_MASTER_KEY`, `SESSION_SECRET`.
     - `OPENAI_API_KEY`, `EVOLUTION_API_KEY`, `VOICE_PROVIDER_API_KEY`, tokens Bearer o cabeceras `Authorization` / `Cookie`.
     - Datos sensibles o fiscales completos de clientes (RUC, números de tarjeta, tokens de pago).
2. **Redacción Automática en Logger (Fastify/Pino):**
   - El logger de `/backend` debe mantener configurada la lista `redact` sobre rutas sensibles (`req.headers.authorization`, `req.headers.cookie`, `*.password`, `*.pin`, `*.token`, `*.apiKey`, `*.ruc`).
3. **Respuestas de Error Sanitizadas:**
   - Ante cualquier excepción interna (fallo de Prisma, caída de Redis o error en `/apis`), `/backend` registra el código de correlación internamente y responde al cliente únicamente con un JSON genérico y seguro (`{ "error": "INTERNAL_SERVER_ERROR", "message": "Ha ocurrido un error procesando la solicitud." }`), ocultando por completo la topología interna del sistema.
