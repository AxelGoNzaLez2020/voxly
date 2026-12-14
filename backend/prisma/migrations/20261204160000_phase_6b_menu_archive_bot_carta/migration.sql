-- Fase 6b: platos archivados (quitados de la carta pero con ventas) y fotos de la carta para el bot.
-- Migración 100% aditiva: no elimina ni renombra columnas existentes.

-- AlterTable
ALTER TABLE "productos" ADD COLUMN     "archivado" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "sucursales" ADD COLUMN     "menu_fotos_json" JSONB;

-- CreateIndex
CREATE INDEX "productos_organizacion_id_sucursal_id_archivado_idx" ON "productos"("organizacion_id", "sucursal_id", "archivado");
