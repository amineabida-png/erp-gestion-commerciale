-- Phase 3 lot C : encaissements (CGI art. 252-I-B timbre sur espèces ; art. 193 seuil de 20 000 DH) et caisse.
-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('ESPECES', 'CHEQUE', 'EFFET', 'VIREMENT', 'CARTE');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('VALIDATED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "CashSessionStatus" AS ENUM ('OPEN', 'CLOSED');

-- CreateEnum
CREATE TYPE "CashMovementKind" AS ENUM ('PAYMENT_IN', 'PAYMENT_CANCEL', 'CASH_IN', 'BANK_DEPOSIT', 'EXPENSE');

-- AlterTable
ALTER TABLE "tenant_settings" ADD COLUMN     "cash_stamp_exemption" TEXT;

-- CreateTable
CREATE TABLE "payment" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "customer_id" UUID NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "stamp_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "stamp_rate" DECIMAL(5,2),
    "stamp_rule_status" TEXT,
    "reference" TEXT,
    "bank_name" TEXT,
    "due_date" DATE,
    "cash_session_id" UUID,
    "cash_limit_acknowledged" BOOLEAN NOT NULL DEFAULT false,
    "status" "PaymentStatus" NOT NULL DEFAULT 'VALIDATED',
    "notes" TEXT,
    "cancel_reason" TEXT,
    "cancelled_at" TIMESTAMPTZ(6),
    "created_by_id" UUID,
    "cancelled_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_allocation" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "payment_id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,

    CONSTRAINT "payment_allocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cash_register" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "branch_id" UUID,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "cash_register_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cash_session" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "register_id" UUID NOT NULL,
    "status" "CashSessionStatus" NOT NULL DEFAULT 'OPEN',
    "opened_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "opened_by_id" UUID,
    "opening_amount" DECIMAL(14,2) NOT NULL,
    "closed_at" TIMESTAMPTZ(6),
    "closed_by_id" UUID,
    "expected_amount" DECIMAL(14,2),
    "counted_amount" DECIMAL(14,2),
    "difference" DECIMAL(14,2),
    "closing_notes" TEXT,

    CONSTRAINT "cash_session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cash_movement" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "kind" "CashMovementKind" NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "label" TEXT NOT NULL,
    "reference" TEXT,
    "payment_id" UUID,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cash_movement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "payment_tenant_id_customer_id_idx" ON "payment"("tenant_id", "customer_id");

-- CreateIndex
CREATE INDEX "payment_tenant_id_date_idx" ON "payment"("tenant_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "payment_tenant_id_number_key" ON "payment"("tenant_id", "number");

-- CreateIndex
CREATE INDEX "payment_allocation_invoice_id_idx" ON "payment_allocation"("invoice_id");

-- CreateIndex
CREATE UNIQUE INDEX "payment_allocation_payment_id_invoice_id_key" ON "payment_allocation"("payment_id", "invoice_id");

-- CreateIndex
CREATE UNIQUE INDEX "cash_register_tenant_id_code_key" ON "cash_register"("tenant_id", "code");

-- CreateIndex
CREATE INDEX "cash_session_tenant_id_register_id_idx" ON "cash_session"("tenant_id", "register_id");

-- CreateIndex
CREATE INDEX "cash_movement_session_id_idx" ON "cash_movement"("session_id");

-- AddForeignKey
ALTER TABLE "payment" ADD CONSTRAINT "payment_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment" ADD CONSTRAINT "payment_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment" ADD CONSTRAINT "payment_cash_session_id_fkey" FOREIGN KEY ("cash_session_id") REFERENCES "cash_session"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment" ADD CONSTRAINT "payment_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "membership"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment" ADD CONSTRAINT "payment_cancelled_by_id_fkey" FOREIGN KEY ("cancelled_by_id") REFERENCES "membership"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_allocation" ADD CONSTRAINT "payment_allocation_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_allocation" ADD CONSTRAINT "payment_allocation_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_allocation" ADD CONSTRAINT "payment_allocation_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "sales_document"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_register" ADD CONSTRAINT "cash_register_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_register" ADD CONSTRAINT "cash_register_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_session" ADD CONSTRAINT "cash_session_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_session" ADD CONSTRAINT "cash_session_register_id_fkey" FOREIGN KEY ("register_id") REFERENCES "cash_register"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_session" ADD CONSTRAINT "cash_session_opened_by_id_fkey" FOREIGN KEY ("opened_by_id") REFERENCES "membership"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_session" ADD CONSTRAINT "cash_session_closed_by_id_fkey" FOREIGN KEY ("closed_by_id") REFERENCES "membership"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_movement" ADD CONSTRAINT "cash_movement_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_movement" ADD CONSTRAINT "cash_movement_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "cash_session"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_movement" ADD CONSTRAINT "cash_movement_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_movement" ADD CONSTRAINT "cash_movement_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "membership"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- ── Une seule session ouverte par caisse ; exception au timbre limitée aux cas de l'art. 252-I-B ──
CREATE UNIQUE INDEX "cash_session_one_open_per_register" ON cash_session (register_id) WHERE status = 'OPEN';
ALTER TABLE tenant_settings ADD CONSTRAINT tenant_settings_cash_stamp_exemption_check
  CHECK (cash_stamp_exemption IS NULL OR cash_stamp_exemption IN ('NON_TRADER', 'NOT_RNR', 'FUEL_RETAIL', 'TOBACCO_RETAIL'));
ALTER TABLE payment ADD CONSTRAINT payment_amounts_check CHECK (amount > 0 AND stamp_amount >= 0);
ALTER TABLE payment_allocation ADD CONSTRAINT payment_allocation_amount_check CHECK (amount > 0);
ALTER TABLE cash_movement ADD CONSTRAINT cash_movement_amount_check CHECK (amount > 0);
ALTER TABLE cash_session ADD CONSTRAINT cash_session_opening_check CHECK (opening_amount >= 0);

-- ── Isolation par entreprise (RLS forcée) et privilèges explicites ──
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['payment','payment_allocation','cash_register','cash_session','cash_movement'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id())', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO erp_app', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO erp_platform', t);
  END LOOP;
END $$;

-- ── Immuabilité : un encaissement ne se supprime jamais ; seule transition VALIDATED → CANCELLED ──
CREATE OR REPLACE FUNCTION payment_immutable() RETURNS trigger
  LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'encaissement : suppression interdite';
  END IF;
  IF OLD.status = 'VALIDATED' AND NEW.status = 'CANCELLED'
     AND (to_jsonb(NEW) - 'status' - 'cancel_reason' - 'cancelled_at' - 'cancelled_by_id' - 'updated_at')
       = (to_jsonb(OLD) - 'status' - 'cancel_reason' - 'cancelled_at' - 'cancelled_by_id' - 'updated_at') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'encaissement : modification interdite';
END $$;
CREATE TRIGGER payment_immutable BEFORE UPDATE OR DELETE ON payment FOR EACH ROW EXECUTE FUNCTION payment_immutable();

-- Affectations et mouvements de caisse : écrits une fois, jamais modifiés ni supprimés.
CREATE OR REPLACE FUNCTION append_only() RETURNS trigger
  LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  RAISE EXCEPTION '% : modification ou suppression interdite', TG_TABLE_NAME;
END $$;
CREATE TRIGGER payment_allocation_append_only BEFORE UPDATE OR DELETE ON payment_allocation FOR EACH ROW EXECUTE FUNCTION append_only();
CREATE TRIGGER cash_movement_append_only BEFORE UPDATE OR DELETE ON cash_movement FOR EACH ROW EXECUTE FUNCTION append_only();

-- Session de caisse : pas de suppression ; clôturée, elle ne change plus ; un mouvement exige une session ouverte.
CREATE OR REPLACE FUNCTION cash_session_guard() RETURNS trigger
  LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'session de caisse : suppression interdite';
  END IF;
  IF OLD.status = 'CLOSED' THEN
    RAISE EXCEPTION 'session de caisse clôturée : modification interdite';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER cash_session_guard BEFORE UPDATE OR DELETE ON cash_session FOR EACH ROW EXECUTE FUNCTION cash_session_guard();

CREATE OR REPLACE FUNCTION cash_movement_open_session() RETURNS trigger
  LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  IF (SELECT status FROM cash_session WHERE id = NEW.session_id) IS DISTINCT FROM 'OPEN' THEN
    RAISE EXCEPTION 'mouvement de caisse : la session n''est pas ouverte';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER cash_movement_open_session BEFORE INSERT ON cash_movement FOR EACH ROW EXECUTE FUNCTION cash_movement_open_session();
