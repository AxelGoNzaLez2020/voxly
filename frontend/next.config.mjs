import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const forbiddenApisDir = path.resolve(currentDir, "../apis");
const forbiddenBackendDir = path.resolve(currentDir, "../backend");

const backendOrigin =
  process.env.BACKEND_INTERNAL_URL ?? "http://127.0.0.1:4000";

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  transpilePackages: ["@voxly/logica"],
  async headers() {
    // Encabezados de seguridad para todas las páginas (el backend ya los pone en /api/*):
    // nadie puede meter el panel dentro de un iframe (clickjacking sobre Caja, HQ, cobros).
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          // Ubicación solo para este sitio (configuración del local usa el GPS); el resto, bloqueado.
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(self), payment=(), usb=(), browsing-topics=()"
          }
        ]
      }
    ];
  },
  async rewrites() {
    // Proxy same-origin /api/* -> /backend (evita problemas de CORS, cookies 3rd-party y bloqueos de extensiones)
    return [
      {
        source: "/api/:path*",
        destination: `${backendOrigin}/:path*`
      }
    ];
  },
  webpack: (config) => {
    // Barrera de compilación en Webpack: bloquea @voxly/apis, @voxly/logica/crypto y rutas físicas a /apis o /backend
    config.resolve = config.resolve || {};
    config.resolve.extensionAlias = {
      ".js": [".ts", ".tsx", ".js", ".jsx"],
      ".mjs": [".mts", ".mjs"]
    };
    config.resolve.alias = {
      ...config.resolve.alias,
      "@voxly/apis": false,
      "@voxly/backend": false,
      "@voxly/logica/crypto": false,
      [forbiddenApisDir]: false,
      [forbiddenBackendDir]: false
    };
    return config;
  }
};

export default nextConfig;
