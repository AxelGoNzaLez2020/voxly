/**
 * @voxly/apis — Adaptador Privado OpenAI para Extracción Estructurada de Cartas / Menús (100% SERVER-SIDE ONLY).
 * Recibe un PDF, una o varias fotos (JPG/PNG/WebP) o texto/CSV y extrae platos, bebidas, postres,
 * aderezos y extras con categoría, precio en Gs., modificadores y flag `confianza_baja`.
 * Jamás expone OPENAI_API_KEY, headers ni errores crudos fuera de /apis.
 */

export interface ModificadorExtraidoIA {
  readonly nombre: string;
  readonly precio_extra: number;
  readonly obligatorio: boolean;
}

export interface PlatoExtraidoIA {
  readonly categoria: string;
  readonly nombre: string;
  readonly descripcion: string;
  readonly precio_venta: number;
  readonly costo_insumo: number;
  readonly modificadores: readonly ModificadorExtraidoIA[];
  readonly confianza_baja: boolean;
}

export interface MenuExtractionFile {
  readonly fileName: string;
  readonly mimeType: string;
  /** Base64 puro o data URL. */
  readonly base64: string;
}

export interface MenuExtractionRequest {
  readonly fileName: string;
  readonly mimeType: string;
  readonly fileBase64?: string;
  readonly rawTextOrCsv?: string;
  /** Varias fotos de la carta (o un PDF) en una sola lectura. */
  readonly archivos?: readonly MenuExtractionFile[];
}

export interface MenuExtractionResult {
  readonly ok: boolean;
  readonly usedOpenAI: boolean;
  readonly warningMessage: string | null;
  readonly platos: readonly PlatoExtraidoIA[];
}

const PORCENTAJE_COSTO_SUGERIDO = 0.35;

function costoSugerido(precio: number): number {
  return Math.round((precio * PORCENTAJE_COSTO_SUGERIDO) / 100) * 100;
}

/** "45.000", "Gs. 45.000", "45 mil", "₲45000" → 45000. Devuelve 0 si no hay número. */
export function parsearPrecioGuaranies(raw: string): number {
  const texto = raw.toLowerCase().trim();
  const esMil = /\d\s*mil\b/.test(texto);
  const digitos = Number(texto.replace(/[^0-9]/g, ""));
  if (!Number.isFinite(digitos) || digitos <= 0) return 0;
  return esMil ? digitos * 1000 : digitos;
}

function esCsvEstructurado(lineas: readonly string[]): boolean {
  if (lineas.length === 0) return false;
  const primera = lineas[0]?.toLowerCase() ?? "";
  if (primera.startsWith("categoria") || primera.startsWith("nombre")) return true;
  const conColumnas = lineas.filter(
    (l) => l.split(";").length >= 3 || l.split(",").length >= 3
  ).length;
  return conColumnas >= Math.ceil(lineas.length * 0.6);
}

const PATRON_LINEA_CON_PRECIO =
  /^(.+?)[\s.\-–—:|]*(?:gs\.?|₲)?\s*(\d{1,3}(?:[.\s]\d{3})+|\d+(?:\s*mil)?)\s*(?:gs\.?)?$/i;

/** Lectura local de CSV ("categoria;nombre;precio;descripcion") o de líneas "Plato - Gs. 45.000". */
export function parsearCartaEnTexto(rawText: string): PlatoExtraidoIA[] {
  const lineas = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const platos: PlatoExtraidoIA[] = [];

  if (esCsvEstructurado(lineas)) {
    for (const linea of lineas) {
      const minus = linea.toLowerCase();
      if (minus.startsWith("categoria") || minus.startsWith("nombre")) continue;
      const partes = linea.includes(";") ? linea.split(";") : linea.split(",");
      if (partes.length < 2) continue;
      const tresColumnas = partes.length >= 3;
      const categoria = tresColumnas ? partes[0]?.trim() || "General" : "General";
      const nombre = (tresColumnas ? partes[1] : partes[0])?.trim() ?? "";
      const precio = parsearPrecioGuaranies(
        (tresColumnas ? partes[2] : partes[1]) ?? ""
      );
      if (!nombre) continue;
      platos.push({
        categoria,
        nombre,
        descripcion: partes[3]?.trim() ?? "",
        precio_venta: precio,
        costo_insumo: costoSugerido(precio),
        modificadores: [],
        confianza_baja: precio <= 0
      });
    }
    return platos;
  }

  let categoriaActual = "General";
  for (const linea of lineas) {
    const match = PATRON_LINEA_CON_PRECIO.exec(linea);
    if (!match) {
      // Una línea sin precio y corta se toma como título de categoría ("BEBIDAS", "Postres:")
      if (linea.length <= 40) categoriaActual = linea.replace(/[:\-–—]+$/, "").trim();
      continue;
    }
    const nombre = (match[1] ?? "").replace(/[\s.\-–—:|]+$/, "").trim();
    const precio = parsearPrecioGuaranies(match[2] ?? "");
    if (!nombre) continue;
    platos.push({
      categoria: categoriaActual,
      nombre,
      descripcion: "",
      precio_venta: precio,
      costo_insumo: costoSugerido(precio),
      modificadores: [],
      confianza_baja: precio <= 0
    });
  }
  return platos;
}

function buildSmartFallbackExtraction(fileName: string): PlatoExtraidoIA[] {
  const cleanName = fileName.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ");
  return [
    {
      categoria: "Hamburguesas y lomitos",
      nombre: "Hamburguesa Doble Smash Cheddar",
      descripcion: `Doble medallón 120g, cheddar fundido y panceta (${cleanName})`,
      precio_venta: 48000,
      costo_insumo: 18500,
      modificadores: [
        { nombre: "Extra cheddar", precio_extra: 6000, obligatorio: false },
        { nombre: "Sin cebolla", precio_extra: 0, obligatorio: false }
      ],
      confianza_baja: false
    },
    {
      categoria: "Parrilla",
      nombre: "Bife de Chorizo 400g",
      descripcion: "Corte a las brasas con mandioca o papas fritas",
      precio_venta: 95000,
      costo_insumo: 42000,
      modificadores: [
        { nombre: "Punto jugoso", precio_extra: 0, obligatorio: false },
        { nombre: "Bien cocido", precio_extra: 0, obligatorio: false }
      ],
      confianza_baja: true
    },
    {
      categoria: "Jugos y licuados",
      nombre: "Jugo de naranja natural",
      descripcion: "Exprimido en el momento",
      precio_venta: 15000,
      costo_insumo: 5000,
      modificadores: [],
      confianza_baja: false
    },
    {
      categoria: "Bebidas sin alcohol",
      nombre: "Gaseosa 500 ml",
      descripcion: "",
      precio_venta: 12000,
      costo_insumo: 5000,
      modificadores: [],
      confianza_baja: false
    },
    {
      categoria: "Aderezos y salsas",
      nombre: "Chimichurri de la casa",
      descripcion: "",
      precio_venta: 3000,
      costo_insumo: 1000,
      modificadores: [],
      confianza_baja: false
    }
  ];
}

const SYSTEM_PROMPT_CARTA = [
  "Sos un extractor experto de cartas de restaurantes de Paraguay. La moneda es el guaraní (PYG), sin decimales.",
  "Extraé TODOS los productos que se venden en la carta, no solo las comidas: entradas, platos principales, parrilla, hamburguesas, lomitos, pizzas, pastas, ensaladas, minutas, guarniciones, menú infantil, combos y promociones, postres, bebidas sin alcohol, jugos y licuados, cervezas, vinos, tragos, cafetería, aderezos y salsas, y extras.",
  "Reglas:",
  "1. precio_venta es un entero en guaraníes: '45.000' → 45000, 'Gs. 45.000' → 45000, '45 mil' → 45000. Si la carta escribe precios abreviados en miles (por ejemplo '45' junto a platos de restaurante), convertí a 45000 y marcá confianza_baja = true. Si no se ve el precio, poné 0 y confianza_baja = true.",
  "2. Si un producto tiene tamaños o presentaciones con precios distintos (chica/mediana/grande, 500 ml/1 litro, porción/media porción, copa/botella), creá un producto por cada tamaño con el tamaño entre paréntesis en el nombre, por ejemplo 'Pizza Muzzarella (Grande)'.",
  "3. Aderezos y salsas: si se venden aparte con su propio precio, van como productos en la categoría 'Aderezos y salsas'. Si vienen incluidos o a elección con un plato ('con salsa a elección: criolla o chimichurri'), van como modificadores de ese plato con precio_extra 0. Los agregados con costo ('+ queso Gs. 5.000', 'extra panceta 8.000') van como modificadores con su precio_extra.",
  "4. Usá los nombres de categoría de la carta si existen; si no, usá una de las categorías de la lista anterior.",
  "5. No inventes productos, precios ni descripciones. descripcion es el texto de la carta o '' si no hay. Corregí solo mayúsculas evidentes.",
  "6. Ignorá títulos decorativos, direcciones, teléfonos, horarios, redes sociales y textos legales.",
  "7. obligatorio = true solo si el cliente debe elegir una opción para poder pedir (por ejemplo el punto de la carne o el sabor de una empanada)."
].join("\n");

const ESQUEMA_CARTA = {
  type: "object",
  additionalProperties: false,
  required: ["platos"],
  properties: {
    platos: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: [
          "categoria",
          "nombre",
          "descripcion",
          "precio_venta",
          "modificadores",
          "confianza_baja"
        ],
        properties: {
          categoria: { type: "string" },
          nombre: { type: "string" },
          descripcion: { type: "string" },
          precio_venta: { type: "integer" },
          confianza_baja: { type: "boolean" },
          modificadores: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["nombre", "precio_extra", "obligatorio"],
              properties: {
                nombre: { type: "string" },
                precio_extra: { type: "integer" },
                obligatorio: { type: "boolean" }
              }
            }
          }
        }
      }
    }
  }
} as const;

function aDataUrl(base64: string, mimeType: string): string {
  return base64.startsWith("data:") ? base64 : `data:${mimeType};base64,${base64}`;
}

function esPdf(file: { fileName: string; mimeType: string }): boolean {
  return (
    file.mimeType === "application/pdf" ||
    file.fileName.toLowerCase().endsWith(".pdf")
  );
}

function esImagen(file: { fileName: string; mimeType: string }): boolean {
  return (
    file.mimeType.startsWith("image/") ||
    /\.(png|jpe?g|webp)$/i.test(file.fileName)
  );
}

function normalizarPlatoModelo(raw: unknown): PlatoExtraidoIA | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const nombre = typeof r["nombre"] === "string" ? r["nombre"].trim() : "";
  if (!nombre) return null;
  const precio =
    typeof r["precio_venta"] === "number" && Number.isFinite(r["precio_venta"])
      ? Math.max(0, Math.round(r["precio_venta"]))
      : 0;
  const mods = Array.isArray(r["modificadores"]) ? r["modificadores"] : [];
  return {
    categoria:
      typeof r["categoria"] === "string" && r["categoria"].trim()
        ? r["categoria"].trim()
        : "General",
    nombre,
    descripcion:
      typeof r["descripcion"] === "string" ? r["descripcion"].trim() : "",
    precio_venta: precio,
    costo_insumo: costoSugerido(precio),
    confianza_baja: Boolean(r["confianza_baja"]) || precio <= 0,
    modificadores: mods
      .map((m) => {
        if (!m || typeof m !== "object") return null;
        const mm = m as Record<string, unknown>;
        const nombreMod =
          typeof mm["nombre"] === "string" ? mm["nombre"].trim() : "";
        if (!nombreMod) return null;
        return {
          nombre: nombreMod,
          precio_extra:
            typeof mm["precio_extra"] === "number" &&
            Number.isFinite(mm["precio_extra"])
              ? Math.max(0, Math.round(mm["precio_extra"]))
              : 0,
          obligatorio: Boolean(mm["obligatorio"])
        };
      })
      .filter((m): m is ModificadorExtraidoIA => m !== null)
  };
}

const AVISO_NO_SE_PUDO_LEER =
  "No pudimos leer la carta en este momento. Probá de nuevo, con un PDF o fotos más nítidas, o cargá los platos a mano.";

export class OpenAIMenuExtractorClient {
  private readonly apiKey: string;
  private readonly timeoutMs: number;
  private readonly model: string;

  public constructor(config: {
    readonly apiKey: string;
    readonly timeoutMs?: number;
    readonly model?: string;
  }) {
    this.apiKey = config.apiKey.trim();
    this.timeoutMs = config.timeoutMs ?? 150_000;
    this.model = config.model ?? "gpt-4o-mini";
  }

  private hasRealOpenAiKey(): boolean {
    return (
      this.apiKey.startsWith("sk-") &&
      !this.apiKey.includes("placeholder") &&
      !this.apiKey.includes("REEMPLAZAR") &&
      this.apiKey.length > 25
    );
  }

  public async extractMenuFromUpload(
    request: MenuExtractionRequest
  ): Promise<MenuExtractionResult> {
    const archivos: MenuExtractionFile[] = [
      ...(request.archivos ?? []),
      ...(request.fileBase64
        ? [
            {
              fileName: request.fileName,
              mimeType: request.mimeType,
              base64: request.fileBase64
            }
          ]
        : [])
    ].filter((f) => f.base64.length > 0 && (esPdf(f) || esImagen(f)));

    const texto = request.rawTextOrCsv?.trim() ?? "";

    // 1. CSV estructurado: se lee localmente, sin gastar IA
    if (archivos.length === 0 && texto) {
      const lineas = texto.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      if (esCsvEstructurado(lineas) || !this.hasRealOpenAiKey()) {
        const locales = parsearCartaEnTexto(texto);
        if (locales.length > 0) {
          return { ok: true, usedOpenAI: false, warningMessage: null, platos: locales };
        }
      }
    }

    if (archivos.length === 0 && !texto) {
      return {
        ok: false,
        usedOpenAI: false,
        warningMessage: "Subí un PDF, fotos de la carta o pegá el texto del menú.",
        platos: []
      };
    }

    // 2. Entorno de desarrollo sin clave real: extracción de ejemplo claramente marcada
    if (!this.hasRealOpenAiKey()) {
      return {
        ok: true,
        usedOpenAI: false,
        warningMessage:
          "Modo de prueba: no hay una clave de OpenAI configurada, así que se cargaron platos de ejemplo. Revisalos antes de importar.",
        platos: buildSmartFallbackExtraction(request.fileName)
      };
    }

    // 3. Lectura real con OpenAI (PDF como archivo, fotos como imágenes, texto libre)
    const userContent: Array<Record<string, unknown>> = [
      {
        type: "text",
        text:
          archivos.length > 1
            ? `Extraé la carta completa de estas ${archivos.length} imágenes (son páginas de la misma carta).`
            : "Extraé la carta completa de este archivo."
      }
    ];
    if (texto) {
      userContent.push({ type: "text", text: `Texto de la carta:\n${texto.slice(0, 40_000)}` });
    }
    for (const archivo of archivos) {
      if (esPdf(archivo)) {
        userContent.push({
          type: "file",
          file: {
            filename: archivo.fileName.toLowerCase().endsWith(".pdf")
              ? archivo.fileName
              : `${archivo.fileName}.pdf`,
            file_data: aDataUrl(archivo.base64, "application/pdf")
          }
        });
      } else {
        userContent.push({
          type: "image_url",
          image_url: { url: aDataUrl(archivo.base64, archivo.mimeType), detail: "high" }
        });
      }
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.apiKey}`
        },
        body: JSON.stringify({
          model: this.model,
          temperature: 0,
          max_completion_tokens: 16_000,
          response_format: {
            type: "json_schema",
            json_schema: { name: "carta_restaurante", strict: true, schema: ESQUEMA_CARTA }
          },
          messages: [
            { role: "system", content: SYSTEM_PROMPT_CARTA },
            { role: "user", content: userContent }
          ]
        })
      });

      if (!response.ok) {
        return { ok: false, usedOpenAI: false, warningMessage: AVISO_NO_SE_PUDO_LEER, platos: [] };
      }

      const json = (await response.json()) as {
        choices?: Array<{
          finish_reason?: string;
          message?: { content?: string | null; refusal?: string | null };
        }>;
      };
      const choice = json.choices?.[0];
      if (choice?.finish_reason === "length") {
        return {
          ok: false,
          usedOpenAI: true,
          warningMessage:
            "La carta es muy larga para leerla de una vez. Subila en partes (por ejemplo, de a 2 o 3 páginas o fotos).",
          platos: []
        };
      }
      const content = choice?.message?.content;
      if (!content) {
        return { ok: false, usedOpenAI: true, warningMessage: AVISO_NO_SE_PUDO_LEER, platos: [] };
      }

      const parsed = JSON.parse(content) as { platos?: unknown[] };
      const platos = (Array.isArray(parsed.platos) ? parsed.platos : [])
        .map(normalizarPlatoModelo)
        .filter((p): p is PlatoExtraidoIA => p !== null);

      if (platos.length === 0) {
        return {
          ok: false,
          usedOpenAI: true,
          warningMessage:
            "No encontramos platos con precio en el archivo. Revisá que sea la carta y que se lea bien.",
          platos: []
        };
      }

      return { ok: true, usedOpenAI: true, warningMessage: null, platos };
    } catch {
      // SEGURIDAD: jamás filtramos headers, tokens ni stack traces de OpenAI
      return { ok: false, usedOpenAI: false, warningMessage: AVISO_NO_SE_PUDO_LEER, platos: [] };
    } finally {
      clearTimeout(timer);
    }
  }
}
