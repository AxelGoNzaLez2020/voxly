import type { FastifyInstance } from "fastify";
import {
  calcularVariacionPorcentual,
  construirMatrizCalorHorarios,
  construirSerieDiaria,
  rankingPlatosMasVendidos,
  resolverCapacidadesPlan,
  type EventoActividadInput,
  type EventoSerieDiariaInput
} from "@voxly/logica";
import { horariosAtencionConfigurados } from "@voxly/logica";
import type { EvolutionWhatsAppProvider } from "@voxly/apis";
import type { AppEnv } from "../config/env.js";
import {
  countActiveCalls,
  getOrCreateGlobalVoiceConfig
} from "../lib/concurrency-locks.js";
import { getPrismaClient } from "../lib/prisma.js";
import { createAuthMiddleware } from "../middleware/auth.js";
import { refreshBranchWhatsAppStatus } from "../lib/whatsapp-status.js";

/**
 * Rutas Ejecutivas Multi-Sucursal para DUENO y ENCARGADO (/dashboard — Fase 2.5).
 * Incluye KPIs ejecutivos reales, Detector de Calor de Horarios Pico (Heatmap 7x14),
 * Estadísticas de Duración de Llamadas IA, Agenda de Reservas de Hoy y Conciliación Rápida Digital.
 */
export async function registerTenantRoutes(
  app: FastifyInstance,
  env: AppEnv,
  whatsappProvider: EvolutionWhatsAppProvider
): Promise<void> {
  const prisma = getPrismaClient();
  const { requireTenantMember } = createAuthMiddleware(env);

  app.get(
    "/tenant/dashboard-summary",
    { preHandler: [requireTenantMember] },
    async (request, reply) => {
      const session = request.authSession;
      const tenantCtx = session?.tenantContext;

      if (!session || !tenantCtx) {
        return reply.code(403).send({
          status: "error",
          code: "MISSING_TENANT_CONTEXT",
          message: "Contexto multi-tenant no disponible."
        });
      }

      const query = request.query as {
        sucursalId?: string;
        periodo?: "HOY" | "7D" | "30D";
      };
      const periodo = query.periodo ?? "7D";

      const organizacion = await prisma.organizacion.findUnique({
        where: { id: tenantCtx.organizacionId },
        include: {
          sucursales: {
            orderBy: [{ es_casa_matriz: "desc" }, { createdAt: "asc" }]
          }
        }
      });

      if (!organizacion || !organizacion.activo) {
        return reply.code(403).send({
          status: "error",
          code: "TENANT_SUSPENDED",
          message: "La organización se encuentra suspendida."
        });
      }

      // Determinamos qué sucursal(es) puede ver el usuario
      const availableBranches =
        session.rol === "ENCARGADO"
          ? organizacion.sucursales.filter((s) => s.id === session.sucursalId)
          : organizacion.sucursales;

      if (
        session.rol === "ENCARGADO" &&
        query.sucursalId &&
        query.sucursalId !== "ALL" &&
        query.sucursalId !== session.sucursalId
      ) {
        return reply.code(403).send({
          status: "error",
          code: "CROSS_BRANCH_FORBIDDEN",
          message: "No tienes acceso a otra sucursal."
        });
      }

      let selectedSucursalId: string = "ALL";

      if (session.rol === "ENCARGADO") {
        selectedSucursalId =
          session.sucursalId ?? availableBranches[0]?.id ?? "ALL";
      } else if (availableBranches.length === 1 && availableBranches[0]) {
        selectedSucursalId = availableBranches[0].id;
      } else if (
        query.sucursalId &&
        query.sucursalId !== "ALL" &&
        availableBranches.some((b) => b.id === query.sucursalId)
      ) {
        selectedSucursalId = query.sucursalId;
      }

      const branchFilter =
        selectedSucursalId !== "ALL"
          ? {
              organizacion_id: organizacion.id,
              sucursal_id: selectedSucursalId
            }
          : {
              organizacion_id: organizacion.id
            };

      const now = new Date();
      const startOfToday = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate(),
        0,
        0,
        0
      );
      const endOfToday = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate(),
        23,
        59,
        59,
        999
      );

      const daysBack = periodo === "HOY" ? 0 : periodo === "30D" ? 30 : 7;
      const startOfPeriod =
        daysBack === 0
          ? startOfToday
          : new Date(now.getTime() - daysBack * 24 * 3600 * 1000);

      // Para el Heatmap de Horarios Pico usamos siempre al menos 14 días (o 30 si eligió 30D)
      const startOfHeatmap = new Date(
        now.getTime() - Math.max(14, daysBack) * 24 * 3600 * 1000
      );

      // Período anterior equivalente para las flechas de tendencia:
      // HOY se compara con AYER hasta la misma hora; 7D/30D con los N días previos.
      const DAY_MS = 24 * 3600 * 1000;
      const prevStart =
        daysBack === 0
          ? new Date(startOfToday.getTime() - DAY_MS)
          : new Date(startOfPeriod.getTime() - daysBack * DAY_MS);
      const prevEnd =
        daysBack === 0 ? new Date(now.getTime() - DAY_MS) : startOfPeriod;
      const startOfYesterday = new Date(startOfToday.getTime() - DAY_MS);

      const [
        productosCount,
        pedidosCount,
        clientesCount,
        pedidosPeriodo,
        pedidosHeatmap,
        conversacionesPeriodo,
        conversacionesHeatmap,
        reservasHoyList,
        pedidosPrevios,
        conversacionesPrevias,
        reservasAyerCount,
        globalVoiceCfg
      ] = await Promise.all([
        prisma.producto.count({ where: { ...branchFilter, archivado: false } }),
        prisma.pedido.count({ where: branchFilter }),
        prisma.cliente.count({ where: { organizacion_id: organizacion.id } }),
        prisma.pedido.findMany({
          where: {
            ...branchFilter,
            createdAt: { gte: startOfPeriod, lte: endOfToday }
          },
          include: {
            items: {
              include: {
                producto: { select: { nombre: true, archivado: true } }
              }
            }
          },
          orderBy: { createdAt: "desc" }
        }),
        prisma.pedido.findMany({
          where: {
            ...branchFilter,
            createdAt: { gte: startOfHeatmap, lte: endOfToday }
          },
          select: {
            createdAt: true,
            canal: true,
            estado: true,
            total: true,
            cliente_id: true
          }
        }),
        prisma.conversacion.findMany({
          where: {
            ...branchFilter,
            createdAt: { gte: startOfPeriod, lte: endOfToday }
          },
          orderBy: { createdAt: "desc" }
        }),
        prisma.conversacion.findMany({
          where: {
            ...branchFilter,
            createdAt: { gte: startOfHeatmap, lte: endOfToday }
          },
          select: {
            createdAt: true,
            canal: true,
            cliente_id: true
          }
        }),
        prisma.reserva.findMany({
          where: {
            ...branchFilter,
            fecha_hora_inicio: { gte: startOfToday, lte: endOfToday }
          },
          include: {
            sucursal: { select: { nombre: true } }
          },
          orderBy: { fecha_hora_inicio: "asc" }
        }),
        prisma.pedido.findMany({
          where: {
            ...branchFilter,
            createdAt: { gte: prevStart, lt: prevEnd }
          },
          select: { total: true, cliente_id: true, estado: true }
        }),
        prisma.conversacion.findMany({
          where: {
            ...branchFilter,
            createdAt: { gte: prevStart, lt: prevEnd }
          },
          select: { cliente_id: true, canal: true }
        }),
        prisma.reserva.count({
          where: {
            ...branchFilter,
            fecha_hora_inicio: { gte: startOfYesterday, lt: startOfToday },
            estado: { notIn: ["CANCELADA", "NO_SHOW"] }
          }
        }),
        getOrCreateGlobalVoiceConfig()
      ]);

      // 1. Cálculo de KPIs Ejecutivos del Período y de Hoy
      let totalRecaudadoGs = 0;
      let gananciaBrutaEstimadaGs = 0;
      let vozGs = 0;
      let whatsappGs = 0;
      let manualGs = 0;
      let vozPedidosCount = 0;
      let whatsappPedidosCount = 0;
      let manualPedidosCount = 0;

      // Conciliación del Día (Hoy)
      let hoyEfectivoGs = 0;
      let hoyTransferenciaGs = 0;
      let hoyPosTarjetaGs = 0;
      let hoyDeliveryMotoboysGs = 0;
      let sumCocinaMin = 0;
      let countCocinaMin = 0;
      let sumDeliveryMin = 0;
      let countDeliveryMin = 0;

      const uniqueClientIdsHoy = new Set<string>();
      const uniqueClientIdsPeriodo = new Set<string>();

      for (const p of pedidosPeriodo) {
        if (p.estado === "CANCELADO") continue;

        uniqueClientIdsPeriodo.add(p.cliente_id);
        const isToday = p.createdAt >= startOfToday;
        if (isToday) {
          uniqueClientIdsHoy.add(p.cliente_id);
        }

        totalRecaudadoGs += p.total;
        let costoSnapshotOrder = 0;
        for (const it of p.items) {
          const snap =
            it.costo_unitario_snapshot > 0
              ? it.costo_unitario_snapshot
              : it.costo_unitario;
          costoSnapshotOrder += snap * it.cantidad;
        }
        gananciaBrutaEstimadaGs += p.subtotal - costoSnapshotOrder;

        if (p.canal === "VOZ") {
          vozGs += p.total;
          vozPedidosCount++;
        } else if (p.canal === "WHATSAPP") {
          whatsappGs += p.total;
          whatsappPedidosCount++;
        } else {
          manualGs += p.total;
          manualPedidosCount++;
        }

        if (isToday) {
          hoyDeliveryMotoboysGs += p.costo_delivery;
          const mp = p.metodo_pago.toUpperCase();
          if (mp === "EFECTIVO") hoyEfectivoGs += p.total;
          else if (mp === "TRANSFERENCIA" || mp === "QR")
            hoyTransferenciaGs += p.total;
          else hoyPosTarjetaGs += p.total;
        }

        // Tiempos de la tarjeta "Conciliación Rápida del Día": solo pedidos de hoy
        if (isToday && p.aceptado_at && p.listo_at) {
          const minC =
            (p.listo_at.getTime() - p.aceptado_at.getTime()) / 60000;
          if (minC >= 0 && minC < 240) {
            sumCocinaMin += minC;
            countCocinaMin++;
          }
        }
        if (isToday && p.enviado_at && p.entregado_at) {
          const minD =
            (p.entregado_at.getTime() - p.enviado_at.getTime()) / 60000;
          if (minD >= 0 && minD < 240) {
            sumDeliveryMin += minD;
            countDeliveryMin++;
          }
        }
      }

      // 2. Estadísticas de Llamadas IA y Mensajes WhatsApp
      let llamadasIaCount = 0;
      let mensajesWhatsappCount = 0;
      let llamadasCerradasEnPedido = 0;
      let sumDuracionSegundos = 0;
      let minDuracionSegundos = 0;
      let maxDuracionSegundos = 0;

      let distMenos1Min = 0;
      let dist1A3Min = 0;
      let dist3A5Min = 0;
      let distMas5Min = 0;

      for (const c of conversacionesPeriodo) {
        uniqueClientIdsPeriodo.add(c.cliente_id);
        if (c.createdAt >= startOfToday) {
          uniqueClientIdsHoy.add(c.cliente_id);
        }

        if (c.canal === "VOZ") {
          llamadasIaCount++;
          if (c.termino_en_pedido) llamadasCerradasEnPedido++;

          const dur = Math.max(15, c.duracion_segundos ?? 95);
          sumDuracionSegundos += dur;
          if (minDuracionSegundos === 0 || dur < minDuracionSegundos) {
            minDuracionSegundos = dur;
          }
          if (dur > maxDuracionSegundos) {
            maxDuracionSegundos = dur;
          }

          if (dur < 60) distMenos1Min++;
          else if (dur <= 180) dist1A3Min++;
          else if (dur <= 300) dist3A5Min++;
          else distMas5Min++;
        } else if (c.canal === "WHATSAPP") {
          mensajesWhatsappCount++;
        }
      }

      const promedioDuracionSegundos =
        llamadasIaCount > 0
          ? Math.round(sumDuracionSegundos / llamadasIaCount)
          : 0;
      const tasaConversionLlamadas =
        llamadasIaCount > 0
          ? Math.round((llamadasCerradasEnPedido / llamadasIaCount) * 100)
          : 0;

      // 3. Construcción de la Matriz de Calor de Horarios Pico (7 días × 14 horas)
      const eventosCalor: EventoActividadInput[] = [];
      for (const ph of pedidosHeatmap) {
        if (ph.estado === "CANCELADO") continue;
        eventosCalor.push({
          timestamp: ph.createdAt,
          tipo: "PEDIDO",
          cantidad: 1
        });
      }
      for (const ch of conversacionesHeatmap) {
        eventosCalor.push({
          timestamp: ch.createdAt,
          tipo: ch.canal === "VOZ" ? "LLAMADA" : "WHATSAPP",
          cantidad: 1
        });
      }

      const heatmapHorarios = construirMatrizCalorHorarios(
        eventosCalor,
        organizacion.zona_horaria
      );

      // 4. Reservas de Hoy
      const reservasActivasHoy = reservasHoyList.filter(
        (r) => r.estado !== "CANCELADA" && r.estado !== "NO_SHOW"
      );
      const personasEsperadasHoy = reservasActivasHoy.reduce(
        (acc, r) => acc + r.cantidad_personas,
        0
      );
      const proximaReservaObj =
        reservasActivasHoy.find(
          (r) =>
            r.fecha_hora_inicio.getTime() >= now.getTime() - 30 * 60 * 1000 &&
            (r.estado === "PENDIENTE" || r.estado === "CONFIRMADA")
        ) ??
        reservasActivasHoy[0] ??
        null;

      const branchesWithLiveStatus = await Promise.all(
        availableBranches.map(async (b) => {
          // Estado SIEMPRE verificado en vivo (corrige la BD si quedó desfasada)
          const live = await refreshBranchWhatsAppStatus(whatsappProvider, {
            id: b.id,
            organizacion_id: organizacion.id,
            evolution_instance: b.evolution_instance,
            whatsapp_conectado: b.whatsapp_conectado
          });
          const liveWaStatus = live.connectionStatus;

          return {
            id: b.id,
            nombre: b.nombre,
            ciudad: b.ciudad,
            direccion: b.direccion,
            telefonoLocal: b.telefono_local,
            telefonoEmergencia: b.telefono_emergencia,
            esCasaMatriz: b.es_casa_matriz,
            activo: b.activo,
            evolutionInstance: b.evolution_instance,
            whatsappStatus: liveWaStatus,
            whatsappError: live.errorMessage,
            googleCalendarConectado: b.google_calendar_conectado
          };
        })
      );

      const selectedBranchObj =
        selectedSucursalId === "ALL"
          ? null
          : (branchesWithLiveStatus.find(
              (b) => b.id === selectedSucursalId
            ) ?? null);

      const showGrossProfit =
        session.rol === "DUENO" || session.rol === "SUPER_ADMIN";

      // 5. Tendencias vs. período anterior (flechas ▲/▼ de las tarjetas)
      let previoFacturadoGs = 0;
      const previoClientes = new Set<string>();
      let previoLlamadas = 0;
      for (const pp of pedidosPrevios) {
        if (pp.estado === "CANCELADO") continue;
        previoFacturadoGs += pp.total;
        previoClientes.add(pp.cliente_id);
      }
      for (const cp of conversacionesPrevias) {
        previoClientes.add(cp.cliente_id);
        if (cp.canal === "VOZ") previoLlamadas++;
      }
      const tendencias = {
        etiquetaComparacion:
          daysBack === 0
            ? "vs. ayer a esta hora"
            : `vs. ${daysBack} días anteriores`,
        dineroRecaudado: {
          previo: previoFacturadoGs,
          variacionPct: calcularVariacionPorcentual(
            totalRecaudadoGs,
            previoFacturadoGs
          )
        },
        clientesAtendidos: {
          previo: previoClientes.size,
          variacionPct: calcularVariacionPorcentual(
            uniqueClientIdsPeriodo.size,
            previoClientes.size
          )
        },
        llamadasIa: {
          previo: previoLlamadas,
          variacionPct: calcularVariacionPorcentual(
            llamadasIaCount,
            previoLlamadas
          )
        },
        reservasHoy: {
          previo: reservasAyerCount,
          variacionPct: calcularVariacionPorcentual(
            reservasActivasHoy.length,
            reservasAyerCount
          )
        }
      };

      // 6. Serie diaria para los mini-gráficos (HOY muestra los últimos 7 días)
      const eventosSerie: EventoSerieDiariaInput[] = [];
      for (const ph of pedidosHeatmap) {
        if (ph.estado === "CANCELADO") continue;
        eventosSerie.push({
          timestamp: ph.createdAt,
          montoGs: ph.total,
          clienteId: ph.cliente_id
        });
      }
      for (const ch of conversacionesHeatmap) {
        eventosSerie.push({
          timestamp: ch.createdAt,
          clienteId: ch.cliente_id,
          esLlamada: ch.canal === "VOZ"
        });
      }
      const serieDiaria = construirSerieDiaria(
        eventosSerie,
        Math.max(7, daysBack),
        now,
        organizacion.zona_horaria
      );

      // 7. Platos más vendidos: solo platos que siguen en la carta (los agotados por hoy también cuentan)
      const platosMasVendidos = rankingPlatosMasVendidos(
        pedidosPeriodo
          .filter((p) => p.estado !== "CANCELADO")
          .flatMap((p) =>
            p.items.map((it) => ({
              productoId: it.producto_id,
              nombre: it.producto.nombre,
              enMenu: !it.producto.archivado,
              cantidad: it.cantidad,
              subtotalGs: it.subtotal
            }))
          ),
        { limite: 5, agruparPorNombre: selectedSucursalId === "ALL" }
      );

      // 8. Guía para clientes nuevos (pasos de configuración pendientes)
      const capacidadesVoz = resolverCapacidadesPlan(
        organizacion,
        globalVoiceCfg
      );
      const sucursalesGuia =
        selectedSucursalId === "ALL"
          ? availableBranches
          : availableBranches.filter((b) => b.id === selectedSucursalId);
      const branchesGuiaLive =
        selectedSucursalId === "ALL"
          ? branchesWithLiveStatus
          : branchesWithLiveStatus.filter((b) => b.id === selectedSucursalId);
      const onboarding = {
        menuCargado: productosCount > 0,
        horariosConfigurados: sucursalesGuia.some((b) =>
          horariosAtencionConfigurados(b.horarios_atencion_json)
        ),
        whatsappConectado: branchesGuiaLive.some(
          (b) => b.whatsappStatus === "CONECTADO"
        ),
        planIncluyeVoz: capacidadesVoz.puedeUsarVozTelefonica,
        vozElegida: Boolean(
          organizacion.voz_catalogo_id || organizacion.elevenlabs_voice_id_org
        )
      };

      return reply.send({
        status: "ok",
        dashboard: {
          periodoSeleccionado: periodo,
          organizacion: {
            id: organizacion.id,
            nombre: organizacion.nombre,
            slug: organizacion.slug,
            rubro: organizacion.rubro,
            plan: organizacion.plan,
            moneda: organizacion.moneda,
            zonaHoraria: organizacion.zona_horaria,
            limiteMinutosVoz: capacidadesVoz.minutosIncluidos,
            minutosVozUsadosMes: organizacion.minutos_voz_usados_mes,
            activo: organizacion.activo
          },
          user: {
            email: session.email,
            nombre: session.nombre,
            rol: session.rol,
            assignedSucursalId: session.sucursalId
          },
          branchSelector: {
            canSelectAll:
              session.rol === "DUENO" && branchesWithLiveStatus.length > 1,
            canSwitchBranch:
              session.rol === "DUENO" && branchesWithLiveStatus.length > 1,
            selectedSucursalId,
            selectedBranch: selectedBranchObj,
            sucursales: branchesWithLiveStatus
          },
          metrics: {
            productosCount,
            pedidosCount,
            clientesCount
          },
          executiveKpis: {
            dineroRecaudado: {
              totalFacturadoGs: totalRecaudadoGs,
              gananciaBrutaEstimadaGs: showGrossProfit
                ? gananciaBrutaEstimadaGs
                : null,
              vozGs,
              whatsappGs,
              manualGs,
              vozPedidosCount,
              whatsappPedidosCount,
              manualPedidosCount
            },
            clientesAtendidos: {
              clientesUnicosHoy: uniqueClientIdsHoy.size,
              clientesUnicosPeriodo: uniqueClientIdsPeriodo.size,
              llamadasIaCount,
              mensajesWhatsappCount
            },
            duracionLlamadas: {
              promedioSegundos: promedioDuracionSegundos,
              minimoSegundos: minDuracionSegundos,
              maximoSegundos: maxDuracionSegundos,
              totalLlamadasAtendidas: llamadasIaCount,
              tasaConversionPorcentaje: tasaConversionLlamadas,
              minutosUsadosMes: organizacion.minutos_voz_usados_mes,
              limiteMinutosMes: capacidadesVoz.minutosIncluidos
            },
            reservasHoy: {
              confirmadasCount: reservasActivasHoy.length,
              personasEsperadasHoy,
              proximaReserva: proximaReservaObj
                ? {
                    id: proximaReservaObj.id,
                    nombreCliente: proximaReservaObj.nombre_cliente,
                    cantidadPersonas: proximaReservaObj.cantidad_personas,
                    fechaHoraInicio:
                      proximaReservaObj.fecha_hora_inicio.toISOString(),
                    zonaOMesa:
                      proximaReservaObj.zona_o_mesa ?? "Salón Principal"
                  }
                : null
            }
          },
          tendencias,
          series: { dias: serieDiaria },
          platosMasVendidos,
          onboarding,
          heatmapHorarios,
          rendimientoLlamadas: {
            distribucion: {
              menosDe1Min: distMenos1Min,
              entre1Y3Min: dist1A3Min,
              entre3Y5Min: dist3A5Min,
              masDe5Min: distMas5Min
            },
            minimoSegundos: minDuracionSegundos,
            maximoSegundos: maxDuracionSegundos,
            promedioSegundos: promedioDuracionSegundos,
            comparativaCanales: {
              vozIaIngresosGs: vozGs,
              whatsappIaIngresosGs: whatsappGs,
              manualIngresosGs: manualGs
            }
          },
          proximasReservasHoy: reservasHoyList.map((r) => ({
            id: r.id,
            sucursalId: r.sucursal_id,
            sucursalNombre: r.sucursal.nombre,
            nombreCliente: r.nombre_cliente,
            telefonoCliente: r.telefono_cliente,
            cantidadPersonas: r.cantidad_personas,
            fechaHoraInicio: r.fecha_hora_inicio.toISOString(),
            fechaHoraFin: r.fecha_hora_fin.toISOString(),
            zonaOMesa: r.zona_o_mesa ?? "Salón Principal",
            canal: r.canal,
            estado: r.estado,
            sincronizadoGoogleCalendar: Boolean(r.google_event_id)
          })),
          conciliacionRapidaHoy: {
            efectivoGs: hoyEfectivoGs,
            transferenciaGs: hoyTransferenciaGs,
            posTarjetaGs: hoyPosTarjetaGs,
            deliveryMotoboysGs: hoyDeliveryMotoboysGs,
            promedioCocinaMin:
              countCocinaMin > 0
                ? Math.round((sumCocinaMin / countCocinaMin) * 10) / 10
                : null,
            promedioDeliveryMin:
              countDeliveryMin > 0
                ? Math.round((sumDeliveryMin / countDeliveryMin) * 10) / 10
                : null
          }
        }
      });
    }
  );

  /**
   * Barra "En vivo ahora" del Resumen (solo lectura, liviana para refrescar cada pocos segundos).
   * Respeta el mismo alcance de sucursales que el resumen: ENCARGADO solo ve la suya.
   */
  app.get(
    "/tenant/en-vivo",
    { preHandler: [requireTenantMember] },
    async (request, reply) => {
      const session = request.authSession;
      const tenantCtx = session?.tenantContext;
      if (!session || !tenantCtx) {
        return reply.code(403).send({
          status: "error",
          code: "MISSING_TENANT_CONTEXT",
          message: "Contexto multi-tenant no disponible."
        });
      }

      const query = request.query as { sucursalId?: string };
      const organizacion = await prisma.organizacion.findUnique({
        where: { id: tenantCtx.organizacionId },
        include: {
          sucursales: {
            select: {
              id: true,
              nombre: true,
              horarios_atencion_json: true,
              whatsapp_conectado: true
            },
            orderBy: [{ es_casa_matriz: "desc" }, { createdAt: "asc" }]
          }
        }
      });
      if (!organizacion || !organizacion.activo) {
        return reply.code(403).send({
          status: "error",
          code: "TENANT_SUSPENDED",
          message: "La organización se encuentra suspendida."
        });
      }

      if (
        session.rol === "ENCARGADO" &&
        query.sucursalId &&
        query.sucursalId !== "ALL" &&
        query.sucursalId !== session.sucursalId
      ) {
        return reply.code(403).send({
          status: "error",
          code: "CROSS_BRANCH_FORBIDDEN",
          message: "No tienes acceso a otra sucursal."
        });
      }

      const availableBranches =
        session.rol === "ENCARGADO"
          ? organizacion.sucursales.filter((s) => s.id === session.sucursalId)
          : organizacion.sucursales;

      let selectedSucursalId = "ALL";
      if (session.rol === "ENCARGADO") {
        selectedSucursalId =
          session.sucursalId ?? availableBranches[0]?.id ?? "ALL";
      } else if (availableBranches.length === 1 && availableBranches[0]) {
        selectedSucursalId = availableBranches[0].id;
      } else if (
        query.sucursalId &&
        query.sucursalId !== "ALL" &&
        availableBranches.some((b) => b.id === query.sucursalId)
      ) {
        selectedSucursalId = query.sucursalId;
      }

      const branchFilter =
        selectedSucursalId !== "ALL"
          ? { organizacion_id: organizacion.id, sucursal_id: selectedSucursalId }
          : { organizacion_id: organizacion.id };

      const now = new Date();
      const hace15Min = new Date(now.getTime() - 15 * 60 * 1000);
      const hace45Min = new Date(now.getTime() - 45 * 60 * 1000);
      const en2Horas = new Date(now.getTime() + 2 * 3600 * 1000);

      const [
        chatsActivos,
        llamadasEnCursoSucursal,
        llamadasActivasOrg,
        pedidosEnCocina,
        pedidosNuevos,
        reservasProximas2h,
        esperandoCajaTotal,
        esperandoCaja,
        globalVoiceCfg,
        productosCount
      ] = await Promise.all([
        prisma.conversacion.count({
          where: {
            ...branchFilter,
            canal: "WHATSAPP",
            ultimo_mensaje_at: { gte: hace15Min }
          }
        }),
        prisma.llamadaVoz.count({
          where: {
            ...branchFilter,
            estado: "EN_CURSO",
            iniciada_at: { gte: hace45Min }
          }
        }),
        countActiveCalls(env, organizacion.id).catch(() => 0),
        prisma.pedido.count({
          where: { ...branchFilter, estado: "EN_COCINA" }
        }),
        prisma.pedido.count({
          where: { ...branchFilter, estado: "NUEVO" }
        }),
        prisma.reserva.count({
          where: {
            ...branchFilter,
            fecha_hora_inicio: { gte: now, lte: en2Horas },
            estado: { in: ["PENDIENTE", "CONFIRMADA"] }
          }
        }),
        prisma.conversacion.count({
          where: {
            ...branchFilter,
            canal: "WHATSAPP",
            requiere_atencion_humana: true
          }
        }),
        prisma.conversacion.findMany({
          where: {
            ...branchFilter,
            canal: "WHATSAPP",
            requiere_atencion_humana: true
          },
          orderBy: { ultimo_mensaje_at: "desc" },
          take: 5,
          select: {
            id: true,
            sucursal_id: true,
            ultimo_mensaje_at: true,
            whatsapp_jid: true,
            sucursal: { select: { nombre: true } },
            cliente: { select: { nombre: true, telefono: true } }
          }
        }),
        getOrCreateGlobalVoiceConfig(),
        prisma.producto.count({ where: { ...branchFilter, archivado: false } })
      ]);

      const capacidades = resolverCapacidadesPlan(organizacion, globalVoiceCfg);
      // Pasos de puesta en marcha (los mismos del Resumen), para que Pulpi festeje cada uno.
      // Solo el dueño los ve; WhatsApp se toma de la BD, que el Resumen corrige en vivo.
      const sucursalesGuia =
        selectedSucursalId === "ALL"
          ? availableBranches
          : availableBranches.filter((b) => b.id === selectedSucursalId);
      const inicio =
        session.rol === "DUENO"
          ? {
              menuCargado: productosCount > 0,
              horariosConfigurados: sucursalesGuia.some((b) =>
                horariosAtencionConfigurados(b.horarios_atencion_json)
              ),
              whatsappConectado: sucursalesGuia.some((b) => b.whatsapp_conectado),
              planIncluyeVoz: capacidades.puedeUsarVozTelefonica,
              vozElegida: Boolean(
                organizacion.voz_catalogo_id ||
                  organizacion.elevenlabs_voice_id_org
              )
            }
          : null;
      const llamadasEnCurso =
        selectedSucursalId === "ALL"
          ? Math.max(llamadasEnCursoSucursal, llamadasActivasOrg)
          : llamadasEnCursoSucursal;

      return reply.send({
        status: "ok",
        data: {
          generadoEn: now.toISOString(),
          selectedSucursalId,
          chatsActivos,
          llamadasEnCurso,
          llamadasMaximas: capacidades.puedeUsarVozTelefonica
            ? capacidades.maxLlamadasSimultaneas
            : 0,
          planIncluyeVoz: capacidades.puedeUsarVozTelefonica,
          pedidosEnCocina,
          pedidosNuevos,
          reservasProximas2h,
          esperandoCajaTotal,
          inicio,
          esperandoCaja: esperandoCaja.map((c) => {
            const desdeJid = (c.whatsapp_jid ?? "").split("@")[0] ?? "";
            const digitos = (c.cliente.telefono || desdeJid).replace(/\D/g, "");
            return {
              conversacionId: c.id,
              sucursalId: c.sucursal_id,
              sucursalNombre: c.sucursal.nombre,
              nombreCliente: c.cliente.nombre?.trim() || null,
              telefono: digitos,
              desde: c.ultimo_mensaje_at.toISOString()
            };
          })
        }
      });
    }
  );
}
