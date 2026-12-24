-- Vague D : catégories de clients et tarifs particuliers, relances d'impayés, API publique en lecture (clés et journal).
-- Additif uniquement : aucune donnée existante n'est modifiée (customer.category_id est une colonne facultative).

-- CreateEnum
CREATE TYPE "PriceRuleKind" AS ENUM ('FIXED_PRICE', 'DISCOUNT_PERCENT');

-- AlterTable
ALTER TABLE "customer" ADD COLUMN     "category_id" UUID;

-- CreateTable
CREATE TABLE "customer_category" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_category_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "price_rule" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "customer_id" UUID,
    "customer_category_id" UUID,
    "product_id" UUID,
    "product_category_id" UUID,
    "kind" "PriceRuleKind" NOT NULL,
    "value" DECIMAL(14,2) NOT NULL,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "price_rule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dunning_letter" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "level" INTEGER NOT NULL,
    "date" DATE NOT NULL,
    "language" TEXT NOT NULL,
    "invoice_ids" UUID[],
    "amount_due" DECIMAL(14,2) NOT NULL,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "dunning_letter_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "api_key" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "prefix" TEXT NOT NULL,
    "hash" TEXT NOT NULL,
    "scopes" TEXT[],
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_used_at" TIMESTAMPTZ(6),
    "revoked_at" TIMESTAMPTZ(6),
    "revoked_by" UUID,

    CONSTRAINT "api_key_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "api_call" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "api_key_id" UUID NOT NULL,
    "method" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "status" INTEGER NOT NULL,
    "ip" TEXT,
    "at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "api_call_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "customer_category_tenant_id_name_key" ON "customer_category"("tenant_id", "name");

-- CreateIndex
CREATE INDEX "price_rule_tenant_id_customer_id_idx" ON "price_rule"("tenant_id", "customer_id");

-- CreateIndex
CREATE INDEX "price_rule_tenant_id_customer_category_id_idx" ON "price_rule"("tenant_id", "customer_category_id");

-- CreateIndex
CREATE INDEX "dunning_letter_tenant_id_customer_id_idx" ON "dunning_letter"("tenant_id", "customer_id");

-- CreateIndex
CREATE UNIQUE INDEX "api_key_prefix_key" ON "api_key"("prefix");

-- CreateIndex
CREATE INDEX "api_key_tenant_id_idx" ON "api_key"("tenant_id");

-- CreateIndex
CREATE INDEX "api_call_tenant_id_at_idx" ON "api_call"("tenant_id", "at");

-- CreateIndex
CREATE INDEX "api_call_api_key_id_at_idx" ON "api_call"("api_key_id", "at");

-- AddForeignKey
ALTER TABLE "customer" ADD CONSTRAINT "customer_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "customer_category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_category" ADD CONSTRAINT "customer_category_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "price_rule" ADD CONSTRAINT "price_rule_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dunning_letter" ADD CONSTRAINT "dunning_letter_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "api_key" ADD CONSTRAINT "api_key_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "api_call" ADD CONSTRAINT "api_call_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "api_call" ADD CONSTRAINT "api_call_api_key_id_fkey" FOREIGN KEY ("api_key_id") REFERENCES "api_key"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ── Contrôles ──
ALTER TABLE customer_category ADD CONSTRAINT customer_category_name_check CHECK (length(btrim(name)) BETWEEN 1 AND 80);
ALTER TABLE price_rule ADD CONSTRAINT price_rule_party_check CHECK ((customer_id IS NULL) <> (customer_category_id IS NULL));
ALTER TABLE price_rule ADD CONSTRAINT price_rule_kind_check CHECK (
  (kind = 'FIXED_PRICE' AND product_id IS NOT NULL AND product_category_id IS NULL AND value >= 0)
  OR (kind = 'DISCOUNT_PERCENT' AND NOT (product_id IS NOT NULL AND product_category_id IS NOT NULL) AND value > 0 AND value <= 100));
ALTER TABLE dunning_letter ADD CONSTRAINT dunning_letter_level_check CHECK (level BETWEEN 1 AND 3);
ALTER TABLE dunning_letter ADD CONSTRAINT dunning_letter_language_check CHECK (language IN ('fr', 'ar', 'en'));
ALTER TABLE dunning_letter ADD CONSTRAINT dunning_letter_amount_check CHECK (amount_due > 0);
ALTER TABLE api_key ADD CONSTRAINT api_key_name_check CHECK (length(btrim(name)) BETWEEN 1 AND 80);
ALTER TABLE api_key ADD CONSTRAINT api_key_hash_check CHECK (hash ~ '^[0-9a-f]{64}$' AND length(prefix) BETWEEN 8 AND 16);
ALTER TABLE api_key ADD CONSTRAINT api_key_scopes_check CHECK (scopes <@ ARRAY['customers','products','stock','invoices']::text[] AND cardinality(scopes) >= 1);
ALTER TABLE api_call ADD CONSTRAINT api_call_method_check CHECK (method IN ('GET', 'HEAD'));
CREATE UNIQUE INDEX price_rule_unique_idx ON price_rule (tenant_id, coalesce(customer_id, customer_category_id), coalesce(product_id, product_category_id, '00000000-0000-0000-0000-000000000000'::uuid), kind);

-- ── Isolation par entreprise (RLS forcée) et privilèges explicites ──
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['customer_category','price_rule','dunning_letter','api_key','api_call'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id())', t);
    EXECUTE format('GRANT SELECT ON %I TO erp_platform', t);
  END LOOP;
END $$;
GRANT SELECT, INSERT, UPDATE, DELETE ON customer_category, price_rule TO erp_app;
GRANT SELECT, INSERT ON dunning_letter, api_call TO erp_app;
GRANT SELECT, INSERT ON api_key TO erp_app;
GRANT UPDATE (last_used_at, revoked_at, revoked_by) ON api_key TO erp_app;
CREATE TRIGGER dunning_letter_append_only BEFORE UPDATE OR DELETE ON dunning_letter FOR EACH ROW EXECUTE FUNCTION append_only();
CREATE TRIGGER api_call_append_only BEFORE UPDATE OR DELETE ON api_call FOR EACH ROW EXECUTE FUNCTION append_only();
