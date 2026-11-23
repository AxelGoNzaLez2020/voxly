"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { formatGuaranies } from "@voxly/logica";
import { TenantNavSidebar } from "../../../components/TenantNavSidebar";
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

interface BranchOption {
  readonly id: string;
  readonly nombre: string;
  readonly ciudad: string | null;
  readonly codigoAcceso: string | null;
  readonly menuPdfUrl: string | null;
}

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

  // Panel de Importador IA con Tabla de Revisión Editable Obligatoria
  const [showAiImporter, setShowAiImporter] = useState(false);
  const [importFileName, setImportFileName] = useState<string>("");
  const [importMimeType, setImportMimeType] = useState<
    "application/pdf" | "image/png" | "image/jpeg" | "image/webp" | "text/csv"
  >("application/pdf");
  const [importBase64, setImportBase64] = useState<string>("");
  const [importRawText, setImportRawText] = useState<string>("");
  const [replaceExistingOnConfirm, setReplaceExistingOnConfirm] =
    useState(false);
  const [extractingAi, setExtractingAi] = useState(false);
  const [confirmingImport, setConfirmingImport] = useState(false);
  const [previewDishes, setPreviewDishes] = useState<EditableImportDish[]>([]);
  const [previewSummary, setPreviewSummary] = useState<string | null>(null);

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
        `Stock actualizado en vivo y caché Redis invalidado: ${prod.nombre} (${
          nextDisponible ? "DISPONIBLE" : "AGOTADO"
        })`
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
          ? "Plato actualizado y caché Redis reconstruido."
          : "Nuevo plato creado y sincronizado en Redis."
      );
      await loadMenuCatalog(selectedSucursalId);
    } catch {
      setErrorMessage("Error de red al guardar el plato.");
    }
  }

  async function handleDeleteProduct(prodId: string) {
    try {
      const res = await fetch(
        `${API_BASE_URL}/operacion/menu/productos/${encodeURIComponent(
          prodId
        )}`,
        {
          method: "DELETE",
          credentials: "include"
        }
      );
      if (res.ok) {
        setStatusMessage("Plato eliminado del catálogo.");
        await loadMenuCatalog(selectedSucursalId);
      }
    } catch {
      setErrorMessage("No se pudo eliminar el plato.");
    }
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportFileName(file.name);

    const lower = file.name.toLowerCase();
    if (lower.endsWith(".csv")) {
      setImportMimeType("text/csv");
      const reader = new FileReader();
      reader.onload = () => {
        const text = typeof reader.result === "string" ? reader.result : "";
        setImportRawText(text);
        setImportBase64("");
      };
      reader.readAsText(file, "utf-8");
      return;
    }

    if (lower.endsWith(".png")) setImportMimeType("image/png");
    else if (lower.endsWith(".webp")) setImportMimeType("image/webp");
    else if (lower.endsWith(".jpg") || lower.endsWith(".jpeg"))
      setImportMimeType("image/jpeg");
    else setImportMimeType("application/pdf");

    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const base64Part = result.includes(",")
        ? (result.split(",")[1] ?? "")
        : result;
      setImportBase64(base64Part);
    };
    reader.readAsDataURL(file);
  }

  async function handleRunAiExtraction() {
    if (!selectedSucursalId) return;
    setExtractingAi(true);
    setErrorMessage(null);
    setPreviewSummary(null);
    try {
      const res = await fetch(
        `${API_BASE_URL}/operacion/menu/import-preview`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            sucursal_id: selectedSucursalId,
            file_name: importFileName || "carta_oficial.pdf",
            mime_type: importMimeType,
            base64_data: importBase64 || undefined,
            raw_text: importRawText.trim() || undefined
          })
        }
      );

      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as {
          message?: string;
        };
        setErrorMessage(
          err.message ?? "No se pudo procesar el archivo con el extractor IA."
        );
        setExtractingAi(false);
        return;
      }

      const data = (await res.json()) as {
        extraction: {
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
        menuPdfUrl: string | null;
      };

      setPreviewDishes(
        data.extraction.platos.map((p) => ({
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
        }))
      );
      setPreviewSummary(
        `Extractor IA completado (${data.extraction.platos.length} platos detectados). Revisa precios y costos de insumo antes de confirmar.`
      );
      if (data.menuPdfUrl && branchInfo) {
        setBranchInfo({ ...branchInfo, menuPdfUrl: data.menuPdfUrl });
      }
    } catch {
      setErrorMessage("Error de red durante la extracción con IA.");
    } finally {
      setExtractingAi(false);
    }
  }

  async function handleConfirmImport() {
    if (!selectedSucursalId || previewDishes.length === 0) return;
    setConfirmingImport(true);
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
            reemplazar_catalogo: replaceExistingOnConfirm,
            platos: previewDishes
          })
        }
      );

      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as {
          message?: string;
        };
        setErrorMessage(err.message ?? "No se pudo confirmar la importación.");
        setConfirmingImport(false);
        return;
      }

      const data = (await res.json()) as { importedCount: number };
      setStatusMessage(
        `Se importaron ${data.importedCount} platos en una transacción atómica y se actualizó la caché Redis de la sucursal.`
      );
      setPreviewDishes([]);
      setShowAiImporter(false);
      await loadMenuCatalog(selectedSucursalId);
    } catch {
      setErrorMessage("Error de red al guardar los platos importados.");
    } finally {
      setConfirmingImport(false);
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
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#007BFF]/15 px-3 py-1 text-xs font-bold text-[#007BFF]">
                Catálogo Multi-Sucursal • Redis Live
              </span>
              {branchInfo?.menuPdfUrl && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#007BFF]/40 bg-[#007BFF]/10 px-3 py-1 text-xs font-bold text-[#007BFF]">
                  PDF de Carta Activo
                </span>
              )}
            </div>
            <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">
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
                  Importador Automático de Carta con IA
                </h2>
                <p className="text-xs text-voxly-muted">
                  Sube tu menú en PDF (se guarda como Carta Oficial para que el
                  bot la envíe por WhatsApp), Foto o CSV. Luego revisa la tabla
                  editable antes de guardar.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAiImporter(false)}
                className="self-start rounded-lg px-3 py-1 text-xs font-semibold text-voxly-muted hover:text-voxly-text"
              >
                Cerrar
              </button>
            </div>

            <div className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="rounded-2xl border border-dashed border-[#007BFF]/45 bg-voxly-elevated p-4">
                <label className="block text-xs font-bold text-voxly-text">
                  1. Subir Archivo de Carta (.PDF, .PNG, .JPG, .WEBP, .CSV)
                </label>
                <p className="mt-1 text-[11px] text-voxly-muted">
                  Si subes un PDF, quedará registrado como{" "}
                  <code>carta_oficial.pdf</code> de esta sucursal.
                </p>
                <input
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg,.webp,.csv"
                  onChange={handleFileChange}
                  className="mt-3 block w-full text-xs text-voxly-muted file:mr-3 file:rounded-xl file:border-0 file:bg-[#007BFF] file:px-4 file:py-2 file:text-xs file:font-bold file:text-white hover:file:bg-[#0069D9]"
                />
                {importFileName && (
                  <p className="mt-2 text-xs font-semibold text-[#007BFF]">
                    Archivo cargado: {importFileName} ({importMimeType})
                  </p>
                )}
              </div>

              <div className="rounded-2xl border border-voxly-border bg-voxly-elevated p-4">
                <label className="block text-xs font-bold text-voxly-text">
                  2. O pega líneas de tu carta / CSV (opcional)
                </label>
                <textarea
                  rows={3}
                  value={importRawText}
                  onChange={(e) => setImportRawText(e.target.value)}
                  placeholder="Ej: Bife de Chorizo 400g - Gs. 95.000&#10;Hamburguesa Doble Smash - Gs. 48.000&#10;Coca-Cola 500ml - Gs. 12.000"
                  className="mt-2 w-full rounded-xl border border-voxly-border bg-voxly-surface p-2.5 text-xs text-voxly-text focus:border-[#007BFF] focus:outline-none"
                />
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <label className="inline-flex items-center gap-2 text-xs text-voxly-muted">
                <input
                  type="checkbox"
                  checked={replaceExistingOnConfirm}
                  onChange={(e) =>
                    setReplaceExistingOnConfirm(e.target.checked)
                  }
                  className="h-4 w-4 rounded border-voxly-border accent-[#007BFF]"
                />
                <span>
                  Reemplazar catálogo anterior de esta sucursal al confirmar
                </span>
              </label>

              <button
                type="button"
                disabled={extractingAi}
                onClick={() => void handleRunAiExtraction()}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#007BFF] px-5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-[#0069D9] disabled:opacity-50"
              >
                <SparkleSvgIcon />
                <span>
                  {extractingAi
                    ? "Analizando carta con IA..."
                    : "Extraer Platos para Revisión"}
                </span>
              </button>
            </div>

            {/* TABLA DE REVISIÓN EDITABLE OBLIGATORIA */}
            {previewDishes.length > 0 && (
              <div className="mt-6 space-y-4 border-t border-voxly-border pt-5">
                <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
                  <div>
                    <h3 className="text-sm font-bold text-voxly-text">
                      Tabla de Revisión Editable Obligatoria (
                      {previewDishes.length} platos)
                    </h3>
                    {previewSummary && (
                      <p className="text-xs text-[#007BFF]">{previewSummary}</p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      setPreviewDishes((prev) => [
                        ...prev,
                        {
                          nombre: "Nuevo Plato",
                          descripcion: "",
                          categoria: "General",
                          precio_gs: 35000,
                          costo_insumo_gs: 14000,
                          confianza_baja: false,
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
                  <table className="w-full min-w-[820px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-voxly-border bg-voxly-elevated text-[11px] font-bold uppercase tracking-wider text-voxly-muted">
                        <th className="p-3">Plato / Producto</th>
                        <th className="p-3">Categoría</th>
                        <th className="p-3">Precio Venta (Gs.)</th>
                        <th className="p-3">Costo Insumo (Gs.)</th>
                        <th className="p-3">Estado IA</th>
                        <th className="p-3 text-right">Acción</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-voxly-border">
                      {previewDishes.map((dish, idx) => (
                        <tr
                          key={idx}
                          className={
                            dish.confianza_baja
                              ? "bg-amber-500/10"
                              : "bg-voxly-surface"
                          }
                        >
                          <td className="p-2.5">
                            <input
                              type="text"
                              value={dish.nombre}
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
                              placeholder="Descripción o ingredientes..."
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
                          </td>

                          <td className="p-2.5 align-top">
                            <input
                              type="text"
                              value={dish.categoria}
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
                              className="w-36 rounded-lg border border-voxly-border bg-voxly-elevated px-2.5 py-1.5 text-xs text-voxly-text"
                            />
                          </td>

                          <td className="p-2.5 align-top">
                            <input
                              type="number"
                              min={0}
                              step={500}
                              value={dish.precio_gs}
                              onChange={(e) => {
                                const val = Math.max(
                                  0,
                                  Math.trunc(Number(e.target.value) || 0)
                                );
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
                              className="w-28 rounded-lg border border-voxly-border bg-voxly-elevated px-2.5 py-1.5 font-mono text-xs font-bold text-voxly-text"
                            />
                          </td>

                          <td className="p-2.5 align-top">
                            <input
                              type="number"
                              min={0}
                              step={500}
                              value={dish.costo_insumo_gs}
                              onChange={(e) => {
                                const val = Math.max(
                                  0,
                                  Math.trunc(Number(e.target.value) || 0)
                                );
                                setPreviewDishes((prev) =>
                                  prev.map((item, i) =>
                                    i === idx
                                      ? { ...item, costo_insumo_gs: val }
                                      : item
                                  )
                                );
                              }}
                              className="w-28 rounded-lg border border-voxly-border bg-voxly-elevated px-2.5 py-1.5 font-mono text-xs text-voxly-text"
                            />
                          </td>

                          <td className="p-2.5 align-top">
                            {dish.confianza_baja ? (
                              <span className="inline-block rounded-full bg-amber-500/20 px-2.5 py-1 text-[10px] font-bold text-amber-400">
                                Revisar Precio
                              </span>
                            ) : (
                              <span className="inline-block rounded-full bg-[#007BFF]/15 px-2.5 py-1 text-[10px] font-bold text-[#007BFF]">
                                Verificado
                              </span>
                            )}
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
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={confirmingImport}
                    onClick={() => void handleConfirmImport()}
                    className="inline-flex min-h-[46px] items-center gap-2 rounded-xl bg-[#007BFF] px-6 py-2.5 text-xs font-bold text-white shadow-md transition hover:bg-[#0069D9] disabled:opacity-50"
                  >
                    <span>
                      {confirmingImport
                        ? "Importando catálogo..."
                        : `Confirmar e Importar ${previewDishes.length} platos`}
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
                        onClick={() => void handleDeleteProduct(prod.id)}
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
                    Precio Venta (Gs.)
                  </label>
                  <input
                    type="number"
                    required
                    min={0}
                    step={500}
                    value={productForm.precio_gs}
                    onChange={(e) =>
                      setProductForm((prev) => ({
                        ...prev,
                        precio_gs: Math.max(
                          0,
                          Math.trunc(Number(e.target.value) || 0)
                        )
                      }))
                    }
                    className="mt-1 w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-2 font-mono text-xs font-bold text-voxly-text"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-voxly-text">
                    Costo Insumo (Gs.)
                  </label>
                  <input
                    type="number"
                    required
                    min={0}
                    step={500}
                    value={productForm.costo_insumo_gs}
                    onChange={(e) =>
                      setProductForm((prev) => ({
                        ...prev,
                        costo_insumo_gs: Math.max(
                          0,
                          Math.trunc(Number(e.target.value) || 0)
                        )
                      }))
                    }
                    className="mt-1 w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-2 font-mono text-xs text-voxly-text"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-voxly-text">
                  Descripción / Ingredientes
                </label>
                <textarea
                  rows={2}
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
                    Modificadores / Adicionales ({productForm.modificadores.length})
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
                        placeholder="Ej. Extra Bacon / Sin Cebolla"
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
                        className="flex-1 rounded-lg border border-voxly-border bg-voxly-elevated px-2.5 py-1.5 text-xs text-voxly-text"
                      />
                      <input
                        type="number"
                        min={0}
                        step={500}
                        placeholder="Precio extra Gs."
                        value={mod.precio_extra}
                        onChange={(e) => {
                          const val = Math.max(
                            0,
                            Math.trunc(Number(e.target.value) || 0)
                          );
                          setProductForm((prev) => ({
                            ...prev,
                            modificadores: prev.modificadores.map((m, i) =>
                              i === mIdx ? { ...m, precio_extra: val } : m
                            )
                          }));
                        }}
                        className="w-28 rounded-lg border border-voxly-border bg-voxly-elevated px-2.5 py-1.5 font-mono text-xs text-voxly-text"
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
