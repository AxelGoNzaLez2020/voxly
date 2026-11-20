import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-inter",
  display: "swap"
});

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["500", "600", "700", "800"],
  variable: "--font-jakarta",
  display: "swap"
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-mono",
  display: "swap"
});

export const metadata: Metadata = {
  title: "Voxly — Plataforma Omnicanal para Restaurantes",
  description:
    "Infraestructura SaaS Mobile-First para Gestión Operativa de Restaurantes, WhatsApp y Voz"
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0B0F19"
};

/**
 * Script inline pre-hidratación que limpia atributos inyectados por extensiones
 * del navegador antes de que React 19 compare el árbol SSR con el DOM del cliente.
 */
const EXTENSION_CLEANUP_SCRIPT = `
(function() {
  try {
    var cleanAttrs = function(root) {
      var els = (root || document).querySelectorAll('[bis_skin_checked],[bis_register]');
      for (var i = 0; i < els.length; i++) {
        els[i].removeAttribute('bis_skin_checked');
        els[i].removeAttribute('bis_register');
      }
    };
    cleanAttrs(document);
    var obs = new MutationObserver(function(mutations) {
      for (var i = 0; i < mutations.length; i++) {
        var m = mutations[i];
        if (m.type === 'attributes' && (m.attributeName === 'bis_skin_checked' || m.attributeName === 'bis_register')) {
          m.target.removeAttribute(m.attributeName);
        } else if (m.type === 'childList') {
          cleanAttrs(m.target);
        }
      }
    });
    obs.observe(document.documentElement, {
      attributes: true,
      childList: true,
      subtree: true,
      attributeFilter: ['bis_skin_checked', 'bis_register']
    });
    setTimeout(function() { obs.disconnect(); }, 4000);
  } catch (e) {}
})();
`;

export default function RootLayout({
  children
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="es-PY"
      data-theme="dark-bento"
      suppressHydrationWarning
      className={`${inter.variable} ${plusJakarta.variable} ${jetbrainsMono.variable}`}
    >
      <head>
        <script
          dangerouslySetInnerHTML={{ __html: EXTENSION_CLEANUP_SCRIPT }}
        />
      </head>
      <body
        suppressHydrationWarning
        className="min-h-screen bg-voxly-bg font-sans text-voxly-text antialiased"
      >
        {children}
      </body>
    </html>
  );
}
