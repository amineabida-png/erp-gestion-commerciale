-- Coordonnées bancaires imprimées sur les documents et message de fin des tickets de caisse (facultatifs).
ALTER TABLE "company_profile" ADD COLUMN "bank_name" TEXT;
ALTER TABLE "company_profile" ADD COLUMN "rib" TEXT;
ALTER TABLE "company_profile" ADD COLUMN "ticket_footer" TEXT;
ALTER TABLE "company_profile" ADD CONSTRAINT "company_profile_rib_format" CHECK ("rib" IS NULL OR "rib" ~ '^[0-9]{24}$');
