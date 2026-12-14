"use client";

import React, {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState
} from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { calcularResumenPedido, formatGuaranies } from "@voxly/logica";
import { VoxlyLogo } from "../../components/VoxlyLogo";
import { NavSvgIcon } from "../../components/TenantNavSidebar";
import { resolverUrlArchivo } from "../../lib/panel-session";
import { API_BASE_URL } from "../../lib/session";
import {
  formatChannelLabel,
  formatDeliveryTypeLabel,
  formatTimePy
} from "../../lib/formatters";

interface ModificadorSnapshot {
  readonly nombre: string;
  readonly precioExtra: number;
}

interface CajaItemDto {
  readonly id: string;
  readonly productoId: string | null;
  readonly nombreSnapshot: string;
  readonly cantidad: number;
  readonly precioUnitario: number;
  readonly subtotal: number;
  readonly notasItem: string | null;
  readonly modificadores: readonly ModificadorSnapshot[];
}

interface CajaPedidoDto {
  readonly id: string;
  readonly numeroDiario: number;
  readonly canal: "WHATSAPP" | "VOZ" | "MANUAL";
  readonly tipoEntrega: "DELIVERY" | "RETIRO" | "MOSTRADOR";
  readonly estado:
    | "NUEVO"
    | "EN_COCINA"
    | "LISTO"
    | "EN_CAMINO"
    | "ENTREGADO"
    | "CANCELADO";
  readonly subtotal: number;
  readonly costoDelivery: number;
  readonly total: number;
  readonly metodoPago: "EFECTIVO" | "TRANSFERENCIA" | "POS_TARJETA" | "QR";
  readonly pagado: boolean;
  readonly requiereDevolucionPago: boolean;
  readonly rucFactura: string | null;
  readonly razonSocial: string | null;
  readonly direccionEntrega: string | null;
  readonly latitud: number | null;
  readonly longitud: number | null;
  readonly notasGenerales: string | null;
  readonly motivoCancelacion: string | null;
  readonly canceladoPor: "CLIENTE_IA" | "LOCAL" | null;
  readonly createdAt: string;
  readonly aceptadoCocinaAt: string | null;
  readonly listoAt: string | null;
  readonly entregadoAt: string | null;
  readonly canceladoAt: string | null;
  readonly cliente: {
    readonly id: string;
    readonly nombre: string | null;
    readonly telefono: string;
  } | null;
  readonly zonaDelivery: {
    readonly id: string;
    readonly nombre: string;
    readonly tarifaGs: number;
  } | null;
  readonly items: readonly CajaItemDto[];
}

interface ProductoMenuOption {
  readonly id: string;
  readonly nombre: string;
  readonly categoria: string;
  readonly precioGs: number;
  readonly costoInsumoGs: number;
  readonly disponible: boolean;
  readonly modificadores: readonly {
    readonly id?: string;
    readonly nombre: string;
    readonly precioExtra: number;
  }[];
}

interface ZonaDeliveryOption {
  readonly id: string;
  readonly nombre: string;
  readonly tarifaGs: number;
}

function playCajaAlarmTone() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.setValueAtTime(1174.66, ctx.currentTime + 0.16);
    gain.gain.setValueAtTime(0.18, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.38);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.4);
    window.setTimeout(() => {
      void ctx.close();
    }, 500);
  } catch {
    // Silencioso si el navegador bloquea autoplay antes del primer clic
  }
}

function CajaKanbanContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const sucursalIdParam = searchParams.get("sucursalId") ?? "";

  const [sucursal, setSucursal] = useState<{
    id: string;
    nombre: string;
    restauranteNombre?: string;
    logoUrl?: string | null;
    codigoAcceso: string | null;
  } | null>(null);
  const [sessionRole, setSessionRole] = useState<string>("DUENO");
  const [pedidos, setPedidos] = useState<CajaPedidoDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [isLightMode, setIsLightMode] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [mobileTab, setMobileTab] = useState<
    "NUEVO" | "EN_COCINA" | "LISTO_ENVIO" | "HISTORIAL"
  >("NUEVO");
  const [copiedRucOrderId, setCopiedRucOrderId] = useState<string | null>(null);
  const [printingOrder, setPrintingOrder] = useState<CajaPedidoDto | null>(
    null
  );
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  // Modal de Cancelación
  const [cancelOrderTarget, setCancelOrderTarget] =
    useState<CajaPedidoDto | null>(null);
  const [cancelReason, setCancelReason] = useState("");

  // Modal de + Pedido Manual
  const [showManualModal, setShowManualModal] = useState(false);
  const [menuProducts, setMenuProducts] = useState<ProductoMenuOption[]>([]);
  const [deliveryZones, setDeliveryZones] = useState<ZonaDeliveryOption[]>([]);
  const [manualForm, setManualForm] = useState<{
    tipo_entrega: "MOSTRADOR" | "RETIRO" | "DELIVERY";
    metodo_pago: "EFECTIVO" | "TRANSFERENCIA" | "POS_TARJETA" | "QR";
    pagado: boolean;
    cliente_nombre: string;
    cliente_telefono: string;
    ruc_factura: string;
    razon_social: string;
    direccion_entrega: string;
    zona_delivery_id: string;
    notas_generales: string;
    cart: {
      productoId: string;
      nombre: string;
      precioUnitario: number;
      costoInsumo: number;
      cantidad: number;
      notasItem: string;
    }[];
  }>({
    tipo_entrega: "MOSTRADOR",
    metodo_pago: "EFECTIVO",
    pagado: true,
    cliente_nombre: "",
    cliente_telefono: "",
    ruc_factura: "",
    razon_social: "",
    direccion_entrega: "",
    zona_delivery_id: "",
    notas_generales: "",
    cart: []
  });

  const alarmIntervalRef = useRef<number | null>(null);
  const [humanAlerts, setHumanAlerts] = useState<
    Array<{
      readonly id: string;
      readonly conversacionId: string;
      readonly clienteNombre: string;
      readonly telefono: string;
      readonly motivo: string;
      readonly resumenConsulta: string;
      readonly hora: string;
    }>
  >([]);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("voxly_theme");
      if (saved === "hybrid-light") setIsLightMode(true);
    } catch {
      // Ignora
    }
  }, []);

  function toggleTheme() {
    setIsLightMode((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(
          "voxly_theme",
          next ? "hybrid-light" : "dark-bento"
        );
      } catch {
        // Ignora
      }
      return next;
    });
  }

  const loadCajaOrders = useCallback(async () => {
    try {
      const query = sucursalIdParam
        ? `?sucursalId=${encodeURIComponent(sucursalIdParam)}`
        : "";
      const res = await fetch(`${API_BASE_URL}/operacion/caja/pedidos${query}`, {
        credentials: "include"
      });
      if (res.status === 401) {
        router.replace("/acceso-pin?rol=CAJA");
        return;
      }
      if (res.status === 403) {
        router.replace("/cocina");
        return;
      }
      if (!res.ok) return;
      const data = (await res.json()) as {
        sessionRole?: string;
        sucursal: { id: string; nombre: string; codigoAcceso: string | null };
        pedidos: CajaPedidoDto[];
      };
      if (data.sessionRole) setSessionRole(data.sessionRole);
      setSucursal(data.sucursal);
      setPedidos(data.pedidos);
    } finally {
      setLoading(false);
    }
  }, [router, sucursalIdParam]);

  const loadMenuAndZonesForManualOrder = useCallback(
    async (branchId: string) => {
      try {
        const [menuRes, configRes] = await Promise.all([
          fetch(
            `${API_BASE_URL}/operacion/menu?sucursalId=${encodeURIComponent(
              branchId
            )}`,
            { credentials: "include" }
          ),
          fetch(
            `${API_BASE_URL}/operacion/configuracion?sucursalId=${encodeURIComponent(
              branchId
            )}`,
            { credentials: "include" }
          )
        ]);
        if (menuRes.ok) {
          const menuJson = (await menuRes.json()) as {
            productos: ProductoMenuOption[];
          };
          setMenuProducts(menuJson.productos.filter((p) => p.disponible));
        }
        if (configRes.ok) {
          const cfgJson = (await configRes.json()) as {
            configuracion: { zonasDelivery: ZonaDeliveryOption[] };
          };
          setDeliveryZones(cfgJson.configuracion.zonasDelivery);
        }
      } catch {
        // Ignora
      }
    },
    []
  );

  useEffect(() => {
    void loadCajaOrders();
  }, [loadCajaOrders]);

  // Conexión en Tiempo Real por Sala de Sucursal (SSE + fallback polling)
  useEffect(() => {
    const branchId = sucursal?.id || sucursalIdParam;
    const query = branchId
      ? `?sucursalId=${encodeURIComponent(branchId)}`
      : "";
    const es = new EventSource(
      `${API_BASE_URL}/operacion/realtime/stream${query}`,
      { withCredentials: true }
    );

    es.addEventListener("pedido:nuevo", () => {
      if (soundEnabled) playCajaAlarmTone();
      void loadCajaOrders();
    });

    es.addEventListener("pedido:actualizado", () => {
      void loadCajaOrders();
    });

    es.addEventListener("pedido:cancelado_en_cocina", () => {
      void loadCajaOrders();
    });

    es.addEventListener("chat:alerta_humana", (rawEvt) => {
      if (soundEnabled) playCajaAlarmTone();
      try {
        const parsed = JSON.parse(
          (rawEvt as MessageEvent<string>).data
        ) as {
          data?: {
            conversacionId?: string;
            clienteNombre?: string;
            telefono?: string;
            motivo?: string;
            resumenConsulta?: string;
          };
        };
        const d = parsed.data ?? {};
        const hora = new Intl.DateTimeFormat("es-PY", {
          timeZone: "America/Asuncion",
          hour: "2-digit",
          minute: "2-digit",
          hour12: false
        }).format(new Date());
        setHumanAlerts((prev) => [
          {
            id: `ha_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            conversacionId: d.conversacionId ?? "",
            clienteNombre: d.clienteNombre ?? "Cliente WhatsApp",
            telefono: d.telefono ?? "",
            motivo: d.motivo ?? "Consulta fuera del alcance del bot",
            resumenConsulta:
              d.resumenConsulta ??
              "El bot pausó el chat y respondió 'Un segundo, ya te confirmo.'",
            hora
          },
          ...prev.slice(0, 4)
        ]);
      } catch {
        // Ignora
      }
    });

    const pollInterval = window.setInterval(() => {
      void loadCajaOrders();
    }, 12000);

    return () => {
      es.close();
      window.clearInterval(pollInterval);
    };
  }, [loadCajaOrders, soundEnabled, sucursal?.id, sucursalIdParam]);

  // Alarma Sonora Persistente (Web Audio API) mientras existan pedidos en estado NUEVO
  const nuevosPedidos = useMemo(
    () => pedidos.filter((p) => p.estado === "NUEVO"),
    [pedidos]
  );

  useEffect(() => {
    if (alarmIntervalRef.current) {
      window.clearInterval(alarmIntervalRef.current);
      alarmIntervalRef.current = null;
    }
    if (soundEnabled && (nuevosPedidos.length > 0 || humanAlerts.length > 0)) {
      playCajaAlarmTone();
      alarmIntervalRef.current = window.setInterval(() => {
        playCajaAlarmTone();
      }, 3600);
    }
    return () => {
      if (alarmIntervalRef.current) {
        window.clearInterval(alarmIntervalRef.current);
      }
    };
  }, [nuevosPedidos.length, humanAlerts.length, soundEnabled]);

  async function handleTransitionStatus(
    pedido: CajaPedidoDto,
    nextEstado: "EN_COCINA" | "LISTO" | "EN_CAMINO" | "ENTREGADO"
  ) {
    try {
      const res = await fetch(
        `${API_BASE_URL}/operacion/caja/pedidos/${encodeURIComponent(
          pedido.id
        )}/estado`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ estado: nextEstado })
        }
      );
      if (res.ok) {
        setStatusBanner(
          `Pedido #${pedido.numeroDiario} actualizado a ${nextEstado}.`
        );
        await loadCajaOrders();
      }
    } catch {
      // Ignora
    }
  }

  async function handleCopyRuc(pedido: CajaPedidoDto) {
    if (!pedido.rucFactura) return;
    try {
      await navigator.clipboard.writeText(
        `${pedido.rucFactura}${
          pedido.razonSocial ? ` - ${pedido.razonSocial}` : ""
        }`
      );
      setCopiedRucOrderId(pedido.id);
      window.setTimeout(() => {
        setCopiedRucOrderId(null);
      }, 1800);
    } catch {
      // Ignora
    }
  }

  function handlePrint80mm(pedido: CajaPedidoDto) {
    setPrintingOrder(pedido);
    window.setTimeout(() => {
      window.print();
    }, 120);
  }

  async function handleSendToMotoboy(pedido: CajaPedidoDto) {
    const mapsLink =
      pedido.latitud !== null && pedido.longitud !== null
        ? `https://www.google.com/maps?q=${pedido.latitud},${pedido.longitud}`
        : pedido.direccionEntrega
          ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
              pedido.direccionEntrega
            )}`
          : "Sin ubicación GPS";

    const message = [
      `*DESPACHO DELIVERY — PEDIDO #${pedido.numeroDiario}*`,
      `Local: ${sucursal?.nombre ?? "Restaurante"}`,
      `Cliente: ${pedido.cliente?.nombre ?? "Mostrador"}`,
      `Teléfono: ${pedido.cliente?.telefono ?? "No registrado"}`,
      `Dirección: ${pedido.direccionEntrega ?? "Retiro en local"}`,
      `Google Maps: ${mapsLink}`,
      `Total a cobrar: ${formatGuaranies(pedido.total)} (${pedido.metodoPago}${
        pedido.pagado ? " - YA PAGADO" : ""
      })`
    ].join("\n");

    const waUrl = `https://wa.me/?text=${encodeURIComponent(message)}`;
    window.open(waUrl, "_blank", "noopener,noreferrer");

    if (pedido.estado === "LISTO") {
      await handleTransitionStatus(pedido, "EN_CAMINO");
    }
  }

  async function handleConfirmCancelOrder(e: React.FormEvent) {
    e.preventDefault();
    if (!cancelOrderTarget || !cancelReason.trim()) return;
    try {
      const res = await fetch(
        `${API_BASE_URL}/operacion/caja/pedidos/${encodeURIComponent(
          cancelOrderTarget.id
        )}/cancelar`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            motivo_cancelacion: cancelReason.trim(),
            cancelado_por: "LOCAL"
          })
        }
      );

      if (res.ok) {
        const data = (await res.json()) as {
          decision: {
            alertaCocina: boolean;
            requiereDevolucionPago: boolean;
          };
        };
        setStatusBanner(
          `Pedido #${cancelOrderTarget.numeroDiario} cancelado.${
            data.decision.alertaCocina
              ? " Se disparó ALERTA ROJA en Cocina KDS."
              : ""
          }${
            data.decision.requiereDevolucionPago
              ? " ATENCIÓN: Requiere devolución de pago."
              : ""
          }`
        );
        setCancelOrderTarget(null);
        setCancelReason("");
        await loadCajaOrders();
      }
    } catch {
      // Ignora
    }
  }

  // Cálculo determinista en vivo para + Pedido Manual usando @voxly/logica
  const manualResumen = useMemo(() => {
    if (manualForm.cart.length === 0) {
      return {
        subtotal: 0,
        costoDelivery: 0,
        total: 0,
        gananciaEstimada: 0
      };
    }
    const zonaObj = deliveryZones.find(
      (z) => z.id === manualForm.zona_delivery_id
    );
    const tarifaDelivery =
      manualForm.tipo_entrega === "DELIVERY" ? (zonaObj?.tarifaGs ?? 0) : 0;

    return calcularResumenPedido({
      items: manualForm.cart.map((c) => ({
        producto_id: c.productoId,
        nombre: c.nombre,
        precio_venta: c.precioUnitario,
        costo_insumo: c.costoInsumo,
        cantidad: c.cantidad,
        modificadores: []
      })),
      tipo_entrega: manualForm.tipo_entrega,
      costo_envio_zona: tarifaDelivery
    });
  }, [
    deliveryZones,
    manualForm.cart,
    manualForm.tipo_entrega,
    manualForm.zona_delivery_id
  ]);

  async function handleCreateManualOrder(e: React.FormEvent) {
    e.preventDefault();
    if (!sucursal || manualForm.cart.length === 0) return;
    try {
      const res = await fetch(`${API_BASE_URL}/operacion/caja/pedidos-manual`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          sucursal_id: sucursal.id,
          tipo_entrega: manualForm.tipo_entrega,
          metodo_pago: manualForm.metodo_pago,
          pagado: manualForm.pagado,
          cliente_nombre: manualForm.cliente_nombre.trim() || undefined,
          cliente_telefono: manualForm.cliente_telefono.trim() || undefined,
          ruc_factura: manualForm.ruc_factura.trim() || null,
          razon_social: manualForm.razon_social.trim() || null,
          direccion_entrega: manualForm.direccion_entrega.trim() || null,
          zona_delivery_id:
            manualForm.tipo_entrega === "DELIVERY" &&
            manualForm.zona_delivery_id
              ? manualForm.zona_delivery_id
              : null,
          notas_generales: manualForm.notas_generales.trim() || null,
          enviar_directo_a_cocina: true,
          items: manualForm.cart.map((c) => ({
            producto_id: c.productoId,
            cantidad: c.cantidad,
            notas_item: c.notasItem.trim() || null,
            modificadores: []
          }))
        })
      });

      if (res.ok) {
        setShowManualModal(false);
        setManualForm((prev) => ({
          ...prev,
          cliente_nombre: "",
          cliente_telefono: "",
          ruc_factura: "",
          razon_social: "",
          direccion_entrega: "",
          notas_generales: "",
          cart: []
        }));
        setStatusBanner("Pedido manual registrado y enviado directo a Cocina.");
        await loadCajaOrders();
      }
    } catch {
      // Ignora
    }
  }

  const enCocinaPedidos = pedidos.filter((p) => p.estado === "EN_COCINA");
  const listoEnvioPedidos = pedidos.filter(
    (p) => p.estado === "LISTO" || p.estado === "EN_CAMINO"
  );
  const historialPedidos = pedidos.filter(
    (p) => p.estado === "ENTREGADO" || p.estado === "CANCELADO"
  );

  function renderOrderCard(pedido: CajaPedidoDto) {
    const isNuevo = pedido.estado === "NUEVO";
    return (
      <article
        key={pedido.id}
        className={`voxly-widget rounded-2xl border p-4 shadow-sm transition ${
          isNuevo
            ? "animate-pulse border-2 border-[#007BFF] bg-voxly-surface shadow-[0_0_25px_rgba(0,123,255,0.25)]"
            : "border-voxly-border bg-voxly-surface"
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-mono text-lg font-extrabold text-[#007BFF]">
                #{pedido.numeroDiario}
              </span>
              <span className="rounded bg-[#007BFF]/15 px-2 py-0.5 text-[10px] font-bold text-[#007BFF]">
                {formatChannelLabel(pedido.canal)}
              </span>
              <span className="rounded border border-voxly-border bg-voxly-elevated px-2 py-0.5 text-[10px] font-bold text-voxly-text">
                {formatDeliveryTypeLabel(pedido.tipoEntrega)}
              </span>
            </div>
            <p className="mt-1 text-xs font-bold text-voxly-text">
              {pedido.cliente?.nombre ?? "Cliente Mostrador"}
              {pedido.cliente?.telefono ? ` • ${pedido.cliente.telefono}` : ""}
            </p>
          </div>

          <span className="font-mono text-[11px] text-voxly-muted">
            {formatTimePy(pedido.createdAt)}
          </span>
        </div>

        {/* Platos e Ítems */}
        <div className="mt-3 space-y-1.5 border-t border-voxly-border pt-2.5">
          {pedido.items.map((it) => (
            <div key={it.id} className="text-xs">
              <div className="flex items-center justify-between font-semibold text-voxly-text">
                <span>
                  <strong className="font-mono text-[#007BFF]">
                    {it.cantidad}x
                  </strong>{" "}
                  {it.nombreSnapshot}
                </span>
                <span className="font-mono">
                  {formatGuaranies(it.subtotal)}
                </span>
              </div>
              {it.modificadores.length > 0 && (
                <div className="mt-0.5 flex flex-wrap gap-1">
                  {it.modificadores.map((m, idx) => (
                    <span
                      key={idx}
                      className="rounded bg-[#007BFF]/10 px-1.5 py-0.5 text-[10px] font-semibold text-[#007BFF]"
                    >
                      + {m.nombre}
                    </span>
                  ))}
                </div>
              )}
              {it.notasItem && (
                <p className="mt-0.5 text-[11px] font-medium text-amber-400">
                  Nota: {it.notasItem}
                </p>
              )}
            </div>
          ))}
        </div>

        {/* Dirección y RUC */}
        {(pedido.direccionEntrega || pedido.rucFactura) && (
          <div className="mt-3 space-y-1.5 rounded-xl border border-voxly-border bg-voxly-elevated p-2.5 text-[11px]">
            {pedido.direccionEntrega && (
              <p className="text-voxly-text">
                <strong>Entrega:</strong> {pedido.direccionEntrega}
              </p>
            )}
            {pedido.rucFactura && (
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-voxly-text">
                  <strong>RUC:</strong> {pedido.rucFactura}{" "}
                  {pedido.razonSocial ? `(${pedido.razonSocial})` : ""}
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopyRuc(pedido)}
                  className="rounded-lg bg-[#007BFF]/15 px-2 py-1 text-[10px] font-bold text-[#007BFF] transition hover:bg-[#007BFF] hover:text-white"
                >
                  {copiedRucOrderId === pedido.id
                    ? "¡Copiado!"
                    : "Copiar RUC"}
                </button>
              </div>
            )}
          </div>
        )}

        {/* Total y Método de Pago */}
        <div className="mt-3 flex items-center justify-between border-t border-voxly-border pt-2.5">
          <div>
            <span className="text-[11px] font-semibold text-voxly-muted">
              {pedido.metodoPago}{" "}
              {pedido.pagado ? "• PAGADO" : "• PENDIENTE COBRO"}
            </span>
            {pedido.requiereDevolucionPago && (
              <span className="mt-0.5 block text-[10px] font-bold text-rose-400">
                REQUIERE DEVOLUCIÓN DE PAGO
              </span>
            )}
          </div>
          <span className="font-mono text-base font-extrabold text-[#007BFF]">
            {formatGuaranies(pedido.total)}
          </span>
        </div>

        {/* Botones de Acción Operativa Rápida */}
        <div className="mt-3 flex flex-wrap gap-1.5">
          {pedido.estado === "NUEVO" && (
            <button
              type="button"
              onClick={() => void handleTransitionStatus(pedido, "EN_COCINA")}
              className="min-h-[40px] flex-1 rounded-xl bg-[#007BFF] px-3 py-2 text-xs font-extrabold text-white shadow-sm transition hover:bg-[#0069D9] active:scale-[0.98]"
            >
              Aceptar y Cocinar
            </button>
          )}

          {pedido.estado === "EN_COCINA" && (
            <button
              type="button"
              onClick={() => void handleTransitionStatus(pedido, "LISTO")}
              className="min-h-[38px] flex-1 rounded-xl bg-[#007BFF]/15 px-3 py-1.5 text-xs font-bold text-[#007BFF] transition hover:bg-[#007BFF] hover:text-white"
            >
              Marcar Listo
            </button>
          )}

          {(pedido.estado === "LISTO" || pedido.estado === "EN_CAMINO") && (
            <>
              {pedido.tipoEntrega === "DELIVERY" && (
                <button
                  type="button"
                  onClick={() => void handleSendToMotoboy(pedido)}
                  className="min-h-[38px] flex-1 rounded-xl border border-[#007BFF]/45 bg-[#007BFF]/15 px-3 py-1.5 text-xs font-bold text-[#007BFF] transition hover:bg-[#007BFF] hover:text-white"
                >
                  Enviar a Delivery
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleTransitionStatus(pedido, "ENTREGADO")}
                className="min-h-[38px] flex-1 rounded-xl bg-[#007BFF] px-3 py-1.5 text-xs font-bold text-white transition hover:bg-[#0069D9]"
              >
                Marcar Entregado
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => handlePrint80mm(pedido)}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-1.5 text-[11px] font-bold text-voxly-text transition hover:border-[#007BFF] hover:text-[#007BFF]"
          >
            <svg
              className="h-3.5 w-3.5 text-[#007BFF]"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <polyline points="6 9 6 2 18 2 18 9" />
              <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
              <rect x="6" y="14" width="12" height="8" />
            </svg>
            <span>Imprimir Ticket</span>
          </button>

          {pedido.estado !== "ENTREGADO" && pedido.estado !== "CANCELADO" && (
            <button
              type="button"
              onClick={() => {
                setCancelOrderTarget(pedido);
                setCancelReason("");
              }}
              className="min-h-[38px] rounded-xl border border-rose-500/35 bg-rose-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-rose-400 hover:bg-rose-500 hover:text-white"
            >
              Cancelar
            </button>
          )}
        </div>
      </article>
    );
  }

  return (
    <div
      data-theme={isLightMode ? "hybrid-light" : "dark-bento"}
      className="flex min-h-[100dvh] flex-col bg-voxly-bg text-voxly-text"
    >
      {/* Topbar Operativo de Caja */}
      <header className="no-print sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b border-voxly-border bg-voxly-surface/95 px-4 py-3 shadow-sm sm:px-6">
        <div className="flex flex-wrap items-center gap-3">
          {sessionRole !== "PIN_CAJA" && (
            <Link
              href={
                sessionRole === "SUPER_ADMIN"
                  ? "/admin"
                  : sucursal?.id
                    ? `/dashboard?sucursalId=${encodeURIComponent(sucursal.id)}`
                    : "/dashboard"
              }
              className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-[#007BFF]/45 bg-[#007BFF]/15 px-3.5 py-2 text-xs font-extrabold text-[#007BFF] transition hover:bg-[#007BFF] hover:text-white active:scale-[0.98]"
            >
              <svg
                className="h-4 w-4 shrink-0"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <line x1="19" y1="12" x2="5" y2="12" />
                <polyline points="12 19 5 12 12 5" />
              </svg>
              <span>
                {sessionRole === "SUPER_ADMIN"
                  ? "Volver al Panel Admin"
                  : "Volver al Panel"}
              </span>
            </Link>
          )}

          <VoxlyLogo
            variant={isLightMode ? "light-bg" : "dark-bg"}
            className="h-8 w-auto"
          />
          {resolverUrlArchivo(sucursal?.logoUrl) ? (
            <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-voxly-border bg-white p-1">
              <img
                src={resolverUrlArchivo(sucursal?.logoUrl) ?? ""}
                alt={sucursal?.restauranteNombre ?? sucursal?.nombre ?? "Logo"}
                className="h-full w-full object-contain"
              />
            </span>
          ) : null}
          <div>
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 animate-ping rounded-full bg-[#007BFF]" />
              <h1 className="text-sm font-bold text-voxly-text sm:text-base">
                Terminal de Caja • {sucursal?.nombre ?? "Cargando..."}
              </h1>
            </div>
            <p className="text-[11px] text-voxly-muted">
              Sala en tiempo real:{" "}
              <code>sucursal:{sucursal?.codigoAcceso ?? "LIVE"}</code>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              if (sucursal) {
                void loadMenuAndZonesForManualOrder(sucursal.id);
              }
              setShowManualModal(true);
            }}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#007BFF] px-4 py-2 text-xs font-extrabold text-white shadow-sm transition hover:bg-[#0069D9] active:scale-[0.98]"
          >
            <span>+ Pedido Manual</span>
          </button>

          <button
            type="button"
            onClick={() => setSoundEnabled((prev) => !prev)}
            className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
              soundEnabled
                ? "border-[#007BFF]/45 bg-[#007BFF]/15 text-[#007BFF]"
                : "border-voxly-border bg-voxly-elevated text-voxly-muted"
            }`}
          >
            <span>{soundEnabled ? "Alarma Activa" : "Alarma Silenciada"}</span>
          </button>

          <Link
            href={
              sucursal?.id
                ? `/dashboard/chats?sucursalId=${encodeURIComponent(
                    sucursal.id
                  )}`
                : "/dashboard/chats"
            }
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#2CEAA3]/45 bg-[#2CEAA3]/15 px-3 py-1.5 text-xs font-bold text-[#2CEAA3] transition hover:bg-[#2CEAA3] hover:text-slate-950"
          >
            <span>Monitoreo de Chats</span>
          </Link>

          {sessionRole !== "PIN_CAJA" ? (
            <>
              <Link
                href={
                  sucursal?.id
                    ? `/cocina?sucursalId=${encodeURIComponent(sucursal.id)}`
                    : "/cocina"
                }
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-1.5 text-xs font-semibold text-voxly-text hover:border-[#007BFF]"
              >
                <span>Monitor Cocina KDS</span>
              </Link>

              <Link
                href={
                  sessionRole === "SUPER_ADMIN"
                    ? "/admin"
                    : sucursal?.id
                      ? `/dashboard?sucursalId=${encodeURIComponent(
                          sucursal.id
                        )}`
                      : "/dashboard"
                }
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#007BFF]/45 bg-[#007BFF]/15 px-3.5 py-1.5 text-xs font-bold text-[#007BFF] transition hover:bg-[#007BFF] hover:text-white"
              >
                <span>
                  {sessionRole === "SUPER_ADMIN"
                    ? "Panel Admin"
                    : "Panel Principal"}
                </span>
              </Link>
            </>
          ) : (
            <button
              type="button"
              onClick={async () => {
                await fetch(`${API_BASE_URL}/auth/logout`, {
                  method: "POST",
                  credentials: "include"
                });
                router.replace("/acceso-pin?rol=CAJA");
              }}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-1.5 text-xs font-semibold text-voxly-text hover:border-rose-500/50"
            >
              <span>Cerrar Turno PIN</span>
            </button>
          )}

          <button
            type="button"
            onClick={toggleTheme}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-1.5 text-xs font-semibold text-voxly-text"
          >
            <NavSvgIcon
              name={isLightMode ? "moon" : "sun"}
              className="h-4 w-4 text-[#007BFF]"
            />
            <span>{isLightMode ? "Modo Oscuro" : "Modo Claro"}</span>
          </button>
        </div>
      </header>

      {humanAlerts.length > 0 && (
        <div className="no-print mx-4 mt-3 space-y-2.5 sm:mx-6">
          {humanAlerts.map((alert) => (
            <div
              key={alert.id}
              role="alert"
              className="flex flex-col justify-between gap-3 rounded-2xl border-2 border-amber-500 bg-amber-500/15 px-4 py-3.5 shadow-lg sm:flex-row sm:items-center"
            >
              <div className="space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="h-2.5 w-2.5 animate-ping rounded-full bg-amber-400" />
                  <p className="text-xs font-extrabold uppercase tracking-wider text-amber-400">
                    Atención Humana Requerida • Bot Pausado ({alert.hora})
                  </p>
                </div>
                <p className="text-sm font-bold text-voxly-text">
                  {alert.clienteNombre}
                  {alert.telefono ? ` (${alert.telefono})` : ""} — {alert.motivo}
                </p>
                <p className="text-xs text-voxly-muted">
                  Consulta del cliente: &ldquo;{alert.resumenConsulta}&rdquo;
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {sessionRole !== "PIN_CAJA" && (
                  <Link
                    href={`/dashboard/chats${
                      sucursal?.id
                        ? `?sucursalId=${encodeURIComponent(sucursal.id)}`
                        : ""
                    }`}
                    className="inline-flex min-h-[40px] items-center justify-center rounded-xl bg-amber-500 px-4 py-2 text-xs font-extrabold text-slate-950 transition hover:bg-amber-400"
                  >
                    Tomar Control en Chats
                  </Link>
                )}
                <button
                  type="button"
                  onClick={() =>
                    setHumanAlerts((prev) =>
                      prev.filter((item) => item.id !== alert.id)
                    )
                  }
                  className="inline-flex min-h-[40px] items-center justify-center rounded-xl border border-amber-500/50 bg-voxly-surface px-3.5 py-2 text-xs font-bold text-voxly-text hover:border-amber-400"
                >
                  Ya lo atendí
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {statusBanner && (
        <div className="no-print mx-4 mt-3 rounded-xl border border-[#007BFF]/40 bg-[#007BFF]/10 px-4 py-2.5 text-xs font-semibold text-[#007BFF] sm:mx-6">
          {statusBanner}
        </div>
      )}

      {/* Pestañas Móviles (Mobile-First) */}
      <div className="no-print flex gap-1.5 overflow-x-auto border-b border-voxly-border bg-voxly-surface px-4 py-2.5 lg:hidden">
        {(
          [
            {
              id: "NUEVO",
              label: `NUEVO IA (${nuevosPedidos.length})`
            },
            {
              id: "EN_COCINA",
              label: `EN COCINA (${enCocinaPedidos.length})`
            },
            {
              id: "LISTO_ENVIO",
              label: `LISTO / ENVÍO (${listoEnvioPedidos.length})`
            },
            {
              id: "HISTORIAL",
              label: `HISTORIAL (${historialPedidos.length})`
            }
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setMobileTab(tab.id)}
            className={`shrink-0 rounded-xl px-3.5 py-2 text-xs font-bold ${
              mobileTab === tab.id
                ? "bg-[#007BFF] text-white"
                : "bg-voxly-elevated text-voxly-muted"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Tablero Kanban Desktop (4 Columnas) + Vista Pestaña Móvil */}
      <main className="no-print flex-1 p-4 sm:p-6">
        {loading ? (
          <div className="flex min-h-[50vh] items-center justify-center">
            <div className="h-8 w-8 animate-spin rounded-full border-2 border-voxly-border border-t-[#007BFF]" />
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-4">
            {/* COLUMNA 1: NUEVO IA */}
            <section
              className={`${
                mobileTab === "NUEVO" ? "block" : "hidden lg:block"
              } rounded-2xl border border-voxly-border bg-voxly-elevated/60 p-3.5`}
            >
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-xs font-extrabold uppercase tracking-wider text-[#007BFF]">
                  NUEVO IA / POR ACEPTAR
                </h2>
                <span className="rounded-full bg-[#007BFF] px-2.5 py-0.5 font-mono text-xs font-bold text-white">
                  {nuevosPedidos.length}
                </span>
              </div>
              <div className="space-y-3">
                {nuevosPedidos.map((p) => renderOrderCard(p))}
                {nuevosPedidos.length === 0 && (
                  <p className="py-8 text-center text-xs text-voxly-muted">
                    Sin pedidos nuevos pendientes de aceptación.
                  </p>
                )}
              </div>
            </section>

            {/* COLUMNA 2: EN COCINA */}
            <section
              className={`${
                mobileTab === "EN_COCINA" ? "block" : "hidden lg:block"
              } rounded-2xl border border-voxly-border bg-voxly-elevated/60 p-3.5`}
            >
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-xs font-extrabold uppercase tracking-wider text-voxly-text">
                  EN COCINA (PREPARANDO)
                </h2>
                <span className="rounded-full bg-[#007BFF]/20 px-2.5 py-0.5 font-mono text-xs font-bold text-[#007BFF]">
                  {enCocinaPedidos.length}
                </span>
              </div>
              <div className="space-y-3">
                {enCocinaPedidos.map((p) => renderOrderCard(p))}
                {enCocinaPedidos.length === 0 && (
                  <p className="py-8 text-center text-xs text-voxly-muted">
                    Ningún pedido en preparación.
                  </p>
                )}
              </div>
            </section>

            {/* COLUMNA 3: LISTO / ENVÍO */}
            <section
              className={`${
                mobileTab === "LISTO_ENVIO" ? "block" : "hidden lg:block"
              } rounded-2xl border border-voxly-border bg-voxly-elevated/60 p-3.5`}
            >
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-xs font-extrabold uppercase tracking-wider text-voxly-text">
                  LISTO / EN CAMINO
                </h2>
                <span className="rounded-full bg-[#007BFF]/20 px-2.5 py-0.5 font-mono text-xs font-bold text-[#007BFF]">
                  {listoEnvioPedidos.length}
                </span>
              </div>
              <div className="space-y-3">
                {listoEnvioPedidos.map((p) => renderOrderCard(p))}
                {listoEnvioPedidos.length === 0 && (
                  <p className="py-8 text-center text-xs text-voxly-muted">
                    Sin pedidos listos para despacho.
                  </p>
                )}
              </div>
            </section>

            {/* COLUMNA 4: HISTORIAL */}
            <section
              className={`${
                mobileTab === "HISTORIAL" ? "block" : "hidden lg:block"
              } rounded-2xl border border-voxly-border bg-voxly-elevated/60 p-3.5`}
            >
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-xs font-extrabold uppercase tracking-wider text-voxly-muted">
                  HISTORIAL DEL TURNO
                </h2>
                <span className="rounded-full bg-voxly-surface px-2.5 py-0.5 font-mono text-xs font-bold text-voxly-muted">
                  {historialPedidos.length}
                </span>
              </div>
              <div className="space-y-3">
                {historialPedidos.slice(0, 12).map((p) => renderOrderCard(p))}
              </div>
            </section>
          </div>
        )}
      </main>

      {/* ====================================================================
          MODAL EN PANTALLA + TICKET EXCLUSIVO PARA IMPRESIÓN (@media print)
          ==================================================================== */}
      {printingOrder && (
        <>
          {/* Modal limpio en pantalla por si desea revisar o re-imprimir */}
          <div
            className="no-print fixed inset-0 z-50 flex items-center justify-center bg-[#050811]/80 p-4"
            role="dialog"
            aria-modal="true"
          >
            <div className="w-full max-w-sm rounded-3xl border border-voxly-border bg-voxly-surface p-6 shadow-2xl">
              <div className="flex items-center justify-between border-b border-voxly-border pb-3">
                <h3 className="text-sm font-bold text-voxly-text">
                  Vista Previa del Ticket • #{printingOrder.numeroDiario}
                </h3>
                <button
                  type="button"
                  onClick={() => setPrintingOrder(null)}
                  className="text-xs font-semibold text-voxly-muted hover:text-voxly-text"
                >
                  Cerrar
                </button>
              </div>

              <div className="mt-4 rounded-2xl border border-slate-300 bg-white p-4 font-mono text-xs text-slate-900 shadow-inner">
                <div className="border-b border-dashed border-slate-400 pb-2 text-center">
                  {resolverUrlArchivo(sucursal?.logoUrl) ? (
                    <img
                      src={resolverUrlArchivo(sucursal?.logoUrl) ?? ""}
                      alt={sucursal?.restauranteNombre ?? sucursal?.nombre ?? "Logo"}
                      className="mx-auto mb-1.5 h-10 w-auto object-contain"
                    />
                  ) : null}
                  <p className="text-sm font-extrabold uppercase">
                    {sucursal?.restauranteNombre
                      ? `${sucursal.restauranteNombre} • ${sucursal.nombre}`
                      : sucursal?.nombre ?? "VOXLY RESTAURANTE"}
                  </p>
                  <p className="mt-0.5 text-base font-extrabold">
                    TICKET PEDIDO #{printingOrder.numeroDiario}
                  </p>
                  <p className="text-[11px] text-slate-600">
                    {new Date(printingOrder.createdAt).toLocaleString("es-PY")}{" "}
                    • {printingOrder.tipoEntrega}
                  </p>
                </div>

                <div className="my-2.5 space-y-0.5 border-b border-dashed border-slate-400 pb-2.5 text-[11px]">
                  <p>
                    <strong>Cliente:</strong>{" "}
                    {printingOrder.cliente?.nombre ?? "Mostrador"}
                  </p>
                  {printingOrder.cliente?.telefono && (
                    <p>
                      <strong>Tel:</strong> {printingOrder.cliente.telefono}
                    </p>
                  )}
                  {printingOrder.rucFactura && (
                    <p>
                      <strong>RUC:</strong> {printingOrder.rucFactura}
                      {printingOrder.razonSocial
                        ? ` · ${printingOrder.razonSocial}`
                        : ""}
                    </p>
                  )}
                  {printingOrder.direccionEntrega && (
                    <p>
                      <strong>Entrega:</strong> {printingOrder.direccionEntrega}
                    </p>
                  )}
                </div>

                <div className="my-2.5 space-y-1.5 border-b border-dashed border-slate-400 pb-2.5">
                  {printingOrder.items.map((it) => (
                    <div key={it.id}>
                      <div className="flex justify-between font-bold">
                        <span>
                          {it.cantidad}x {it.nombreSnapshot}
                        </span>
                        <span>{formatGuaranies(it.subtotal)}</span>
                      </div>
                      {it.modificadores.map((m, i) => (
                        <p key={i} className="pl-3 text-[10px] text-slate-700">
                          + {m.nombre}
                          {m.precioExtra > 0
                            ? ` (${formatGuaranies(m.precioExtra)})`
                            : ""}
                        </p>
                      ))}
                      {it.notasItem && (
                        <p className="pl-3 text-[10px] text-slate-700">
                          Nota: {it.notasItem}
                        </p>
                      )}
                    </div>
                  ))}
                </div>

                <div className="space-y-1 text-right font-bold">
                  <p>Subtotal: {formatGuaranies(printingOrder.subtotal)}</p>
                  {printingOrder.costoDelivery > 0 && (
                    <p>
                      Delivery: {formatGuaranies(printingOrder.costoDelivery)}
                    </p>
                  )}
                  <p className="text-sm font-extrabold">
                    TOTAL: {formatGuaranies(printingOrder.total)}
                  </p>
                  <p className="text-[11px] font-semibold text-slate-700">
                    Método de Pago: {printingOrder.metodoPago}
                  </p>
                </div>
              </div>

              <div className="mt-4 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPrintingOrder(null)}
                  className="min-h-[40px] rounded-xl border border-voxly-border px-4 py-2 text-xs font-semibold text-voxly-muted"
                >
                  Cerrar
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="min-h-[40px] rounded-xl bg-[#007BFF] px-5 py-2 text-xs font-bold text-white hover:bg-[#0069D9]"
                >
                  Imprimir Ticket Ahora
                </button>
              </div>
            </div>
          </div>

          {/* Hoja exclusiva de impresión (.print-only) — Sin barra superior ni Kanban */}
          <section className="print-only mx-auto w-[78mm] bg-white p-3 font-mono text-xs text-black">
            <div className="border-b border-dashed border-black pb-2 text-center">
              <p className="text-sm font-bold uppercase">
                {sucursal?.nombre ?? "VOXLY RESTAURANTE"}
              </p>
              <p className="mt-0.5 text-base font-extrabold">
                TICKET PEDIDO #{printingOrder.numeroDiario}
              </p>
              <p className="text-[11px]">
                {new Date(printingOrder.createdAt).toLocaleString("es-PY")} •{" "}
                {printingOrder.tipoEntrega}
              </p>
            </div>

            <div className="my-2 space-y-0.5 border-b border-dashed border-black pb-2">
              <p>
                Cliente: {printingOrder.cliente?.nombre ?? "Mostrador"}{" "}
                {printingOrder.cliente?.telefono
                  ? `· ${printingOrder.cliente.telefono}`
                  : ""}
              </p>
              {printingOrder.rucFactura && (
                <p>
                  RUC: {printingOrder.rucFactura}{" "}
                  {printingOrder.razonSocial
                    ? `· ${printingOrder.razonSocial}`
                    : ""}
                </p>
              )}
              {printingOrder.direccionEntrega && (
                <p>Entrega: {printingOrder.direccionEntrega}</p>
              )}
            </div>

            <div className="my-2 space-y-1.5 border-b border-dashed border-black pb-2">
              {printingOrder.items.map((it) => (
                <div key={it.id}>
                  <div className="flex justify-between font-bold">
                    <span>
                      {it.cantidad}x {it.nombreSnapshot}
                    </span>
                    <span>{formatGuaranies(it.subtotal)}</span>
                  </div>
                  {it.modificadores.map((m, i) => (
                    <p key={i} className="pl-3 text-[10px]">
                      + {m.nombre}
                      {m.precioExtra > 0
                        ? ` · ${formatGuaranies(m.precioExtra)}`
                        : ""}
                    </p>
                  ))}
                  {it.notasItem && (
                    <p className="pl-3 text-[10px]">Nota: {it.notasItem}</p>
                  )}
                </div>
              ))}
            </div>

            <div className="space-y-1 text-right font-bold">
              <p>Subtotal: {formatGuaranies(printingOrder.subtotal)}</p>
              {printingOrder.costoDelivery > 0 && (
                <p>
                  Delivery: {formatGuaranies(printingOrder.costoDelivery)}
                </p>
              )}
              <p className="text-sm font-extrabold">
                TOTAL: {formatGuaranies(printingOrder.total)}
              </p>
              <p>Pago: {printingOrder.metodoPago}</p>
            </div>
          </section>
        </>
      )}

      {/* Modal de Cancelación con Motivo Obligatorio */}
      {cancelOrderTarget && (
        <div
          className="no-print fixed inset-0 z-50 flex items-center justify-center bg-[#050811]/80 p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={(e) => void handleConfirmCancelOrder(e)}
            className="w-full max-w-md rounded-2xl border border-voxly-border bg-voxly-surface p-6 shadow-2xl"
          >
            <h2 className="text-base font-bold text-voxly-text">
              Cancelar Pedido #{cancelOrderTarget.numeroDiario}
            </h2>
            <p className="mt-1 text-xs text-voxly-muted">
              {cancelOrderTarget.estado === "EN_COCINA"
                ? "Este pedido ya está en cocina: al cancelar se disparará una ALERTA ROJA sonora en el monitor KDS."
                : "Registra el motivo obligatorio de cancelación para la auditoría de cierre de caja."}
            </p>

            <textarea
              required
              rows={3}
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="Ej. Cliente solicitó cambio / Sin stock de ingrediente..."
              className="mt-4 w-full rounded-xl border border-voxly-border bg-voxly-elevated p-3 text-xs text-voxly-text"
            />

            <div className="mt-5 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setCancelOrderTarget(null)}
                className="rounded-xl border border-voxly-border px-4 py-2 text-xs font-semibold text-voxly-muted"
              >
                Volver
              </button>
              <button
                type="submit"
                className="rounded-xl bg-rose-500 px-5 py-2 text-xs font-bold text-white hover:bg-rose-600"
              >
                Confirmar Cancelación
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal de + Pedido Manual (Mostrador / Teléfono Directo) */}
      {showManualModal && (
        <div
          className="no-print fixed inset-0 z-50 flex items-center justify-center bg-[#050811]/80 p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={(e) => void handleCreateManualOrder(e)}
            className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-voxly-border bg-voxly-surface p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-voxly-border pb-3">
              <div>
                <h2 className="text-lg font-bold text-voxly-text">
                  + Nuevo Pedido Manual
                </h2>
                <p className="text-xs text-voxly-muted">
                  Calculado en tiempo real por <code>calcularResumenPedido</code>{" "}
                  en <code>/logica</code>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowManualModal(false)}
                className="text-xs font-semibold text-voxly-muted hover:text-voxly-text"
              >
                Cerrar
              </button>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="block text-xs font-semibold text-voxly-text">
                  Tipo de Entrega
                </label>
                <select
                  value={manualForm.tipo_entrega}
                  onChange={(e) =>
                    setManualForm((prev) => ({
                      ...prev,
                      tipo_entrega: e.target.value as
                        | "MOSTRADOR"
                        | "RETIRO"
                        | "DELIVERY"
                    }))
                  }
                  className="mt-1 w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-2 text-xs font-semibold text-voxly-text"
                >
                  <option value="MOSTRADOR">Mostrador / Salón</option>
                  <option value="RETIRO">Para Llevar (Retiro)</option>
                  <option value="DELIVERY">Delivery</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-voxly-text">
                  Método de Pago
                </label>
                <select
                  value={manualForm.metodo_pago}
                  onChange={(e) =>
                    setManualForm((prev) => ({
                      ...prev,
                      metodo_pago: e.target.value as
                        | "EFECTIVO"
                        | "TRANSFERENCIA"
                        | "POS_TARJETA"
                        | "QR"
                    }))
                  }
                  className="mt-1 w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-2 text-xs font-semibold text-voxly-text"
                >
                  <option value="EFECTIVO">Efectivo</option>
                  <option value="POS_TARJETA">POS / Tarjeta</option>
                  <option value="TRANSFERENCIA">Transferencia</option>
                  <option value="QR">Pago QR</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-voxly-text">
                  RUC para Factura (Opcional)
                </label>
                <input
                  type="text"
                  value={manualForm.ruc_factura}
                  onChange={(e) =>
                    setManualForm((prev) => ({
                      ...prev,
                      ruc_factura: e.target.value
                    }))
                  }
                  placeholder="Ej. 80012345-6"
                  className="mt-1 w-full rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-2 font-mono text-xs text-voxly-text"
                />
              </div>
            </div>

            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <input
                type="text"
                value={manualForm.cliente_nombre}
                onChange={(e) =>
                  setManualForm((prev) => ({
                    ...prev,
                    cliente_nombre: e.target.value
                  }))
                }
                placeholder="Nombre del cliente (opcional)"
                className="rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-2 text-xs text-voxly-text"
              />
              <input
                type="text"
                value={manualForm.razon_social}
                onChange={(e) =>
                  setManualForm((prev) => ({
                    ...prev,
                    razon_social: e.target.value
                  }))
                }
                placeholder="Razón Social (opcional)"
                className="rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-2 text-xs text-voxly-text"
              />
            </div>

            {manualForm.tipo_entrega === "DELIVERY" && (
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <select
                  value={manualForm.zona_delivery_id}
                  onChange={(e) =>
                    setManualForm((prev) => ({
                      ...prev,
                      zona_delivery_id: e.target.value
                    }))
                  }
                  className="rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-2 text-xs font-semibold text-voxly-text"
                >
                  <option value="">Seleccionar Zona de Delivery...</option>
                  {deliveryZones.map((z) => (
                    <option key={z.id} value={z.id}>
                      {z.nombre} ({formatGuaranies(z.tarifaGs)})
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={manualForm.direccion_entrega}
                  onChange={(e) =>
                    setManualForm((prev) => ({
                      ...prev,
                      direccion_entrega: e.target.value
                    }))
                  }
                  placeholder="Dirección de entrega..."
                  className="rounded-xl border border-voxly-border bg-voxly-elevated px-3 py-2 text-xs text-voxly-text"
                />
              </div>
            )}

            {/* Selector Rápido de Platos en Stock */}
            <div className="mt-4">
              <p className="text-xs font-bold text-voxly-text">
                Toca un plato disponible para agregarlo al pedido:
              </p>
              <div className="mt-2 grid max-h-44 grid-cols-2 gap-2 overflow-y-auto sm:grid-cols-3">
                {menuProducts.map((prod) => (
                  <button
                    key={prod.id}
                    type="button"
                    onClick={() =>
                      setManualForm((prev) => {
                        const existing = prev.cart.find(
                          (c) => c.productoId === prod.id
                        );
                        if (existing) {
                          return {
                            ...prev,
                            cart: prev.cart.map((c) =>
                              c.productoId === prod.id
                                ? { ...c, cantidad: c.cantidad + 1 }
                                : c
                            )
                          };
                        }
                        return {
                          ...prev,
                          cart: [
                            ...prev.cart,
                            {
                              productoId: prod.id,
                              nombre: prod.nombre,
                              precioUnitario: prod.precioGs,
                              costoInsumo: prod.costoInsumoGs,
                              cantidad: 1,
                              notasItem: ""
                            }
                          ]
                        };
                      })
                    }
                    className="rounded-xl border border-voxly-border bg-voxly-elevated p-2.5 text-left text-xs transition hover:border-[#007BFF]"
                  >
                    <p className="truncate font-bold text-voxly-text">
                      {prod.nombre}
                    </p>
                    <p className="font-mono text-[11px] font-bold text-[#007BFF]">
                      {formatGuaranies(prod.precioGs)}
                    </p>
                  </button>
                ))}
              </div>
            </div>

            {/* Ítems Seleccionados */}
            {manualForm.cart.length > 0 && (
              <div className="mt-4 space-y-2 rounded-2xl border border-voxly-border bg-voxly-elevated p-3.5">
                {manualForm.cart.map((c, idx) => (
                  <div
                    key={c.productoId}
                    className="flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <span className="font-bold text-voxly-text">
                      {c.cantidad}x {c.nombre}
                    </span>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        placeholder="Nota cocina (ej. sin cebolla)"
                        value={c.notasItem}
                        onChange={(e) => {
                          const val = e.target.value;
                          setManualForm((prev) => ({
                            ...prev,
                            cart: prev.cart.map((item, i) =>
                              i === idx ? { ...item, notasItem: val } : item
                            )
                          }));
                        }}
                        className="rounded-lg border border-voxly-border bg-voxly-surface px-2 py-1 text-[11px] text-voxly-text"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setManualForm((prev) => ({
                            ...prev,
                            cart: prev.cart.filter((_, i) => i !== idx)
                          }))
                        }
                        className="text-rose-400"
                      >
                        Quitar
                      </button>
                    </div>
                  </div>
                ))}

                <div className="flex items-center justify-between border-t border-voxly-border pt-2.5 font-mono text-sm font-extrabold text-[#007BFF]">
                  <span>TOTAL A COBRAR:</span>
                  <span>{formatGuaranies(manualResumen.total)}</span>
                </div>
              </div>
            )}

            <div className="mt-5 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setShowManualModal(false)}
                className="rounded-xl border border-voxly-border px-4 py-2 text-xs font-semibold text-voxly-muted"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={manualForm.cart.length === 0}
                className="rounded-xl bg-[#007BFF] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#0069D9] disabled:opacity-40"
              >
                Confirmar y Enviar a Cocina
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

export default function CajaPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[100dvh] items-center justify-center bg-[#0B0F19] text-white">
          <div className="h-7 w-7 animate-spin rounded-full border-2 border-white/20 border-t-[#007BFF]" />
        </div>
      }
    >
      <CajaKanbanContent />
    </Suspense>
  );
}
