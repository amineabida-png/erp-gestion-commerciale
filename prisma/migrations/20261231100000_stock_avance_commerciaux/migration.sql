
-- CreateEnum
CREATE TYPE "ProductTracking" AS ENUM ('NONE', 'LOT', 'SERIAL');

-- CreateEnum
CREATE TYPE "StockTransferStatus" AS ENUM ('DRAFT', 'SHIPPED', 'RECEIVED', 'CANCELLED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "StockMoveKind" ADD VALUE 'TRANSFER_OUT';
ALTER TYPE "StockMoveKind" ADD VALUE 'TRANSFER_IN';
ALTER TYPE "StockMoveKind" ADD VALUE 'TRANSFER_CANCEL';

-- AlterTable
ALTER TABLE "product" ADD COLUMN     "min_stock" DECIMAL(14,3),
ADD COLUMN     "tracking" "ProductTracking" NOT NULL DEFAULT 'NONE';

-- AlterTable
ALTER TABLE "sales_document" ADD COLUMN     "sales_rep_id" UUID;

-- AlterTable
ALTER TABLE "stock_move" ADD COLUMN     "lot_id" UUID,
ADD COLUMN     "transfer_id" UUID;

-- CreateTable
CREATE TABLE "stock_lot" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "expiry_date" DATE,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_lot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_lot_level" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "lot_id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "stock_lot_level_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_transfer" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "number" TEXT,
    "status" "StockTransferStatus" NOT NULL DEFAULT 'DRAFT',
    "from_warehouse_id" UUID NOT NULL,
    "to_warehouse_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "notes" TEXT,
    "shipped_at" TIMESTAMPTZ(6),
    "received_at" TIMESTAMPTZ(6),
    "cancelled_at" TIMESTAMPTZ(6),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "stock_transfer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_transfer_line" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "transfer_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "product_id" UUID NOT NULL,
    "lot_id" UUID,
    "quantity" DECIMAL(14,3) NOT NULL,

    CONSTRAINT "stock_transfer_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "commission_rule" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "membership_id" UUID,
    "category_id" UUID,
    "rate_percent" DECIMAL(5,2) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "commission_rule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_target" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "year" INTEGER NOT NULL,
    "month" INTEGER NOT NULL,
    "amount_ht" DECIMAL(14,2) NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "sales_target_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "commission_payout" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "year" INTEGER NOT NULL,
    "month" INTEGER NOT NULL,
    "base_ht" DECIMAL(14,2) NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "reference" TEXT,
    "paid_at" DATE NOT NULL,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "commission_payout_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "stock_lot_tenant_id_product_id_number_key" ON "stock_lot"("tenant_id", "product_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "stock_lot_level_tenant_id_lot_id_warehouse_id_key" ON "stock_lot_level"("tenant_id", "lot_id", "warehouse_id");

-- CreateIndex
CREATE INDEX "stock_transfer_tenant_id_status_idx" ON "stock_transfer"("tenant_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "stock_transfer_line_transfer_id_position_key" ON "stock_transfer_line"("transfer_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "sales_target_tenant_id_membership_id_year_month_key" ON "sales_target"("tenant_id", "membership_id", "year", "month");

-- CreateIndex
CREATE UNIQUE INDEX "commission_payout_tenant_id_membership_id_year_month_key" ON "commission_payout"("tenant_id", "membership_id", "year", "month");

-- AddForeignKey
ALTER TABLE "stock_lot" ADD CONSTRAINT "stock_lot_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_lot_level" ADD CONSTRAINT "stock_lot_level_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_transfer" ADD CONSTRAINT "stock_transfer_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_transfer_line" ADD CONSTRAINT "stock_transfer_line_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_transfer_line" ADD CONSTRAINT "stock_transfer_line_transfer_id_fkey" FOREIGN KEY ("transfer_id") REFERENCES "stock_transfer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_rule" ADD CONSTRAINT "commission_rule_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_target" ADD CONSTRAINT "sales_target_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_payout" ADD CONSTRAINT "commission_payout_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ── Contrôles ──
ALTER TABLE product ADD CONSTRAINT product_min_stock_check CHECK (min_stock IS NULL OR min_stock >= 0);
ALTER TABLE stock_lot ADD CONSTRAINT stock_lot_number_check CHECK (length(btrim(number)) BETWEEN 1 AND 60);
ALTER TABLE stock_lot_level ADD CONSTRAINT stock_lot_level_quantity_check CHECK (quantity >= 0);
ALTER TABLE stock_transfer ADD CONSTRAINT stock_transfer_warehouses_check CHECK (from_warehouse_id <> to_warehouse_id);
ALTER TABLE stock_transfer_line ADD CONSTRAINT stock_transfer_line_quantity_check CHECK (quantity > 0);
ALTER TABLE commission_rule ADD CONSTRAINT commission_rule_rate_check CHECK (rate_percent >= 0 AND rate_percent <= 100);
ALTER TABLE commission_rule ADD CONSTRAINT commission_rule_target_check CHECK (membership_id IS NOT NULL OR category_id IS NOT NULL);
CREATE UNIQUE INDEX commission_rule_scope_key ON commission_rule (tenant_id,
  COALESCE(membership_id, '00000000-0000-0000-0000-000000000000'::uuid), COALESCE(category_id, '00000000-0000-0000-0000-000000000000'::uuid));
ALTER TABLE sales_target ADD CONSTRAINT sales_target_period_check CHECK (month BETWEEN 1 AND 12 AND year BETWEEN 2000 AND 2100);
ALTER TABLE sales_target ADD CONSTRAINT sales_target_amount_check CHECK (amount_ht >= 0);
ALTER TABLE commission_payout ADD CONSTRAINT commission_payout_period_check CHECK (month BETWEEN 1 AND 12 AND year BETWEEN 2000 AND 2100);
ALTER TABLE commission_payout ADD CONSTRAINT commission_payout_amount_check CHECK (amount >= 0);
CREATE INDEX stock_move_lot_idx ON stock_move (tenant_id, lot_id) WHERE lot_id IS NOT NULL;
CREATE INDEX stock_move_transfer_idx ON stock_move (tenant_id, transfer_id) WHERE transfer_id IS NOT NULL;

-- ── Isolation par entreprise (RLS forcée) et privilèges explicites ──
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['stock_lot','stock_lot_level','stock_transfer','stock_transfer_line','commission_rule','sales_target','commission_payout'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id())', t);
    EXECUTE format('GRANT SELECT ON %I TO erp_platform', t);
  END LOOP;
END $$;
GRANT SELECT, INSERT ON stock_lot TO erp_app;
GRANT SELECT, INSERT, UPDATE ON stock_lot_level TO erp_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON stock_transfer, stock_transfer_line TO erp_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON commission_rule TO erp_app;
GRANT SELECT, INSERT, UPDATE ON sales_target TO erp_app;
GRANT SELECT, INSERT ON commission_payout TO erp_app;
CREATE TRIGGER commission_payout_append_only BEFORE UPDATE OR DELETE ON commission_payout FOR EACH ROW EXECUTE FUNCTION append_only();

-- Transfert : seul un brouillon se modifie ou se supprime ; ensuite seul le statut avance (expédié → reçu ou annulé).
CREATE OR REPLACE FUNCTION stock_transfer_guard() RETURNS trigger
  LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  IF OLD.status = 'DRAFT' THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'transfert expédié : suppression interdite';
  END IF;
  IF OLD.status = 'SHIPPED' AND NEW.status IN ('RECEIVED', 'CANCELLED')
     AND (to_jsonb(NEW) - 'status' - 'received_at' - 'cancelled_at' - 'updated_at') = (to_jsonb(OLD) - 'status' - 'received_at' - 'cancelled_at' - 'updated_at') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'transfert expédié : modification interdite';
END $$;
CREATE TRIGGER stock_transfer_guard BEFORE UPDATE OR DELETE ON stock_transfer FOR EACH ROW EXECUTE FUNCTION stock_transfer_guard();

CREATE OR REPLACE FUNCTION stock_transfer_line_guard() RETURNS trigger
  LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE st "StockTransferStatus";
BEGIN
  SELECT status INTO st FROM stock_transfer WHERE id = COALESCE(NEW.transfer_id, OLD.transfer_id);
  -- Suppression en cascade du brouillon : le transfert n'existe déjà plus.
  IF st IS NULL OR st = 'DRAFT' THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  RAISE EXCEPTION 'transfert expédié : lignes figées';
END $$;
CREATE TRIGGER stock_transfer_line_guard BEFORE INSERT OR UPDATE OR DELETE ON stock_transfer_line
  FOR EACH ROW EXECUTE FUNCTION stock_transfer_line_guard();

-- ── Séquence des transferts pour les exercices déjà créés (les suivants la reçoivent à la création) ──
INSERT INTO document_sequence (tenant_id, doc_type, fiscal_year_id, branch_key, format, next_value, updated_at)
SELECT fy.tenant_id, 'STOCK_TRANSFER', fy.id, '', 'TR-{YYYY}-{SEQ:5}', 1, now()
FROM fiscal_year fy
ON CONFLICT DO NOTHING;
