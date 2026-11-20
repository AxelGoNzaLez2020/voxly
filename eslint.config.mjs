import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "**/node_modules/**",
      "**/dist/**",
      "**/.next/**",
      "**/next-env.d.ts",
      "**/out/**",
      "**/build/**",
      "**/coverage/**",
      "brand/**",
      "Videos/**"
    ]
  },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    files: ["**/*.{ts,tsx,mts,cts}"],
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/explicit-function-return-type": "off",
      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_"
        }
      ]
    }
  },
  // ============================================================================
  // REGLA INQUEBRANTABLE 1: /frontend JAMÁS puede importar desde /apis ni BD
  // ============================================================================
  {
    files: ["frontend/**/*.{ts,tsx,js,jsx,mjs,cjs}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@voxly/apis",
              message:
                "VIOLACIÓN DE SEGURIDAD ARQUITECTÓNICA: /frontend tiene prohibido importar desde /apis. Los proveedores externos son 100% privados del servidor (/backend)."
            },
            {
              name: "@voxly/logica/crypto",
              message:
                "VIOLACIÓN DE SEGURIDAD ARQUITECTÓNICA: /frontend no puede importar primitivas criptográficas server-side (node:crypto)."
            },
            {
              name: "@voxly/backend",
              message:
                "VIOLACIÓN ARQUITECTÓNICA: /frontend no puede importar código del servidor /backend directamente."
            },
            {
              name: "@prisma/client",
              message:
                "VIOLACIÓN DE SEGURIDAD ARQUITECTÓNICA: /frontend jamás puede conectarse directamente a PostgreSQL ni importar Prisma."
            },
            {
              name: "ioredis",
              message:
                "VIOLACIÓN DE SEGURIDAD ARQUITECTÓNICA: /frontend jamás puede conectarse directamente a Redis."
            }
          ],
          patterns: [
            {
              group: [
                "@voxly/apis/*",
                "*/apis",
                "*/apis/*",
                "../apis/*",
                "../../apis/*",
                "../../../apis/*",
                "../../../../apis/*"
              ],
              message:
                "VIOLACIÓN DE SEGURIDAD ARQUITECTÓNICA: /frontend tiene prohibido importar cualquier archivo o submódulo de /apis."
            },
            {
              group: [
                "@voxly/backend/*",
                "*/backend/*",
                "../backend/*",
                "../../backend/*",
                "../../../backend/*"
              ],
              message:
                "VIOLACIÓN ARQUITECTÓNICA: /frontend no puede importar módulos internos de /backend."
            }
          ]
        }
      ]
    }
  },
  // ============================================================================
  // REGLA INQUEBRANTABLE 2: /logica debe ser 100% puro y determinista
  // ============================================================================
  {
    files: ["logica/**/*.{ts,tsx,js,jsx,mjs,cjs}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@voxly/apis",
              message:
                "VIOLACIÓN ARQUITECTÓNICA: /logica es un paquete puro y determinista; no puede depender de /apis."
            },
            {
              name: "@voxly/backend",
              message:
                "VIOLACIÓN ARQUITECTÓNICA: /logica no puede depender de /backend."
            },
            {
              name: "@voxly/frontend",
              message:
                "VIOLACIÓN ARQUITECTÓNICA: /logica no puede depender de /frontend."
            },
            {
              name: "react",
              message:
                "VIOLACIÓN ARQUITECTÓNICA: /logica no puede tener dependencias de UI (React)."
            },
            {
              name: "next",
              message:
                "VIOLACIÓN ARQUITECTÓNICA: /logica no puede tener dependencias de Next.js."
            },
            {
              name: "fastify",
              message:
                "VIOLACIÓN ARQUITECTÓNICA: /logica no puede tener dependencias HTTP (Fastify)."
            },
            {
              name: "@prisma/client",
              message:
                "VIOLACIÓN ARQUITECTÓNICA: /logica no puede acceder a la base de datos."
            }
          ],
          patterns: [
            {
              group: [
                "@voxly/apis/*",
                "*/apis/*",
                "@voxly/backend/*",
                "*/backend/*",
                "@voxly/frontend/*",
                "*/frontend/*"
              ],
              message:
                "VIOLACIÓN ARQUITECTÓNICA: /logica debe mantenerse 100% independiente de las demás capas del monorepo."
            }
          ]
        }
      ]
    }
  }
);
