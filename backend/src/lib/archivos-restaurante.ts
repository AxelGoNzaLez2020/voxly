/**
 * Archivos de cada restaurante guardados en el servidor (backend/uploads, fuera de git):
 * - Logo de la organización (lo carga solo el equipo Voxly desde HQ).
 * - Carta del bot: el PDF o las fotos que el bot envía cuando un cliente pide el menú.
 * - Carta pendiente: lo último que se subió al importador, hasta que el dueño confirma si el bot la usa.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const UPLOADS_ROOT = path.resolve(currentDir, "../../uploads");
export const UPLOADS_MENUS_ROOT = path.join(UPLOADS_ROOT, "menus");
const UPLOADS_LOGOS_ROOT = path.join(UPLOADS_ROOT, "logos");

const PATRON_UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function idSeguro(id: string): string {
  if (!PATRON_UUID.test(id)) {
    throw new Error("Identificador inválido para archivos del restaurante.");
  }
  return id.toLowerCase();
}

// ---------------------------------------------------------------------------
// Detección de tipo real por contenido (no confiamos en la extensión)
// ---------------------------------------------------------------------------

export type TipoImagen = "image/png" | "image/jpeg" | "image/webp";

const EXTENSION_IMAGEN: Record<TipoImagen, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp"
};

export function detectarTipoImagen(buf: Buffer): TipoImagen | null {
  if (
    buf.length > 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  ) {
    return "image/png";
  }
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    buf.length > 12 &&
    buf.toString("ascii", 0, 4) === "RIFF" &&
    buf.toString("ascii", 8, 12) === "WEBP"
  ) {
    return "image/webp";
  }
  return null;
}

export function esPdfReal(buf: Buffer): boolean {
  return buf.length > 5 && buf.toString("ascii", 0, 5) === "%PDF-";
}

export function decodificarBase64(raw: string): Buffer {
  return Buffer.from(raw.replace(/^data:[^;]+;base64,/, ""), "base64");
}

async function borrarSiExiste(ruta: string): Promise<void> {
  await fs.rm(ruta, { recursive: true, force: true });
}

// ---------------------------------------------------------------------------
// Logo de la organización
// ---------------------------------------------------------------------------

export const LOGO_MAX_BYTES = 2 * 1024 * 1024;

export async function guardarLogoOrganizacion(
  organizacionId: string,
  contenido: Buffer
): Promise<{ readonly mimeType: TipoImagen; readonly url: string }> {
  const orgId = idSeguro(organizacionId);
  const mimeType = detectarTipoImagen(contenido);
  if (!mimeType) {
    throw new Error("FORMATO_LOGO_INVALIDO");
  }
  if (contenido.length > LOGO_MAX_BYTES) {
    throw new Error("LOGO_DEMASIADO_GRANDE");
  }
  await fs.mkdir(UPLOADS_LOGOS_ROOT, { recursive: true });
  await borrarLogoOrganizacion(orgId);
  await fs.writeFile(
    path.join(UPLOADS_LOGOS_ROOT, `${orgId}.${EXTENSION_IMAGEN[mimeType]}`),
    contenido
  );
  return { mimeType, url: `/public/logos/${orgId}?v=${Date.now()}` };
}

export async function borrarLogoOrganizacion(
  organizacionId: string
): Promise<void> {
  const orgId = idSeguro(organizacionId);
  await Promise.all(
    Object.values(EXTENSION_IMAGEN).map((ext) =>
      borrarSiExiste(path.join(UPLOADS_LOGOS_ROOT, `${orgId}.${ext}`))
    )
  );
}

export async function leerLogoOrganizacion(
  organizacionId: string
): Promise<{ readonly contenido: Buffer; readonly mimeType: TipoImagen } | null> {
  let orgId: string;
  try {
    orgId = idSeguro(organizacionId);
  } catch {
    return null;
  }
  for (const [mimeType, ext] of Object.entries(EXTENSION_IMAGEN) as [
    TipoImagen,
    string
  ][]) {
    try {
      const contenido = await fs.readFile(
        path.join(UPLOADS_LOGOS_ROOT, `${orgId}.${ext}`)
      );
      return { contenido, mimeType };
    } catch {
      // probar la siguiente extensión
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Carta del bot (PDF o fotos) y carta pendiente del importador
// ---------------------------------------------------------------------------

export interface ArchivoCarta {
  readonly archivo: string;
  readonly mimeType: string;
}

export interface CartaPendiente {
  readonly tipo: "PDF" | "FOTOS";
  readonly archivos: readonly ArchivoCarta[];
  readonly creadaAt: string;
}

function dirSucursal(organizacionId: string, sucursalId: string): string {
  return path.join(
    UPLOADS_MENUS_ROOT,
    idSeguro(organizacionId),
    idSeguro(sucursalId)
  );
}

/** PDF de la carta del bot (ruta histórica, se mantiene por compatibilidad). */
export function rutaPdfCartaBot(organizacionId: string, sucursalId: string): string {
  return path.join(dirSucursal(organizacionId, sucursalId), "carta_oficial.pdf");
}

function dirFotosCartaBot(organizacionId: string, sucursalId: string): string {
  return path.join(dirSucursal(organizacionId, sucursalId), "carta_fotos");
}

function dirPendiente(organizacionId: string, sucursalId: string): string {
  return path.join(dirSucursal(organizacionId, sucursalId), "pendiente");
}

export const CARTA_MAX_FOTOS = 8;

/**
 * Guarda lo que se subió al importador (un PDF o varias fotos) a la espera de que el dueño
 * decida si el bot lo va a usar. Reemplaza cualquier carta pendiente anterior de la sucursal.
 */
export async function guardarCartaPendiente(
  organizacionId: string,
  sucursalId: string,
  archivos: readonly { readonly contenido: Buffer }[]
): Promise<CartaPendiente | null> {
  const dir = dirPendiente(organizacionId, sucursalId);
  await borrarSiExiste(dir);

  const pdf = archivos.find((a) => esPdfReal(a.contenido));
  const fotos = archivos
    .map((a) => ({ contenido: a.contenido, mimeType: detectarTipoImagen(a.contenido) }))
    .filter((a): a is { contenido: Buffer; mimeType: TipoImagen } => a.mimeType !== null)
    .slice(0, CARTA_MAX_FOTOS);

  if (!pdf && fotos.length === 0) return null;

  await fs.mkdir(dir, { recursive: true });
  let pendiente: CartaPendiente;
  if (pdf) {
    await fs.writeFile(path.join(dir, "carta.pdf"), pdf.contenido);
    pendiente = {
      tipo: "PDF",
      archivos: [{ archivo: "carta.pdf", mimeType: "application/pdf" }],
      creadaAt: new Date().toISOString()
    };
  } else {
    const lista: ArchivoCarta[] = [];
    for (const [i, foto] of fotos.entries()) {
      const archivo = `foto-${i + 1}.${EXTENSION_IMAGEN[foto.mimeType]}`;
      await fs.writeFile(path.join(dir, archivo), foto.contenido);
      lista.push({ archivo, mimeType: foto.mimeType });
    }
    pendiente = { tipo: "FOTOS", archivos: lista, creadaAt: new Date().toISOString() };
  }
  await fs.writeFile(path.join(dir, "meta.json"), JSON.stringify(pendiente));
  return pendiente;
}

export async function leerCartaPendiente(
  organizacionId: string,
  sucursalId: string
): Promise<CartaPendiente | null> {
  try {
    const raw = await fs.readFile(
      path.join(dirPendiente(organizacionId, sucursalId), "meta.json"),
      "utf8"
    );
    const meta = JSON.parse(raw) as CartaPendiente;
    return meta.tipo === "PDF" || meta.tipo === "FOTOS" ? meta : null;
  } catch {
    return null;
  }
}

export async function descartarCartaPendiente(
  organizacionId: string,
  sucursalId: string
): Promise<void> {
  await borrarSiExiste(dirPendiente(organizacionId, sucursalId));
}

/**
 * Convierte la carta pendiente en la carta que envía el bot. Devuelve los valores a guardar en la sucursal.
 */
export async function publicarCartaPendienteParaBot(
  organizacionId: string,
  sucursalId: string
): Promise<{
  readonly menuPdfUrl: string | null;
  readonly menuFotos: readonly ArchivoCarta[] | null;
} | null> {
  const pendiente = await leerCartaPendiente(organizacionId, sucursalId);
  if (!pendiente) return null;
  const origen = dirPendiente(organizacionId, sucursalId);

  await borrarCartaBot(organizacionId, sucursalId);

  if (pendiente.tipo === "PDF") {
    await fs.copyFile(
      path.join(origen, "carta.pdf"),
      rutaPdfCartaBot(organizacionId, sucursalId)
    );
    await descartarCartaPendiente(organizacionId, sucursalId);
    return { menuPdfUrl: `/operacion/menu-pdf/${sucursalId}`, menuFotos: null };
  }

  const destino = dirFotosCartaBot(organizacionId, sucursalId);
  await fs.mkdir(destino, { recursive: true });
  for (const foto of pendiente.archivos) {
    await fs.copyFile(path.join(origen, foto.archivo), path.join(destino, foto.archivo));
  }
  await descartarCartaPendiente(organizacionId, sucursalId);
  return { menuPdfUrl: null, menuFotos: pendiente.archivos };
}

export async function borrarCartaBot(
  organizacionId: string,
  sucursalId: string
): Promise<void> {
  await Promise.all([
    borrarSiExiste(rutaPdfCartaBot(organizacionId, sucursalId)),
    borrarSiExiste(dirFotosCartaBot(organizacionId, sucursalId))
  ]);
}

/** Lista de fotos guardadas en `sucursal.menu_fotos_json` (tolerante a datos viejos o vacíos). */
export function fotosCartaDesdeJson(valor: unknown): readonly ArchivoCarta[] {
  if (!Array.isArray(valor)) return [];
  return valor
    .map((v) => {
      if (!v || typeof v !== "object") return null;
      const r = v as Record<string, unknown>;
      const archivo = typeof r["archivo"] === "string" ? r["archivo"] : "";
      const mimeType = typeof r["mimeType"] === "string" ? r["mimeType"] : "";
      if (!/^foto-\d+\.(png|jpg|webp)$/.test(archivo)) return null;
      return { archivo, mimeType };
    })
    .filter((v): v is ArchivoCarta => v !== null);
}

export function sucursalTieneCartaParaBot(sucursal: {
  readonly menu_pdf_url: string | null;
  readonly menu_fotos_json?: unknown;
}): boolean {
  return (
    Boolean(sucursal.menu_pdf_url) ||
    fotosCartaDesdeJson(sucursal.menu_fotos_json).length > 0
  );
}

export async function leerFotoCartaBot(
  organizacionId: string,
  sucursalId: string,
  archivo: string
): Promise<Buffer | null> {
  if (!/^foto-\d+\.(png|jpg|webp)$/.test(archivo)) return null;
  try {
    return await fs.readFile(
      path.join(dirFotosCartaBot(organizacionId, sucursalId), archivo)
    );
  } catch {
    return null;
  }
}

/** El PDF guardado para el bot existe de verdad en el servidor (los datos viejos pueden apuntar a un archivo que ya no está). */
export async function existePdfCartaBot(
  organizacionId: string,
  sucursalId: string
): Promise<boolean> {
  try {
    await fs.access(rutaPdfCartaBot(organizacionId, sucursalId));
    return true;
  } catch {
    return false;
  }
}

export async function leerPdfCartaBot(
  organizacionId: string,
  sucursalId: string
): Promise<Buffer | null> {
  try {
    return await fs.readFile(rutaPdfCartaBot(organizacionId, sucursalId));
  } catch {
    return null;
  }
}
