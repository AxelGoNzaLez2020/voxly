import path from "node:path";
import { fileURLToPath } from "node:url";

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const forbiddenApisDir = path.resolve(currentDir, "../apis");
const forbiddenBackendDir = path.resolve(currentDir, "../backend");

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  transpilePackages: ["@voxly/logica"],
  webpack: (config) => {
    // Barrera de compilación en Webpack: bloquea @voxly/apis y cualquier ruta física hacia /apis o /backend
    config.resolve = config.resolve || {};
    config.resolve.alias = {
      ...config.resolve.alias,
      "@voxly/apis": false,
      "@voxly/backend": false,
      [forbiddenApisDir]: false,
      [forbiddenBackendDir]: false
    };
    return config;
  }
};

export default nextConfig;

