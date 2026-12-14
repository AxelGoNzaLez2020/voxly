"use client";

import React, {
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState
} from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  CATEGORIAS_CARTA_SUGERIDAS,
  formatGuaranies,
  normalizarNombrePlato
} from "@voxly/logica";
import { ChoiceDialog } from "../../../components/ChoiceDialog";
import { GuaraniesAmountInput } from "../../../components/GuaraniesAmountInput";
import { TenantNavSidebar } from "../../../components/TenantNavSidebar";
import { leerArchivoBase64, prepararImagenParaSubir } from "../../../lib/imagenes";
import { resolverUrlArchivo } from "../../../lib/panel-session";
import { API_BASE_URL } from "../../../lib/session";

interface ModificadorDto {
  readonly id?: string;
  readonly nombre: string;
  readonly precioExtra: number;
  readonly obligatorio: boolean;
  readonly disponible: boolean;
}

interface ProductoDto {
  readonly id: string;
  readonly nombre: string;
  readonly descripcion: string | null;
  readonly categoria: string;
  readonly precioGs: number;
  readonly costoInsumoGs: number;
  readonly disponible: boolean;
  readonly imagenUrl: string | null;
  readonly modificadores: readonly ModificadorDto[];
}

interface CartaBotDto {
  readonly tipo: "PDF" | "FOTOS";
  readonly cantidad: number;
  readonly urls: readonly string[];
}

interface BranchOption {
  readonly id: string;
  readonly nombre: string;
  readonly ciudad: string | null;
  readonly codigoAcceso: string | null;
  readonly menuPdfUrl: string | null;
  readonly cartaBot?: CartaBotDto | null;
}

type ModoImportacion = "REEMPLAZAR" | "SUMAR_ACTUALIZAR";

interface ArchivoCartaLocal {
  readonly nombre: string;
  readonly mimeType: string;
  readonly base64: string;
}

type DialogoCatalogo =
  | {
      readonly tipo: "modo";
      readonly siguiente: "leer" | "confirmar" | "nada";
    }
  | { readonly tipo: "carta-bot" }
  | { readonly tipo: "eliminar"; readonly producto: ProductoDto }
  | { readonly tipo: "quitar-carta-bot" };

const MAX_FOTOS_CARTA = 8;
const MAX_PDF_BYTES = 15 * 1024 * 1024;

interface EditableImportDish {
  nombre: string;
  descripcion: string;
  categoria: string;
  precio_gs: number;
  costo_insumo_gs: number;
  confianza_baja: boolean;
  modificadores: {
    nombre: string;
    precio_extra: number;
    obligatorio: boolean;
  }[];
}

function PlusSvgIcon() {
  return (
    <svg
      className="h-4 w-4"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <line x1="12" y1="5" x2="12" y2="19" />
      <line x1="5" y1="12" x2="19" y2="12" />
    </svg>
  );
}

function SparkleSvgIcon() {
  return (
    <svg
      className="h-4 w-4"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
    </svg>
  );
}

function CopySvgIcon() {
  return (
    <svg
      className="h-4 w-4"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </svg>
  );
}

function MenuCatalogContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const sucursalIdQuery = searchParams.get("sucursalId") ?? "";

  const [selectedSucursalId, setSelectedSucursalId] =
    useState<string>(sucursalIdQuery);
  const [branchInfo, setBranchInfo] = useState<BranchOption | null>(null);
  const [sucursales, setSucursales] = useState<BranchOption[]>([]);
  const [productos, setProductos] = useState<ProductoDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [selectedCategory, setSelectedCategory] = useState<string>("TODAS");
  const [searchTerm, setSearchTerm] = useState<string>("");

  // Modal de creación / edición manual de plato
  const [showProductModal, setShowProductModal] = useState(false);
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [productForm, setProductForm] = useState<{
    nombre: string;
    descripcion: string;
    categoria: string;
    precio_gs: number;
    costo_insumo_gs: number;
    disponible: boolean;
    modificadores: {
      nombre: string;
      precio_extra: number;
      obligatorio: boolean;
      disponible: boolean;
    }[];
  }>({
    nombre: "",
    descripcion: "",
    categoria: "Platos Principales",
    precio_gs: 45000,
    costo_insumo_gs: 18000,
    disponible: true,
    modificadores: []
  });

  // Panel de Importador IA con tabla de revisión editable
  const [showAiImporter, setShowAiImporter] = useState(false);
  const [importArchivos, setImportArchivos] = useState<ArchivoCartaLocal[]>([]);
  const [importRawText, setImportRawText] = useState<string>("");
  const [preparandoArchivos, setPreparandoArchivos] = useState(false);
  const [modoImportacion, setModoImportacion] =
    useState<ModoImportacion | null>(null);
  const [extractingAi, setExtractingAi] = useState(false);
  const [confirmingImport, setConfirmingImport] = useState(false);
  const [previewDishes, setPreviewDishes] = useState<EditableImportDish[]>([]);
  const [previewSummary, setPreviewSummary] = useState<string | null>(null);
  const [cartaPendiente, setCartaPendiente] = useState<{
    tipo: "PDF" | "FOTOS";
    cantidad: number;
  } | null>(null);
  const [dialogo, setDialogo] = useState<DialogoCatalogo | null>(null);
  const [dialogoOcupado, setDialogoOcupado] = useState(false);
  const lecturaPendiente = useRef<{
    archivos: ArchivoCartaLocal[];
    texto: string;
  } | null>(null);

  // Modal de clonación de menú entre sucursales
  const [showCloneModal, setShowCloneModal] = useState(false);
  const [cloneTargetBranchId, setCloneTargetBranchId] = useState<string>("");
  const [cloneReemplazar, setCloneReemplazar] = useState<boolean>(false);

  const loadMenuCatalog = useCallback(
    async (branchId?: string) => {
      setErrorMessage(null);
      try {
        const query = branchId
          ? `?sucursalId=${encodeURIComponent(branchId)}`
          : "";
        const res = await fetch(`${API_BASE_URL}/operacion/menu${query}`, {
          credentials: "include"
        });
        if (res.status === 401) {
          router.replace("/login");
          return;
        }
        if (res.status === 403) {
          router.replace("/login?error=suspended");
          return;
        }
        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as {
            message?: string;
          };
          setErrorMessage(err.message ?? "No se pudo cargar el catálogo.");
          return;
        }
        const data = (await res.json()) as {
          sucursal: BranchOption;
          sucursales: BranchOption[];
          productos: ProductoDto[];
        };
        setBranchInfo(data.sucursal);
        setSucursales(data.sucursales);
        setSelectedSucursalId(data.sucursal.id);
        setProductos(data.productos);
      } catch {
        setErrorMessage("Error de conexión al cargar el catálogo del local.");
      } finally {
        setLoading(false);
      }
    },
    [router]
  );

  useEffect(() => {
    void loadMenuCatalog(selectedSucursalId || sucursalIdQuery || undefined);
  }, [loadMenuCatalog, selectedSucursalId, sucursalIdQuery]);

  async function handleToggleStock(prod: ProductoDto) {
    const nextDisponible = !prod.disponible;
    setProductos((prev) =>
      prev.map((p) =>
        p.id === prod.id ? { ...p, disponible: nextDisponible } : p
      )
    );
    try {
      const res = await fetch(
        `${API_BASE_URL}/operacion/menu/productos/${encodeURIComponent(
          prod.id
        )}/stock`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ disponible: nextDisponible })
        }
      );
      if (!res.ok) {
        await loadMenuCatalog(selectedSucursalId);
        return;
      }
      setStatusMessage(
        nextDisponible
          ? `${prod.nombre} vuelve a estar disponible. El bot ya lo puede ofrecer.`
          : `${prod.nombre} quedó agotado. El bot no lo va a ofrecer hasta que lo actives.`
      );
    } catch {
      await loadMenuCatalog(selectedSucursalId);
    }
  }

  function openNewProductModal() {
    setEditingProductId(null);
    setProductForm({
      nombre: "",
      descripcion: "",
      categoria: "Platos Principales",
      precio_gs: 45000,
      costo_insumo_gs: 18000,
      disponible: true,
      modificadores: [
        {
          nombre: "Extra Queso",
          precio_extra: 8000,
          obligatorio: false,
          disponible: true
        }
      ]
    });
    setShowProductModal(true);
  }

  function openEditProductModal(prod: ProductoDto) {
    setEditingProductId(prod.id);
    setProductForm({
      nombre: prod.nombre,
      descripcion: prod.descripcion ?? "",
      categoria: prod.categoria,
      precio_gs: prod.precioGs,
      costo_insumo_gs: prod.costoInsumoGs,
      disponible: prod.disponible,
      modificadores: prod.modificadores.map((m) => ({
        nombre: m.nombre,
        precio_extra: m.precioExtra,
        obligatorio: m.obligatorio,
        disponible: m.disponible
      }))
    });
    setShowProductModal(true);
  }

  async function handleSaveProduct(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedSucursalId) return;
    setErrorMessage(null);
    try {
      const url = editingProductId
        ? `${API_BASE_URL}/operacion/menu/productos/${encodeURIComponent(
            editingProductId
          )}`
        : `${API_BASE_URL}/operacion/menu/productos`;
      const method = editingProductId ? "PUT" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          sucursal_id: selectedSucursalId,
          ...productForm
        })
      });

      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as {
          message?: string;
        };
        setErrorMessage(err.message ?? "No se pudo guardar el plato.");
        return;
      }

      setShowProductModal(false);
      setStatusMessage(
        editingProductId
          ? "Plato actualizado. El bot ya usa los datos nuevos."
          : "Plato agregado a la carta. El bot ya lo puede ofrecer."
      );
      await loadMenuCatalog(selectedSucursalId);
    } catch {
      setErrorMessage("Error de red al guardar el plato.");
    }
  }

  async function handleDeleteProduct(prod: ProductoDto) {
    setErrorMessage(null);
    try {
      const res = await fetch(
        `${API_BASE_URL}/operacion/menu/productos/${encodeURIComponent(
          prod.id
        )}`,
        {
          method: "DELETE",
          credentials: "include"
        }
      );
      if (!res.ok) {
        setErrorMessage("No se pudo eliminar el plato.");
        return;
      }
      const data = (await res.json().catch(() => ({}))) as {
        archivado?: boolean;
      };
      setStatusMessage(
        data.archivado
          ? `${prod.nombre} salió de la carta. Como ya tiene ventas, se sigue viendo en tus reportes.`
          : `${prod.nombre} se eliminó de la carta.`
      );
      await loadMenuCatalog(selectedSucursalId);
    } catch {
      setErrorMessage("No se pudo eliminar el plato.");
    }
  }

  const platosActualesPorNombre = new Map(
    productos.map((p) => [normalizarNombrePlato(p.nombre), p] as const)
  );
  const cartaBot = branchInfo?.cartaBot ?? null;

  function reiniciarImportador() {
    setImportArchivos([]);
    setImportRawText("");
    setModoImportacion(null);
    setPreviewDishes([]);
    setPreviewSummary(null);
    setCartaPendiente(null);
    lecturaPendiente.current = null;
  }

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const lista = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (lista.length === 0) return;
    setErrorMessage(null);

    const textos = lista.filter((f) => /\.(csv|txt)$/i.test(f.name));
    const pdfs = lista.filter(
      (f) => f.type === "application/pdf" || /\.pdf$/i.test(f.name)
    );
    const fotos = lista.filter(
      (f) => f.type.startsWith("image/") || /\.(png|jpe?g|webp)$/i.test(f.name)
    );

    const primerTexto = textos[0];
    if (primerTexto && pdfs.length === 0 && fotos.length === 0) {
      const texto = await primerTexto.text();
      setImportArchivos([]);
      setImportRawText(texto);
      iniciarLectura([], texto);
      return;
    }
    if (pdfs.length > 1 || (pdfs.length === 1 && fotos.length > 0)) {
      setErrorMessage(
        "Subí un solo PDF, o varias fotos de la carta (no los dos juntos)."
      );
      return;
    }

    setPreparandoArchivos(true);
    try {
      const archivos: ArchivoCartaLocal[] = [];
      const pdf = pdfs[0];
      if (pdf) {
        if (pdf.size > MAX_PDF_BYTES) {
          setErrorMessage(
            "El PDF pesa más de 15 MB. Exportalo más liviano o subí fotos de las páginas."
          );
          return;
        }
        archivos.push({
          nombre: pdf.name,
          mimeType: "application/pdf",
          base64: await leerArchivoBase64(pdf)
        });
      } else {
        if (fotos.length > MAX_FOTOS_CARTA) {
          setErrorMessage(
            `Podés subir hasta ${MAX_FOTOS_CARTA} fotos de la carta a la vez.`
          );
          return;
        }
        for (const foto of fotos) {
          const preparada = await prepararImagenParaSubir(foto, {
            maxLado: 2000,
            formato: "jpeg",
            calidad: 0.85
          });
          archivos.push({
            nombre: foto.name,
            mimeType: preparada.mimeType,
            base64: preparada.base64
          });
        }
      }
      if (archivos.length === 0) {
        setErrorMessage(
          "Ese archivo no se puede leer. Usá un PDF, fotos (JPG, PNG o WebP) o un CSV."
        );
        return;
      }
      setImportArchivos(archivos);
      iniciarLectura(archivos, importRawText);
    } catch {
      setErrorMessage("No se pudo abrir el archivo. Probá con otro formato.");
    } finally {
      setPreparandoArchivos(false);
    }
  }

  /** Antes de leer: si ya hay platos cargados, pregunta si se reemplaza la carta o se suma. */
  function iniciarLectura(archivos: ArchivoCartaLocal[], texto: string) {
    if (archivos.length === 0 && !texto.trim()) {
      setErrorMessage(
        "Subí un PDF o fotos de la carta, o pegá el texto del menú."
      );
      return;
    }
    if (productos.length > 0 && modoImportacion === null) {
      lecturaPendiente.current = { archivos, texto };
      setDialogo({ tipo: "modo", siguiente: "leer" });
      return;
    }
    void leerCartaConIa(archivos, texto);
  }

  function elegirModo(
    modo: ModoImportacion,
    siguiente: "leer" | "confirmar" | "nada"
  ) {
    setModoImportacion(modo);
    setDialogo(null);
    if (siguiente === "leer") {
      const pendiente = lecturaPendiente.current;
      lecturaPendiente.current = null;
      if (pendiente) void leerCartaConIa(pendiente.archivos, pendiente.texto);
    } else if (siguiente === "confirmar") {
      if (cartaPendiente) {
        setDialogo({ tipo: "carta-bot" });
      } else {
        void handleConfirmImport(false, modo);
      }
    }
  }

  async function leerCartaConIa(archivos: ArchivoCartaLocal[], texto: string) {
    if (!selectedSucursalId) return;
    setExtractingAi(true);
    setErrorMessage(null);
    setPreviewSummary(null);
    setPreviewDishes([]);
    try {
      const res = await fetch(
        `${API_BASE_URL}/operacion/menu/import-preview`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            sucursal_id: selectedSucursalId,
            archivos: archivos.map((a) => ({
              file_name: a.nombre,
              mime_type: a.mimeType,
              base64_data: a.base64
            })),
            raw_text: texto.trim() || undefined
          })
        }
      );

      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as {
          message?: string;
        };
        setErrorMessage(
          res.status === 413
            ? "Los archivos pesan demasiado. Probá con menos fotos o un PDF más liviano."
            : (err.message ?? "No se pudo leer la carta.")
        );
        return;
      }

      const data = (await res.json()) as {
        cartaPendiente: { tipo: "PDF" | "FOTOS"; cantidad: number } | null;
        extraction: {
          ok?: boolean;
          sourceMode: string;
          warnings: string[];
          platos: {
            nombre: string;
            descripcion: string | null;
            categoria: string;
            precio_gs: number;
            costo_insumo_gs: number;
            confianza_baja: boolean;
            modificadores: {
              nombre: string;
              precio_extra: number;
              obligatorio: boolean;
            }[];
          }[];
        };
      };

      setCartaPendiente(data.cartaPendiente);
      const platos: EditableImportDish[] = data.extraction.platos.map((p) => ({
        nombre: p.nombre,
        descripcion: p.descripcion ?? "",
        categoria: p.categoria,
        precio_gs: p.precio_gs,
        costo_insumo_gs: p.costo_insumo_gs,
        confianza_baja: p.confianza_baja,
        modificadores: p.modificadores.map((m) => ({
          nombre: m.nombre,
          precio_extra: m.precio_extra,
          obligatorio: m.obligatorio
        }))
      }));

      if (platos.length === 0) {
        setErrorMessage(
          data.extraction.warnings[0] ?? "No encontramos platos en la carta."
        );
        return;
      }

      setPreviewDishes(platos);
      const dudosos = platos.filter((p) => p.confianza_baja).length;
      setPreviewSummary(
        [
          `Encontramos ${platos.length} ${platos.length === 1 ? "producto" : "productos"}.`,
          dudosos > 0
            ? `${dudosos} ${dudosos === 1 ? "tiene" : "tienen"} el precio en amarillo para que lo revises.`
            : "Revisá nombres y precios antes de guardar.",
          ...data.extraction.warnings
        ].join(" ")
      );
    } catch {
      setErrorMessage("Error de red al leer la carta.");
    } finally {
      setExtractingAi(false);
    }
  }

  /** Guardar: si falta decidir el modo, se pregunta; si se subió un PDF o fotos, se pregunta por el bot. */
  function pedirConfirmacionImportacion() {
    if (previewDishes.length === 0) return;
    if (productos.length > 0 && modoImportacion === null) {
      setDialogo({ tipo: "modo", siguiente: "confirmar" });
      return;
    }
    if (cartaPendiente) {
      setDialogo({ tipo: "carta-bot" });
      return;
    }
    void handleConfirmImport(false);
  }

  async function handleConfirmImport(
    guardarCartaParaBot: boolean,
    modoElegido?: ModoImportacion
  ) {
    if (!selectedSucursalId || previewDishes.length === 0) return;
    const modo = modoElegido ?? modoImportacion ?? "SUMAR_ACTUALIZAR";
    setConfirmingImport(true);
    setDialogoOcupado(true);
    setErrorMessage(null);
    try {
      const res = await fetch(
        `${API_BASE_URL}/operacion/menu/import-confirm`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            sucursal_id: selectedSucursalId,
            modo,
            guardar_carta_para_bot: guardarCartaParaBot,
            platos: previewDishes.map((d) => ({
              ...d,
              descripcion: d.descripcion.trim() || null
            }))
          })
        }
      );

      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as {
          message?: string;
        };
        setErrorMessage(err.message ?? "No se pudo guardar la carta.");
        return;
      }

      const data = (await res.json()) as {
        creados: number;
        actualizados: number;
        eliminados: number;
        archivados: number;
        cartaGuardada: "PDF" | "FOTOS" | null;
      };
      const partes: string[] = [];
      if (data.creados > 0) {
        partes.push(
          `${data.creados} ${data.creados === 1 ? "producto nuevo" : "productos nuevos"}`
        );
      }
      if (data.actualizados > 0) {
        partes.push(
          `${data.actualizados} ${data.actualizados === 1 ? "producto actualizado" : "productos actualizados"}`
        );
      }
      const quitados = data.eliminados + data.archivados;
      if (quitados > 0) {
        partes.push(
          `${quitados} ${quitados === 1 ? "plato anterior quitado" : "platos anteriores quitados"}`
        );
      }
      let mensaje = `Carta guardada: ${partes.join(", ") || "sin cambios"}.`;
      if (data.archivados > 0) {
        mensaje += " Los que ya tenían ventas se siguen viendo en tus reportes.";
      }
      if (data.cartaGuardada) {
        mensaje +=
          data.cartaGuardada === "PDF"
            ? " El bot va a enviar este PDF cuando un cliente pida el menú."
            : " El bot va a enviar estas fotos cuando un cliente pida el menú.";
      }
      setStatusMessage(mensaje);
      setDialogo(null);
      reiniciarImportador();
      setShowAiImporter(false);
      await loadMenuCatalog(selectedSucursalId);
    } catch {
      setErrorMessage("Error de red al guardar la carta.");
    } finally {
      setConfirmingImport(false);
      setDialogoOcupado(false);
    }
  }

  async function handleQuitarCartaBot() {
    if (!selectedSucursalId) return;
    setDialogoOcupado(true);
    try {
      const res = await fetch(
        `${API_BASE_URL}/operacion/menu/carta-bot?sucursalId=${encodeURIComponent(
          selectedSucursalId
        )}`,
        { method: "DELETE", credentials: "include" }
      );
      if (!res.ok) {
        setErrorMessage("No se pudo quitar la carta del bot.");
        return;
      }
      setStatusMessage(
        "Listo. Cuando pidan el menú, el bot va a contar los platos por mensaje."
      );
      await loadMenuCatalog(selectedSucursalId);
    } catch {
      setErrorMessage("Error de red al quitar la carta del bot.");
    } finally {
      setDialogoOcupado(false);
      setDialogo(null);
    }
  }

  async function handleCloneMenu(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedSucursalId || !cloneTargetBranchId) return;
    setErrorMessage(null);
    try {
      const res = await fetch(`${API_BASE_URL}/operacion/menu/clone`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          source_sucursal_id: selectedSucursalId,
          target_sucursal_id: cloneTargetBranchId,
          reemplazar_destino: cloneReemplazar
        })
      });

      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as {
          message?: string;
        };
        setErrorMessage(
          err.message ?? "No se pudo clonar el menú hacia la sucursal destino."
        );
        return;
      }

      const data = (await res.json()) as { clonedCount: number };
      setShowCloneModal(false);
      setStatusMessage(
        `Menú clonado con éxito (${data.clonedCount} platos copiados con sus modificadores y costos).`
      );
    } catch {
      setErrorMessage("Error de red al clonar el menú.");
    }
  }

  const categories = [
    "TODAS",
    ...Array.from(new Set(productos.map((p) => p.categoria)))
  ];

  const filteredProducts = productos.filter((p) => {
    const matchesCat =
      selectedCategory === "TODAS" || p.categoria === selectedCategory;
    const matchesSearch =
      !searchTerm.trim() ||
      p.nombre.toLowerCase().includes(searchTerm.toLowerCase()) ||
      p.categoria.toLowerCase().includes(searchTerm.toLowerCase());
    return matchesCat && matchesSearch;
  });

  return (
    <TenantNavSidebar
      activePath="/dashboard/menu"
      sucursales={sucursales}
      selectedSucursalId={selectedSucursalId}
      canSwitchBranch={sucursales.length > 1}
      onSelectSucursal={(id) => setSelectedSucursalId(id)}
    >
      <div className="space-y-6">
        {/* Encabezado y Acciones Principales */}
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
              Catálogo, Costos e Importador IA
            </h1>
            <p className="mt-1 text-xs text-voxly-muted">
              Sucursal activa:{" "}
              <strong className="text-voxly-text">
                {branchInfo?.nombre ?? "Cargando..."}
              </strong>{" "}
              • Precios e insumos en Guaraníes enteros sin decimales
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => setShowAiImporter((prev) => !prev)}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#007BFF] px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-[#0069D9] active:scale-[0.98]"
            >
              <SparkleSvgIcon />
              <span>Importar Menú con IA</span>
            </button>

            {sucursales.length > 1 && (
              <button
                type="button"
                onClick={() => {
                  const other = sucursales.find(
                    (s) => s.id !== selectedSucursalId
                  );
                  setCloneTargetBranchId(other?.id ?? "");
                  setShowCloneModal(true);
                }}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-voxly-border bg-voxly-surface px-4 py-2 text-xs font-semibold text-voxly-text transition hover:border-[#007BFF]/50"
              >
                <CopySvgIcon />
                <span>Clonar a Sucursal</span>
              </button>
            )}

            <button
              type="button"
              onClick={openNewProductModal}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-[#007BFF]/45 bg-[#007BFF]/10 px-4 py-2 text-xs font-bold text-[#007BFF] transition hover:bg-[#007BFF] hover:text-white"
            >
              <PlusSvgIcon />
              <span>Nuevo Plato</span>
            </button>
          </div>
        </div>

        {/* Carta que envía el bot cuando un cliente pide el menú */}
        {branchInfo && (
          <div className="voxly-widget flex flex-col gap-3 rounded-2xl border border-voxly-border bg-voxly-surface px-4 py-3 shadow-sm sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#14B8A6]/15 text-[#0D9488]">
                <svg
                  className="h-[18px] w-[18px]"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <rect x="3" y="8" width="18" height="12" rx="3" />
                  <path d="M12 8V4" />
                  <circle cx="12" cy="3" r="1" />
                  <line x1="9" y1="13" x2="9" y2="15" />
                  <line x1="15" y1="13" x2="15" y2="15" />
                </svg>
              </span>
              <div>
                <p className="text-xs font-bold text-voxly-text">
                  Carta que envía el bot
                </p>
                <p className="text-[11px] text-voxly-muted">
                  {cartaBot
                    ? cartaBot.tipo === "PDF"
                      ? "Un PDF. Lo manda por WhatsApp cuando un cliente pide el menú, también durante una llamada."
                      : `${cartaBot.cantidad} ${cartaBot.cantidad === 1 ? "foto" : "fotos"}. Las manda por WhatsApp cuando un cliente pide el menú, también durante una llamada.`
                    : "Todavía no hay una carta guardada. Cuando pidan el menú, el bot cuenta los platos por mensaje."}
                </p>
              </div>
            </div>
            {cartaBot && (
              <div className="flex shrink-0 items-center gap-2">
                <a
                  href={resolverUrlArchivo(cartaBot.urls[0]) ?? "#"}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-lg border border-voxly-border bg-voxly-elevated px-3 py-1.5 text-xs font-semibold text-voxly-text hover:border-[#007BFF]"
                >
                  Ver
                </a>
                <button
                  type="button"
                  onClick={() => setDialogo({ tipo: "quitar-carta-bot" })}
                  className="rounded-lg px-2.5 py-1.5 text-xs font-semibold text-voxly-muted hover:text-rose-400"
                >
                  Quitar
                </button>
              </div>
            )}
          </div>
        )}

        {statusMessage && (
          <div className="voxly-widget rounded-2xl border border-[#007BFF]/40 bg-[#007BFF]/10 px-4 py-3 text-xs font-semibold text-[#007BFF]">
            {statusMessage}
          </div>
        )}

        {errorMessage && (
          <div
            role="alert"
            className="voxly-widget rounded-2xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs font-semibold text-rose-400"
          >
            {errorMessage}
          </div>
        )}

        {/* ====================================================================
            PANEL IMPORTADOR AUTOMÁTICO DE MENÚ CON IA + TABLA DE REVISIÓN
            ==================================================================== */}
        {showAiImporter && (
          <section className="voxly-widget rounded-3xl border border-[#007BFF]/45 bg-voxly-surface p-6 shadow-lg">
            <div className="flex flex-col justify-between gap-2 border-b border-voxly-border pb-4 sm:flex-row sm:items-center">
              <div>
                <h2 className="text-base font-bold text-voxly-text">
                  Importar carta con IA
                </h2>
                <p className="text-xs text-voxly-muted">
                  Subí el PDF de tu carta o fotos de cada página. La IA lee
                  comidas, bebidas, jugos, postres, aderezos y extras con sus
                  precios. Antes de guardar revisás todo en una tabla.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowAiImporter(false);
                  reiniciarImportador();
                }}
                className="self-start rounded-lg px-3 py-1 text-xs font-semibold text-voxly-muted hover:text-voxly-text"
              >
                Cerrar
              </button>
            </div>

            <div className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="rounded-2xl border border-dashed border-[#007BFF]/45 bg-voxly-elevated p-4">
                <label
                  htmlFor="archivo-carta"
                  className="block text-xs font-bold text-voxly-text"
                >
                  1. Subí tu carta
                </label>
                <p className="mt-1 text-[11px] text-voxly-muted">
                  Un PDF (hasta 15 MB) o hasta {MAX_FOTOS_CARTA} fotos (JPG, PNG
                  o WebP). También sirve un CSV.
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <label
                    className={`inline-flex min-h-[38px] cursor-pointer items-center rounded-xl bg-[#007BFF] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#0069D9] focus-within:ring-2 focus-within:ring-[#007BFF]/50 ${
                      extractingAi || preparandoArchivos
                        ? "pointer-events-none opacity-60"
                        : ""
                    }`}
                  >
                    {preparandoArchivos
                      ? "Preparando..."
                      : importArchivos.length > 0
                        ? "Cambiar archivos"
                        : "Elegir archivos"}
                    <input
                      id="archivo-carta"
                      type="file"
                      multiple
                      accept=".pdf,.png,.jpg,.jpeg,.webp,.csv,.txt,application/pdf,image/png,image/jpeg,image/webp"
                      disabled={extractingAi || preparandoArchivos}
                      onChange={(e) => void handleFileChange(e)}
                      className="sr-only"
                    />
                  </label>
                  <span
                    className={`text-xs ${
                      importArchivos.length > 0
                        ? "font-semibold text-[#007BFF]"
                        : "text-voxly-muted"
                    }`}
                  >
                    {importArchivos.length === 0
                      ? "Todavía no elegiste archivos"
                      : importArchivos[0]?.mimeType === "application/pdf"
                        ? `PDF listo: ${importArchivos[0]?.nombre ?? ""}`
                        : `${importArchivos.length} ${importArchivos.length === 1 ? "foto lista" : "fotos listas"}`}
                  </span>
                </div>
              </div>

              <div className="rounded-2xl border border-voxly-border bg-voxly-elevated p-4">
                <label
                  htmlFor="texto-carta"
                  className="block text-xs font-bold text-voxly-text"
                >
                  2. O pegá el texto de tu carta (opcional)
                </label>
                <textarea
                  id="texto-carta"
                  rows={3}
                  value={importRawText}
                  onChange={(e) => setImportRawText(e.target.value)}
                  placeholder="Ej: Bife de Chorizo 400g - Gs. 95.000&#10;Jugo de naranja - Gs. 15.000&#10;Salsa criolla - Gs. 3.000"
                  className="mt-2 w-full rounded-xl border border-voxly-border bg-voxly-surface p-2.5 text-xs text-voxly-text focus:border-[#007BFF] focus:outline-none"
                />
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <p className="text-[11px] text-voxly-muted">
                {modoImportacion === "REEMPLAZAR"
                  ? "Al guardar, este menú reemplaza a tu carta actual."
                  : modoImportacion === "SUMAR_ACTUALIZAR"
                    ? "Al guardar, se suman los productos nuevos y se actualizan los precios de los que ya tenés."
                    : productos.length > 0
                      ? `Tenés ${productos.length} ${productos.length === 1 ? "plato cargado" : "platos cargados"}: antes de leer te preguntamos qué hacer con ellos.`
                      : "Tu carta está vacía: se cargan todos los productos del menú."}
              </p>

              <button
                type="button"
                disabled={extractingAi || preparandoArchivos}
                onClick={() => iniciarLectura(importArchivos, importRawText)}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#007BFF] px-5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-[#0069D9] disabled:opacity-50"
              >
                <SparkleSvgIcon />
                <span>
                  {preparandoArchivos
                    ? "Preparando archivos..."
                    : extractingAi
                      ? "Leyendo la carta..."
                      : "Leer carta con IA"}
                </span>
              </button>
            </div>

            {extractingAi && (
              <div className="mt-4 flex items-center gap-3 rounded-2xl border border-[#007BFF]/30 bg-[#007BFF]/5 p-4 text-xs text-voxly-text">
                <span className="h-5 w-5 shrink-0 animate-spin rounded-full border-2 border-[#007BFF]/25 border-t-[#007BFF]" />
                <span>
                  Leyendo la carta con IA. Con un PDF largo o varias fotos
                  puede tardar hasta un minuto.
                </span>
              </div>
            )}

            {/* TABLA DE REVISIÓN EDITABLE */}
            {previewDishes.length > 0 && (
              <div className="mt-6 space-y-4 border-t border-voxly-border pt-5">
                <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                  <div>
                    <h3 className="text-sm font-bold text-voxly-text">
                      Revisá antes de guardar ({previewDishes.length}{" "}
                      {previewDishes.length === 1 ? "producto" : "productos"})
                    </h3>
                    {previewSummary && (
                      <p className="mt-0.5 text-xs text-voxly-muted">
                        {previewSummary}
                      </p>
                    )}
                    {productos.length > 0 && modoImportacion && (
                      <p className="mt-2 inline-flex flex-wrap items-center gap-2 rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-1.5 text-[11px] text-voxly-text">
                        <strong>
                          {modoImportacion === "REEMPLAZAR"
                            ? "Carga limpia: reemplaza tu carta actual"
                            : "Sumar y actualizar precios"}
                        </strong>
                        <button
                          type="button"
                          onClick={() =>
                            setDialogo({ tipo: "modo", siguiente: "nada" })
                          }
                          className="font-bold text-[#007BFF] hover:underline"
                        >
                          Cambiar
                        </button>
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      setPreviewDishes((prev) => [
                        ...prev,
                        {
                          nombre: "",
                          descripcion: "",
                          categoria: "Platos principales",
                          precio_gs: 0,
                          costo_insumo_gs: 0,
                          confianza_baja: true,
                          modificadores: []
                        }
                      ])
                    }
                    className="self-start rounded-xl border border-voxly-border bg-voxly-elevated px-3.5 py-1.5 text-xs font-semibold text-voxly-text hover:border-[#007BFF]"
                  >
                    + Agregar fila
                  </button>
                </div>

                <div className="overflow-x-auto rounded-2xl border border-voxly-border">
                  <table className="w-full min-w-[860px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-voxly-border bg-voxly-elevated text-[11px] font-bold uppercase tracking-wider text-voxly-muted">
                        <th className="p-3">Producto</th>
                        <th className="p-3">Categoría</th>
                        <th className="p-3">Precio de venta</th>
                        <th className="p-3">Costo de insumo</th>
                        <th className="p-3">Estado</th>
                        <th className="p-3 text-right">Acción</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-voxly-border">
                      {previewDishes.map((dish, idx) => {
                        const existente =
                          modoImportacion !== "REEMPLAZAR"
                            ? platosActualesPorNombre.get(
                                normalizarNombrePlato(dish.nombre)
                              )
                            : undefined;
                        return (
                          <tr
                            key={idx}
                            className={
                              dish.confianza_baja
                                ? "bg-amber-500/10"
                                : "bg-voxly-surface"
                            }
                          >
                            <td className="p-2.5 align-top">
                              <input
                                type="text"
                                value={dish.nombre}
                                placeholder="Nombre del producto"
                                aria-label="Nombre del producto"
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setPreviewDishes((prev) =>
                                    prev.map((item, i) =>
                                      i === idx ? { ...item, nombre: val } : item
                                    )
                                  );
                                }}
                                className="w-full rounded-lg border border-voxly-border bg-voxly-elevated px-2.5 py-1.5 text-xs font-semibold text-voxly-text"
                              />
                              <input
                                type="text"
                                value={dish.descripcion}
                                placeholder="Descripción o ingredientes"
                                aria-label="Descripción"
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setPreviewDishes((prev) =>
                                    prev.map((item, i) =>
                                      i === idx
                                        ? { ...item, descripcion: val }
                                        : item
                                    )
                                  );
                                }}
                                className="mt-1 w-full rounded-lg border border-voxly-border bg-voxly-elevated px-2.5 py-1 text-[11px] text-voxly-muted"
                              />
                              {dish.modificadores.length > 0 && (
                                <div className="mt-1.5 flex flex-wrap gap-1">
                                  {dish.modificadores.map((m, mIdx) => (
                                    <span
                                      key={`${m.nombre}-${mIdx}`}
                                      className="inline-flex items-center gap-1 rounded-md border border-voxly-border bg-voxly-elevated px-1.5 py-0.5 text-[10px] text-voxly-text"
                                    >
                                      {m.nombre}
                                      {m.precio_extra > 0
                                        ? ` +${formatGuaranies(m.precio_extra)}`
                                        : ""}
                                      <button
                                        type="button"
                                        aria-label={`Quitar ${m.nombre}`}
                                        onClick={() =>
                                          setPreviewDishes((prev) =>
                                            prev.map((item, i) =>
                                              i === idx
                                                ? {
                                                    ...item,
                                                    modificadores:
                                                      item.modificadores.filter(
                                                        (_, j) => j !== mIdx
                                                      )
                                                  }
                                                : item
                                            )
                                          )
                                        }
                                        className="text-voxly-muted hover:text-rose-400"
                                      >
                                      <svg
                                        className="h-3 w-3"
                                        viewBox="0 0 24 24"
                                        fill="none"
                                        stroke="currentColor"
                                        strokeWidth="2.5"
                                        strokeLinecap="round"
                                        aria-hidden="true"
                                      >
                                        <line x1="18" y1="6" x2="6" y2="18" />
                                        <line x1="6" y1="6" x2="18" y2="18" />
                                      </svg>
                                      </button>
                                    </span>
                                  ))}
                                </div>
                              )}
                            </td>

                            <td className="p-2.5 align-top">
                              <input
                                type="text"
                                list="categorias-carta"
                                value={dish.categoria}
                                aria-label="Categoría"
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setPreviewDishes((prev) =>
                                    prev.map((item, i) =>
                                      i === idx
                                        ? { ...item, categoria: val }
                                        : item
                                    )
                                  );
                                }}
                                className="w-40 rounded-lg border border-voxly-border bg-voxly-elevated px-2.5 py-1.5 text-xs text-voxly-text"
                              />
                            </td>

                            <td className="p-2.5 align-top">
                              <GuaraniesAmountInput
                                value={dish.precio_gs}
                                onChange={(val) => {
                                  setPreviewDishes((prev) =>
                                    prev.map((item, i) =>
                                      i === idx
                                        ? {
                                            ...item,
                                            precio_gs: val,
                                            confianza_baja: val === 0
                                          }
                                        : item
                                    )
                                  );
                                }}
                                className="w-36"
                              />
                            </td>

                            <td className="p-2.5 align-top">
                              <GuaraniesAmountInput
                                value={dish.costo_insumo_gs}
                                onChange={(val) => {
                                  setPreviewDishes((prev) =>
                                    prev.map((item, i) =>
                                      i === idx
                                        ? { ...item, costo_insumo_gs: val }
                                        : item
                                    )
                                  );
                                }}
                                className="w-36"
                              />
                            </td>

                            <td className="p-2.5 align-top">
                              <div className="flex flex-col items-start gap-1">
                                {existente ? (
                                  <span className="inline-block rounded-full bg-[#14B8A6]/15 px-2.5 py-1 text-[10px] font-bold text-[#0D9488]">
                                    Actualiza precio
                                  </span>
                                ) : (
                                  <span className="inline-block rounded-full bg-[#007BFF]/15 px-2.5 py-1 text-[10px] font-bold text-[#007BFF]">
                                    Nuevo
                                  </span>
                                )}
                                {existente && (
                                  <span className="text-[10px] text-voxly-muted">
                                    Antes: {formatGuaranies(existente.precioGs)}
                                  </span>
                                )}
                                {dish.confianza_baja && (
                                  <span className="inline-block rounded-full bg-amber-500/20 px-2.5 py-1 text-[10px] font-bold text-amber-500">
                                    Revisar precio
                                  </span>
                                )}
                              </div>
                            </td>

                            <td className="p-2.5 text-right align-top">
                              <button
                                type="button"
                                onClick={() =>
                                  setPreviewDishes((prev) =>
                                    prev.filter((_, i) => i !== idx)
                                  )
                                }
                                className="rounded-lg px-2.5 py-1 text-xs font-semibold text-rose-400 hover:bg-rose-500/10"
                              >
                                Quitar
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={
                      confirmingImport ||
                      previewDishes.some((d) => !d.nombre.trim())
                    }
                    onClick={pedirConfirmacionImportacion}
                    className="inline-flex min-h-[46px] items-center gap-2 rounded-xl bg-[#007BFF] px-6 py-2.5 text-xs font-bold text-white shadow-md transition hover:bg-[#0069D9] disabled:opacity-50"
                  >
                    <span>
                      {confirmingImport
                        ? "Guardando la carta..."
                        : `Guardar ${previewDishes.length} ${previewDishes.length === 1 ? "producto" : "productos"} en la carta`}
                    </span>
                  </button>
                </div>
              </div>
            )}
          </section>
        )}

        {/* Filtros de Categoría y Búsqueda */}
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div className="flex flex-wrap gap-1.5">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
                  selectedCategory === cat
                    ? "bg-[#007BFF] text-white"
                    : "border border-voxly-border bg-voxly-surface text-voxly-muted hover:text-voxly-text"
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Buscar plato o categoría..."
            className="w-full rounded-xl border border-voxly-border bg-voxly-surface px-4 py-2 text-xs text-voxly-text placeholder-voxly-muted focus:border-[#007BFF] focus:outline-none sm:w-64"
          />
        </div>

        {/* Grilla de Platos con Switch de Stock en Vivo (1 toque) */}
        {loading ? (
          <div className="flex min-h-[35vh] items-center justify-center">
            <div className="h-8 w-8 animate-spin rounded-full border-2 border-voxly-border border-t-[#007BFF]" />
          </div>
        ) : filteredProducts.length === 0 ? (
          <div className="voxly-widget rounded-2xl border border-voxly-border bg-voxly-surface p-8 text-center text-xs text-voxly-muted">
            No hay platos en esta categoría. Usa &ldquo;Importar Menú con
            IA&rdquo; o &ldquo;Nuevo Plato&rdquo; para cargar la carta.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {filteredProducts.map((prod, idx) => {
              const margen = prod.precioGs - prod.costoInsumoGs;
              return (
                <article
                  key={prod.id}
                  style={{ animationDelay: `${(idx % 8) * 40}ms` }}
                  className="voxly-widget flex flex-col justify-between rounded-2xl border border-voxly-border bg-voxly-surface p-5 shadow-sm"
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <span className="rounded-md bg-[#007BFF]/15 px-2 py-0.5 text-[10px] font-bold text-[#007BFF]">
                          {prod.categoria}
                        </span>
                        <h3 className="mt-1.5 text-base font-bold text-voxly-text">
                          {prod.nombre}
                        </h3>
                        {prod.descripcion && (
                          <p className="mt-1 text-xs text-voxly-muted">
                            {prod.descripcion}
                          </p>
                        )}
                      </div>

                      {/* Switch grande de Stock en Vivo (1 toque en celular) */}
                      <button
                        type="button"
                        onClick={() => void handleToggleStock(prod)}
                        aria-pressed={prod.disponible}
                        className={`inline-flex min-h-[42px] shrink-0 items-center gap-2 rounded-xl border px-3.5 py-1.5 text-xs font-bold transition active:scale-[0.97] ${
                          prod.disponible
                            ? "border-[#007BFF]/45 bg-[#007BFF]/15 text-[#007BFF]"
                            : "border-rose-500/40 bg-rose-500/10 text-rose-400"
                        }`}
                      >
                        <span
                          className={`h-2.5 w-2.5 rounded-full ${
                            prod.disponible ? "bg-[#007BFF]" : "bg-rose-400"
                          }`}
                        />
                        <span>{prod.disponible ? "EN STOCK" : "AGOTADO"}</span>
                      </button>
                    </div>

                    {/* Modificadores / Adicionales */}
                    {prod.modificadores.length > 0 && (
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {prod.modificadores.map((mod) => (
                          <span
                            key={mod.id ?? mod.nombre}
                            className="rounded-lg border border-voxly-border bg-voxly-elevated px-2.5 py-1 text-[11px] font-medium text-voxly-text"
                          >
                            {mod.nombre}
                            {mod.precioExtra > 0
                              ? ` +${formatGuaranies(mod.precioExtra)}`
                              : ""}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-voxly-border pt-3">
                    <div className="flex flex-wrap items-center gap-3 text-xs">
                      <span>
                        Venta:{" "}
                        <strong className="font-mono text-sm font-bold text-[#007BFF]">
                          {formatGuaranies(prod.precioGs)}
                        </strong>
                      </span>
                      <span className="text-voxly-muted">
                        Costo:{" "}
                        <strong className="font-mono text-voxly-text">
                          {formatGuaranies(prod.costoInsumoGs)}
                        </strong>
                      </span>
                      <span className="text-voxly-muted">
                        Margen:{" "}
                        <strong className="font-mono text-[#007BFF]">
                          {formatGuaranies(margen)}
                        </strong>
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openEditProductModal(prod)}
                        className="rounded-lg border border-voxly-border bg-voxly-elevated px-3 py-1.5 text-xs font-semibold text-voxly-text hover:border-[#007BFF]"
                      >
                        Editar
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setDialogo({ tipo: "eliminar", producto: prod })
                        }
                        className="rounded-lg px-2.5 py-1.5 text-xs font-semibold text-voxly-muted hover:text-rose-400"
                      >
                        Eliminar
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Modal Crear / Editar Plato y Modificadores */}
      {showProductModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#050811]/80 p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={(e) => void handleSaveProduct(e)}
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-voxly-border bg-voxly-surface p-6 shadow-2xl"
          >
            <h2 className="text-lg font-bold text-voxly-text">
              {editingProductId ? "Editar Plato" : "Nuevo Plato en Carta"}
            </h2>
            <p className="mt-1 text-xs text-voxly-muted">
              El costo de insumo se congela en cada venta para calcular tu
              ganancia bruta real en Reportes.
            </p>

            <div className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-semibold text-voxly-text">
                  Nombre del Plato
                </label>
                <input
                  type="text"
                  required
                  value={productForm.nombre}
                  onChange={(e) =>
                    setProductForm((prev) => ({
                      ...prev,
                      nombre: e.target.value
                    }))
                  }
                  className="mt-1 w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3.5 py-2 text-xs text-voxly-text"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="block text-xs font-semibold text-voxly-text">
                    Categoría
                  </label>
                  <input
                    type="text"
                    required
                    list="categorias-carta"
                    value={productForm.categoria}
                    onChange={(e) =>
                      setProductForm((prev) => ({
                        ...prev,
                        categoria: e.target.value
                      }))
                    }
                    className="mt-1 w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-2 text-xs text-voxly-text"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-voxly-text">
                    Precio Venta en Gs.
                  </label>
                  <GuaraniesAmountInput
                    required
                    value={productForm.precio_gs}
                    onChange={(val) =>
                      setProductForm((prev) => ({
                        ...prev,
                        precio_gs: val
                      }))
                    }
                    className="mt-1"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-voxly-text">
                    Costo Insumo en Gs.
                  </label>
                  <GuaraniesAmountInput
                    required
                    value={productForm.costo_insumo_gs}
                    onChange={(val) =>
                      setProductForm((prev) => ({
                        ...prev,
                        costo_insumo_gs: val
                      }))
                    }
                    className="mt-1"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-voxly-text">
                  Descripción / Ingredientes
                </label>
                <textarea
                  rows={2}
                  maxLength={600}
                  value={productForm.descripcion}
                  onChange={(e) =>
                    setProductForm((prev) => ({
                      ...prev,
                      descripcion: e.target.value
                    }))
                  }
                  className="mt-1 w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3.5 py-2 text-xs text-voxly-text"
                />
              </div>

              {/* Modificadores del Plato */}
              <div className="border-t border-voxly-border pt-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-voxly-text">
                    Modificadores y Adicionales •{" "}
                    {productForm.modificadores.length}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setProductForm((prev) => ({
                        ...prev,
                        modificadores: [
                          ...prev.modificadores,
                          {
                            nombre: "",
                            precio_extra: 0,
                            obligatorio: false,
                            disponible: true
                          }
                        ]
                      }))
                    }
                    className="text-xs font-bold text-[#007BFF] hover:underline"
                  >
                    + Agregar modificador
                  </button>
                </div>

                <div className="mt-2 space-y-2">
                  {productForm.modificadores.map((mod, mIdx) => (
                    <div key={mIdx} className="flex items-center gap-2">
                      <input
                        type="text"
                        placeholder="Ej. Extra Bacon o Sin Cebolla"
                        value={mod.nombre}
                        onChange={(e) => {
                          const val = e.target.value;
                          setProductForm((prev) => ({
                            ...prev,
                            modificadores: prev.modificadores.map((m, i) =>
                              i === mIdx ? { ...m, nombre: val } : m
                            )
                          }));
                        }}
                        className="flex-1 rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-2 text-xs text-voxly-text"
                      />
                      <GuaraniesAmountInput
                        value={mod.precio_extra}
                        onChange={(val) => {
                          setProductForm((prev) => ({
                            ...prev,
                            modificadores: prev.modificadores.map((m, i) =>
                              i === mIdx ? { ...m, precio_extra: val } : m
                            )
                          }));
                        }}
                        className="w-40 shrink-0"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setProductForm((prev) => ({
                            ...prev,
                            modificadores: prev.modificadores.filter(
                              (_, i) => i !== mIdx
                            )
                          }))
                        }
                        className="px-2 text-xs text-rose-400"
                      >
                        Quitar
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setShowProductModal(false)}
                className="rounded-xl border border-voxly-border px-4 py-2 text-xs font-semibold text-voxly-muted"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="rounded-xl bg-[#007BFF] px-5 py-2 text-xs font-bold text-white hover:bg-[#0069D9]"
              >
                Guardar Plato
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Clonar Menú entre Sucursales */}
      {showCloneModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#050811]/80 p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={(e) => void handleCloneMenu(e)}
            className="w-full max-w-md rounded-2xl border border-voxly-border bg-voxly-surface p-6 shadow-2xl"
          >
            <h2 className="text-base font-bold text-voxly-text">
              Clonar Menú a otra Sucursal
            </h2>
            <p className="mt-1 text-xs text-voxly-muted">
              Copia todos los platos, costos y modificadores de{" "}
              <strong>{branchInfo?.nombre}</strong> hacia otra sucursal de tu
              restaurante.
            </p>

            <div className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-semibold text-voxly-text">
                  Sucursal Destino
                </label>
                <select
                  value={cloneTargetBranchId}
                  onChange={(e) => setCloneTargetBranchId(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3.5 py-2 text-xs font-semibold text-voxly-text"
                >
                  {sucursales
                    .filter((s) => s.id !== selectedSucursalId)
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.nombre}
                      </option>
                    ))}
                </select>
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-voxly-muted">
                <input
                  type="checkbox"
                  checked={cloneReemplazar}
                  onChange={(e) => setCloneReemplazar(e.target.checked)}
                  className="h-4 w-4 rounded accent-[#007BFF]"
                />
                <span>Reemplazar platos existentes en la sucursal destino</span>
              </label>
            </div>

            <div className="mt-6 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setShowCloneModal(false)}
                className="rounded-xl border border-voxly-border px-4 py-2 text-xs font-semibold text-voxly-muted"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="rounded-xl bg-[#007BFF] px-5 py-2 text-xs font-bold text-white hover:bg-[#0069D9]"
              >
                Clonar Catálogo
              </button>
            </div>
          </form>
        </div>
      )}

      <datalist id="categorias-carta">
        {CATEGORIAS_CARTA_SUGERIDAS.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>

      <ChoiceDialog
        open={dialogo?.tipo === "modo"}
        icon="menu"
        title={`Ya tenés ${productos.length} ${productos.length === 1 ? "plato" : "platos"} en tu carta`}
        message="¿Querés eliminarlos y cargar este menú con los precios de forma limpia?"
        options={[
          {
            id: "REEMPLAZAR",
            label: "Sí, cargar el menú limpio",
            description:
              "Se quitan los platos actuales y queda solo este menú. Los que ya tienen ventas se guardan para tus reportes.",
            tone: "primary"
          },
          {
            id: "SUMAR_ACTUALIZAR",
            label: "No, sumar y actualizar precios",
            description:
              "Los platos con el mismo nombre toman el precio nuevo y los que faltan se agregan. No se borra nada.",
            tone: "neutral"
          }
        ]}
        onSelect={(id) =>
          elegirModo(
            id as ModoImportacion,
            dialogo?.tipo === "modo" ? dialogo.siguiente : "nada"
          )
        }
        onClose={() => {
          lecturaPendiente.current = null;
          setDialogo(null);
        }}
      />

      <ChoiceDialog
        open={dialogo?.tipo === "carta-bot"}
        icon="bot"
        title={
          cartaPendiente?.tipo === "FOTOS"
            ? "¿Guardar estas fotos para el bot?"
            : "¿Guardar este menú para el bot?"
        }
        message={
          <>
            Si un cliente pide el menú por WhatsApp, el bot le envía{" "}
            {cartaPendiente?.tipo === "FOTOS" ? "estas fotos" : "este PDF"}.
            Si lo pide durante una llamada, se lo manda por WhatsApp.
            {cartaBot
              ? " Reemplaza a la carta que el bot envía ahora."
              : ""}
          </>
        }
        options={[
          {
            id: "si",
            label: "Sí, usarlo en mensajes y llamadas",
            tone: "primary"
          },
          {
            id: "no",
            label: cartaBot
              ? "No, que siga con la carta actual"
              : "No, solo cargar los platos",
            description: cartaBot
              ? "Los platos se cargan igual. El bot sigue enviando la carta que ya tenía."
              : "Los platos se cargan igual. Cuando pidan el menú, el bot cuenta los platos por mensaje.",
            tone: "neutral"
          }
        ]}
        busy={dialogoOcupado}
        onSelect={(id) => void handleConfirmImport(id === "si")}
        onClose={() => setDialogo(null)}
      />

      <ChoiceDialog
        open={dialogo?.tipo === "eliminar"}
        icon="trash"
        title={`¿Eliminar ${dialogo?.tipo === "eliminar" ? dialogo.producto.nombre : "este plato"}?`}
        message="Sale de la carta y el bot deja de ofrecerlo. Si ya tiene ventas, se sigue viendo en tus reportes."
        options={[{ id: "eliminar", label: "Sí, eliminar", tone: "danger" }]}
        busy={dialogoOcupado}
        onSelect={() => {
          if (dialogo?.tipo !== "eliminar") return;
          const prod = dialogo.producto;
          setDialogoOcupado(true);
          void handleDeleteProduct(prod).finally(() => {
            setDialogoOcupado(false);
            setDialogo(null);
          });
        }}
        onClose={() => setDialogo(null)}
      />

      <ChoiceDialog
        open={dialogo?.tipo === "quitar-carta-bot"}
        icon="warning"
        title="¿Quitar la carta del bot?"
        message="El bot deja de enviar el PDF o las fotos. Cuando pidan el menú, va a contar los platos por mensaje. Tus platos no se tocan."
        options={[
          { id: "quitar", label: "Sí, quitar la carta", tone: "danger" }
        ]}
        busy={dialogoOcupado}
        onSelect={() => void handleQuitarCartaBot()}
        onClose={() => setDialogo(null)}
      />
    </TenantNavSidebar>
  );
}

export default function MenuCatalogPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[100dvh] items-center justify-center bg-[#0B0F19] text-white">
          <div className="h-7 w-7 animate-spin rounded-full border-2 border-white/20 border-t-[#007BFF]" />
        </div>
      }
    >
      <MenuCatalogContent />
    </Suspense>
  );
}
