/**
 * Envío por WhatsApp de la carta guardada para el bot (PDF o fotos).
 * Los archivos se leen del servidor y se mandan en base64: Evolution no puede descargar
 * rutas internas protegidas por sesión como /operacion/menu-pdf/:id.
 */
import type { WhatsAppProvider } from "@voxly/apis";
import {
  fotosCartaDesdeJson,
  leerFotoCartaBot,
  leerPdfCartaBot
} from "./archivos-restaurante.js";

export interface SucursalCartaBot {
  readonly id: string;
  readonly nombre: string;
  readonly menu_pdf_url: string | null;
  readonly menu_fotos_json?: unknown;
  readonly whatsapp_conectado: boolean;
  readonly evolution_instance: string | null;
}

export interface ResultadoEnvioCarta {
  /** La sucursal tiene una carta guardada para el bot. */
  readonly disponible: boolean;
  readonly tipo: "PDF" | "FOTOS" | null;
  readonly cantidad: number;
  /** Texto para el historial del chat (por ejemplo "Carta_La_Cabrera.pdf" o "Carta (3 fotos)"). */
  readonly etiqueta: string;
  /** Ruta interna para ver el archivo desde el panel. */
  readonly mediaUrl: string | null;
  /** Se entregó al gateway de WhatsApp (false si la sucursal no está conectada). */
  readonly entregado: boolean;
}

function nombreArchivoSeguro(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 60);
}

export async function enviarCartaGuardadaPorWhatsapp(
  provider: Pick<WhatsAppProvider, "sendDocument" | "sendImage">,
  opciones: {
    readonly organizacionId: string;
    readonly organizacionNombre: string;
    readonly sucursal: SucursalCartaBot;
    readonly telefono: string;
  }
): Promise<ResultadoEnvioCarta> {
  const { sucursal } = opciones;
  const conectado = Boolean(sucursal.whatsapp_conectado && sucursal.evolution_instance);
  const caption = `Carta de ${opciones.organizacionNombre} - ${sucursal.nombre}`;

  if (sucursal.menu_pdf_url) {
    const pdf = await leerPdfCartaBot(opciones.organizacionId, sucursal.id);
    if (pdf) {
      const fileName = `Carta_${nombreArchivoSeguro(
        `${opciones.organizacionNombre} ${sucursal.nombre}`
      )}.pdf`;
      let entregado = false;
      if (conectado && sucursal.evolution_instance) {
        const res = await provider.sendDocument(
          sucursal.evolution_instance,
          opciones.telefono,
          pdf.toString("base64"),
          fileName,
          caption
        );
        entregado = res.deliveredToGateway;
      }
      return {
        disponible: true,
        tipo: "PDF",
        cantidad: 1,
        etiqueta: fileName,
        mediaUrl: `/operacion/menu-pdf/${sucursal.id}`,
        entregado
      };
    }
  }

  const fotos = fotosCartaDesdeJson(sucursal.menu_fotos_json);
  if (fotos.length > 0) {
    let enviadas = 0;
    let entregado = false;
    for (const [i, foto] of fotos.entries()) {
      const contenido = await leerFotoCartaBot(
        opciones.organizacionId,
        sucursal.id,
        foto.archivo
      );
      if (!contenido) continue;
      enviadas += 1;
      if (conectado && sucursal.evolution_instance) {
        const res = await provider.sendImage(
          sucursal.evolution_instance,
          opciones.telefono,
          contenido.toString("base64"),
          foto.mimeType,
          foto.archivo,
          i === 0 ? caption : undefined
        );
        entregado = entregado || res.deliveredToGateway;
      }
    }
    if (enviadas > 0) {
      return {
        disponible: true,
        tipo: "FOTOS",
        cantidad: enviadas,
        etiqueta: enviadas === 1 ? "Carta (1 foto)" : `Carta (${enviadas} fotos)`,
        mediaUrl: `/operacion/menu-fotos/${sucursal.id}/${fotos[0]?.archivo ?? ""}`,
        entregado
      };
    }
  }

  return {
    disponible: false,
    tipo: null,
    cantidad: 0,
    etiqueta: "",
    mediaUrl: null,
    entregado: false
  };
}
