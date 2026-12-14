/**
 * Aplica en una transacción el plan de importación de carta calculado en /logica:
 * - Platos que salen de la carta sin ventas: se borran.
 * - Platos que salen de la carta con ventas: se archivan (ocultos del menú y del bot, visibles en reportes).
 * - Platos con el mismo nombre (modo sumar y actualizar): se actualizan.
 * - Platos nuevos: se crean con sus extras.
 */
import type { Prisma } from "@prisma/client";
import {
  planificarImportacionCarta,
  type ModoImportacionCarta,
  type PlatoImportadoInput
} from "@voxly/logica";

export interface ResultadoImportacionCarta {
  readonly creados: number;
  readonly actualizados: number;
  readonly eliminados: number;
  readonly archivados: number;
}

/** Quita platos de la carta: borra los que no tienen ventas y archiva los que sí. */
export async function quitarPlatosDeCarta(
  tx: Prisma.TransactionClient,
  organizacionId: string,
  sucursalId: string,
  productoIds: readonly string[]
): Promise<{ readonly eliminados: number; readonly archivados: number }> {
  if (productoIds.length === 0) return { eliminados: 0, archivados: 0 };

  const conVentas = await tx.itemPedido.findMany({
    where: {
      organizacion_id: organizacionId,
      sucursal_id: sucursalId,
      producto_id: { in: [...productoIds] }
    },
    select: { producto_id: true },
    distinct: ["producto_id"]
  });
  const idsConVentas = new Set(conVentas.map((v) => v.producto_id));
  const archivar = productoIds.filter((id) => idsConVentas.has(id));
  const borrar = productoIds.filter((id) => !idsConVentas.has(id));

  if (archivar.length > 0) {
    await tx.producto.updateMany({
      where: {
        id: { in: archivar },
        organizacion_id: organizacionId,
        sucursal_id: sucursalId
      },
      data: { archivado: true, disponible: false }
    });
  }
  if (borrar.length > 0) {
    await tx.producto.deleteMany({
      where: {
        id: { in: borrar },
        organizacion_id: organizacionId,
        sucursal_id: sucursalId
      }
    });
  }
  return { eliminados: borrar.length, archivados: archivar.length };
}

export async function aplicarImportacionCarta(
  tx: Prisma.TransactionClient,
  opciones: {
    readonly organizacionId: string;
    readonly sucursalId: string;
    readonly modo: ModoImportacionCarta;
    readonly platos: readonly PlatoImportadoInput[];
  }
): Promise<ResultadoImportacionCarta> {
  const { organizacionId, sucursalId } = opciones;

  const existentes = await tx.producto.findMany({
    where: {
      organizacion_id: organizacionId,
      sucursal_id: sucursalId,
      archivado: false
    },
    include: { modificadores: { select: { id: true, nombre: true } } },
    orderBy: { createdAt: "asc" }
  });

  const plan = planificarImportacionCarta(
    existentes.map((e) => ({
      id: e.id,
      nombre: e.nombre,
      descripcion: e.descripcion,
      costoInsumoGs: e.costo_insumo,
      modificadores: e.modificadores
    })),
    opciones.platos,
    opciones.modo
  );

  const quitados = await quitarPlatosDeCarta(
    tx,
    organizacionId,
    sucursalId,
    plan.quitarIds
  );

  for (const act of plan.actualizar) {
    await tx.producto.update({
      where: { id: act.id },
      data: {
        categoria: act.categoria,
        descripcion: act.descripcion,
        precio_venta: act.precioGs,
        costo_insumo: act.costoInsumoGs
      }
    });
    for (const mod of act.modificadoresActualizar) {
      await tx.modificadorProducto.update({
        where: { id: mod.id },
        data: {
          precio_extra: mod.precioExtraGs,
          obligatorio: mod.obligatorio,
          disponible: true
        }
      });
    }
    if (act.modificadoresCrear.length > 0) {
      await tx.modificadorProducto.createMany({
        data: act.modificadoresCrear.map((m) => ({
          organizacion_id: organizacionId,
          sucursal_id: sucursalId,
          producto_id: act.id,
          nombre: m.nombre,
          precio_extra: m.precioExtraGs,
          obligatorio: m.obligatorio,
          disponible: true
        }))
      });
    }
  }

  for (const plato of plan.crear) {
    const creado = await tx.producto.create({
      data: {
        organizacion_id: organizacionId,
        sucursal_id: sucursalId,
        categoria: plato.categoria,
        nombre: plato.nombre,
        descripcion: plato.descripcion,
        precio_venta: plato.precioGs,
        costo_insumo: plato.costoInsumoGs,
        disponible: true
      }
    });
    if (plato.modificadores.length > 0) {
      await tx.modificadorProducto.createMany({
        data: plato.modificadores.map((m) => ({
          organizacion_id: organizacionId,
          sucursal_id: sucursalId,
          producto_id: creado.id,
          nombre: m.nombre,
          precio_extra: m.precioExtraGs,
          obligatorio: m.obligatorio,
          disponible: true
        }))
      });
    }
  }

  return {
    creados: plan.crear.length,
    actualizados: plan.actualizar.length,
    eliminados: quitados.eliminados,
    archivados: quitados.archivados
  };
}
