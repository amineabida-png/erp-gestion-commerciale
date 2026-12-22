-- Droits « stock et comptabilité » (phase 3 lot D) accordés aux rôles système des entreprises existantes,
-- générés depuis src/platform/permissions/default-roles.ts (les nouvelles entreprises les reçoivent à l'inscription).
-- Un test (tests/unit/permission-migrations.test.ts) vérifie que ce fichier correspond aux rôles par défaut.
INSERT INTO role_permission (tenant_id, role_id, permission)
SELECT r.tenant_id, r.id, p.permission
FROM role r
JOIN (VALUES
  ('admin', 'inventory.stock.view'),
  ('admin', 'inventory.stock.create'),
  ('admin', 'inventory.stock.update'),
  ('admin', 'accounting.entries.view'),
  ('admin', 'accounting.entries.export'),
  ('general_manager', 'inventory.stock.view'),
  ('general_manager', 'accounting.entries.view'),
  ('general_manager', 'inventory.stock.create'),
  ('general_manager', 'inventory.stock.update'),
  ('general_manager', 'accounting.entries.export'),
  ('sales_director', 'inventory.stock.view'),
  ('finance_manager', 'inventory.stock.view'),
  ('finance_manager', 'accounting.entries.view'),
  ('finance_manager', 'accounting.entries.export'),
  ('purchasing_manager', 'inventory.stock.view'),
  ('stock_manager', 'inventory.stock.view'),
  ('stock_manager', 'inventory.stock.create'),
  ('stock_manager', 'inventory.stock.update'),
  ('sales_rep', 'inventory.stock.view'),
  ('accountant', 'inventory.stock.view'),
  ('accountant', 'accounting.entries.view'),
  ('accountant', 'accounting.entries.export'),
  ('external_accountant', 'inventory.stock.view'),
  ('external_accountant', 'accounting.entries.view'),
  ('external_accountant', 'accounting.entries.export'),
  ('manager', 'inventory.stock.view'),
  ('manager', 'inventory.stock.create')
) AS p(role_key, permission) ON p.role_key = r.key
WHERE r.system
ON CONFLICT DO NOTHING;
