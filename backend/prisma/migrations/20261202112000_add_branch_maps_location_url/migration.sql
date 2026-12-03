-- Add optional Google Maps URL / GPS pin link per branch so AI can share exact store location
ALTER TABLE "sucursales" ADD COLUMN IF NOT EXISTS "ubicacion_maps_url" TEXT;
