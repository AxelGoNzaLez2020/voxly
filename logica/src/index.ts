/**
 * @voxly/logica
 * Paquete puro, isomórfico y determinista de lógica de negocio y localización Multi-Sucursal.
 * 100% compatible con navegador (/frontend) y servidor (/backend).
 * Para cifrado AES-256-GCM en servidor, usar el subpath `@voxly/logica/crypto`.
 * PROHIBIDO importar clientes HTTP, React, Prisma, node:crypto o /apis aquí.
 */

export {
  calcularResumenPedido,
  evaluarCancelacionPedido,
  validarTransicionPedido,
  type CalculoResumenPedidoInput,
  type CanceladoPorActor,
  type ConfigCancelacionSucursal,
  type EstadoPedidoOperativo,
  type ItemCalculoPedidoInput,
  type ItemPedidoCalculado,
  type ModificadorSeleccionadoInput,
  type PedidoParaCancelacion,
  type ResultadoEvaluacionCancelacion,
  type ResumenPedidoCalculado,
  type TipoEntregaPedido
} from "./pedidos.js";

export {
  construirMatrizCalorHorarios,
  DEFAULT_HORARIOS_RESERVA,
  extractLocalDayAndTime,
  verificarDisponibilidadReserva,
  type BloqueOcupadoExternoInput,
  type CanalReservaOperativo,
  type CeldaCalorHorario,
  type ConfigReservasSucursalInput,
  type EstadoReservaOperativo,
  type EventoActividadInput,
  type FranjaHorariaReserva,
  type HorariosReservaConfig,
  type MatrizCalorHorariosResult,
  type ReservaExistenteInput,
  type ResultadoDisponibilidadReserva,
  type SolicitudReservaInput,
  type TipoEventoCalor
} from "./reservas-analytics.js";

export {
  calcularDelayHumano,
  construirSystemPromptWhatsApp,
  sanitizarRespuestaHumana,
  type ConstruirSystemPromptWhatsAppInput,
  type MemoriaClienteContextoInput,
  type ModoAudioWhatsApp,
  type NivelEmojisBot,
  type NivelFormalidadBot,
  type PlatoResumenContextoInput,
  type ResultadoDelayHumano,
  type ZonaDeliveryResumenInput
} from "./whatsapp-brain.js";

export {
  ajustesPorEstiloVoz,
  construirSystemPromptVoz,
  DEFAULT_PLANES_CONFIG_VOZ,
  ESTILOS_VOZ,
  etiquetaPlan,
  evaluarAdmisionLlamada,
  evaluarVozCatalogoParaOrganizacion,
  instruccionTonoPorEstilo,
  normalizarEstiloVoz,
  normalizarMatrizPlanesVoz,
  puedeUsarAudioWhatsApp,
  resolverCapacidadesPlan,
  resolverVozActiva,
  type AjustesVozElevenLabs,
  type CapacidadesPlanResueltas,
  type EstadoVozCatalogoOperativo,
  type EstiloVozOperativo,
  type TipoVozCatalogoOperativo,
  type VozCatalogoResolverInput,
  type ConfigGlobalVozInput,
  type ContextoSucursalVozInput,
  type EstadoLlamadaVozOperativo,
  type EvaluarAdmisionLlamadaInput,
  type MatrizPlanesVozConfig,
  type OrganizacionPlanVozInput,
  type PlanCapacidadVozConfig,
  type PoliticaDesbordeConcurrencia,
  type PoliticaExcesoMinutos,
  type ProveedorTelefonia,
  type ResultadoAdmisionLlamada,
  type SentimientoLlamadaOperativo,
  type SucursalVozInput,
  type VozActivaResuelta,
  type VozUtilizadaTipoOperativo
} from "./voz-concurrencia.js";

/**
 * Devuelve una máscara segura (`••••••••9f3a`) a partir de un payload cifrado v1:iv:tag:cipher
 * sin desencriptar ni requerir `node:crypto`.
 */
export function maskEncryptedSecret(
  encryptedPayload: string | null | undefined
): string | null {
  if (!encryptedPayload) {
    return null;
  }
  const parts = encryptedPayload.split(":");
  const cipherPart = parts[3];
  if (!cipherPart || cipherPart.length < 4) {
    return "••••••••";
  }
  return `••••••••${cipherPart.slice(-4)}`;
}

export type TenantRubro =
  | "GASTRONOMIA"
  | "RESTAURANTE"
  | "HOTEL"
  | "LAVADERO"
  | "CLINICA"
  | "COMERCIO_MINORISTA"
  | "OTRO";

export type UserRole =
  | "SUPER_ADMIN"
  | "DUENO"
  | "ENCARGADO"
  | "PIN_CAJA"
  | "PIN_COCINA";

export type PlanSaaS = "ESENCIAL" | "PRO" | "ENTERPRISE";

export type ModoCanales = "POR_SUCURSAL" | "CENTRALIZADO";

export type CurrencyCode = "PYG" | "USD" | "BRL" | "ARS";

export const DEFAULT_PARAGUAY_TIMEZONE = "America/Asuncion" as const;
export const DEFAULT_PARAGUAY_CURRENCY: CurrencyCode = "PYG";
export const DEFAULT_PARAGUAY_LOCALE = "es-PY" as const;

/**
 * Contexto inmutable y verificado en servidor para aislar cada operación Multi-Tenant / Multi-Sucursal.
 * `organizacionId` y `sucursalId` jamás provienen del body del cliente; se inyectan desde la cookie JWT verificada.
 */
export interface TenantContext {
  readonly organizacionId: string;
  /** Alias retrocompatible con reglas de restaurante_id */
  readonly restauranteId: string;
  readonly sucursalId: string | null;
  readonly slug: string;
  readonly rubro: TenantRubro;
  readonly timezone: string;
  readonly currency: CurrencyCode;
  readonly locale: string;
}

export interface FormatGuaraniesOptions {
  /** Si es true (por defecto), antepone el prefijo "Gs. " */
  readonly includeSymbol?: boolean;
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function slugifyTenantName(nombre: string): string {
  const cleaned = nombre
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

  return cleaned.length > 0 ? cleaned : "org-voxly";
}

export function calculateVoiceQuotaStatus(
  usedMinutes: number,
  limitMinutes: number
): {
  readonly percentage: number;
  readonly level: "NORMAL" | "ALERTA_80" | "LIMITE_100";
} {
  const safeLimit = Math.max(limitMinutes, 1);
  const safeUsed = Math.max(usedMinutes, 0);
  const pct = Math.min(Math.round((safeUsed / safeLimit) * 100), 999);

  if (pct >= 100) {
    return { percentage: pct, level: "LIMITE_100" };
  }
  if (pct >= 80) {
    return { percentage: pct, level: "ALERTA_80" };
  }
  return { percentage: pct, level: "NORMAL" };
}

export function formatGuaranies(
  amount: number | bigint,
  options?: FormatGuaraniesOptions
): string {
  const includeSymbol = options?.includeSymbol ?? true;

  let roundedInteger: bigint;

  if (typeof amount === "bigint") {
    roundedInteger = amount;
  } else {
    if (!Number.isFinite(amount)) {
      throw new RangeError(
        "El monto en Guaraníes debe ser un número finito válido."
      );
    }
    roundedInteger = BigInt(Math.round(amount));
  }

  const isNegative = roundedInteger < 0n;
  const absoluteValue = isNegative ? -roundedInteger : roundedInteger;

  const formattedDigits = absoluteValue
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ".");

  const prefix = includeSymbol ? "Gs. " : "";
  return isNegative
    ? `-${prefix}${formattedDigits}`
    : `${prefix}${formattedDigits}`;
}

export function createTenantContext(input: {
  readonly organizacionId?: string;
  readonly restauranteId?: string;
  readonly sucursalId?: string | null;
  readonly slug: string;
  readonly rubro?: TenantRubro;
  readonly timezone?: string;
  readonly currency?: CurrencyCode;
  readonly locale?: string;
}): TenantContext {
  const rawOrgId = (input.organizacionId ?? input.restauranteId ?? "").trim();
  const trimmedSlug = input.slug.trim();

  if (rawOrgId.length === 0) {
    throw new Error(
      "VIOLACIÓN ZERO-TRUST: organizacionId / restauranteId no puede estar vacío en TenantContext."
    );
  }

  if (trimmedSlug.length === 0) {
    throw new Error("El slug del tenant no puede estar vacío en TenantContext.");
  }

  return Object.freeze({
    organizacionId: rawOrgId,
    restauranteId: rawOrgId,
    sucursalId: input.sucursalId ?? null,
    slug: trimmedSlug,
    rubro: input.rubro ?? "GASTRONOMIA",
    timezone: input.timezone ?? DEFAULT_PARAGUAY_TIMEZONE,
    currency: input.currency ?? DEFAULT_PARAGUAY_CURRENCY,
    locale: input.locale ?? DEFAULT_PARAGUAY_LOCALE
  });
}

export {
  calcularVariacionPorcentual,
  claveDiaLocal,
  construirSerieDiaria,
  normalizarNombrePlato,
  rankingPlatosMasVendidos,
  type EventoSerieDiariaInput,
  type ItemVendidoInput,
  type PlatoMasVendido,
  type PuntoSerieDiaria
} from "./dashboard-analytics.js";

export {
  CATEGORIAS_CARTA_SUGERIDAS,
  calcularRangoReporte,
  deduplicarPlatosImportados,
  inicioDiaLocalUtc,
  planificarImportacionCarta,
  sumarDiasLocal,
  type ActualizacionPlatoPlan,
  type ModificadorImportadoInput,
  type ModoImportacionCarta,
  type PlanImportacionCarta,
  type PlatoExistenteInput,
  type PlatoImportadoInput,
  type PresetRangoReporte,
  type RangoReporte
} from "./carta-menu.js";

export {
  digitosFaltantesTelefonoPY,
  digitosLocalesTelefonoPY,
  esTelefonoPYValido,
  formatearDigitosTelefonoPY,
  MAX_DIGITOS_TELEFONO_PY,
  normalizarTelefonoPY,
  PREFIJO_PARAGUAY,
  tipoTelefonoPY,
  type TipoTelefonoPY
} from "./telefono-py.js";

export {
  DOMINIOS_GMAIL,
  esServidorCorreoGoogle,
  revisarCorreoGoogle,
  type RevisionCorreoGoogle
} from "./correo-google.js";

export {
  calcularFacturaUso,
  COSTOS_PROVEEDORES,
  costoLlamadaMicros,
  costoTurnoChatMicros,
  formatUsdCents,
  MICROS_POR_CENTAVO,
  minutosFacturablesLlamada,
  montoCuotaInstalacionCents,
  periodoAnterior,
  type EntradaFacturaUso,
  type FacturaUso,
  type UsoTurnoChat
} from "./facturacion-uso.js";

export {
  construirHorariosAtencion,
  errorDiaAtencion,
  estadoAtencionAhora,
  horariosAtencionConfigurados,
  leerHorariosAtencion,
  MAX_FRANJAS_POR_DIA,
  NOMBRES_DIAS_ATENCION,
  resumenHorariosAtencion,
  textoHorariosAntiguo,
  textoHorariosParaBot,
  type DiaAtencion,
  type EstadoAtencionAhora,
  type FranjaAtencion,
  type HorariosAtencionV2
} from "./horarios-atencion.js";
