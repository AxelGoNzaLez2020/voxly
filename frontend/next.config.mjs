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
