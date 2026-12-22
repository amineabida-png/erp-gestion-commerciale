-- CreateEnum
CREATE TYPE "SubscriptionInvoiceKind" AS ENUM ('INVOICE', 'CREDIT_NOTE');

-- CreateEnum
CREATE TYPE "SubscriptionInvoiceStatus" AS ENUM ('ISSUED', 'PAID', 'CANCELLED');

-- CreateEnum
CREATE TYPE "SubscriptionPaymentMethod" AS ENUM ('TRANSFER', 'CHEQUE');

-- CreateEnum
CREATE TYPE "SubscriptionPaymentStatus" AS ENUM ('DECLARED', 'VALIDATED', 'REJECTED');

-- AlterTable
ALTER TABLE "tenant" ADD COLUMN     "paid_until" TIMESTAMPTZ(6);

-- CreateTable
CREATE TABLE "platform_setting" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "legal_name" TEXT NOT NULL,
    "ice" TEXT,
    "tax_id" TEXT,
    "rc" TEXT,
    "rc_city" TEXT,
    "tp" TEXT,
    "address" TEXT,
    "city" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "bank_name" TEXT,
    "rib" TEXT,
    "invoice_due_days" INTEGER NOT NULL DEFAULT 15,
    "grace_days" INTEGER NOT NULL DEFAULT 7,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "platform_setting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_sequence" (
    "key" TEXT NOT NULL,
    "next_value" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "platform_sequence_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "subscription_invoice" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "kind" "SubscriptionInvoiceKind" NOT NULL,
    "credited_invoice_id" UUID,
    "plan_code" TEXT NOT NULL,
    "plan_name" JSONB NOT NULL,
    "period_start" DATE NOT NULL,
    "period_end" DATE NOT NULL,
    "issued_at" TIMESTAMPTZ(6) NOT NULL,
    "due_at" TIMESTAMPTZ(6) NOT NULL,
    "amount_ht" DECIMAL(18,2) NOT NULL,
    "vat_rate" DECIMAL(5,2) NOT NULL,
    "vat_amount" DECIMAL(18,2) NOT NULL,
    "amount_ttc" DECIMAL(18,2) NOT NULL,
    "vat_rule_id" UUID,
    "vat_rule_status" TEXT NOT NULL,
    "issuer" JSONB NOT NULL,
    "customer" JSONB NOT NULL,
    "status" "SubscriptionInvoiceStatus" NOT NULL DEFAULT 'ISSUED',
    "paid_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "subscription_invoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscription_payment" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "method" "SubscriptionPaymentMethod" NOT NULL,
    "reference" TEXT NOT NULL,
    "paid_on" DATE NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "status" "SubscriptionPaymentStatus" NOT NULL DEFAULT 'DECLARED',
    "declared_by" UUID,
    "recorded_by_admin" BOOLEAN NOT NULL DEFAULT false,
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ(6),
    "rejection_reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "subscription_payment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "subscription_invoice_number_key" ON "subscription_invoice"("number");

-- CreateIndex
CREATE INDEX "subscription_invoice_tenant_id_issued_at_idx" ON "subscription_invoice"("tenant_id", "issued_at");

-- CreateIndex
CREATE INDEX "subscription_invoice_status_due_at_idx" ON "subscription_invoice"("status", "due_at");

-- CreateIndex
CREATE INDEX "subscription_payment_tenant_id_created_at_idx" ON "subscription_payment"("tenant_id", "created_at");

-- CreateIndex
CREATE INDEX "subscription_payment_status_idx" ON "subscription_payment"("status");

-- AddForeignKey
ALTER TABLE "subscription_invoice" ADD CONSTRAINT "subscription_invoice_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_invoice" ADD CONSTRAINT "subscription_invoice_credited_invoice_id_fkey" FOREIGN KEY ("credited_invoice_id") REFERENCES "subscription_invoice"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_payment" ADD CONSTRAINT "subscription_payment_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_payment" ADD CONSTRAINT "subscription_payment_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "subscription_invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ═══ Isolation, droits et immutabilité (écrit à la main) ═══

-- Une seule facture (hors avoirs) par entreprise et par période : une émission relancée ne crée pas de doublon.
CREATE UNIQUE INDEX "subscription_invoice_one_per_period"
  ON "subscription_invoice" ("tenant_id", "period_start") WHERE "kind" = 'INVOICE';

ALTER TABLE subscription_invoice ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscription_invoice FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_read ON subscription_invoice FOR SELECT USING (tenant_id = app_tenant_id());

ALTER TABLE subscription_payment ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscription_payment FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_read ON subscription_payment FOR SELECT USING (tenant_id = app_tenant_id());
-- Le client ne peut que DÉCLARER un paiement pour sa propre entreprise.
CREATE POLICY tenant_declare ON subscription_payment FOR INSERT WITH CHECK (
  tenant_id = app_tenant_id() AND status = 'DECLARED' AND recorded_by_admin = false
  AND decided_by IS NULL AND decided_at IS NULL AND rejection_reason IS NULL);

-- L'application : lecture des factures, lecture + déclaration des paiements, lecture du profil émetteur.
GRANT SELECT ON subscription_invoice TO erp_app;
GRANT SELECT, INSERT ON subscription_payment TO erp_app;
GRANT SELECT ON platform_setting TO erp_app;
-- Le Super Admin (BYPASSRLS) : pas de suppression de facture ni de paiement.
GRANT SELECT, INSERT, UPDATE ON subscription_invoice, subscription_payment, platform_setting, platform_sequence TO erp_platform;

-- Une facture émise est immuable : seules les transitions ISSUED→PAID et ISSUED→CANCELLED sont permises.
CREATE OR REPLACE FUNCTION subscription_invoice_immutable() RETURNS trigger
  LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'facture d''abonnement immuable : suppression interdite';
  END IF;
  IF (to_jsonb(NEW) - 'status' - 'paid_at') IS DISTINCT FROM (to_jsonb(OLD) - 'status' - 'paid_at') THEN
    RAISE EXCEPTION 'facture d''abonnement immuable : seuls le statut et la date de paiement peuvent changer';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status
     AND NOT (OLD.status = 'ISSUED' AND NEW.status IN ('PAID', 'CANCELLED')) THEN
    RAISE EXCEPTION 'facture d''abonnement immuable : transition % → % interdite', OLD.status, NEW.status;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER subscription_invoice_immutable
  BEFORE UPDATE OR DELETE ON subscription_invoice
  FOR EACH ROW EXECUTE FUNCTION subscription_invoice_immutable();
