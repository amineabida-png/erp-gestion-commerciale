-- Vague A : achats et dépenses. Ajoute des tables et des colonnes facultatives ; aucune donnée existante n'est modifiée.
-- Comptes : plan comptable du CGNC (6111, 6125, 6126, 6131, 6133, 6134, 6136, 6142, 6143, 6144, 6145, 6147, 6167,
-- 34552, 4411, 4415), vérifiés le 23/12/2026 sur le plan comptable marocain publié par Upsilon Consulting.


-- CreateEnum
CREATE TYPE "PurchaseDocType" AS ENUM ('REQUEST', 'ORDER', 'RECEIPT', 'INVOICE', 'CREDIT_NOTE');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "CashMovementKind" ADD VALUE 'SUPPLIER_PAYMENT';
ALTER TYPE "CashMovementKind" ADD VALUE 'SUPPLIER_PAYMENT_CANCEL';
ALTER TYPE "CashMovementKind" ADD VALUE 'EXPENSE_PAID';
ALTER TYPE "CashMovementKind" ADD VALUE 'EXPENSE_CANCEL';

-- AlterEnum
ALTER TYPE "JournalCode" ADD VALUE 'HA';

-- AlterEnum
ALTER TYPE "StockMoveKind" ADD VALUE 'RECEIPT_CANCEL';

-- AlterTable
ALTER TABLE "cash_movement" ADD COLUMN     "expense_id" UUID,
ADD COLUMN     "supplier_payment_id" UUID;

-- AlterTable
ALTER TABLE "journal_line" ADD COLUMN     "supplier_id" UUID;

-- AlterTable
ALTER TABLE "stock_move" ADD COLUMN     "purchase_document_id" UUID;

-- CreateTable
CREATE TABLE "supplier" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "trade_name" TEXT,
    "ice" TEXT,
    "if_number" TEXT,
    "rc_number" TEXT,
    "rc_city" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "address" TEXT,
    "city" TEXT,
    "contact_name" TEXT,
    "bank_name" TEXT,
    "rib" TEXT,
    "payment_term_days" INTEGER NOT NULL DEFAULT 0,
    "notes" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "supplier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_document" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "type" "PurchaseDocType" NOT NULL,
    "status" "SalesDocStatus" NOT NULL DEFAULT 'DRAFT',
    "number" TEXT,
    "supplier_reference" TEXT,
    "date" DATE NOT NULL,
    "due_date" DATE,
    "supplier_id" UUID NOT NULL,
    "supplier_snapshot" JSONB,
    "source_document_id" UUID,
    "payment_mode" TEXT,
    "notes" TEXT,
    "attachment_key" TEXT,
    "attachment_name" TEXT,
    "total_ht" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "total_vat" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "total_ttc" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "created_by_id" UUID,
    "validated_by_id" UUID,
    "validated_at" TIMESTAMPTZ(6),
    "cancelled_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "purchase_document_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_document_line" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "document_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "product_id" UUID,
    "description" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,
    "unit_price_ht" DECIMAL(14,2) NOT NULL,
    "discount_percent" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "vat_code" TEXT NOT NULL,
    "vat_rate" DECIMAL(5,2) NOT NULL,
    "line_ht" DECIMAL(14,2) NOT NULL,
    "source_line_id" UUID,

    CONSTRAINT "purchase_document_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_document_vat_total" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "document_id" UUID NOT NULL,
    "vat_code" TEXT NOT NULL,
    "vat_rate" DECIMAL(5,2) NOT NULL,
    "base_ht" DECIMAL(14,2) NOT NULL,
    "vat_amount" DECIMAL(14,2) NOT NULL,

    CONSTRAINT "purchase_document_vat_total_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_payment" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "supplier_id" UUID NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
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

    CONSTRAINT "supplier_payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_payment_allocation" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "payment_id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,

    CONSTRAINT "supplier_payment_allocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "expense" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "category" TEXT NOT NULL,
    "account_code" TEXT NOT NULL,
    "supplier_id" UUID,
    "payee" TEXT,
    "label" TEXT NOT NULL,
    "amount_ht" DECIMAL(14,2) NOT NULL,
    "vat_code" TEXT NOT NULL,
    "vat_rate" DECIMAL(5,2) NOT NULL,
    "vat_amount" DECIMAL(14,2) NOT NULL,
    "vat_recoverable" BOOLEAN NOT NULL DEFAULT true,
    "total_ttc" DECIMAL(14,2) NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "reference" TEXT,
    "cash_session_id" UUID,
    "cash_limit_acknowledged" BOOLEAN NOT NULL DEFAULT false,
    "attachment_key" TEXT,
    "attachment_name" TEXT,
    "status" "PaymentStatus" NOT NULL DEFAULT 'VALIDATED',
    "cancel_reason" TEXT,
    "cancelled_at" TIMESTAMPTZ(6),
    "created_by_id" UUID,
    "cancelled_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "expense_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "supplier_tenant_id_code_key" ON "supplier"("tenant_id", "code");

-- CreateIndex
CREATE INDEX "purchase_document_tenant_id_type_status_idx" ON "purchase_document"("tenant_id", "type", "status");

-- CreateIndex
CREATE INDEX "purchase_document_tenant_id_supplier_id_idx" ON "purchase_document"("tenant_id", "supplier_id");

-- CreateIndex
CREATE INDEX "purchase_document_line_source_line_id_idx" ON "purchase_document_line"("source_line_id");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_document_line_document_id_position_key" ON "purchase_document_line"("document_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_document_vat_total_document_id_vat_code_key" ON "purchase_document_vat_total"("document_id", "vat_code");

-- CreateIndex
CREATE INDEX "supplier_payment_tenant_id_supplier_id_date_idx" ON "supplier_payment"("tenant_id", "supplier_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_payment_tenant_id_number_key" ON "supplier_payment"("tenant_id", "number");

-- CreateIndex
CREATE INDEX "supplier_payment_allocation_invoice_id_idx" ON "supplier_payment_allocation"("invoice_id");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_payment_allocation_payment_id_invoice_id_key" ON "supplier_payment_allocation"("payment_id", "invoice_id");

-- CreateIndex
CREATE INDEX "expense_tenant_id_date_idx" ON "expense"("tenant_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "expense_tenant_id_number_key" ON "expense"("tenant_id", "number");

-- CreateIndex
CREATE INDEX "stock_move_tenant_id_purchase_document_id_idx" ON "stock_move"("tenant_id", "purchase_document_id");

-- AddForeignKey
ALTER TABLE "supplier" ADD CONSTRAINT "supplier_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_document" ADD CONSTRAINT "purchase_document_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_document" ADD CONSTRAINT "purchase_document_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_document" ADD CONSTRAINT "purchase_document_source_document_id_fkey" FOREIGN KEY ("source_document_id") REFERENCES "purchase_document"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_document_line" ADD CONSTRAINT "purchase_document_line_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_document_line" ADD CONSTRAINT "purchase_document_line_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "purchase_document"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_document_line" ADD CONSTRAINT "purchase_document_line_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "product"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_document_line" ADD CONSTRAINT "purchase_document_line_source_line_id_fkey" FOREIGN KEY ("source_line_id") REFERENCES "purchase_document_line"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_document_vat_total" ADD CONSTRAINT "purchase_document_vat_total_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_document_vat_total" ADD CONSTRAINT "purchase_document_vat_total_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "purchase_document"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_payment" ADD CONSTRAINT "supplier_payment_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_payment" ADD CONSTRAINT "supplier_payment_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_payment" ADD CONSTRAINT "supplier_payment_cash_session_id_fkey" FOREIGN KEY ("cash_session_id") REFERENCES "cash_session"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_payment_allocation" ADD CONSTRAINT "supplier_payment_allocation_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_payment_allocation" ADD CONSTRAINT "supplier_payment_allocation_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "supplier_payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_payment_allocation" ADD CONSTRAINT "supplier_payment_allocation_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "purchase_document"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense" ADD CONSTRAINT "expense_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense" ADD CONSTRAINT "expense_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "supplier"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense" ADD CONSTRAINT "expense_cash_session_id_fkey" FOREIGN KEY ("cash_session_id") REFERENCES "cash_session"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- ── Une facture fournisseur n'est saisie qu'une fois : même fournisseur, même numéro chez lui ──
CREATE UNIQUE INDEX "purchase_document_supplier_reference_key" ON purchase_document (tenant_id, supplier_id, type, lower(supplier_reference))
  WHERE status = 'VALIDATED' AND supplier_reference IS NOT NULL AND type IN ('INVOICE', 'CREDIT_NOTE');
-- Numéro interne unique par entreprise et type, une fois attribué.
CREATE UNIQUE INDEX "purchase_document_tenant_id_type_number_key" ON purchase_document (tenant_id, type, number) WHERE number IS NOT NULL;
-- Un fournisseur n'a qu'un ICE dans l'entreprise.
CREATE UNIQUE INDEX "supplier_tenant_id_ice_key" ON supplier (tenant_id, ice) WHERE ice IS NOT NULL;
ALTER TABLE supplier ADD CONSTRAINT supplier_rib_format CHECK (rib IS NULL OR rib ~ '^[0-9]{24}$');

-- ── Isolation par entreprise (RLS forcée) et privilèges explicites ──
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['supplier','purchase_document','purchase_document_line','purchase_document_vat_total',
                           'supplier_payment','supplier_payment_allocation','expense'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id())', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO erp_app', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO erp_platform', t);
  END LOOP;
END $$;

-- ── Immuabilité : un document d'achat validé ne change plus ; demande, commande et réception peuvent être annulées ──
CREATE OR REPLACE FUNCTION purchase_document_immutable() RETURNS trigger
  LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  IF OLD.status = 'DRAFT' THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'document d''achat validé : suppression interdite';
  END IF;
  IF OLD.status = 'VALIDATED' AND NEW.status = 'CANCELLED'
     AND OLD.type IN ('REQUEST', 'ORDER', 'RECEIPT')
     AND (to_jsonb(NEW) - 'status' - 'cancelled_at' - 'updated_at') = (to_jsonb(OLD) - 'status' - 'cancelled_at' - 'updated_at') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'document d''achat validé : modification interdite';
END $$;
CREATE TRIGGER purchase_document_immutable BEFORE UPDATE OR DELETE ON purchase_document
  FOR EACH ROW EXECUTE FUNCTION purchase_document_immutable();

CREATE OR REPLACE FUNCTION purchase_child_immutable() RETURNS trigger
  LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE parent_status text;
BEGIN
  SELECT status INTO parent_status FROM purchase_document
    WHERE id = CASE WHEN TG_OP = 'DELETE' THEN OLD.document_id ELSE NEW.document_id END;
  IF parent_status IS DISTINCT FROM 'DRAFT' AND parent_status IS NOT NULL THEN
    RAISE EXCEPTION 'document d''achat validé : modification interdite';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.document_id <> OLD.document_id THEN
    SELECT status INTO parent_status FROM purchase_document WHERE id = OLD.document_id;
    IF parent_status IS DISTINCT FROM 'DRAFT' THEN
      RAISE EXCEPTION 'document d''achat validé : modification interdite';
    END IF;
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER purchase_line_immutable BEFORE INSERT OR UPDATE OR DELETE ON purchase_document_line
  FOR EACH ROW EXECUTE FUNCTION purchase_child_immutable();
CREATE TRIGGER purchase_vat_total_immutable BEFORE INSERT OR UPDATE OR DELETE ON purchase_document_vat_total
  FOR EACH ROW EXECUTE FUNCTION purchase_child_immutable();

-- Paiements fournisseurs et dépenses : jamais supprimés ; seule transition permise VALIDATED → CANCELLED (avec motif).
CREATE OR REPLACE FUNCTION cancel_only_immutable() RETURNS trigger
  LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION '% : suppression interdite', TG_TABLE_NAME;
  END IF;
  IF OLD.status = 'VALIDATED' AND NEW.status = 'CANCELLED'
     AND (to_jsonb(NEW) - 'status' - 'cancel_reason' - 'cancelled_at' - 'cancelled_by_id' - 'updated_at')
       = (to_jsonb(OLD) - 'status' - 'cancel_reason' - 'cancelled_at' - 'cancelled_by_id' - 'updated_at') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION '% : modification interdite', TG_TABLE_NAME;
END $$;
CREATE TRIGGER supplier_payment_immutable BEFORE UPDATE OR DELETE ON supplier_payment FOR EACH ROW EXECUTE FUNCTION cancel_only_immutable();
CREATE TRIGGER expense_immutable BEFORE UPDATE OR DELETE ON expense FOR EACH ROW EXECUTE FUNCTION cancel_only_immutable();
CREATE TRIGGER supplier_payment_allocation_append_only BEFORE UPDATE OR DELETE ON supplier_payment_allocation FOR EACH ROW EXECUTE FUNCTION append_only();

-- ── Comptes du CGNC utilisés par les achats et les dépenses ──
INSERT INTO ledger_account (code, label) VALUES
  ('34552', '{"fr":"Etat - TVA récupérable sur charges","ar":"الدولة - الضريبة على القيمة المضافة القابلة للاسترجاع على التكاليف","en":"State - recoverable VAT on expenses"}'),
  ('4411', '{"fr":"Fournisseurs","ar":"الموردون","en":"Suppliers"}'),
  ('4415', '{"fr":"Fournisseurs - effets à payer","ar":"الموردون - أوراق الأداء","en":"Suppliers - bills payable"}'),
  ('6111', '{"fr":"Achats de marchandises","ar":"مشتريات البضائع","en":"Purchases of goods for resale"}'),
  ('6125', '{"fr":"Achats non stockés de matières et fournitures","ar":"مشتريات غير مخزنة من المواد واللوازم","en":"Non-stocked purchases of materials and supplies"}'),
  ('6126', '{"fr":"Achats de travaux, études et prestations de service","ar":"مشتريات الأشغال والدراسات والخدمات","en":"Purchases of works, studies and services"}'),
  ('6131', '{"fr":"Locations et charges locatives","ar":"الأكرية والتكاليف الإيجارية","en":"Rents and rental charges"}'),
  ('6133', '{"fr":"Entretien et réparations","ar":"الصيانة والإصلاحات","en":"Maintenance and repairs"}'),
  ('6134', '{"fr":"Primes d''assurances","ar":"أقساط التأمين","en":"Insurance premiums"}'),
  ('6136', '{"fr":"Rémunérations d''intermédiaires et honoraires","ar":"أجور الوسطاء والأتعاب","en":"Intermediaries and fees"}'),
  ('6142', '{"fr":"Transports","ar":"النقل","en":"Transport"}'),
  ('6143', '{"fr":"Déplacements, missions et réceptions","ar":"التنقلات والمهمات والاستقبالات","en":"Travel, assignments and receptions"}'),
  ('6144', '{"fr":"Publicité, publications et relations publiques","ar":"الإشهار والنشر والعلاقات العامة","en":"Advertising, publications and PR"}'),
  ('6145', '{"fr":"Frais postaux et frais de télécommunications","ar":"مصاريف البريد والاتصالات","en":"Postage and telecommunications"}'),
  ('6147', '{"fr":"Services bancaires","ar":"الخدمات البنكية","en":"Bank services"}'),
  ('6167', '{"fr":"Impôts, taxes et droits assimilés","ar":"الضرائب والرسوم والحقوق المماثلة","en":"Taxes, duties and similar levies"}')
ON CONFLICT (code) DO NOTHING;

-- ── Séquences des nouveaux documents pour les exercices déjà créés (les suivants les reçoivent à la création) ──
INSERT INTO document_sequence (tenant_id, doc_type, fiscal_year_id, branch_key, format, next_value, updated_at)
SELECT fy.tenant_id, v.doc_type, fy.id, '', v.format, 1, now()
FROM fiscal_year fy
CROSS JOIN (VALUES
  ('PURCHASE_REQUEST', 'DP-{YYYY}-{SEQ:5}'),
  ('PURCHASE_ORDER', 'CF-{YYYY}-{SEQ:5}'),
  ('PURCHASE_RECEIPT', 'BR-{YYYY}-{SEQ:5}'),
  ('PURCHASE_INVOICE', 'FF-{YYYY}-{SEQ:5}'),
  ('PURCHASE_CREDIT_NOTE', 'AF-{YYYY}-{SEQ:5}'),
  ('SUPPLIER_PAYMENT', 'RF-{YYYY}-{SEQ:5}'),
  ('EXPENSE', 'DE-{YYYY}-{SEQ:5}')
) AS v(doc_type, format)
ON CONFLICT DO NOTHING;
