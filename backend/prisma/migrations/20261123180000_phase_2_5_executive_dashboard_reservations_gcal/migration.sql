-- CreateEnum
CREATE TYPE "CanalReserva" AS ENUM ('VOZ', 'WHATSAPP', 'MANUAL');

-- CreateEnum
CREATE TYPE "EstadoReserva" AS ENUM ('PENDIENTE', 'CONFIRMADA', 'SENTADA', 'COMPLETADA', 'CANCELADA', 'NO_SHOW');

-- AlterTable
ALTER TABLE "sucursales" ADD COLUMN     "acepta_reservas" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "capacidad_maxima_reservas" INTEGER NOT NULL DEFAULT 40,
ADD COLUMN     "duracion_reserva_min" INTEGER NOT NULL DEFAULT 90,
ADD COLUMN     "google_calendar_conectado" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "google_calendar_id" TEXT,
ADD COLUMN     "google_calendar_token_enc" TEXT,
ADD COLUMN     "horarios_reserva_json" JSONB;

-- CreateTable
CREATE TABLE "reservas" (
    "id" UUID NOT NULL,
    "organizacion_id" UUID NOT NULL,
    "sucursal_id" UUID NOT NULL,
    "cliente_id" UUID,
    "nombre_cliente" TEXT NOT NULL,
    "telefono_cliente" TEXT NOT NULL,
    "cantidad_personas" INTEGER NOT NULL,
    "fecha_hora_inicio" TIMESTAMP(3) NOT NULL,
    "fecha_hora_fin" TIMESTAMP(3) NOT NULL,
    "zona_o_mesa" TEXT,
    "canal" "CanalReserva" NOT NULL DEFAULT 'MANUAL',
    "estado" "EstadoReserva" NOT NULL DEFAULT 'CONFIRMADA',
    "notas" TEXT,
    "google_event_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "reservas_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "reservas_organizacion_id_idx" ON "reservas"("organizacion_id");

-- CreateIndex
CREATE INDEX "reservas_sucursal_id_idx" ON "reservas"("sucursal_id");

-- CreateIndex
CREATE INDEX "reservas_fecha_hora_inicio_idx" ON "reservas"("fecha_hora_inicio");

-- CreateIndex
CREATE INDEX "reservas_organizacion_id_sucursal_id_fecha_hora_inicio_idx" ON "reservas"("organizacion_id", "sucursal_id", "fecha_hora_inicio");

-- CreateIndex
CREATE INDEX "reservas_organizacion_id_sucursal_id_estado_idx" ON "reservas"("organizacion_id", "sucursal_id", "estado");

-- AddForeignKey
ALTER TABLE "reservas" ADD CONSTRAINT "reservas_organizacion_id_fkey" FOREIGN KEY ("organizacion_id") REFERENCES "organizaciones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reservas" ADD CONSTRAINT "reservas_sucursal_id_fkey" FOREIGN KEY ("sucursal_id") REFERENCES "sucursales"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reservas" ADD CONSTRAINT "reservas_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "clientes"("id") ON DELETE SET NULL ON UPDATE CASCADE;
