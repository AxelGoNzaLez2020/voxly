-- Fase 6: Catálogo de voces (oficiales Voxly + voces propias por cliente) y estilos de habla.
-- Migración 100% aditiva: no elimina ni renombra columnas existentes.

-- CreateEnum
CREATE TYPE "EstiloVoz" AS ENUM ('ALEGRE', 'NORMAL', 'SERIO');
-- CreateEnum
CREATE TYPE "GeneroVoz" AS ENUM ('MASCULINA', 'FEMENINA');
-- CreateEnum
CREATE TYPE "TipoVozCatalogo" AS ENUM ('OFICIAL', 'CLIENTE');
-- CreateEnum
CREATE TYPE "EstadoVozCatalogo" AS ENUM ('PROCESANDO', 'ACTIVA', 'ERROR', 'ARCHIVADA');

-- AlterTable
ALTER TABLE "organizaciones" ADD COLUMN     "estilo_voz" "EstiloVoz" NOT NULL DEFAULT 'NORMAL',
ADD COLUMN     "voz_catalogo_id" UUID;

-- CreateTable
CREATE TABLE "voces_catalogo" (
    "id" UUID NOT NULL,
    "nombre" TEXT NOT NULL,
    "genero" "GeneroVoz" NOT NULL,
    "tipo" "TipoVozCatalogo" NOT NULL,
    "descripcion" TEXT,
    "elevenlabs_voice_id" TEXT NOT NULL,
    "organizacion_id" UUID,
    "estado" "EstadoVozCatalogo" NOT NULL DEFAULT 'ACTIVA',
    "orden" INTEGER NOT NULL DEFAULT 0,
    "error_detalle" TEXT,
    "consentimiento_confirmado_at" TIMESTAMP(3),
    "consentimiento_usuario_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "voces_catalogo_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "voces_catalogo_elevenlabs_voice_id_key" ON "voces_catalogo"("elevenlabs_voice_id");
-- CreateIndex
CREATE INDEX "voces_catalogo_tipo_estado_idx" ON "voces_catalogo"("tipo", "estado");
-- CreateIndex
CREATE INDEX "voces_catalogo_organizacion_id_idx" ON "voces_catalogo"("organizacion_id");

-- AddForeignKey
ALTER TABLE "voces_catalogo" ADD CONSTRAINT "voces_catalogo_organizacion_id_fkey" FOREIGN KEY ("organizacion_id") REFERENCES "organizaciones"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "organizaciones" ADD CONSTRAINT "organizaciones_voz_catalogo_id_fkey" FOREIGN KEY ("voz_catalogo_id") REFERENCES "voces_catalogo"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Datos: la voz oficial ya configurada en ConfiguracionGlobalVoz pasa a ser la primera voz OFICIAL del catálogo.
INSERT INTO "voces_catalogo" ("id", "nombre", "genero", "tipo", "elevenlabs_voice_id", "estado", "orden", "updated_at")
SELECT gen_random_uuid(), "voz_predeterminada_nombre", 'MASCULINA', 'OFICIAL', "voz_predeterminada_provider_id", 'ACTIVA', 0, CURRENT_TIMESTAMP
FROM "configuracion_global_voz"
WHERE "voz_predeterminada_provider_id" IS NOT NULL AND length(trim("voz_predeterminada_provider_id")) > 0
ON CONFLICT ("elevenlabs_voice_id") DO NOTHING;
