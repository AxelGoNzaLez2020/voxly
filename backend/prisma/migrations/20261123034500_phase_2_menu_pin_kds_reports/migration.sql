-- CreateEnum
CREATE TYPE "TipoEntrega" AS ENUM ('DELIVERY', 'RETIRO', 'MOSTRADOR');

-- CreateEnum
CREATE TYPE "CanceladoPor" AS ENUM ('CLIENTE_IA', 'LOCAL');

-- AlterEnum
ALTER TYPE "CanalOperativo" ADD VALUE 'MOSTRADOR';

-- AlterTable
ALTER TABLE "items_pedido" ADD COLUMN     "costo_unitario_snapshot" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "modificadores_json" JSONB;

-- AlterTable
ALTER TABLE "pedidos" ADD COLUMN     "cancelado_at" TIMESTAMP(3),
ADD COLUMN     "cancelado_por" "CanceladoPor",
ADD COLUMN     "motivo_cancelacion" TEXT,
ADD COLUMN     "notas_generales" TEXT,
ADD COLUMN     "numero_diario" INTEGER NOT NULL DEFAULT 101,
ADD COLUMN     "pagado" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "requiere_devolucion_pago" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "tipo_entrega" "TipoEntrega" NOT NULL DEFAULT 'DELIVERY',
ADD COLUMN     "zona_delivery_id" UUID;

-- AlterTable
ALTER TABLE "productos" ADD COLUMN     "descripcion" TEXT;

-- AlterTable
ALTER TABLE "sucursales" ADD COLUMN     "codigo_acceso" TEXT,
ADD COLUMN     "menu_pdf_url" TEXT,
ADD COLUMN     "minutos_limite_cancelacion" INTEGER NOT NULL DEFAULT 5,
ADD COLUMN     "permite_cancelacion_cliente" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "pin_caja_hash" TEXT,
ADD COLUMN     "pin_cocina_hash" TEXT;

-- CreateTable
CREATE TABLE "modificadores_producto" (
    "id" UUID NOT NULL,
    "organizacion_id" UUID NOT NULL,
    "sucursal_id" UUID NOT NULL,
    "producto_id" UUID NOT NULL,
    "nombre" TEXT NOT NULL,
    "precio_extra" INTEGER NOT NULL DEFAULT 0,
    "obligatorio" BOOLEAN NOT NULL DEFAULT false,
    "disponible" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "modificadores_producto_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "modificadores_producto_organizacion_id_idx" ON "modificadores_producto"("organizacion_id");

-- CreateIndex
CREATE INDEX "modificadores_producto_sucursal_id_idx" ON "modificadores_producto"("sucursal_id");

-- CreateIndex
CREATE INDEX "modificadores_producto_producto_id_idx" ON "modificadores_producto"("producto_id");

-- CreateIndex
CREATE INDEX "items_pedido_organizacion_id_sucursal_id_producto_id_idx" ON "items_pedido"("organizacion_id", "sucursal_id", "producto_id");

-- CreateIndex
CREATE INDEX "pedidos_organizacion_id_sucursal_id_created_at_idx" ON "pedidos"("organizacion_id", "sucursal_id", "created_at");

-- CreateIndex
CREATE INDEX "productos_organizacion_id_sucursal_id_categoria_idx" ON "productos"("organizacion_id", "sucursal_id", "categoria");

-- CreateIndex
CREATE UNIQUE INDEX "sucursales_codigo_acceso_key" ON "sucursales"("codigo_acceso");

-- AddForeignKey
ALTER TABLE "modificadores_producto" ADD CONSTRAINT "modificadores_producto_organizacion_id_fkey" FOREIGN KEY ("organizacion_id") REFERENCES "organizaciones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "modificadores_producto" ADD CONSTRAINT "modificadores_producto_sucursal_id_fkey" FOREIGN KEY ("sucursal_id") REFERENCES "sucursales"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "modificadores_producto" ADD CONSTRAINT "modificadores_producto_producto_id_fkey" FOREIGN KEY ("producto_id") REFERENCES "productos"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pedidos" ADD CONSTRAINT "pedidos_zona_delivery_id_fkey" FOREIGN KEY ("zona_delivery_id") REFERENCES "zonas_delivery"("id") ON DELETE SET NULL ON UPDATE CASCADE;
