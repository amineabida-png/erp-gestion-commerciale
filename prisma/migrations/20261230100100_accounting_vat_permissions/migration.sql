-- Droits « comptabilité complète et TVA » (vague B) accordés aux rôles système des entreprises existantes,
-- générés depuis src/platform/permissions/default-roles.ts (les nouvelles entreprises les reçoivent à l'inscription).
-- Un test (tests/unit/permission-migrations.test.ts) vérifie que ce fichier correspond aux rôles par défaut.
INSERT INTO role_permission (tenant_id, role_id, permission)
SELECT r.tenant_id, r.id, p.permission
FROM role r
JOIN (VALUES
  ('admin', 'settings.fiscal_years.cancel'),
  ('admin', 'accounting.entries.create'),
  ('admin', 'accounting.lettering.view'),
  ('admin', 'accounting.lettering.update'),
  ('admin', 'accounting.bank.view'),
  ('admin', 'accounting.bank.create'),
  ('admin', 'accounting.bank.update'),
  ('admin', 'accounting.vat.view'),
  ('admin', 'accounting.vat.update'),
  ('admin', 'accounting.vat.validate'),
  ('general_manager', 'accounting.lettering.view'),
  ('general_manager', 'accounting.bank.view'),
  ('general_manager', 'accounting.vat.view'),
  ('finance_manager', 'accounting.entries.create'),
  ('finance_manager', 'accounting.lettering.view'),
  ('finance_manager', 'accounting.lettering.update'),
  ('finance_manager', 'accounting.bank.view'),
  ('finance_manager', 'accounting.bank.create'),
  ('finance_manager', 'accounting.bank.update'),
  ('finance_manager', 'accounting.vat.view'),
  ('finance_manager', 'accounting.vat.update'),
  ('finance_manager', 'accounting.vat.validate'),
  ('accountant', 'accounting.entries.create'),
  ('accountant', 'accounting.lettering.view'),
  ('accountant', 'accounting.lettering.update'),
  ('accountant', 'accounting.bank.view'),
  ('accountant', 'accounting.bank.create'),
  ('accountant', 'accounting.bank.update'),
  ('accountant', 'accounting.vat.view'),
  ('accountant', 'accounting.vat.update'),
  ('accountant', 'accounting.vat.validate'),
  ('external_accountant', 'accounting.lettering.view'),
  ('external_accountant', 'accounting.bank.view'),
  ('external_accountant', 'accounting.vat.view')
) AS p(role_key, permission) ON p.role_key = r.key
WHERE r.system
ON CONFLICT DO NOTHING;
