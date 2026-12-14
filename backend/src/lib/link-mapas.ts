/** Hosts de mapas aceptados para el link de ubicación que el bot envía a clientes. */
const HOSTS_MAPAS = new Set([
  "maps.google.com",
  "www.google.com",
  "google.com",
  "maps.app.goo.gl",
  "goo.gl",
  "g.co",
  "maps.apple.com",
  "waze.com",
  "www.waze.com",
  "ul.waze.com"
]);

/** true si es un link https a Google Maps, Apple Maps o Waze. */
export function esLinkDeMapasSeguro(valor: string): boolean {
  let url: URL;
  try {
    url = new URL(valor);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username || url.password) return false;
  const host = url.hostname.toLowerCase();
  if (!HOSTS_MAPAS.has(host)) return false;
  // En google.com solo se aceptan rutas de Maps, no cualquier página.
  if ((host === "www.google.com" || host === "google.com") && !url.pathname.startsWith("/maps")) {
    return false;
  }
  if ((host === "goo.gl" || host === "g.co") && !url.pathname.startsWith("/maps")) {
    return false;
  }
  return true;
}
