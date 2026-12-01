import { sanitizarRespuestaHumana, type NivelEmojisBot } from "@voxly/logica";
import type { EvolutionWhatsAppProvider } from "@voxly/apis";
import { getPrismaClient } from "./prisma.js";
import { emitBranchRealtimeEvent } from "./realtime.js";

/**
 * Envía una notificación automática de estado al WhatsApp del cliente (cero emojis y tono natural),
 * persiste la burbuja en `MensajeConversacion` y actualiza en vivo el Monitor de Chats (`/dashboard/chats`).
 */
export async function sendOrderOrReservationWhatsAppNotification(input: {
  readonly whatsappProvider: EvolutionWhatsAppProvider;
  readonly organizacionId: string;
  readonly sucursalId: string;
  readonly clienteId?: string | null;
  readonly telefonoCliente: string;
  readonly rawMessage: string;
  readonly categoriaNotificacion?: "PEDIDO" | "RESERVA" | "PUENTE_VOZ";
}): Promise<{ readonly sent: boolean; readonly text: string }> {
  const prisma = getPrismaClient();

  const sucursal = await prisma.sucursal.findFirst({
    where: {
      id: input.sucursalId,
      organizacion_id: input.organizacionId
    },
    include: {
      organizacion: {
        select: {
          activo: true,
          nivel_emojis: true
        }
      }
    }
  });

  if (!sucursal || !sucursal.activo || !sucursal.organizacion.activo) {
    return { sent: false, text: "" };
  }

  if (
    input.categoriaNotificacion === "PEDIDO" &&
    !sucursal.notif_whatsapp_pedidos
  ) {
    return { sent: false, text: "" };
  }
  if (
    input.categoriaNotificacion === "RESERVA" &&
    !sucursal.notif_whatsapp_reservas
  ) {
    return { sent: false, text: "" };
  }

  const nivelEmojis = (sucursal.organizacion.nivel_emojis ??
    "NINGUNO") as NivelEmojisBot;
  const cleanText = sanitizarRespuestaHumana(input.rawMessage, nivelEmojis);

  // Asegurar cliente y conversación para reflejar la notificación en /dashboard/chats
  const cleanPhone = input.telefonoCliente.trim();
  if (!cleanPhone) {
    return { sent: false, text: cleanText };
  }

  let clienteId = input.clienteId ?? null;
  if (!clienteId) {
    const existingCliente = await prisma.cliente.findUnique({
      where: {
        organizacion_id_telefono: {
          organizacion_id: input.organizacionId,
          telefono: cleanPhone
        }
      }
    });
    if (existingCliente) {
      clienteId = existingCliente.id;
    } else {
      const createdCliente = await prisma.cliente.create({
        data: {
          organizacion_id: input.organizacionId,
          telefono: cleanPhone
        }
      });
      clienteId = createdCliente.id;
    }
  }

  let conversacion = await prisma.conversacion.findFirst({
    where: {
      organizacion_id: input.organizacionId,
      sucursal_id: input.sucursalId,
      cliente_id: clienteId,
      canal: "WHATSAPP"
    },
    orderBy: { ultimo_mensaje_at: "desc" }
  });

  if (!conversacion) {
    conversacion = await prisma.conversacion.create({
      data: {
        organizacion_id: input.organizacionId,
        sucursal_id: input.sucursalId,
        cliente_id: clienteId,
        canal: "WHATSAPP",
        whatsapp_jid: `${cleanPhone.replace(/[^0-9]/g, "")}@s.whatsapp.net`,
        ultimo_mensaje_at: new Date()
      }
    });
  } else {
    await prisma.conversacion.update({
      where: { id: conversacion.id },
      data: { ultimo_mensaje_at: new Date() }
    });
  }

  let delivered = false;
  if (sucursal.whatsapp_conectado && sucursal.evolution_instance) {
    const sendRes = await input.whatsappProvider.sendText(
      sucursal.evolution_instance,
      cleanPhone,
      cleanText
    );
    delivered = sendRes.deliveredToGateway;
  }

  const savedMsg = await prisma.mensajeConversacion.create({
    data: {
      organizacion_id: input.organizacionId,
      sucursal_id: input.sucursalId,
      conversacion_id: conversacion.id,
      direccion: "SALIENTE_IA",
      tipo: "TEXTO",
      contenido_texto: cleanText
    }
  });

  emitBranchRealtimeEvent({
    event: "chat:mensaje_nuevo",
    organizacionId: input.organizacionId,
    sucursalId: input.sucursalId,
    data: {
      conversacionId: conversacion.id,
      mensaje: {
        id: savedMsg.id,
        direccion: savedMsg.direccion,
        tipo: savedMsg.tipo,
        contenidoTexto: savedMsg.contenido_texto,
        transcripcion: savedMsg.transcripcion,
        mediaUrl: savedMsg.media_url,
        lat: savedMsg.lat,
        lng: savedMsg.lng,
        createdAt: savedMsg.createdAt.toISOString()
      }
    }
  });

  return { sent: delivered, text: cleanText };
}
