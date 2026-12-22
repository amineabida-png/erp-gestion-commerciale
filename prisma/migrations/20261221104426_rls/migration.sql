-- Isolation multi-tenant par Row-Level Security.
-- L'application se connecte avec erp_app (NOBYPASSRLS). Chaque transaction fixe
--   app.tenant_id  : entreprise active
--   app.user_id    : utilisateur connecté (liste de ses entreprises)
-- Une requête sans app.tenant_id ne voit AUCUNE ligne (NULLIF(...)::uuid = NULL).
-- Les rôles erp_app / erp_platform sont créés hors migration (scripts/db-bootstrap.mjs
-- en local, procédure docs/deploiement.md en production).

CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE OR REPLACE FUNCTION app_tenant_id() RETURNS uuid
  LANGUAGE sql STABLE
  AS $$ SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid $$;

CREATE OR REPLACE FUNCTION app_user_id() RETURNS uuid
  LANGUAGE sql STABLE
  AS $$ SELECT NULLIF(current_setting('app.user_id', true), '')::uuid $$;

-- Liste des tenants de l'utilisateur courant, sans récursion de politiques
-- (SECURITY DEFINER : s'exécute avec les droits du propriétaire, filtré sur app_user_id()).
CREATE OR REPLACE FUNCTION app_user_tenant_ids() RETURNS SETOF uuid
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path FROM CURRENT
  AS $$ SELECT tenant_id FROM membership WHERE user_id = app_user_id() $$;
REVOKE ALL ON FUNCTION app_user_tenant_ids() FROM PUBLIC;

-- ── Politique standard sur toutes les tables à tenant_id ──
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'membership_branch','role','role_permission','company_profile','branch','warehouse',
    'fiscal_year','document_sequence','tenant_module','tenant_settings','tenant_tax_rate',
    'audit_log','support_grant'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id())', t);
  END LOOP;
END $$;

-- ── membership : visible dans le tenant actif, ou pour l'utilisateur lui-même ──
ALTER TABLE membership ENABLE ROW LEVEL SECURITY;
ALTER TABLE membership FORCE ROW LEVEL SECURITY;
CREATE POLICY membership_read ON membership FOR SELECT
  USING (tenant_id = app_tenant_id() OR user_id = app_user_id());
CREATE POLICY membership_write ON membership FOR INSERT WITH CHECK (tenant_id = app_tenant_id());
CREATE POLICY membership_update ON membership FOR UPDATE
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());
CREATE POLICY membership_delete ON membership FOR DELETE USING (tenant_id = app_tenant_id());

-- ── tenant : le tenant actif, ou ceux dont l'utilisateur est membre ──
ALTER TABLE tenant ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_read ON tenant FOR SELECT
  USING (id = app_tenant_id() OR id IN (SELECT app_user_tenant_ids()));
CREATE POLICY tenant_insert ON tenant FOR INSERT WITH CHECK (id = app_tenant_id());
CREATE POLICY tenant_update ON tenant FOR UPDATE
  USING (id = app_tenant_id()) WITH CHECK (id = app_tenant_id());

-- ── Privilèges ──
-- Schéma courant (public en local, erp_gestion en production sur l'instance partagée) : jamais nommé en dur.
DO $$ BEGIN
  EXECUTE format('GRANT USAGE ON SCHEMA %I TO erp_app, erp_platform', current_schema());
END $$;
GRANT EXECUTE ON FUNCTION app_user_tenant_ids() TO erp_app, erp_platform;

-- Tables d'authentification (globales)
GRANT SELECT, INSERT, UPDATE, DELETE ON "user", session, account, verification, rate_limit TO erp_app;
-- Tables de plateforme : lecture seule pour l'application
GRANT SELECT ON plan, platform_admin, tax_rule, stamp_duty_rule, invoice_mention_rule TO erp_app;
-- Tables tenant
GRANT SELECT, INSERT, UPDATE, DELETE ON
  membership, membership_branch, role, role_permission, company_profile, branch, warehouse,
  fiscal_year, document_sequence, tenant_module, tenant_settings, tenant_tax_rate, support_grant
  TO erp_app;
GRANT SELECT, INSERT, UPDATE ON tenant TO erp_app;
-- Journal d'audit : ajout et lecture uniquement, jamais de modification ni de suppression
GRANT SELECT, INSERT ON audit_log TO erp_app;

-- Plateforme (Super Admin) : tout, la RLS est contournée par BYPASSRLS
DO $$ BEGIN
  EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA %I TO erp_platform', current_schema());
END $$;
REVOKE UPDATE, DELETE ON audit_log FROM erp_platform;

-- Les tables créées par les migrations suivantes doivent déclarer leurs GRANT et leur RLS
-- explicitement ; aucun privilège par défaut n'est accordé à erp_app.
