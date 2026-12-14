"use client";

/** Lee un archivo como base64 puro (sin el prefijo `data:...;base64,`). */
export function leerArchivoBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      resolve(result.includes(",") ? (result.split(",")[1] ?? "") : result);
    };
    reader.onerror = () => reject(reader.error ?? new Error("No se pudo leer el archivo."));
    reader.readAsDataURL(file);
  });
}

function cargarImagen(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("No se pudo abrir la imagen."));
    img.src = url;
  });
}

/**
 * Achica una foto antes de subirla (las fotos de celular pesan varios MB).
 * - formato "jpeg": para fotos de la carta (más livianas).
 * - formato "png": para logos (conserva la transparencia).
 * Si la imagen ya es chica, se sube tal cual.
 */
export async function prepararImagenParaSubir(
  file: File,
  opciones: {
    readonly maxLado: number;
    readonly formato: "jpeg" | "png";
    readonly calidad?: number;
    readonly maxBytesSinCambios?: number;
  }
): Promise<{ readonly base64: string; readonly mimeType: string }> {
  const url = URL.createObjectURL(file);
  try {
    const img = await cargarImagen(url);
    const ladoMayor = Math.max(img.naturalWidth, img.naturalHeight);
    const escala = Math.min(1, opciones.maxLado / Math.max(1, ladoMayor));
    const tipoOriginalValido = ["image/png", "image/jpeg", "image/webp"].includes(file.type);

    if (
      escala === 1 &&
      tipoOriginalValido &&
      file.size <= (opciones.maxBytesSinCambios ?? 1_500_000)
    ) {
      return { base64: await leerArchivoBase64(file), mimeType: file.type };
    }

    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * escala));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * escala));
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return { base64: await leerArchivoBase64(file), mimeType: file.type || "image/jpeg" };
    }
    if (opciones.formato === "jpeg") {
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const mimeType = opciones.formato === "png" ? "image/png" : "image/jpeg";
    const dataUrl = canvas.toDataURL(mimeType, opciones.calidad ?? 0.85);
    return { base64: dataUrl.split(",")[1] ?? "", mimeType };
  } finally {
    URL.revokeObjectURL(url);
  }
}
