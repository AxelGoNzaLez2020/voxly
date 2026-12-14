/**
 * Enlaces para abrir el chat de WhatsApp con un cliente desde el panel.
 * En computadora abre WhatsApp Web; en celular abre la app (wa.me).
 */

export function soloDigitosTelefono(telefono: string | null | undefined): string {
  return (telefono ?? "").replace(/\D/g, "");
}

function esDispositivoMovil(): boolean {
  if (typeof navigator === "undefined") return false;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
}

/**
 * Devuelve el enlace para abrir el chat, o `null` si el teléfono no tiene dígitos suficientes.
 */
export function construirEnlaceChatWhatsApp(
  telefono: string | null | undefined,
  textoInicial?: string
): string | null {
  const digitos = soloDigitosTelefono(telefono);
  if (digitos.length < 8) return null;
  const texto = textoInicial?.trim()
    ? `&text=${encodeURIComponent(textoInicial.trim())}`
    : "";
  if (esDispositivoMovil()) {
    return `https://wa.me/${digitos}${texto ? `?${texto.slice(1)}` : ""}`;
  }
  return `https://web.whatsapp.com/send?phone=${digitos}${texto}`;
}

export const AYUDA_ENLACE_WHATSAPP =
  "Se abre en el WhatsApp de este equipo. Para ver la misma conversación que atendió el bot, usá el número vinculado a la sucursal (o el de la caja).";
