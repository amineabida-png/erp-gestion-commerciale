-- CreateEnum
CREATE TYPE "PaymentTermMode" AS ENUM ('LEGAL', 'DOCUMENT', 'DECLARED');

-- CreateEnum
CREATE TYPE "ConventionStatus" AS ENUM ('PENDING', 'VALIDATED', 'REJECTED');

-- AlterTable
ALTER TABLE "customer" ADD COLUMN     "payment_term_attachment_id" UUID,
ADD COLUMN     "payment_term_decided_at" TIMESTAMPTZ(6),
ADD COLUMN     "payment_term_decided_by" UUID,
ADD COLUMN     "payment_term_declared_at" TIMESTAMPTZ(6),
ADD COLUMN     "payment_term_declared_by" UUID,
ADD COLUMN     "payment_term_mode" "PaymentTermMode" NOT NULL DEFAULT 'LEGAL',
ADD COLUMN     "payment_term_status" "ConventionStatus";

-- AlterTable
ALTER TABLE "supplier" ADD COLUMN     "payment_term_attachment_id" UUID,
ADD COLUMN     "payment_term_decided_at" TIMESTAMPTZ(6),
ADD COLUMN     "payment_term_decided_by" UUID,
ADD COLUMN     "payment_term_declared_at" TIMESTAMPTZ(6),
ADD COLUMN     "payment_term_declared_by" UUID,
ADD COLUMN     "payment_term_mode" "PaymentTermMode" NOT NULL DEFAULT 'LEGAL',
ADD COLUMN     "payment_term_status" "ConventionStatus";

-- CreateTable
CREATE TABLE "attachment" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "entity_type" TEXT NOT NULL,
    "entity_id" UUID NOT NULL,
    "file_name" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "content" BYTEA NOT NULL,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attachment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "attachment_tenant_id_entity_type_entity_id_idx" ON "attachment"("tenant_id", "entity_type", "entity_id");

-- AddForeignKey
ALTER TABLE "customer" ADD CONSTRAINT "customer_payment_term_attachment_id_fkey" FOREIGN KEY ("payment_term_attachment_id") REFERENCES "attachment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier" ADD CONSTRAINT "supplier_payment_term_attachment_id_fkey" FOREIGN KEY ("payment_term_attachment_id") REFERENCES "attachment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attachment" ADD CONSTRAINT "attachment_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ── Contrôles ──
ALTER TABLE attachment ADD CONSTRAINT attachment_size_check CHECK (size_bytes > 0 AND size_bytes <= 5242880 AND octet_length(content) = size_bytes);
ALTER TABLE attachment ADD CONSTRAINT attachment_mime_check CHECK (mime_type IN ('application/pdf', 'image/png', 'image/jpeg'));
ALTER TABLE attachment ADD CONSTRAINT attachment_entity_check CHECK (entity_type IN (
  'CUSTOMER', 'SUPPLIER', 'PRODUCT', 'SALES_DOCUMENT', 'PURCHASE_DOCUMENT', 'PAYMENT', 'SUPPLIER_PAYMENT', 'EXPENSE', 'JOURNAL_ENTRY', 'STOCK_TRANSFER'));
ALTER TABLE attachment ADD CONSTRAINT attachment_file_name_check CHECK (char_length(file_name) BETWEEN 1 AND 200);

-- Loi 69-21 : 60 jours sans convention, 120 jours au plus. NOT VALID : les fiches existantes ne sont ni contrôlées ni
-- modifiées ; la règle s'applique à toute nouvelle saisie ou modification.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['customer', 'supplier'] LOOP
    EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I CHECK (payment_term_days BETWEEN 0 AND 120 AND (payment_term_days <= 60 OR payment_term_mode <> %L)) NOT VALID',
      t, t || '_payment_term_69_21_check', 'LEGAL');
    EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I CHECK (payment_term_mode <> %L OR (payment_term_attachment_id IS NOT NULL AND payment_term_status IS NOT NULL)) NOT VALID',
      t, t || '_payment_term_document_check', 'DOCUMENT');
    EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I CHECK (payment_term_mode <> %L OR (payment_term_declared_by IS NOT NULL AND payment_term_declared_at IS NOT NULL)) NOT VALID',
      t, t || '_payment_term_declared_check', 'DECLARED');
  END LOOP;
END $$;
CREATE INDEX attachment_customer_convention_idx ON customer (payment_term_attachment_id) WHERE payment_term_attachment_id IS NOT NULL;
CREATE INDEX attachment_supplier_convention_idx ON supplier (payment_term_attachment_id) WHERE payment_term_attachment_id IS NOT NULL;

-- ── Isolation par entreprise (RLS forcée) et privilèges explicites ──
ALTER TABLE attachment ENABLE ROW LEVEL SECURITY;
ALTER TABLE attachment FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON attachment USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());
GRANT SELECT ON attachment TO erp_platform;
GRANT SELECT, INSERT, DELETE ON attachment TO erp_app;
