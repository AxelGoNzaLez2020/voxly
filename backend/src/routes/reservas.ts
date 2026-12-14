import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import {
  DEFAULT_HORARIOS_RESERVA,
  maskEncryptedSecret,
  verificarDisponibilidadReserva,
  type BloqueOcupadoExternoInput,
  type EstadoReservaOperativo,
  type HorariosReservaConfig
} from "@voxly/logica";
import {
  decryptSecretAes256Gcm,
  encryptSecretAes256Gcm
} from "@voxly/logica/crypto";
import type {
  EvolutionWhatsAppProvider,
  GoogleCalendarClient,
  GoogleCalendarStoredTokens
} from "@voxly/apis";
import type { AppEnv } from "../config/env.js";
import { getPrismaClient } from "../lib/prisma.js";
import { firmarEstadoOAuth, verificarEstadoOAuth } from "../lib/oauth-state.js";
import { sendOrderOrReservationWhatsAppNotification } from "../lib/whatsapp-notifier.js";
import {
  createAuthMiddleware,
  type AuthenticatedSession
} from "../middleware/auth.js";

const CheckDisponibilidadSchema = z.object({
  sucursal_id: z.string().uuid(),
  fecha_hora_inicio: z.string().min(10),
  duracion_min: z.coerce.number().int().min(15).max(360).optional(),
  cantidad_personas: z.coerce.number().int().min(1).max(200),
  excluir_reserva_id: z.string().uuid().optional()
});

const CreateReservaSchema = z.object({
  sucursal_id: z.string().uuid(),
  nombre_cliente: z.string().min(2).max(120),
  telefono_cliente: z.string().min(5).max(40),
  cantidad_personas: z.coerce.number().int().min(1).max(200),
  fecha_hora_inicio: z.string().min(10),
  duracion_min: z.coerce.number().int().min(15).max(360).optional(),
  zona_o_mesa: z.string().max(80).nullable().optional(),
  canal: z.enum(["VOZ", "WHATSAPP", "MANUAL", "MOSTRADOR"]).default("MANUAL"),
  estado: z
    .enum([
      "PENDIENTE",
      "CONFIRMADA",
      "SENTADA",
      "COMPLETADA",
      "CANCELADA",
      "NO_SHOW"
    ])
    .default("CONFIRMADA"),
  notas: z.string().max(300).nullable().optional(),
  forzar_sobrecupo: z.boolean().optional().default(false)
});

const UpdateReservaEstadoSchema = z.object({
  estado: z.enum([
    "PENDIENTE",
    "CONFIRMADA",
    "SENTADA",
    "COMPLETADA",
    "CANCELADA",
    "NO_SHOW"
  ])
});

const UpdateConfigReservasSchema = z.object({
  sucursal_id: z.string().uuid(),
  acepta_reservas: z.boolean().optional(),
  capacidad_maxima_reservas: z.coerce.number().int().min(1).max(1000).optional(),
  duracion_reserva_min: z.coerce.number().int().min(15).max(360).optional(),
  google_calendar_id: z.string().min(1).max(160).optional(),
  horarios_reserva_json: z
    .object({
      diasHabilitados: z.array(z.number().int().min(0).max(6)).optional(),
      franjas: z.array(
        z.object({
          apertura: z.string().regex(/^\d{2}:\d{2}$/),
          cierre: z.string().regex(/^\d{2}:\d{2}$/)
        })
      )
    })
    .optional()
});

async function resolveAuthorizedBranchForReservas(
  session: AuthenticatedSession,
  requestedSucursalId?: string | null
): Promise<{
  readonly sucursalId: string;
  readonly organizacionId: string;
} | null> {
  const prisma = getPrismaClient();

  if (session.rol === "PIN_CAJA" || session.rol === "PIN_COCINA") {
    return null;
  }

  if (session.rol === "ENCARGADO") {
    if (!session.sucursalId || !session.organizacionId) return null;
    if (
      requestedSucursalId &&
      requestedSucursalId !== "ALL" &&
      requestedSucursalId !== session.sucursalId
    ) {
      return null;
    }
    return {
      sucursalId: session.sucursalId,
      organizacionId: session.organizacionId
    };
  }

  if (session.rol === "DUENO") {
    if (!session.organizacionId) return null;
    if (requestedSucursalId && requestedSucursalId !== "ALL") {
      const suc = await prisma.sucursal.findFirst({
        where: {
          id: requestedSucursalId,
          organizacion_id: session.organizacionId
        }
      });
      if (!suc) return null;
      return { sucursalId: suc.id, organizacionId: suc.organizacion_id };
    }
    const defaultSuc = await prisma.sucursal.findFirst({
      where: { organizacion_id: session.organizacionId },
      orderBy: [{ es_casa_matriz: "desc" }, { createdAt: "asc" }]
    });
    if (!defaultSuc) return null;
    return {
      sucursalId: defaultSuc.id,
      organizacionId: defaultSuc.organizacion_id
    };
  }

  if (session.rol === "SUPER_ADMIN") {
    if (requestedSucursalId && requestedSucursalId !== "ALL") {
      const suc = await prisma.sucursal.findUnique({
        where: { id: requestedSucursalId }
      });
      if (!suc) return null;
      return { sucursalId: suc.id, organizacionId: suc.organizacion_id };
    }
    const firstSuc = await prisma.sucursal.findFirst({
      orderBy: [{ es_casa_matriz: "desc" }, { createdAt: "asc" }]
    });
    if (!firstSuc) return null;
    return {
      sucursalId: firstSuc.id,
      organizacionId: firstSuc.organizacion_id
    };
  }

  return null;
}

function decryptBranchCalendarTokens(
  encryptedPayload: string | null,
  masterKeyHex: string
): GoogleCalendarStoredTokens | null {
  if (!encryptedPayload) return null;
  try {
    const json = decryptSecretAes256Gcm(encryptedPayload, masterKeyHex);
    return JSON.parse(json) as GoogleCalendarStoredTokens;
  } catch {
    return null;
  }
}

export async function registerReservasRoutes(
  app: FastifyInstance,
  env: AppEnv,
  googleCalendarClient: GoogleCalendarClient,
  whatsappProvider?: EvolutionWhatsAppProvider
): Promise<void> {
  const prisma = getPrismaClient();
  const { requireTenantMember } = createAuthMiddleware(env);

  // ==========================================================================
  // 1. LISTADO DE RESERVAS, AGENDA Y ESTADO DE GOOGLE CALENDAR POR SUCURSAL
  // ==========================================================================
  app.get(
    "/reservas",
    { preHandler: [requireTenantMember] },
    async (request: FastifyRequest, reply) => {
      const session = request.authSession;
      if (!session) return;

      const query = request.query as {
        sucursalId?: string;
        fecha?: string;
        desde?: string;
        hasta?: string;
      };

      const resolved = await resolveAuthorizedBranchForReservas(
        session,
        query.sucursalId
      );
      if (!resolved) {
        return reply.code(403).send({
          status: "error",
          code: "FORBIDDEN_RESERVAS",
          message: "No tienes permiso para acceder a las reservas de esta sucursal."
        });
      }

      const now = new Date();
      let startDate = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() - 7,
        0,
        0,
        0
      );
      let endDate = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() + 21,
        23,
        59,
        59,
        999
      );

      if (query.fecha) {
        startDate = new Date(`${query.fecha}T00:00:00`);
        endDate = new Date(`${query.fecha}T23:59:59.999`);
      } else if (query.desde && query.hasta) {
        startDate = new Date(`${query.desde}T00:00:00`);
        endDate = new Date(`${query.hasta}T23:59:59.999`);
      }

      const [sucursal, allBranches, reservas] = await Promise.all([
        prisma.sucursal.findUnique({
          where: { id: resolved.sucursalId },
          include: { organizacion: true }
        }),
        prisma.sucursal.findMany({
          where: { organizacion_id: resolved.organizacionId },
          orderBy: [{ es_casa_matriz: "desc" }, { createdAt: "asc" }]
        }),
        prisma.reserva.findMany({
          where: {
            organizacion_id: resolved.organizacionId,
            sucursal_id: resolved.sucursalId,
            fecha_hora_inicio: {
              gte: startDate,
              lte: endDate
            }
          },
          orderBy: { fecha_hora_inicio: "asc" }
        })
      ]);

      if (!sucursal) {
        return reply.code(404).send({ status: "error", code: "NOT_FOUND" });
      }

      const horariosReserva =
        (sucursal.horarios_reserva_json as HorariosReservaConfig | null) ??
        DEFAULT_HORARIOS_RESERVA;

      let bloquesExternos: readonly BloqueOcupadoExternoInput[] = [];
      if (
        sucursal.google_calendar_conectado &&
        sucursal.google_calendar_token_enc
      ) {
        const tokens = decryptBranchCalendarTokens(
          sucursal.google_calendar_token_enc,
          env.ENCRYPTION_MASTER_KEY
        );
        if (tokens) {
          bloquesExternos = await googleCalendarClient.getExternalBusySlots(
            tokens,
            sucursal.google_calendar_id ?? "primary",
            startDate,
            endDate
          );
        }
      }

      const mappedBranches = (
        session.rol === "ENCARGADO"
          ? allBranches.filter((b) => b.id === session.sucursalId)
          : allBranches
      ).map((b) => ({
        id: b.id,
        nombre: b.nombre,
        ciudad: b.ciudad,
        codigoAcceso: b.codigo_acceso,
        googleCalendarConectado: b.google_calendar_conectado
      }));

      return reply.send({
        status: "ok",
        sucursal: {
          id: sucursal.id,
          nombre: sucursal.nombre,
          ciudad: sucursal.ciudad,
          restauranteNombre: sucursal.organizacion.nombre,
          zonaHoraria: sucursal.organizacion.zona_horaria,
          aceptaReservas: sucursal.acepta_reservas,
          capacidadMaximaReservas: sucursal.capacidad_maxima_reservas,
          duracionReservaMin: sucursal.duracion_reserva_min,
          horariosReserva,
          googleCalendarConectado: sucursal.google_calendar_conectado,
          googleCalendarId: sucursal.google_calendar_id ?? "primary",
          maskedGoogleToken: maskEncryptedSecret(
            sucursal.google_calendar_token_enc
          )
        },
        sucursales: mappedBranches,
        bloquesOcupadosExternos: bloquesExternos,
        reservas: reservas.map((r) => ({
          id: r.id,
          sucursalId: r.sucursal_id,
          nombreCliente: r.nombre_cliente,
          telefonoCliente: r.telefono_cliente,
          cantidadPersonas: r.cantidad_personas,
          fechaHoraInicio: r.fecha_hora_inicio.toISOString(),
          fechaHoraFin: r.fecha_hora_fin.toISOString(),
          zonaOMesa: r.zona_o_mesa ?? "Salón Principal",
          canal: r.canal,
          estado: r.estado,
          notas: r.notas,
          googleEventId: r.google_event_id,
          sincronizadoGoogleCalendar: Boolean(r.google_event_id),
          createdAt: r.createdAt.toISOString()
        }))
      });
    }
  );

  // ==========================================================================
  // 2. VERIFICAR DISPONIBILIDAD EN VIVO (USANDO /logica)
  // ==========================================================================
  app.post(
    "/reservas/verificar-disponibilidad",
    { preHandler: [requireTenantMember] },
    async (request, reply) => {
      const session = request.authSession;
      const parsed = CheckDisponibilidadSchema.safeParse(request.body);
      if (!session || !parsed.success) {
        return reply.code(400).send({
          status: "error",
          code: "INVALID_CHECK_PAYLOAD",
          message: "Datos de consulta de disponibilidad inválidos."
        });
      }

      const d = parsed.data;
      const resolved = await resolveAuthorizedBranchForReservas(
        session,
        d.sucursal_id
      );
      if (!resolved) {
        return reply.code(403).send({ status: "error", code: "FORBIDDEN" });
      }

      const sucursal = await prisma.sucursal.findUnique({
        where: { id: resolved.sucursalId },
        include: { organizacion: true }
      });
      if (!sucursal) {
        return reply.code(404).send({ status: "error", code: "NOT_FOUND" });
      }

      const inicio = new Date(d.fecha_hora_inicio);
      const duracionMin = d.duracion_min ?? sucursal.duracion_reserva_min;
      const fin = new Date(inicio.getTime() + duracionMin * 60 * 1000);

      const windowStart = new Date(inicio.getTime() - 4 * 3600 * 1000);
      const windowEnd = new Date(fin.getTime() + 4 * 3600 * 1000);

      const reservasCercanas = await prisma.reserva.findMany({
        where: {
          organizacion_id: resolved.organizacionId,
          sucursal_id: resolved.sucursalId,
          fecha_hora_inicio: { lte: windowEnd },
          fecha_hora_fin: { gte: windowStart }
        }
      });

      let bloquesExternos: readonly BloqueOcupadoExternoInput[] = [];
      if (
        sucursal.google_calendar_conectado &&
        sucursal.google_calendar_token_enc
      ) {
        const tokens = decryptBranchCalendarTokens(
          sucursal.google_calendar_token_enc,
          env.ENCRYPTION_MASTER_KEY
        );
        if (tokens) {
          bloquesExternos = await googleCalendarClient.getExternalBusySlots(
            tokens,
            sucursal.google_calendar_id ?? "primary",
            windowStart,
            windowEnd
          );
        }
      }

      const disponibilidad = verificarDisponibilidadReserva(
        reservasCercanas.map((r) => ({
          id: r.id,
          fecha_hora_inicio: r.fecha_hora_inicio,
          fecha_hora_fin: r.fecha_hora_fin,
          cantidad_personas: r.cantidad_personas,
          estado: r.estado as EstadoReservaOperativo
        })),
        bloquesExternos,
        {
          fecha_hora_inicio: inicio,
          fecha_hora_fin: fin,
          cantidad_personas: d.cantidad_personas,
          ...(d.excluir_reserva_id
            ? { excluir_reserva_id: d.excluir_reserva_id }
            : {})
        },
        {
          acepta_reservas: sucursal.acepta_reservas,
          capacidad_maxima_reservas: sucursal.capacidad_maxima_reservas,
          duracion_reserva_min: duracionMin,
          horarios_reserva_json:
            (sucursal.horarios_reserva_json as HorariosReservaConfig | null) ??
            DEFAULT_HORARIOS_RESERVA,
          zona_horaria: sucursal.organizacion.zona_horaria
        }
      );

      return reply.send({
        status: "ok",
        disponibilidad
      });
    }
  );

  // ==========================================================================
  // 3. CREAR NUEVA RESERVA + SINCRONIZACIÓN AUTOMÁTICA CON GOOGLE CALENDAR
  // ==========================================================================
  app.post(
    "/reservas",
    { preHandler: [requireTenantMember] },
    async (request, reply) => {
      const session = request.authSession;
      const parsed = CreateReservaSchema.safeParse(request.body);
      if (!session || !parsed.success) {
        return reply.code(400).send({
          status: "error",
          code: "INVALID_RESERVA_PAYLOAD",
          message:
            parsed.error?.issues[0]?.message ?? "Datos de reserva inválidos."
        });
      }

      const d = parsed.data;
      const resolved = await resolveAuthorizedBranchForReservas(
        session,
        d.sucursal_id
      );
      if (!resolved) {
        return reply.code(403).send({ status: "error", code: "FORBIDDEN" });
      }

      const sucursal = await prisma.sucursal.findUnique({
        where: { id: resolved.sucursalId },
        include: { organizacion: true }
      });
      if (!sucursal) {
        return reply.code(404).send({ status: "error", code: "NOT_FOUND" });
      }

      const inicio = new Date(d.fecha_hora_inicio);
      const duracionMin = d.duracion_min ?? sucursal.duracion_reserva_min;
      const fin = new Date(inicio.getTime() + duracionMin * 60 * 1000);

      const windowStart = new Date(inicio.getTime() - 4 * 3600 * 1000);
      const windowEnd = new Date(fin.getTime() + 4 * 3600 * 1000);

      const reservasCercanas = await prisma.reserva.findMany({
        where: {
          organizacion_id: resolved.organizacionId,
          sucursal_id: resolved.sucursalId,
          fecha_hora_inicio: { lte: windowEnd },
          fecha_hora_fin: { gte: windowStart }
        }
      });

      const disponibilidad = verificarDisponibilidadReserva(
        reservasCercanas.map((r) => ({
          id: r.id,
          fecha_hora_inicio: r.fecha_hora_inicio,
          fecha_hora_fin: r.fecha_hora_fin,
          cantidad_personas: r.cantidad_personas,
          estado: r.estado as EstadoReservaOperativo
        })),
        [],
        {
          fecha_hora_inicio: inicio,
          fecha_hora_fin: fin,
          cantidad_personas: d.cantidad_personas
        },
        {
          acepta_reservas: sucursal.acepta_reservas,
          capacidad_maxima_reservas: sucursal.capacidad_maxima_reservas,
          duracion_reserva_min: duracionMin,
          horarios_reserva_json:
            (sucursal.horarios_reserva_json as HorariosReservaConfig | null) ??
            DEFAULT_HORARIOS_RESERVA,
          zona_horaria: sucursal.organizacion.zona_horaria
        }
      );

      if (!disponibilidad.disponible && !d.forzar_sobrecupo) {
        return reply.code(409).send({
          status: "error",
          code: disponibilidad.codigo,
          message: disponibilidad.mensaje,
          disponibilidad
        });
      }

      const created = await prisma.$transaction(async (tx) => {
        const cliente = await tx.cliente.upsert({
          where: {
            organizacion_id_telefono: {
              organizacion_id: resolved.organizacionId,
              telefono: d.telefono_cliente.trim()
            }
          },
          update: {
            nombre: d.nombre_cliente.trim()
          },
          create: {
            organizacion_id: resolved.organizacionId,
            telefono: d.telefono_cliente.trim(),
            nombre: d.nombre_cliente.trim()
          }
        });

        return tx.reserva.create({
          data: {
            organizacion_id: resolved.organizacionId,
            sucursal_id: resolved.sucursalId,
            cliente_id: cliente.id,
            nombre_cliente: d.nombre_cliente.trim(),
            telefono_cliente: d.telefono_cliente.trim(),
            cantidad_personas: d.cantidad_personas,
            fecha_hora_inicio: inicio,
            fecha_hora_fin: fin,
            zona_o_mesa: d.zona_o_mesa?.trim() || "Salón Principal",
            canal: d.canal === "MOSTRADOR" ? "MANUAL" : d.canal,
            estado: d.estado,
            notas: d.notas?.trim() || null
          }
        });
      });

      let googleEventId: string | null = null;
      if (
        sucursal.google_calendar_conectado &&
        sucursal.google_calendar_token_enc
      ) {
        const tokens = decryptBranchCalendarTokens(
          sucursal.google_calendar_token_enc,
          env.ENCRYPTION_MASTER_KEY
        );
        if (tokens) {
          const syncRes = await googleCalendarClient.createCalendarEvent(
            tokens,
            sucursal.google_calendar_id ?? "primary",
            {
              reservaId: created.id,
              sucursalNombre: sucursal.nombre,
              restauranteNombre: sucursal.organizacion.nombre,
              nombreCliente: created.nombre_cliente,
              telefonoCliente: created.telefono_cliente,
              cantidadPersonas: created.cantidad_personas,
              fechaHoraInicio: created.fecha_hora_inicio,
              fechaHoraFin: created.fecha_hora_fin,
              zonaOMesa: created.zona_o_mesa,
              canal: created.canal,
              estado: created.estado,
              notas: created.notas,
              timeZone: sucursal.organizacion.zona_horaria
            }
          );

          if (syncRes.ok && syncRes.googleEventId) {
            googleEventId = syncRes.googleEventId;
            await prisma.reserva.update({
              where: { id: created.id },
              data: { google_event_id: googleEventId }
            });
          }
        }
      }

      return reply.code(201).send({
        status: "ok",
        reserva: {
          id: created.id,
          nombreCliente: created.nombre_cliente,
          telefonoCliente: created.telefono_cliente,
          cantidadPersonas: created.cantidad_personas,
          fechaHoraInicio: created.fecha_hora_inicio.toISOString(),
          fechaHoraFin: created.fecha_hora_fin.toISOString(),
          zonaOMesa: created.zona_o_mesa,
          canal: created.canal,
          estado: created.estado,
          notas: created.notas,
          googleEventId,
          sincronizadoGoogleCalendar: Boolean(googleEventId)
        },
        disponibilidad
      });
    }
  );

  // ==========================================================================
  // 4. CAMBIAR ESTADO DE RESERVA (PENDIENTE -> CONFIRMADA -> SENTADA -> COMPLETADA / CANCELADA / NO_SHOW)
  // ==========================================================================
  app.patch(
    "/reservas/:reservaId/estado",
    { preHandler: [requireTenantMember] },
    async (request, reply) => {
      const session = request.authSession;
      const { reservaId } = request.params as { reservaId: string };
      const parsed = UpdateReservaEstadoSchema.safeParse(request.body);
      if (!session || !parsed.success) {
        return reply.code(400).send({ status: "error", code: "INVALID_STATE" });
      }

      const reserva = await prisma.reserva.findUnique({
        where: { id: reservaId },
        include: {
          sucursal: { include: { organizacion: true } }
        }
      });

      if (!reserva) {
        return reply.code(404).send({ status: "error", code: "NOT_FOUND" });
      }

      const resolved = await resolveAuthorizedBranchForReservas(
        session,
        reserva.sucursal_id
      );
      if (!resolved) {
        return reply.code(403).send({ status: "error", code: "FORBIDDEN" });
      }

      const updated = await prisma.reserva.update({
        where: { id: reserva.id },
        data: { estado: parsed.data.estado }
      });

      // Notificación automática limpia al WhatsApp del cliente al confirmar o cancelar reserva (Tarea 4.D)
      if (
        whatsappProvider &&
        updated.telefono_cliente &&
        (parsed.data.estado === "CONFIRMADA" ||
          parsed.data.estado === "CANCELADA")
      ) {
        const fechaStr = updated.fecha_hora_inicio.toLocaleString("es-PY", {
          timeZone: reserva.sucursal.organizacion.zona_horaria,
          day: "2-digit",
          month: "2-digit",
          hour: "2-digit",
          minute: "2-digit"
        });
        const rawMessage =
          parsed.data.estado === "CONFIRMADA"
            ? `Hola ${updated.nombre_cliente}, tu reserva para ${updated.cantidad_personas} personas el ${fechaStr} en ${reserva.sucursal.nombre} está confirmada.`
            : `Hola ${updated.nombre_cliente}, te confirmamos que tu reserva del ${fechaStr} en ${reserva.sucursal.nombre} fue cancelada.`;

        void sendOrderOrReservationWhatsAppNotification({
          whatsappProvider,
          organizacionId: resolved.organizacionId,
          sucursalId: resolved.sucursalId,
          clienteId: updated.cliente_id,
          telefonoCliente: updated.telefono_cliente,
          rawMessage,
          categoriaNotificacion: "RESERVA"
        });
      }

      if (
        reserva.sucursal.google_calendar_conectado &&
        reserva.sucursal.google_calendar_token_enc &&
        reserva.google_event_id
      ) {
        const tokens = decryptBranchCalendarTokens(
          reserva.sucursal.google_calendar_token_enc,
          env.ENCRYPTION_MASTER_KEY
        );
        if (tokens) {
          if (
            parsed.data.estado === "CANCELADA" ||
            parsed.data.estado === "NO_SHOW"
          ) {
            await googleCalendarClient.cancelCalendarEvent(
              tokens,
              reserva.sucursal.google_calendar_id ?? "primary",
              reserva.google_event_id
            );
          } else {
            await googleCalendarClient.updateCalendarEvent(
              tokens,
              reserva.sucursal.google_calendar_id ?? "primary",
              reserva.google_event_id,
              {
                reservaId: updated.id,
                sucursalNombre: reserva.sucursal.nombre,
                restauranteNombre: reserva.sucursal.organizacion.nombre,
                nombreCliente: updated.nombre_cliente,
                telefonoCliente: updated.telefono_cliente,
                cantidadPersonas: updated.cantidad_personas,
                fechaHoraInicio: updated.fecha_hora_inicio,
                fechaHoraFin: updated.fecha_hora_fin,
                zonaOMesa: updated.zona_o_mesa,
                canal: updated.canal,
                estado: updated.estado,
                notas: updated.notas,
                timeZone: reserva.sucursal.organizacion.zona_horaria
              }
            );
          }
        }
      }

      return reply.send({
        status: "ok",
        reserva: {
          id: updated.id,
          estado: updated.estado
        }
      });
    }
  );

  // ==========================================================================
  // 5. CONFIGURACIÓN DE RESERVAS Y CONEXIÓN GOOGLE CALENDAR POR SUCURSAL
  // ==========================================================================
  app.put(
    "/reservas/configuracion",
    { preHandler: [requireTenantMember] },
    async (request, reply) => {
      const session = request.authSession;
      const parsed = UpdateConfigReservasSchema.safeParse(request.body);
      if (!session || !parsed.success) {
        return reply.code(400).send({
          status: "error",
          code: "INVALID_RESERVAS_CONFIG",
          message: "Configuración de reservas inválida."
        });
      }

      const d = parsed.data;
      const resolved = await resolveAuthorizedBranchForReservas(
        session,
        d.sucursal_id
      );
      if (!resolved) {
        return reply.code(403).send({ status: "error", code: "FORBIDDEN" });
      }

      const updated = await prisma.sucursal.update({
        where: { id: resolved.sucursalId },
        data: {
          ...(d.acepta_reservas !== undefined
            ? { acepta_reservas: d.acepta_reservas }
            : {}),
          ...(d.capacidad_maxima_reservas !== undefined
            ? { capacidad_maxima_reservas: d.capacidad_maxima_reservas }
            : {}),
          ...(d.duracion_reserva_min !== undefined
            ? { duracion_reserva_min: d.duracion_reserva_min }
            : {}),
          ...(d.google_calendar_id !== undefined
            ? { google_calendar_id: d.google_calendar_id.trim() }
            : {}),
          ...(d.horarios_reserva_json !== undefined
            ? { horarios_reserva_json: d.horarios_reserva_json }
            : {})
        }
      });

      return reply.send({
        status: "ok",
        configuracion: {
          aceptaReservas: updated.acepta_reservas,
          capacidadMaximaReservas: updated.capacidad_maxima_reservas,
          duracionReservaMin: updated.duracion_reserva_min,
          googleCalendarId: updated.google_calendar_id ?? "primary",
          horariosReserva:
            updated.horarios_reserva_json ?? DEFAULT_HORARIOS_RESERVA
        }
      });
    }
  );

  // Obtener URL OAuth o Vincular Google Calendar de la Sucursal
  app.get(
    "/reservas/google-calendar/auth-url",
    { preHandler: [requireTenantMember] },
    async (request, reply) => {
      const session = request.authSession;
      if (!session) return;
      const query = request.query as { sucursalId?: string };
      const resolved = await resolveAuthorizedBranchForReservas(
        session,
        query.sucursalId
      );
      if (!resolved) {
        return reply.code(403).send({ status: "error", code: "FORBIDDEN" });
      }

      // state firmado: ata la vuelta de Google a esta sucursal y a este usuario (15 min).
      const authInfo = googleCalendarClient.buildBranchAuthUrl({
        sucursalId: resolved.sucursalId,
        stateToken: firmarEstadoOAuth(
          { sucursalId: resolved.sucursalId, userId: session.userId },
          env.SESSION_SECRET
        )
      });

      return reply.send({
        status: "ok",
        mode: authInfo.mode,
        authUrl: authInfo.authUrl
      });
    }
  );

  // Conectar Google Calendar (soporta tanto callback OAuth como vinculación directa en 1 clic)
  app.post(
    "/reservas/google-calendar/connect",
    { preHandler: [requireTenantMember] },
    async (request, reply) => {
      const session = request.authSession;
      const body = z
        .object({
          sucursal_id: z.string().uuid(),
          calendar_id: z.string().optional(),
          code: z.string().optional()
        })
        .safeParse(request.body);

      if (!session || !body.success) {
        return reply.code(400).send({ status: "error", code: "INVALID_BODY" });
      }

      const resolved = await resolveAuthorizedBranchForReservas(
        session,
        body.data.sucursal_id
      );
      if (!resolved) {
        return reply.code(403).send({ status: "error", code: "FORBIDDEN" });
      }

      let tokens: Awaited<ReturnType<typeof googleCalendarClient.exchangeCodeForTokens>>;
      try {
        tokens = await googleCalendarClient.exchangeCodeForTokens(
          body.data.code ?? `sim_gcal_${resolved.sucursalId}`
        );
      } catch {
        return reply.code(400).send({
          status: "error",
          code: "GCAL_CODE_INVALIDO",
          message: "No se pudo validar la autorización de Google Calendar."
        });
      }
      const encryptedTokens = encryptSecretAes256Gcm(
        JSON.stringify(tokens),
        env.ENCRYPTION_MASTER_KEY
      );

      const updated = await prisma.sucursal.update({
        where: { id: resolved.sucursalId },
        data: {
          google_calendar_conectado: true,
          google_calendar_id: body.data.calendar_id?.trim() || "primary",
          google_calendar_token_enc: encryptedTokens
        }
      });

      return reply.send({
        status: "ok",
        googleCalendarConectado: updated.google_calendar_conectado,
        googleCalendarId: updated.google_calendar_id,
        maskedGoogleToken: maskEncryptedSecret(
          updated.google_calendar_token_enc
        ),
        mode: tokens.mode
      });
    }
  );

  // Vuelta de Google: exige la sesión del mismo usuario que inició el flujo y un state
  // firmado y vigente. Sin eso, nadie puede vincular su calendario a una sucursal ajena.
  app.get(
    "/reservas/google-calendar/callback",
    { preHandler: [requireTenantMember] },
    async (request, reply) => {
    const session = request.authSession;
    const query = request.query as { code?: string; state?: string };
    if (!session || !query.code || !query.state) {
      return reply.redirect("/dashboard/reservas?gcal=error");
    }
    const estado = verificarEstadoOAuth(query.state, env.SESSION_SECRET);
    if (!estado || estado.userId !== session.userId) {
      return reply.redirect("/dashboard/reservas?gcal=error");
    }
    const autorizada = await resolveAuthorizedBranchForReservas(session, estado.sucursalId);
    if (!autorizada || autorizada.sucursalId !== estado.sucursalId) {
      return reply.redirect("/dashboard/reservas?gcal=error");
    }

    try {
      const tokens = await googleCalendarClient.exchangeCodeForTokens(
        query.code
      );
      const encryptedTokens = encryptSecretAes256Gcm(
        JSON.stringify(tokens),
        env.ENCRYPTION_MASTER_KEY
      );

      await prisma.sucursal.update({
        where: { id: estado.sucursalId },
        data: {
          google_calendar_conectado: true,
          google_calendar_id: "primary",
          google_calendar_token_enc: encryptedTokens
        }
      });

      return reply.redirect(
        `/dashboard/reservas?sucursalId=${encodeURIComponent(
          estado.sucursalId
        )}&gcal=connected`
      );
    } catch {
      return reply.redirect("/dashboard/reservas?gcal=error");
    }
  }
  );

  // Sincronizar Ahora todas las reservas activas de la sucursal con Google Calendar
  app.post(
    "/reservas/google-calendar/sync-now",
    { preHandler: [requireTenantMember] },
    async (request, reply) => {
      const session = request.authSession;
      const body = z
        .object({ sucursal_id: z.string().uuid() })
        .safeParse(request.body);
      if (!session || !body.success) {
        return reply.code(400).send({ status: "error", code: "INVALID_BODY" });
      }

      const resolved = await resolveAuthorizedBranchForReservas(
        session,
        body.data.sucursal_id
      );
      if (!resolved) {
        return reply.code(403).send({ status: "error", code: "FORBIDDEN" });
      }

      const sucursal = await prisma.sucursal.findUnique({
        where: { id: resolved.sucursalId },
        include: { organizacion: true }
      });

      if (
        !sucursal ||
        !sucursal.google_calendar_conectado ||
        !sucursal.google_calendar_token_enc
      ) {
        return reply.code(400).send({
          status: "error",
          code: "GCAL_NOT_CONNECTED",
          message: "Conecta primero Google Calendar en esta sucursal."
        });
      }

      const tokens = decryptBranchCalendarTokens(
        sucursal.google_calendar_token_enc,
        env.ENCRYPTION_MASTER_KEY
      );
      if (!tokens) {
        return reply.code(400).send({
          status: "error",
          code: "INVALID_GCAL_TOKEN",
          message: "Reconecta Google Calendar para refrescar las credenciales."
        });
      }

      const pendingSync = await prisma.reserva.findMany({
        where: {
          organizacion_id: resolved.organizacionId,
          sucursal_id: resolved.sucursalId,
          google_event_id: null,
          estado: { in: ["PENDIENTE", "CONFIRMADA", "SENTADA"] }
        }
      });

      let syncedCount = 0;
      for (const r of pendingSync) {
        const resSync = await googleCalendarClient.createCalendarEvent(
          tokens,
          sucursal.google_calendar_id ?? "primary",
          {
            reservaId: r.id,
            sucursalNombre: sucursal.nombre,
            restauranteNombre: sucursal.organizacion.nombre,
            nombreCliente: r.nombre_cliente,
            telefonoCliente: r.telefono_cliente,
            cantidadPersonas: r.cantidad_personas,
            fechaHoraInicio: r.fecha_hora_inicio,
            fechaHoraFin: r.fecha_hora_fin,
            zonaOMesa: r.zona_o_mesa,
            canal: r.canal,
            estado: r.estado,
            notas: r.notas,
            timeZone: sucursal.organizacion.zona_horaria
          }
        );

        if (resSync.ok && resSync.googleEventId) {
          await prisma.reserva.update({
            where: { id: r.id },
            data: { google_event_id: resSync.googleEventId }
          });
          syncedCount++;
        }
      }

      return reply.send({
        status: "ok",
        syncedCount
      });
    }
  );

  // Desconectar Google Calendar de la Sucursal
  app.post(
    "/reservas/google-calendar/disconnect",
    { preHandler: [requireTenantMember] },
    async (request, reply) => {
      const session = request.authSession;
      const body = z
        .object({ sucursal_id: z.string().uuid() })
        .safeParse(request.body);
      if (!session || !body.success) {
        return reply.code(400).send({ status: "error", code: "INVALID_BODY" });
      }

      const resolved = await resolveAuthorizedBranchForReservas(
        session,
        body.data.sucursal_id
      );
      if (!resolved) {
        return reply.code(403).send({ status: "error", code: "FORBIDDEN" });
      }

      await prisma.sucursal.update({
        where: { id: resolved.sucursalId },
        data: {
          google_calendar_conectado: false,
          google_calendar_token_enc: null
        }
      });

      return reply.send({
        status: "ok",
        googleCalendarConectado: false
      });
    }
  );
}
