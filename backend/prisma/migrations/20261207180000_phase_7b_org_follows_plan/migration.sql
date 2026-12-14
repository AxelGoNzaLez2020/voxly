-- Fase 7b: cada restaurante sigue el precio y los minutos de su plan (editables en HQ),
-- salvo que tenga un valor personalizado. null = "según el plan".

ALTER TABLE "organizaciones" ALTER COLUMN "precio_mensual" DROP NOT NULL,
ALTER COLUMN "precio_mensual" DROP DEFAULT,
ALTER COLUMN "limite_minutos_voz" DROP NOT NULL,
ALTER COLUMN "limite_minutos_voz" DROP DEFAULT;

-- Los que tienen exactamente el valor de lista pasan a seguir el plan.
UPDATE "organizaciones" SET "precio_mensual" = NULL
WHERE "moneda_cobro" = 'USD' AND (
  ("plan" = 'ESENCIAL' AND "precio_mensual" = 5900) OR
  ("plan" = 'PRO' AND "precio_mensual" = 22900) OR
  ("plan" = 'ENTERPRISE' AND "precio_mensual" = 54900)
);

UPDATE "organizaciones" SET "limite_minutos_voz" = NULL
WHERE ("plan" = 'ESENCIAL' AND "limite_minutos_voz" = 0) OR
      ("plan" = 'PRO' AND "limite_minutos_voz" = 300) OR
      ("plan" = 'ENTERPRISE' AND "limite_minutos_voz" = 1000);
