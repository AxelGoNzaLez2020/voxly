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
 * Script inline pre-hidratación que:
 * 1. Bloquea errores globales inyectados por extensiones del navegador
 *    (chrome-extension://, ej. Urban VPN eppiocemhmnlbhjplcgkofciiegomcon)
 *    para que no disparen el Error Overlay de Next.js en desarrollo.
 * 2. Limpia atributos DOM inyectados por extensiones antes de la hidratación React 19.
 */
const EXTENSION_CLEANUP_SCRIPT = `
(function() {
  try {
    var isExtensionError = function(str) {
      if (!str || typeof str !== 'string') return false;
      return (
        str.indexOf('chrome-extension://') !== -1 ||
        str.indexOf('moz-extension://') !== -1 ||
        str.indexOf('eppiocemhmnlbhjplcgkofciiegomcon') !== -1 ||
        str.indexOf("reading 'M_ID'") !== -1
      );
    };

    window.addEventListener('error', function(event) {
      var filename = event && event.filename ? String(event.filename) : '';
      var message = event && event.message ? String(event.message) : '';
      var stack = event && event.error && event.error.stack ? String(event.error.stack) : '';
      if (isExtensionError(filename) || isExtensionError(message) || isExtensionError(stack)) {
        event.stopImmediatePropagation();
        event.preventDefault();
        return false;
      }
    }, true);

    window.addEventListener('unhandledrejection', function(event) {
      var reason = event && event.reason;
      var stack = reason && reason.stack ? String(reason.stack) : String(reason || '');
      var msg = reason && reason.message ? String(reason.message) : '';
      if (isExtensionError(stack) || isExtensionError(msg)) {
        event.stopImmediatePropagation();
        event.preventDefault();
        return false;
      }
    }, true);

    var origConsoleError = window.console && window.console.error;
    if (typeof origConsoleError === 'function') {
      window.console.error = function() {
        for (var i = 0; i < arguments.length; i++) {
          var arg = arguments[i];
          var text = arg && arg.stack ? String(arg.stack) : String(arg || '');
          if (isExtensionError(text)) {
            return;
          }
        }
        return origConsoleError.apply(window.console, arguments);
      };
    }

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
