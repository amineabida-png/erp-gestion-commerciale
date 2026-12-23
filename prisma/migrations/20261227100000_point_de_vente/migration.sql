-- Phase 4 : point de vente (CGI 2026 art. 145-III dernier alinéa : le ticket de caisse tient lieu de facture pour
-- les ventes de produits à des particuliers ; art. 211 : conservation dix ans ; art. 252-I-B : timbre sur espèces).
-- CreateEnum
CREATE TYPE "PosTicketStatus" AS ENUM ('VALIDATED', 'CANCELLED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "CashMovementKind" ADD VALUE 'POS_SALE';
ALTER TYPE "CashMovementKind" ADD VALUE 'POS_REFUND';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "StockMoveKind" ADD VALUE 'POS_SALE';
ALTER TYPE "StockMoveKind" ADD VALUE 'POS_CANCEL';

-- AlterTable
ALTER TABLE "cash_movement" ADD COLUMN     "pos_ticket_id" UUID;

-- AlterTable
ALTER TABLE "cash_register" ADD COLUMN     "offline_allowed" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "cash_session" ADD COLUMN     "pos_device_id" UUID;

-- AlterTable
ALTER TABLE "sales_document" ADD COLUMN     "pos_ticket_id" UUID;

-- AlterTable
ALTER TABLE "stock_move" ADD COLUMN     "pos_ticket_id" UUID;

-- CreateTable
CREATE TABLE "pos_ticket_sequence" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "register_id" UUID NOT NULL,
    "fiscal_year_id" UUID NOT NULL,
    "next_value" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "pos_ticket_sequence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pos_ticket" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "register_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "fiscal_year_id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "sold_at" TIMESTAMPTZ(6) NOT NULL,
    "status" "PosTicketStatus" NOT NULL DEFAULT 'VALIDATED',
    "total_ht" DECIMAL(14,2) NOT NULL,
    "total_vat" DECIMAL(14,2) NOT NULL,
    "total_ttc" DECIMAL(14,2) NOT NULL,
    "cash_amount" DECIMAL(14,2) NOT NULL,
    "card_amount" DECIMAL(14,2) NOT NULL,
    "stamp_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "stamp_rate" DECIMAL(5,2),
    "stamp_rule_status" TEXT,
    "cash_received" DECIMAL(14,2) NOT NULL,
    "change_given" DECIMAL(14,2) NOT NULL,
    "card_reference" TEXT,
    "offline" BOOLEAN NOT NULL DEFAULT false,
    "device_id" UUID,
    "seller_snapshot" JSONB NOT NULL,
    "cancel_reason" TEXT,
    "cancelled_at" TIMESTAMPTZ(6),
    "cancelled_by_id" UUID,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pos_ticket_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pos_ticket_line" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "ticket_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "product_id" UUID NOT NULL,
    "reference" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,
    "unit_price_ht" DECIMAL(14,2) NOT NULL,
    "discount_percent" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "vat_code" TEXT NOT NULL,
    "vat_rate" DECIMAL(5,2) NOT NULL,
    "vat_exemption_reason" TEXT,
    "line_ht" DECIMAL(14,2) NOT NULL,
    "stock_shortage" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "shortage_resolved_at" TIMESTAMPTZ(6),
    "shortage_resolved_by_id" UUID,

    CONSTRAINT "pos_ticket_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pos_ticket_vat_total" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "ticket_id" UUID NOT NULL,
    "vat_code" TEXT NOT NULL,
    "vat_rate" DECIMAL(5,2) NOT NULL,
    "base_ht" DECIMAL(14,2) NOT NULL,
    "vat_amount" DECIMAL(14,2) NOT NULL,

    CONSTRAINT "pos_ticket_vat_total_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "pos_ticket_sequence_register_id_fiscal_year_id_key" ON "pos_ticket_sequence"("register_id", "fiscal_year_id");

-- CreateIndex
CREATE INDEX "pos_ticket_tenant_id_sold_at_idx" ON "pos_ticket"("tenant_id", "sold_at");

-- CreateIndex
CREATE INDEX "pos_ticket_session_id_idx" ON "pos_ticket"("session_id");

-- CreateIndex
CREATE UNIQUE INDEX "pos_ticket_tenant_id_number_key" ON "pos_ticket"("tenant_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "pos_ticket_line_ticket_id_position_key" ON "pos_ticket_line"("ticket_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "pos_ticket_vat_total_ticket_id_vat_code_key" ON "pos_ticket_vat_total"("ticket_id", "vat_code");

-- CreateIndex
CREATE UNIQUE INDEX "sales_document_pos_ticket_id_key" ON "sales_document"("pos_ticket_id");

-- AddForeignKey
ALTER TABLE "sales_document" ADD CONSTRAINT "sales_document_pos_ticket_id_fkey" FOREIGN KEY ("pos_ticket_id") REFERENCES "pos_ticket"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_ticket_sequence" ADD CONSTRAINT "pos_ticket_sequence_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_ticket_sequence" ADD CONSTRAINT "pos_ticket_sequence_register_id_fkey" FOREIGN KEY ("register_id") REFERENCES "cash_register"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_ticket" ADD CONSTRAINT "pos_ticket_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_ticket" ADD CONSTRAINT "pos_ticket_register_id_fkey" FOREIGN KEY ("register_id") REFERENCES "cash_register"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_ticket" ADD CONSTRAINT "pos_ticket_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "cash_session"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_ticket_line" ADD CONSTRAINT "pos_ticket_line_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_ticket_line" ADD CONSTRAINT "pos_ticket_line_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "pos_ticket"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_ticket_vat_total" ADD CONSTRAINT "pos_ticket_vat_total_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_ticket_vat_total" ADD CONSTRAINT "pos_ticket_vat_total_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "pos_ticket"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ── Contrôles ──
ALTER TABLE pos_ticket ADD CONSTRAINT pos_ticket_amounts_check CHECK (
  total_ttc >= 0 AND cash_amount >= 0 AND card_amount >= 0 AND stamp_amount >= 0 AND change_given >= 0
  AND cash_amount + card_amount = total_ttc AND cash_received >= cash_amount + stamp_amount AND seq > 0);
ALTER TABLE pos_ticket_line ADD CONSTRAINT pos_ticket_line_quantity_check CHECK (quantity > 0 AND stock_shortage >= 0 AND stock_shortage <= quantity);
ALTER TABLE pos_ticket_sequence ADD CONSTRAINT pos_ticket_sequence_next_check CHECK (next_value > 0);

-- ── Isolation par entreprise (RLS forcée) et privilèges explicites ──
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['pos_ticket_sequence','pos_ticket','pos_ticket_line','pos_ticket_vat_total'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id())', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO erp_app', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO erp_platform', t);
  END LOOP;
END $$;

-- ── Immuabilité : un ticket ne se supprime jamais ; seule transition VALIDATED → CANCELLED ──
CREATE OR REPLACE FUNCTION pos_ticket_immutable() RETURNS trigger
  LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'ticket de caisse : suppression interdite';
  END IF;
  IF OLD.status = 'VALIDATED' AND NEW.status = 'CANCELLED'
     AND (to_jsonb(NEW) - 'status' - 'cancel_reason' - 'cancelled_at' - 'cancelled_by_id')
       = (to_jsonb(OLD) - 'status' - 'cancel_reason' - 'cancelled_at' - 'cancelled_by_id') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'ticket de caisse : modification interdite';
END $$;
CREATE TRIGGER pos_ticket_immutable BEFORE UPDATE OR DELETE ON pos_ticket FOR EACH ROW EXECUTE FUNCTION pos_ticket_immutable();

-- Ligne : seul le marquage « manque régularisé » (une fois) est permis.
CREATE OR REPLACE FUNCTION pos_ticket_line_guard() RETURNS trigger
  LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'ligne de ticket : suppression interdite';
  END IF;
  IF OLD.shortage_resolved_at IS NULL AND NEW.shortage_resolved_at IS NOT NULL AND OLD.stock_shortage > 0
     AND (to_jsonb(NEW) - 'shortage_resolved_at' - 'shortage_resolved_by_id')
       = (to_jsonb(OLD) - 'shortage_resolved_at' - 'shortage_resolved_by_id') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'ligne de ticket : modification interdite';
END $$;
CREATE TRIGGER pos_ticket_line_guard BEFORE UPDATE OR DELETE ON pos_ticket_line FOR EACH ROW EXECUTE FUNCTION pos_ticket_line_guard();
CREATE TRIGGER pos_ticket_vat_total_append_only BEFORE UPDATE OR DELETE ON pos_ticket_vat_total FOR EACH ROW EXECUTE FUNCTION append_only();
