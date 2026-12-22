-- CreateEnum
CREATE TYPE "SalesDocType" AS ENUM ('QUOTE', 'SALES_ORDER', 'DELIVERY', 'INVOICE', 'CREDIT_NOTE');

-- CreateEnum
CREATE TYPE "SalesDocStatus" AS ENUM ('DRAFT', 'VALIDATED', 'CANCELLED');

-- CreateTable
CREATE TABLE "sales_document" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "type" "SalesDocType" NOT NULL,
    "status" "SalesDocStatus" NOT NULL DEFAULT 'DRAFT',
    "number" TEXT,
    "date" DATE NOT NULL,
    "valid_until" DATE,
    "due_date" DATE,
    "customer_id" UUID NOT NULL,
    "customer_snapshot" JSONB,
    "seller_snapshot" JSONB,
    "source_document_id" UUID,
    "payment_mode" TEXT,
    "notes" TEXT,
    "total_ht" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "total_vat" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "total_ttc" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "created_by_id" UUID,
    "validated_by_id" UUID,
    "validated_at" TIMESTAMPTZ(6),
    "cancelled_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "sales_document_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_document_line" (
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
    "vat_exemption_reason" TEXT,
    "line_ht" DECIMAL(14,2) NOT NULL,
    "source_line_id" UUID,

    CONSTRAINT "sales_document_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_document_vat_total" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "document_id" UUID NOT NULL,
    "vat_code" TEXT NOT NULL,
    "vat_rate" DECIMAL(5,2) NOT NULL,
    "base_ht" DECIMAL(14,2) NOT NULL,
    "vat_amount" DECIMAL(14,2) NOT NULL,

    CONSTRAINT "sales_document_vat_total_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "sales_document_tenant_id_type_status_idx" ON "sales_document"("tenant_id", "type", "status");

-- CreateIndex
CREATE INDEX "sales_document_tenant_id_customer_id_idx" ON "sales_document"("tenant_id", "customer_id");

-- CreateIndex
CREATE INDEX "sales_document_line_source_line_id_idx" ON "sales_document_line"("source_line_id");

-- CreateIndex
CREATE UNIQUE INDEX "sales_document_line_document_id_position_key" ON "sales_document_line"("document_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "sales_document_vat_total_document_id_vat_code_key" ON "sales_document_vat_total"("document_id", "vat_code");

-- AddForeignKey
ALTER TABLE "sales_document" ADD CONSTRAINT "sales_document_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_document" ADD CONSTRAINT "sales_document_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_document" ADD CONSTRAINT "sales_document_source_document_id_fkey" FOREIGN KEY ("source_document_id") REFERENCES "sales_document"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_document" ADD CONSTRAINT "sales_document_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "membership"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_document" ADD CONSTRAINT "sales_document_validated_by_id_fkey" FOREIGN KEY ("validated_by_id") REFERENCES "membership"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_document_line" ADD CONSTRAINT "sales_document_line_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_document_line" ADD CONSTRAINT "sales_document_line_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "sales_document"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_document_line" ADD CONSTRAINT "sales_document_line_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "product"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_document_line" ADD CONSTRAINT "sales_document_line_source_line_id_fkey" FOREIGN KEY ("source_line_id") REFERENCES "sales_document_line"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_document_vat_total" ADD CONSTRAINT "sales_document_vat_total_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_document_vat_total" ADD CONSTRAINT "sales_document_vat_total_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "sales_document"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ── Numéro unique par entreprise et type, une fois attribué (les brouillons n'ont pas de numéro) ──
CREATE UNIQUE INDEX "sales_document_tenant_id_type_number_key" ON sales_document (tenant_id, type, number) WHERE number IS NOT NULL;

-- ── Isolation par entreprise (RLS forcée) et privilèges explicites ──
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['sales_document','sales_document_line','sales_document_vat_total'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id())', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO erp_app', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO erp_platform', t);
  END LOOP;
END $$;

-- ── Immuabilité (CGI art. 145-III : série continue ; art. 145-VI : conservation dix ans) ──
-- Un document validé ne change plus ; seule transition permise : devis, commande ou livraison VALIDATED → CANCELLED.
CREATE OR REPLACE FUNCTION sales_document_immutable() RETURNS trigger
  LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  IF OLD.status = 'DRAFT' THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'document de vente validé : suppression interdite';
  END IF;
  IF OLD.status = 'VALIDATED' AND NEW.status = 'CANCELLED'
     AND OLD.type IN ('QUOTE', 'SALES_ORDER', 'DELIVERY')
     AND (to_jsonb(NEW) - 'status' - 'cancelled_at' - 'updated_at') = (to_jsonb(OLD) - 'status' - 'cancelled_at' - 'updated_at') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'document de vente validé : modification interdite';
END $$;

CREATE TRIGGER sales_document_immutable BEFORE UPDATE OR DELETE ON sales_document
  FOR EACH ROW EXECUTE FUNCTION sales_document_immutable();

-- Lignes et totaux par taux : modifiables seulement tant que le document parent est un brouillon.
CREATE OR REPLACE FUNCTION sales_child_immutable() RETURNS trigger
  LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE parent_status text;
BEGIN
  SELECT status INTO parent_status FROM sales_document
    WHERE id = CASE WHEN TG_OP = 'DELETE' THEN OLD.document_id ELSE NEW.document_id END;
  IF parent_status IS DISTINCT FROM 'DRAFT' AND parent_status IS NOT NULL THEN
    RAISE EXCEPTION 'document de vente validé : modification interdite';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.document_id <> OLD.document_id THEN
    SELECT status INTO parent_status FROM sales_document WHERE id = OLD.document_id;
    IF parent_status IS DISTINCT FROM 'DRAFT' THEN
      RAISE EXCEPTION 'document de vente validé : modification interdite';
    END IF;
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;

CREATE TRIGGER sales_document_line_immutable BEFORE INSERT OR UPDATE OR DELETE ON sales_document_line
  FOR EACH ROW EXECUTE FUNCTION sales_child_immutable();
CREATE TRIGGER sales_document_vat_total_immutable BEFORE INSERT OR UPDATE OR DELETE ON sales_document_vat_total
  FOR EACH ROW EXECUTE FUNCTION sales_child_immutable();
