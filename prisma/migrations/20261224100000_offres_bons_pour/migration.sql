-- Offres (mensuelle, annuelle, à vie), bons pour, instructions de paiement. Facturation d'abonnement retirée de
-- l'application : ses tables restent en base, intactes.

-- CreateEnum
CREATE TYPE "PlanPeriod" AS ENUM ('MONTH', 'YEAR', 'LIFETIME');

-- CreateEnum
CREATE TYPE "VoucherStatus" AS ENUM ('PENDING', 'PAID', 'CANCELLED');

-- CreateEnum
CREATE TYPE "VoucherPaymentMethod" AS ENUM ('VIREMENT', 'WAFACASH', 'CASHPLUS', 'AUTRE');

-- AlterTable
-- Prix conservé : renommage, aucune donnée perdue.
ALTER TABLE "plan" RENAME COLUMN "price_monthly_mad" TO "price_mad";
ALTER TABLE "plan" ADD COLUMN "max_subscriptions" INTEGER,
ADD COLUMN     "period" "PlanPeriod" NOT NULL DEFAULT 'MONTH';

-- AlterTable
ALTER TABLE "platform_setting" ADD COLUMN     "payment_instructions" TEXT,
ALTER COLUMN "legal_name" DROP NOT NULL;

-- CreateTable
CREATE TABLE "payment_voucher" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "plan_id" UUID NOT NULL,
    "plan_code" TEXT NOT NULL,
    "plan_name" JSONB NOT NULL,
    "period" "PlanPeriod" NOT NULL,
    "reason" TEXT NOT NULL,
    "client_name" TEXT NOT NULL,
    "amount_mad" DECIMAL(18,2) NOT NULL,
    "status" "VoucherStatus" NOT NULL DEFAULT 'PENDING',
    "method" "VoucherPaymentMethod",
    "reference" TEXT,
    "paid_at" TIMESTAMPTZ(6),
    "covered_until" TIMESTAMPTZ(6),
    "created_by_id" UUID,
    "decided_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "payment_voucher_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "payment_voucher_number_key" ON "payment_voucher"("number");

-- CreateIndex
CREATE INDEX "payment_voucher_tenant_id_created_at_idx" ON "payment_voucher"("tenant_id", "created_at");

-- CreateIndex
CREATE INDEX "payment_voucher_status_created_at_idx" ON "payment_voucher"("status", "created_at");

-- AddForeignKey
ALTER TABLE "payment_voucher" ADD CONSTRAINT "payment_voucher_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_voucher" ADD CONSTRAINT "payment_voucher_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "plan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Bons pour : l'entreprise lit les siens ; seul le Super Admin (erp_platform, BYPASSRLS) les crée et les valide.
ALTER TABLE payment_voucher ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_voucher FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_read ON payment_voucher FOR SELECT USING (tenant_id = app_tenant_id());
GRANT SELECT ON payment_voucher TO erp_app;
GRANT SELECT, INSERT, UPDATE ON payment_voucher TO erp_platform;
