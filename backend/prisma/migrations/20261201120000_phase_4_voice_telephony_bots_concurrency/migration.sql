-- CreateEnum
CREATE TYPE "ProveedorTelefonia" AS ENUM ('VAPI', 'RETELL');

-- CreateEnum
CREATE TYPE "PoliticaExcesoMinutos" AS ENUM ('DESVIAR_HUMANO', 'PERMITIR_Y_COBRAR_EXCEDENTE');

-- CreateEnum
CREATE TYPE "PoliticaDesbordeConcurrencia" AS ENUM ('DESVIAR_HUMANO', 'RECHAZAR_OCUPADO');

-- CreateEnum
CREATE TYPE "EstadoLlamadaVoz" AS ENUM ('EN_CURSO', 'COMPLETADA', 'DERIVADA_HUMANO', 'FALLIDA', 'RECHAZADA_CUOTA', 'DESBORDADA_CONCURRENCIA');

-- CreateEnum
CREATE TYPE "VozUtilizadaTipo" AS ENUM ('PREDETERMINADA_VOXLY', 'PERSONALIZADA_CLIENTE');

-- CreateEnum
CREATE TYPE "SentimientoLlamada" AS ENUM ('POSITIVO', 'NEUTRO', 'NEGATIVO');

-- CreateTable ConfiguracionGlobalVoz
CREATE TABLE "configuracion_global_voz" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "proveedor_telefonia" "ProveedorTelefonia" NOT NULL DEFAULT 'VAPI',
    "voz_predeterminada_nombre" TEXT NOT NULL DEFAULT 'Voz Oficial Voxly',
    "voz_predeterminada_provider_id" TEXT,
    "voz_estabilidad" DOUBLE PRECISION NOT NULL DEFAULT 0.55,
    "voz_similitud" DOUBLE PRECISION NOT NULL DEFAULT 0.80,
    "voz_velocidad" DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    "planes_config_json" JSONB NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "configuracion_global_voz_pkey" PRIMARY KEY ("id")
);

-- Seed default ConfiguracionGlobalVoz row
INSERT INTO "configuracion_global_voz" (
    "id",
    "proveedor_telefonia",
    "voz_predeterminada_nombre",
    "voz_estabilidad",
    "voz_similitud",
    "voz_velocidad",
    "planes_config_json"
)
VALUES (
    'default',
    'VAPI',
    'Voz Oficial Voxly',
    0.55,
    0.80,
    1.0,
    '{"ESENCIAL":{"vozTelefonica":false,"vozPersonalizada":false,"minutosIncluidos":0,"maxLlamadasSimultaneas":0},"PRO":{"vozTelefonica":true,"vozPersonalizada":false,"minutosIncluidos":300,"maxLlamadasSimultaneas":1},"ENTERPRISE":{"vozTelefonica":true,"vozPersonalizada":true,"minutosIncluidos":1000,"maxLlamadasSimultaneas":5}}'::jsonb
)
ON CONFLICT ("id") DO NOTHING;

-- AlterTable Organizacion
ALTER TABLE "organizaciones"
    ADD COLUMN "habilitar_voz_telefonica" BOOLEAN,
    ADD COLUMN "max_llamadas_simultaneas" INTEGER,
    ADD COLUMN "politica_exceso_minutos" "PoliticaExcesoMinutos" NOT NULL DEFAULT 'DESVIAR_HUMANO',
    ADD COLUMN "politica_desborde_concurrencia" "PoliticaDesbordeConcurrencia" NOT NULL DEFAULT 'DESVIAR_HUMANO';

-- AlterTable Sucursal
ALTER TABLE "sucursales"
    ADD COLUMN "bot_whatsapp_activo" BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN "saludo_whatsapp_personalizado" TEXT,
    ADD COLUMN "notif_whatsapp_pedidos" BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN "notif_whatsapp_reservas" BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN "bot_voz_activo" BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN "telefono_voz_ia" TEXT,
    ADD COLUMN "vapi_phone_number_id" TEXT,
    ADD COLUMN "usa_voz_personalizada_sucursal" BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN "voz_personalizada_nombre" TEXT,
    ADD COLUMN "saludo_voz_personalizado" TEXT,
    ADD COLUMN "despedida_voz_personalizada" TEXT,
    ADD COLUMN "puente_pdf_en_llamada" BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN "puente_gps_en_llamada" BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN "puente_resumen_alias_whatsapp" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable LlamadaVoz
CREATE TABLE "llamadas_voz" (
    "id" UUID NOT NULL,
    "organizacion_id" UUID NOT NULL,
    "sucursal_id" UUID NOT NULL,
    "cliente_id" UUID,
    "conversacion_id" UUID,
    "provider_call_id" TEXT NOT NULL,
    "telefono_origen" TEXT NOT NULL,
    "telefono_destino" TEXT,
    "estado" "EstadoLlamadaVoz" NOT NULL DEFAULT 'EN_CURSO',
    "voz_utilizada_tipo" "VozUtilizadaTipo" NOT NULL DEFAULT 'PREDETERMINADA_VOXLY',
    "iniciada_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finalizada_at" TIMESTAMP(3),
    "duracion_segundos" INTEGER NOT NULL DEFAULT 0,
    "audio_url" TEXT,
    "transcripcion_json" JSONB,
    "resumen_ia" TEXT,
    "sentimiento" "SentimientoLlamada",
    "motivo_fin" TEXT,
    "pedido_id" UUID,
    "reserva_id" UUID,
    "acciones_puente_whatsapp_json" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "llamadas_voz_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "llamadas_voz_provider_call_id_key" ON "llamadas_voz"("provider_call_id");
CREATE INDEX "llamadas_voz_organizacion_id_idx" ON "llamadas_voz"("organizacion_id");
CREATE INDEX "llamadas_voz_sucursal_id_idx" ON "llamadas_voz"("sucursal_id");
CREATE INDEX "llamadas_voz_telefono_origen_idx" ON "llamadas_voz"("telefono_origen");
CREATE INDEX "llamadas_voz_iniciada_at_idx" ON "llamadas_voz"("iniciada_at");
CREATE INDEX "llamadas_voz_organizacion_id_sucursal_id_iniciada_at_idx" ON "llamadas_voz"("organizacion_id", "sucursal_id", "iniciada_at");
CREATE INDEX "llamadas_voz_organizacion_id_sucursal_id_estado_idx" ON "llamadas_voz"("organizacion_id", "sucursal_id", "estado");

-- AddForeignKey
ALTER TABLE "llamadas_voz" ADD CONSTRAINT "llamadas_voz_organizacion_id_fkey" FOREIGN KEY ("organizacion_id") REFERENCES "organizaciones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "llamadas_voz" ADD CONSTRAINT "llamadas_voz_sucursal_id_fkey" FOREIGN KEY ("sucursal_id") REFERENCES "sucursales"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "llamadas_voz" ADD CONSTRAINT "llamadas_voz_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "clientes"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "llamadas_voz" ADD CONSTRAINT "llamadas_voz_conversacion_id_fkey" FOREIGN KEY ("conversacion_id") REFERENCES "conversaciones"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "llamadas_voz" ADD CONSTRAINT "llamadas_voz_pedido_id_fkey" FOREIGN KEY ("pedido_id") REFERENCES "pedidos"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "llamadas_voz" ADD CONSTRAINT "llamadas_voz_reserva_id_fkey" FOREIGN KEY ("reserva_id") REFERENCES "reservas"("id") ON DELETE SET NULL ON UPDATE CASCADE;
