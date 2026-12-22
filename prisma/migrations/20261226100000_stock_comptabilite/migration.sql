-- Phase 3 lot D : stock au coût moyen pondéré après chaque entrée (CGNC, p. 214-215) et écritures comptables
-- générées (loi 9-88 art. 1 à 3 : partie double, livre-journal, journaux auxiliaires ; comptes du plan du CGNC).
-- CreateEnum
CREATE TYPE "StockMoveKind" AS ENUM ('OPENING', 'RECEIPT', 'ADJUSTMENT_IN', 'ADJUSTMENT_OUT', 'DELIVERY_OUT', 'DELIVERY_CANCEL', 'RETURN_IN');

-- CreateEnum
CREATE TYPE "JournalCode" AS ENUM ('VT', 'CA', 'BQ', 'OD');

-- AlterTable
ALTER TABLE "tenant_settings" ADD COLUMN     "stock_warehouse_id" UUID;

-- CreateTable
CREATE TABLE "stock_level" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "unit_cost" DECIMAL(14,4) NOT NULL DEFAULT 0,
    "value" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "stock_level_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_move" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "kind" "StockMoveKind" NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,
    "unit_cost" DECIMAL(14,4) NOT NULL,
    "value" DECIMAL(14,2) NOT NULL,
    "quantity_after" DECIMAL(14,3) NOT NULL,
    "unit_cost_after" DECIMAL(14,4) NOT NULL,
    "value_after" DECIMAL(14,2) NOT NULL,
    "sales_document_id" UUID,
    "reference" TEXT,
    "label" TEXT NOT NULL,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_move_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ledger_account" (
    "code" TEXT NOT NULL,
    "label" JSONB NOT NULL,

    CONSTRAINT "ledger_account_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "journal_entry" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "journal" "JournalCode" NOT NULL,
    "number" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "fiscal_year_id" UUID NOT NULL,
    "label" TEXT NOT NULL,
    "source_type" TEXT NOT NULL,
    "source_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "journal_entry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "journal_line" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "entry_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "account_code" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "debit" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "credit" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "customer_id" UUID,

    CONSTRAINT "journal_line_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "stock_level_tenant_id_product_id_warehouse_id_key" ON "stock_level"("tenant_id", "product_id", "warehouse_id");

-- CreateIndex
CREATE INDEX "stock_move_tenant_id_product_id_warehouse_id_created_at_idx" ON "stock_move"("tenant_id", "product_id", "warehouse_id", "created_at");

-- CreateIndex
CREATE INDEX "stock_move_tenant_id_sales_document_id_idx" ON "stock_move"("tenant_id", "sales_document_id");

-- CreateIndex
CREATE INDEX "journal_entry_tenant_id_journal_date_idx" ON "journal_entry"("tenant_id", "journal", "date");

-- CreateIndex
CREATE UNIQUE INDEX "journal_entry_tenant_id_number_key" ON "journal_entry"("tenant_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "journal_entry_tenant_id_source_type_source_id_key" ON "journal_entry"("tenant_id", "source_type", "source_id");

-- CreateIndex
CREATE INDEX "journal_line_tenant_id_account_code_idx" ON "journal_line"("tenant_id", "account_code");

-- AddForeignKey
ALTER TABLE "stock_level" ADD CONSTRAINT "stock_level_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_move" ADD CONSTRAINT "stock_move_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entry" ADD CONSTRAINT "journal_entry_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_line" ADD CONSTRAINT "journal_line_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_line" ADD CONSTRAINT "journal_line_entry_id_fkey" FOREIGN KEY ("entry_id") REFERENCES "journal_entry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_line" ADD CONSTRAINT "journal_line_account_code_fkey" FOREIGN KEY ("account_code") REFERENCES "ledger_account"("code") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ── Contrôles de cohérence ──
ALTER TABLE stock_level ADD CONSTRAINT stock_level_non_negative CHECK (quantity >= 0 AND value >= 0 AND unit_cost >= 0);
ALTER TABLE stock_move ADD CONSTRAINT stock_move_amounts CHECK (
  quantity > 0 AND unit_cost >= 0 AND value >= 0 AND quantity_after >= 0 AND unit_cost_after >= 0 AND value_after >= 0);
-- Une ligne d'écriture porte un montant au débit ou au crédit, jamais les deux, jamais zéro.
ALTER TABLE journal_line ADD CONSTRAINT journal_line_one_side CHECK (debit >= 0 AND credit >= 0 AND ((debit > 0) <> (credit > 0)));

-- ── Isolation par entreprise (RLS forcée) et privilèges explicites ──
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['stock_level', 'stock_move', 'journal_entry', 'journal_line'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id())', t);
  END LOOP;
END $$;
GRANT SELECT, INSERT, UPDATE ON stock_level TO erp_app;
GRANT SELECT, INSERT ON stock_move, journal_entry, journal_line TO erp_app;
GRANT SELECT ON ledger_account TO erp_app;
GRANT SELECT ON stock_level, stock_move, journal_entry, journal_line, ledger_account TO erp_platform;

-- ── Mouvements et écritures : jamais modifiés ni supprimés (loi 9-88 art. 22 : sans blanc ni altération) ──
CREATE TRIGGER stock_move_append_only BEFORE UPDATE OR DELETE ON stock_move FOR EACH ROW EXECUTE FUNCTION append_only();
CREATE TRIGGER journal_entry_append_only BEFORE UPDATE OR DELETE ON journal_entry FOR EACH ROW EXECUTE FUNCTION append_only();
CREATE TRIGGER journal_line_append_only BEFORE UPDATE OR DELETE ON journal_line FOR EACH ROW EXECUTE FUNCTION append_only();
CREATE TRIGGER stock_level_no_delete BEFORE DELETE ON stock_level FOR EACH ROW EXECUTE FUNCTION append_only();

-- ── Partie double (loi 9-88 art. 1) : à la validation de la transaction, chaque écriture a au moins deux lignes
--    et le total des débits égale celui des crédits. ──
CREATE OR REPLACE FUNCTION journal_entry_balanced() RETURNS trigger
  LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE d numeric; c numeric; n int;
BEGIN
  SELECT coalesce(sum(debit), 0), coalesce(sum(credit), 0), count(*) INTO d, c, n FROM journal_line WHERE entry_id = NEW.id;
  IF n < 2 OR d <> c THEN
    RAISE EXCEPTION 'écriture % déséquilibrée (débit %, crédit %, % ligne(s))', NEW.number, d, c, n;
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER journal_entry_balanced AFTER INSERT ON journal_entry
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION journal_entry_balanced();

-- ── Comptes du plan du CGNC utilisés par les écritures générées (libellés de la liste officielle des comptes) ──
INSERT INTO ledger_account (code, label) VALUES
  ('3111', '{"fr":"Marchandises","ar":"البضائع","en":"Goods for resale"}'),
  ('3421', '{"fr":"Clients","ar":"الزبناء","en":"Customers"}'),
  ('3425', '{"fr":"Clients - effets à recevoir","ar":"الزبناء - أوراق القبض","en":"Customers - bills receivable"}'),
  ('3497', '{"fr":"Comptes transitoires ou d''attente - débiteurs","ar":"حسابات انتقالية أو انتظارية - مدينة","en":"Suspense accounts - debit"}'),
  ('4455', '{"fr":"Etat, TVA facturée","ar":"الدولة، الضريبة على القيمة المضافة المفوترة","en":"State, VAT invoiced"}'),
  ('4457', '{"fr":"Etat, impôts et taxes à payer","ar":"الدولة، ضرائب ورسوم واجبة الأداء","en":"State, taxes payable"}'),
  ('4497', '{"fr":"Comptes transitoires ou d''attente - créditeurs","ar":"حسابات انتقالية أو انتظارية - دائنة","en":"Suspense accounts - credit"}'),
  ('5111', '{"fr":"Chèques à encaisser ou à l''encaissement","ar":"شيكات للتحصيل أو قيد التحصيل","en":"Cheques to be cashed"}'),
  ('5141', '{"fr":"Banques (soldes débiteurs)","ar":"الأبناك (أرصدة مدينة)","en":"Banks (debit balances)"}'),
  ('5161', '{"fr":"Caisses","ar":"الصناديق","en":"Cash"}'),
  ('7111', '{"fr":"Ventes de marchandises au Maroc","ar":"مبيعات البضائع بالمغرب","en":"Sales of goods in Morocco"}'),
  ('7124', '{"fr":"Ventes de services produits au Maroc","ar":"مبيعات الخدمات المنتجة بالمغرب","en":"Sales of services in Morocco"}');
