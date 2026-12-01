-- AlterEnum
ALTER TYPE "ConceptoPagoSaaS" ADD VALUE IF NOT EXISTS 'VOZ_PERSONALIZADA';

-- CreateEnum
CREATE TYPE "ModoAudioWhatsApp" AS ENUM ('SOLO_TEXTO', 'ESPEJO_AUDIO', 'SIEMPRE_AUDIO');

-- CreateEnum
CREATE TYPE "NivelFormalidadBot" AS ENUM ('FORMAL_EJECUTIVO', 'PROFESIONAL_CERCANO', 'CERCANO_LOCAL');

-- CreateEnum
CREATE TYPE "NivelEmojisBot" AS ENUM ('NINGUNO', 'MINIMO');

-- CreateEnum
CREATE TYPE "DireccionMensaje" AS ENUM ('ENTRANTE', 'SALIENTE_IA', 'SALIENTE_HUMANO');

-- CreateEnum
CREATE TYPE "TipoMensajeConversacion" AS ENUM ('TEXTO', 'AUDIO', 'UBICACION', 'DOCUMENTO');

-- AlterTable Organizacion
ALTER TABLE "organizaciones"
  ADD COLUMN "logo_url" TEXT,
  ADD COLUMN "usa_voz_personalizada" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "costo_addon_voz" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "elevenlabs_voice_id_org" TEXT,
  ADD COLUMN "modo_audio_whatsapp" "ModoAudioWhatsApp" NOT NULL DEFAULT 'ESPEJO_AUDIO',
  ADD COLUMN "nivel_formalidad" "NivelFormalidadBot" NOT NULL DEFAULT 'PROFESIONAL_CERCANO',
  ADD COLUMN "nivel_emojis" "NivelEmojisBot" NOT NULL DEFAULT 'NINGUNO',
  ADD COLUMN "nombre_asistente" TEXT,
  ADD COLUMN "ritmo_humano_seg" INTEGER NOT NULL DEFAULT 3;

-- AlterTable Sucursal
ALTER TABLE "sucursales"
  ADD COLUMN "whatsapp_numero" TEXT,
  ADD COLUMN "acepta_delivery" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "acepta_retiro" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "emite_factura_ruc" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "datos_transferencia" TEXT,
  ADD COLUMN "horarios_atencion_json" JSONB,
  ADD COLUMN "instrucciones_extra_local" TEXT;

-- AlterTable Conversacion
ALTER TABLE "conversaciones"
  ADD COLUMN "whatsapp_jid" TEXT,
  ADD COLUMN "bot_pausado" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "bot_pausado_hasta" TIMESTAMP(3),
  ADD COLUMN "requiere_atencion_humana" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "ultimo_mensaje_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- CreateTable MensajeConversacion
CREATE TABLE "mensajes_conversacion" (
    "id" UUID NOT NULL,
    "organizacion_id" UUID NOT NULL,
    "sucursal_id" UUID NOT NULL,
    "conversacion_id" UUID NOT NULL,
    "direccion" "DireccionMensaje" NOT NULL,
    "tipo" "TipoMensajeConversacion" NOT NULL DEFAULT 'TEXTO',
    "contenido_texto" TEXT,
    "transcripcion" TEXT,
    "media_url" TEXT,
    "lat" DOUBLE PRECISION,
    "lng" DOUBLE PRECISION,
    "whatsapp_msg_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mensajes_conversacion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "conversaciones_whatsapp_jid_idx" ON "conversaciones"("whatsapp_jid");

-- CreateIndex
CREATE INDEX "conversaciones_ultimo_mensaje_at_idx" ON "conversaciones"("ultimo_mensaje_at");

-- CreateIndex
CREATE INDEX "conversaciones_organizacion_id_sucursal_id_ultimo_mensaje_a_idx" ON "conversaciones"("organizacion_id", "sucursal_id", "ultimo_mensaje_at");

-- CreateIndex
CREATE UNIQUE INDEX "mensajes_conversacion_whatsapp_msg_id_key" ON "mensajes_conversacion"("whatsapp_msg_id");

-- CreateIndex
CREATE INDEX "mensajes_conversacion_organizacion_id_idx" ON "mensajes_conversacion"("organizacion_id");

-- CreateIndex
CREATE INDEX "mensajes_conversacion_sucursal_id_idx" ON "mensajes_conversacion"("sucursal_id");

-- CreateIndex
CREATE INDEX "mensajes_conversacion_conversacion_id_idx" ON "mensajes_conversacion"("conversacion_id");

-- CreateIndex
CREATE INDEX "mensajes_conversacion_organizacion_id_sucursal_id_conversac_idx" ON "mensajes_conversacion"("organizacion_id", "sucursal_id", "conversacion_id", "created_at");

-- AddForeignKey
ALTER TABLE "mensajes_conversacion" ADD CONSTRAINT "mensajes_conversacion_organizacion_id_fkey" FOREIGN KEY ("organizacion_id") REFERENCES "organizaciones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mensajes_conversacion" ADD CONSTRAINT "mensajes_conversacion_sucursal_id_fkey" FOREIGN KEY ("sucursal_id") REFERENCES "sucursales"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mensajes_conversacion" ADD CONSTRAINT "mensajes_conversacion_conversacion_id_fkey" FOREIGN KEY ("conversacion_id") REFERENCES "conversaciones"("id") ON DELETE CASCADE ON UPDATE CASCADE;
