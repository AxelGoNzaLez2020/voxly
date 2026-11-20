# AGENT.md — Documento Normativo de Arquitectura y Gobierno de VOXLY

> **Estado:** Vigente desde Fase 0 (Arquitectura Blindada)
> **Cumplimiento:** Obligatorio e inquebrantable para todos los desarrolladores y agentes de IA en todas las fases del proyecto.

---

## 1. Visión Arquitectónica y Stack Oficial

**Voxly** es una plataforma SaaS omnicanal (WhatsApp, Voz e interfaz operativa en tiempo real) diseñada bajo principios de **Aislamiento Multi-Tenant Zero-Trust**, **Determinismo de Negocio** y **Diseño Mobile-First**.

### Stack Tecnológico Oficial
| Capa / Herramienta | Tecnología | Regla de Configuración |
| :--- | :--- | :--- |
| **Runtime & Gestor** | Node.js LTS (>= 20) + `pnpm` workspaces | Monorepo estricto con `node_modules` aislados por paquete |
| **Lenguaje** | TypeScript (`strict: true`) | Prohibido `any`, obligatorio `noUncheckedIndexedAccess` y `exactOptionalPropertyTypes` |
| **Frontend (`/frontend`)** | Next.js (App Router) + React + Tailwind CSS | Mobile-First, Server/Client Components estrictamente separados |
| **Backend (`/backend`)** | Fastify + TypeScript + Zod + Prisma ORM | Helmet, CORS estricto, Rate Limiting, validación fail-fast de entorno |
| **Lógica (`/logica`)** | TypeScript Puro (Zero external I/O) | 100% determinista, sin dependencias HTTP, React, BD ni IA |
| **APIs (`/apis`)** | TypeScript Server-Side Only | Capa privada e invisible para `/frontend`, consumo exclusivo desde `/backend` |
| **Base de Datos** | PostgreSQL (Existente en Local / VPS en Prod) | Aislamiento por `restaurante_id` obligatorio e indexado |
| **Infraestructura Auxiliar** | Docker (`voxly_network`): Redis 7 (AOF) + Evolution API | Sin contenedor PostgreSQL activo en local para evitar colisión en `5432` |

---

## 2. Mapa Estricto de las 4 Carpetas (Monorepo)

El repositorio se divide única y exclusivamente en **4 paquetes de espacio de trabajo (`pnpm-workspace.yaml`)**:

```text
/
├── frontend/          # @voxly/frontend — Next.js App Router (Mobile-First UI)
├── backend/           # @voxly/backend  — Servidor API Fastify, Seguridad, Prisma y Orquestación
├── logica/            # @voxly/logica   — Reglas de negocio deterministas puras y localización
└── apis/              # @voxly/apis     — CAPA PRIVADA SERVER-SIDE (OpenAI, WhatsApp, Voz)
```

### Matriz de Dependencias Permitidas y Prohibidas

| Paquete Origen | Puede Importar De | PROHIBIDO Importar De |
| :--- | :--- | :--- |
| **`/frontend`** | `/logica` | **`/apis` (BLOQUEO TOTAL)**, `/backend`, `@prisma/client`, `ioredis` |
| **`/backend`** | `/logica`, `/apis` | `/frontend` |
| **`/logica`** | *Ninguno (Paquete Puro)* | `/apis`, `/backend`, `/frontend`, `react`, `next`, `fastify`, `@prisma/client` |
| **`/apis`** | `/logica` (solo tipos si aplica) | `/frontend`, `/backend` |

### Regla Inquebrantable de Invisibilidad de `/apis`
1. **Bloqueo en Linter y Compilador:** `eslint.config.mjs` (`no-restricted-imports`) y `frontend/tsconfig.json` están configurados para que cualquier intento de importar `@voxly/apis` o rutas relativas `../apis/*` desde `/frontend` rompa inmediatamente el linter y el build.
2. **Aislamiento de Dependencias:** `@voxly/apis` no está declarado en `frontend/package.json`.
3. **Guardia en Tiempo de Ejecución:** `/apis` incluye una verificación que aborta inmediatamente si detecta un entorno de navegador (`typeof window !== "undefined"`).
4. **Opacidad de Errores:** Ningún endpoint de `/backend` puede reenviar stack traces, headers, tokens, ni URLs internas originadas en `/apis` hacia `/frontend`.

---

## 3. Reglas de Código Limpio en TypeScript Estricto

1. **Prohibición de `any`:** Todo dato externo (HTTP body, query, headers, webhooks, variables de entorno) se tipa como `unknown` y se valida con esquemas **Zod** en la frontera antes de entrar al dominio.
2. **Validación Fail-Fast al Arranque:** `/backend` valida todas sus variables de entorno con Zod antes de abrir el puerto HTTP. Si falta una variable crítica o su formato es inválido, el proceso aborta de inmediato sin imprimir valores secretos.
3. **Separación Determinista vs. No-Determinista:**
   - Cálculos monetarios, impuestos, estados de pedido, validaciones de horario y formateo viven en `/logica` con tests unitarios.
   - Integraciones de red (LLMs, STT/TTS, Evolution API) viven encapsuladas detrás de contratos (`LLMProvider`, `WhatsAppProvider`, `VoiceProvider`) en `/apis`.

---

## 4. Sistema de Diseño Voxly (Mobile-First)

Toda interfaz en `/frontend` debe construirse primero para pantallas móviles (**Mobile-First**, desde `360px` de ancho, con áreas táctiles mínimas de `44px × 44px`) y escalar progresivamente a tablets (`/cocina`, `/caja`) y escritorio (`/dashboard`, `/admin`).

### Paleta Oficial Voxly y Variables CSS
Definidas en `frontend/src/app/globals.css` y expuestas en Tailwind CSS:

| Token Semántico | Variable CSS | Hexadecimal | Uso Principal |
| :--- | :--- | :--- | :--- |
| **Fondo Oscuro Base** | `--voxly-bg-dark` | `#0B0F19` | Fondo principal en Modo Oscuro y Sidebar fijo en Modo Híbrido |
| **Superficie / Tarjeta** | `--voxly-surface-dark` | `#111827` | Tarjetas Bento Grid, paneles modulares y cabeceras oscuras |
| **Azul Eléctrico (Primario)** | `--voxly-primary` | `#007BFF` | Acciones primarias, CTAs, foco activo e indicadores clave |
| **Aqua / Menta (Acento)** | `--voxly-accent` | `#2CEAA3` | Estado en línea, pulsos de voz/IA, confirmaciones y métricas positivas |
| **Área de Trabajo Clara** | `--voxly-bg-light` | `#F8FAFC` | Lienzo operativo principal en Modo Híbrido Claro |

### Modos Visuales Soportados
1. **Modo Oscuro Bento Grid (`data-theme="dark-bento"` — Predeterminado):**
   - Fondo `#0B0F19` con cuadrícula modular de tarjetas `#111827`, bordes sutiles `1px solid rgba(255, 255, 255, 0.08)` y acentos luminosos `#007BFF` / `#2CEAA3`. Ideal para monitoreo ejecutivo, `/cocina` y turnos nocturnos.
2. **Modo Híbrido Claro (`data-theme="hybrid-light"`):**
   - Mantiene el **Sidebar de navegación en oscuro profundo (`#0B0F19`)** con el logotipo `voxly_logo_transparente_blanco.png` para preservar la identidad visual de marca, mientras que el **área de trabajo principal cambia a claro (`#F8FAFC`)** con tarjetas blancas (`#FFFFFF`) y texto de alto contraste (`#0F172A`). Ideal para `/caja` y administración diurna.

### Activos Oficiales de Marca
Los activos de marca para el cliente web residen en `/frontend/public/brand/`, encabezados por:
- `/brand/voxly_logo_transparente_blanco.png`

---

## 5. Localización Base y Escalabilidad Multi-Rubro / Multi-País

### Configuración Base (Paraguay)
- **Zona Horaria Predeterminada:** `America/Asuncion` (UTC-3 / UTC-4 según horario vigente, gestionada siempre vía IANA Timezone en `Intl.DateTimeFormat`).
- **Moneda Predeterminada:** `PYG` (Guaraní Paraguayo, símbolo `Gs.`, sin decimales, separador de miles con punto: `Gs. 150.000`).

### Preparación para Escalabilidad (Multi-Rubro y Multi-País)
Ningún módulo en `/logica`, `/backend` o `/frontend` debe acoplar valores fijos de Paraguay o de gastronomía en el código fuente. Todo flujo operativo recibe un `TenantContext` tipado desde `/logica`:
- **Rubros soportados por diseño (`TenantRubro`):** `RESTAURANTE`, `HOTEL`, `LAVADERO`, `CLINICA`, `COMERCIO_MINORISTA`.
- **Internacionalización:** Cada tenant define en su `TenantContext` su `timezone` (ej. `America/Asuncion`), `currency` (ej. `PYG`, `USD`, `BRL`, `ARS`) y `locale` (ej. `es-PY`).

---

## 6. Regla de Trabajo por Fases (Quality Gates)

El desarrollo de Voxly se ejecuta bajo un protocolo secuencial estricto:
1. **Prohibido adelantar alcance:** Nunca se programa funcionalidad de la Fase $N+1$ mientras se ejecuta la Fase $N$.
2. **Verificación obligatoria antes de cerrar fase:**
   - `pnpm run typecheck` en verde (`0 errors`).
   - `pnpm run lint` en verde (`0 warnings/errors`, incluyendo reglas de bloqueo de `/apis`).
   - `pnpm run test` en verde.
   - Auditoría de seguridad de `git status` (0 archivos `.env` o secretos expuestos).
3. **Parada y Confirmación:** Al finalizar cada fase, el agente entrega el reporte en **Modo Mentor** y espera confirmación explícita del usuario antes de iniciar la siguiente fase.
