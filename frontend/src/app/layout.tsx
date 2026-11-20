import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Voxly — Plataforma Omnicanal Multi-Tenant",
  description:
    "Infraestructura SaaS Mobile-First para Gestión Operativa, WhatsApp y Voz"
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0B0F19"
};

export default function RootLayout({
  children
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es-PY" data-theme="dark-bento">
      <body className="min-h-screen bg-voxly-bg text-voxly-text antialiased">
        {children}
      </body>
    </html>
  );
}
