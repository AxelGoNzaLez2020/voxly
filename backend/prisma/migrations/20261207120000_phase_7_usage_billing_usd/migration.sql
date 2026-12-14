-- Fase 7: facturación por uso en dólares (centavos), costo real por respuesta y por llamada.
-- Aditiva: no borra ni renombra columnas. Los pagos viejos en guaraníes quedan con moneda PYG.

-- AlterEnum
ALTER TYPE "ConceptoPagoSaaS" ADD VALUE 'EXCEDENTE_CHAT';
ALTER TYPE "ConceptoPagoSaaS" ADD VALUE 'LINEA_EXTRA';

-- AlterTable
ALTER TABLE "organizaciones" ALTER COLUMN "precio_mensual" SET DEFAULT 22900,
ALTER COLUMN "moneda_cobro" SET DEFAULT 'USD',
ADD COLUMN     "limite_conversaciones_mes" INTEGER,
ADD COLUMN     "instalacion_total" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "instalacion_cuotas" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "periodo_consumo" TEXT;

-- AlterTable
ALTER TABLE "mensajes_conversacion" ADD COLUMN     "costo_usd_micros" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "llamadas_voz" ADD COLUMN     "costo_usd_micros" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "pagos_saas" ALTER COLUMN "moneda" SET DEFAULT 'USD';

-- CreateIndex
CREATE INDEX "mensajes_conversacion_organizacion_id_created_at_idx" ON "mensajes_conversacion"("organizacion_id", "created_at");

-- Los restaurantes que cobraban en guaraníes pasan al precio de lista en dólares de su plan.
-- La instalación ya se cobró en el sistema viejo: queda en 0 para no volver a cobrarla.
UPDATE "organizaciones"
SET "moneda_cobro" = 'USD',
    "precio_mensual" = CASE "plan"
      WHEN 'ESENCIAL' THEN 5900
      WHEN 'PRO' THEN 22900
      WHEN 'ENTERPRISE' THEN 54900
    END
WHERE "moneda_cobro" = 'PYG';
