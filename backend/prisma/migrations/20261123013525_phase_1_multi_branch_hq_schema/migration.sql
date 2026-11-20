-- CreateEnum
CREATE TYPE "RubroOrganizacion" AS ENUM ('GASTRONOMIA', 'HOTEL', 'LAVADERO', 'CLINICA', 'OTRO');

-- CreateEnum
CREATE TYPE "ModoCanales" AS ENUM ('POR_SUCURSAL', 'CENTRALIZADO');

-- CreateEnum
CREATE TYPE "PlanSaaS" AS ENUM ('ESENCIAL', 'PRO', 'ENTERPRISE');

-- CreateEnum
CREATE TYPE "RolUsuario" AS ENUM ('SUPER_ADMIN', 'DUENO', 'ENCARGADO');

-- CreateEnum
CREATE TYPE "ConceptoPagoSaaS" AS ENUM ('SETUP_INICIAL', 'MENSUALIDAD', 'SUCURSAL_EXTRA', 'EXCEDENTE_MINUTOS');

-- CreateEnum
CREATE TYPE "EstadoPagoSaaS" AS ENUM ('PENDIENTE', 'PAGADO', 'VENCIDO', 'ANULADO');

-- CreateEnum
CREATE TYPE "MetodoPagoSaaS" AS ENUM ('TRANSFERENCIA', 'EFECTIVO', 'TARJETA', 'OTRO');

-- CreateEnum
CREATE TYPE "CanalOperativo" AS ENUM ('VOZ', 'WHATSAPP');

-- CreateEnum
CREATE TYPE "EstadoPedido" AS ENUM ('NUEVO', 'EN_COCINA', 'LISTO', 'EN_CAMINO', 'ENTREGADO', 'CANCELADO');

-- CreateTable
CREATE TABLE "organizaciones" (
    "id" UUID NOT NULL,
    "nombre" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "rubro" "RubroOrganizacion" NOT NULL DEFAULT 'GASTRONOMIA',
    "ruc_empresa" TEXT,
    "telefono_contacto" TEXT NOT NULL,
    "moneda" TEXT NOT NULL DEFAULT 'PYG',
    "zona_horaria" TEXT NOT NULL DEFAULT 'America/Asuncion',
    "modo_canales" "ModoCanales" NOT NULL DEFAULT 'POR_SUCURSAL',
    "plan" "PlanSaaS" NOT NULL DEFAULT 'PRO',
    "precio_mensual" INTEGER NOT NULL DEFAULT 350000,
    "moneda_cobro" TEXT NOT NULL DEFAULT 'PYG',
    "dia_vencimiento" INTEGER NOT NULL DEFAULT 5,
    "limite_minutos_voz" INTEGER NOT NULL DEFAULT 300,
    "minutos_voz_usados_mes" INTEGER NOT NULL DEFAULT 0,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "notas_internas" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "organizaciones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sucursales" (
    "id" UUID NOT NULL,
    "organizacion_id" UUID NOT NULL,
    "nombre" TEXT NOT NULL,
    "direccion" TEXT,
    "ciudad" TEXT,
    "telefono_local" TEXT,
    "telefono_emergencia" TEXT,
    "es_casa_matriz" BOOLEAN NOT NULL DEFAULT false,
    "evolution_instance" TEXT,
    "evolution_token_enc" TEXT,
    "whatsapp_conectado" BOOLEAN NOT NULL DEFAULT false,
    "vapi_assistant_id" TEXT,
    "elevenlabs_voice_id" TEXT,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sucursales_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "usuarios" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "avatar_url" TEXT,
    "rol" "RolUsuario" NOT NULL,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "organizacion_id" UUID,
    "sucursal_id" UUID,
    "ultimo_acceso_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "usuarios_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pagos_saas" (
    "id" UUID NOT NULL,
    "organizacion_id" UUID NOT NULL,
    "concepto" "ConceptoPagoSaaS" NOT NULL,
    "periodo_mes" TEXT NOT NULL,
    "monto" INTEGER NOT NULL,
    "moneda" TEXT NOT NULL DEFAULT 'PYG',
    "estado" "EstadoPagoSaaS" NOT NULL DEFAULT 'PENDIENTE',
    "metodo_pago" "MetodoPagoSaaS",
    "comprobante_ref" TEXT,
    "fecha_vencimiento" TIMESTAMP(3) NOT NULL,
    "fecha_pago" TIMESTAMP(3),
    "registrado_por_id" UUID NOT NULL,
    "notas" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pagos_saas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL,
    "actor_id" UUID NOT NULL,
    "organizacion_id" UUID,
    "accion" TEXT NOT NULL,
    "detalle_json" JSONB NOT NULL,
    "ip" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "productos" (
    "id" UUID NOT NULL,
    "organizacion_id" UUID NOT NULL,
    "sucursal_id" UUID NOT NULL,
    "nombre" TEXT NOT NULL,
    "categoria" TEXT NOT NULL,
    "precio_venta" INTEGER NOT NULL,
    "costo_insumo" INTEGER NOT NULL DEFAULT 0,
    "disponible" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "productos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "zonas_delivery" (
    "id" UUID NOT NULL,
    "organizacion_id" UUID NOT NULL,
    "sucursal_id" UUID NOT NULL,
    "nombre_zona" TEXT NOT NULL,
    "costo_envio" INTEGER NOT NULL,
    "radio_km" DOUBLE PRECISION,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "zonas_delivery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clientes" (
    "id" UUID NOT NULL,
    "organizacion_id" UUID NOT NULL,
    "telefono" TEXT NOT NULL,
    "nombre" TEXT,
    "ultima_direccion" TEXT,
    "ultima_lat" DOUBLE PRECISION,
    "ultima_lng" DOUBLE PRECISION,
    "ruc" TEXT,
    "razon_social" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "clientes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pedidos" (
    "id" UUID NOT NULL,
    "organizacion_id" UUID NOT NULL,
    "sucursal_id" UUID NOT NULL,
    "cliente_id" UUID NOT NULL,
    "canal" "CanalOperativo" NOT NULL,
    "estado" "EstadoPedido" NOT NULL DEFAULT 'NUEVO',
    "subtotal" INTEGER NOT NULL,
    "costo_delivery" INTEGER NOT NULL DEFAULT 0,
    "total" INTEGER NOT NULL,
    "ganancia_estimada" INTEGER NOT NULL DEFAULT 0,
    "metodo_pago" TEXT NOT NULL,
    "con_factura_ruc" BOOLEAN NOT NULL DEFAULT false,
    "aceptado_at" TIMESTAMP(3),
    "listo_at" TIMESTAMP(3),
    "enviado_at" TIMESTAMP(3),
    "entregado_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pedidos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "items_pedido" (
    "id" UUID NOT NULL,
    "organizacion_id" UUID NOT NULL,
    "sucursal_id" UUID NOT NULL,
    "pedido_id" UUID NOT NULL,
    "producto_id" UUID NOT NULL,
    "cantidad" INTEGER NOT NULL,
    "precio_unitario" INTEGER NOT NULL,
    "costo_unitario" INTEGER NOT NULL DEFAULT 0,
    "subtotal" INTEGER NOT NULL,
    "notas" TEXT,

    CONSTRAINT "items_pedido_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "conversaciones" (
    "id" UUID NOT NULL,
    "organizacion_id" UUID NOT NULL,
    "sucursal_id" UUID NOT NULL,
    "cliente_id" UUID NOT NULL,
    "canal" "CanalOperativo" NOT NULL,
    "transcripcion" TEXT,
    "audio_url" TEXT,
    "duracion_segundos" INTEGER,
    "resumen_ia" TEXT,
    "sentimiento" TEXT,
    "termino_en_pedido" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "conversaciones_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "organizaciones_slug_key" ON "organizaciones"("slug");

-- CreateIndex
CREATE INDEX "organizaciones_activo_idx" ON "organizaciones"("activo");

-- CreateIndex
CREATE INDEX "organizaciones_plan_activo_idx" ON "organizaciones"("plan", "activo");

-- CreateIndex
CREATE INDEX "organizaciones_rubro_activo_idx" ON "organizaciones"("rubro", "activo");

-- CreateIndex
CREATE UNIQUE INDEX "sucursales_evolution_instance_key" ON "sucursales"("evolution_instance");

-- CreateIndex
CREATE INDEX "sucursales_organizacion_id_idx" ON "sucursales"("organizacion_id");

-- CreateIndex
CREATE INDEX "sucursales_organizacion_id_activo_idx" ON "sucursales"("organizacion_id", "activo");

-- CreateIndex
CREATE UNIQUE INDEX "usuarios_email_key" ON "usuarios"("email");

-- CreateIndex
CREATE INDEX "usuarios_organizacion_id_idx" ON "usuarios"("organizacion_id");

-- CreateIndex
CREATE INDEX "usuarios_sucursal_id_idx" ON "usuarios"("sucursal_id");

-- CreateIndex
CREATE INDEX "usuarios_rol_activo_idx" ON "usuarios"("rol", "activo");

-- CreateIndex
CREATE INDEX "pagos_saas_organizacion_id_idx" ON "pagos_saas"("organizacion_id");

-- CreateIndex
CREATE INDEX "pagos_saas_organizacion_id_periodo_mes_idx" ON "pagos_saas"("organizacion_id", "periodo_mes");

-- CreateIndex
CREATE INDEX "pagos_saas_estado_periodo_mes_idx" ON "pagos_saas"("estado", "periodo_mes");

-- CreateIndex
CREATE INDEX "audit_logs_actor_id_idx" ON "audit_logs"("actor_id");

-- CreateIndex
CREATE INDEX "audit_logs_organizacion_id_idx" ON "audit_logs"("organizacion_id");

-- CreateIndex
CREATE INDEX "audit_logs_created_at_idx" ON "audit_logs"("created_at");

-- CreateIndex
CREATE INDEX "productos_organizacion_id_idx" ON "productos"("organizacion_id");

-- CreateIndex
CREATE INDEX "productos_sucursal_id_idx" ON "productos"("sucursal_id");

-- CreateIndex
CREATE INDEX "productos_organizacion_id_sucursal_id_disponible_idx" ON "productos"("organizacion_id", "sucursal_id", "disponible");

-- CreateIndex
CREATE INDEX "zonas_delivery_organizacion_id_idx" ON "zonas_delivery"("organizacion_id");

-- CreateIndex
CREATE INDEX "zonas_delivery_sucursal_id_idx" ON "zonas_delivery"("sucursal_id");

-- CreateIndex
CREATE INDEX "clientes_organizacion_id_idx" ON "clientes"("organizacion_id");

-- CreateIndex
CREATE UNIQUE INDEX "clientes_organizacion_id_telefono_key" ON "clientes"("organizacion_id", "telefono");

-- CreateIndex
CREATE INDEX "pedidos_organizacion_id_idx" ON "pedidos"("organizacion_id");

-- CreateIndex
CREATE INDEX "pedidos_sucursal_id_idx" ON "pedidos"("sucursal_id");

-- CreateIndex
CREATE INDEX "pedidos_organizacion_id_sucursal_id_estado_idx" ON "pedidos"("organizacion_id", "sucursal_id", "estado");

-- CreateIndex
CREATE INDEX "pedidos_organizacion_id_created_at_idx" ON "pedidos"("organizacion_id", "created_at");

-- CreateIndex
CREATE INDEX "items_pedido_organizacion_id_idx" ON "items_pedido"("organizacion_id");

-- CreateIndex
CREATE INDEX "items_pedido_sucursal_id_idx" ON "items_pedido"("sucursal_id");

-- CreateIndex
CREATE INDEX "items_pedido_organizacion_id_pedido_id_idx" ON "items_pedido"("organizacion_id", "pedido_id");

-- CreateIndex
CREATE INDEX "conversaciones_organizacion_id_idx" ON "conversaciones"("organizacion_id");

-- CreateIndex
CREATE INDEX "conversaciones_sucursal_id_idx" ON "conversaciones"("sucursal_id");

-- CreateIndex
CREATE INDEX "conversaciones_organizacion_id_sucursal_id_created_at_idx" ON "conversaciones"("organizacion_id", "sucursal_id", "created_at");

-- AddForeignKey
ALTER TABLE "sucursales" ADD CONSTRAINT "sucursales_organizacion_id_fkey" FOREIGN KEY ("organizacion_id") REFERENCES "organizaciones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "usuarios" ADD CONSTRAINT "usuarios_organizacion_id_fkey" FOREIGN KEY ("organizacion_id") REFERENCES "organizaciones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "usuarios" ADD CONSTRAINT "usuarios_sucursal_id_fkey" FOREIGN KEY ("sucursal_id") REFERENCES "sucursales"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pagos_saas" ADD CONSTRAINT "pagos_saas_organizacion_id_fkey" FOREIGN KEY ("organizacion_id") REFERENCES "organizaciones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pagos_saas" ADD CONSTRAINT "pagos_saas_registrado_por_id_fkey" FOREIGN KEY ("registrado_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_organizacion_id_fkey" FOREIGN KEY ("organizacion_id") REFERENCES "organizaciones"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "productos" ADD CONSTRAINT "productos_organizacion_id_fkey" FOREIGN KEY ("organizacion_id") REFERENCES "organizaciones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "productos" ADD CONSTRAINT "productos_sucursal_id_fkey" FOREIGN KEY ("sucursal_id") REFERENCES "sucursales"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "zonas_delivery" ADD CONSTRAINT "zonas_delivery_organizacion_id_fkey" FOREIGN KEY ("organizacion_id") REFERENCES "organizaciones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "zonas_delivery" ADD CONSTRAINT "zonas_delivery_sucursal_id_fkey" FOREIGN KEY ("sucursal_id") REFERENCES "sucursales"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clientes" ADD CONSTRAINT "clientes_organizacion_id_fkey" FOREIGN KEY ("organizacion_id") REFERENCES "organizaciones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pedidos" ADD CONSTRAINT "pedidos_organizacion_id_fkey" FOREIGN KEY ("organizacion_id") REFERENCES "organizaciones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pedidos" ADD CONSTRAINT "pedidos_sucursal_id_fkey" FOREIGN KEY ("sucursal_id") REFERENCES "sucursales"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pedidos" ADD CONSTRAINT "pedidos_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "clientes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "items_pedido" ADD CONSTRAINT "items_pedido_organizacion_id_fkey" FOREIGN KEY ("organizacion_id") REFERENCES "organizaciones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "items_pedido" ADD CONSTRAINT "items_pedido_sucursal_id_fkey" FOREIGN KEY ("sucursal_id") REFERENCES "sucursales"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "items_pedido" ADD CONSTRAINT "items_pedido_pedido_id_fkey" FOREIGN KEY ("pedido_id") REFERENCES "pedidos"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "items_pedido" ADD CONSTRAINT "items_pedido_producto_id_fkey" FOREIGN KEY ("producto_id") REFERENCES "productos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversaciones" ADD CONSTRAINT "conversaciones_organizacion_id_fkey" FOREIGN KEY ("organizacion_id") REFERENCES "organizaciones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversaciones" ADD CONSTRAINT "conversaciones_sucursal_id_fkey" FOREIGN KEY ("sucursal_id") REFERENCES "sucursales"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversaciones" ADD CONSTRAINT "conversaciones_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "clientes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
