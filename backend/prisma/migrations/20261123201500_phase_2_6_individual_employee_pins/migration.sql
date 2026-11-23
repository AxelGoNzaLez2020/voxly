-- CreateEnum
CREATE TYPE "PuestoEmpleadoPin" AS ENUM ('CAJA', 'COCINA', 'AMBOS');

-- CreateTable
CREATE TABLE "empleados_pin" (
    "id" UUID NOT NULL,
    "organizacion_id" UUID NOT NULL,
    "sucursal_id" UUID NOT NULL,
    "nombre" TEXT NOT NULL,
    "cargo" TEXT,
    "puesto" "PuestoEmpleadoPin" NOT NULL DEFAULT 'CAJA',
    "pin_hash" TEXT NOT NULL,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "ultimo_acceso_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "empleados_pin_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "empleados_pin_organizacion_id_idx" ON "empleados_pin"("organizacion_id");

-- CreateIndex
CREATE INDEX "empleados_pin_sucursal_id_idx" ON "empleados_pin"("sucursal_id");

-- CreateIndex
CREATE INDEX "empleados_pin_organizacion_id_sucursal_id_activo_idx" ON "empleados_pin"("organizacion_id", "sucursal_id", "activo");

-- AddForeignKey
ALTER TABLE "empleados_pin" ADD CONSTRAINT "empleados_pin_organizacion_id_fkey" FOREIGN KEY ("organizacion_id") REFERENCES "organizaciones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "empleados_pin" ADD CONSTRAINT "empleados_pin_sucursal_id_fkey" FOREIGN KEY ("sucursal_id") REFERENCES "sucursales"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
