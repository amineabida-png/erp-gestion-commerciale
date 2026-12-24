-- Droits « stock avancé et commerciaux » (vague C) accordés aux rôles système des entreprises existantes,
-- générés depuis src/platform/permissions/default-roles.ts (les nouvelles entreprises les reçoivent à l'inscription).
-- Un test (tests/unit/permission-migrations.test.ts) vérifie que ce fichier correspond aux rôles par défaut.
INSERT INTO role_permission (tenant_id, role_id, permission)
SELECT r.tenant_id, r.id, p.permission
FROM role r
JOIN (VALUES
  ('admin', 'sales.commissions.view'),
  ('admin', 'sales.commissions.update'),
  ('admin', 'sales.commissions.validate'),
  ('admin', 'inventory.transfers.view'),
  ('admin', 'inventory.transfers.create'),
  ('admin', 'inventory.transfers.validate'),
  ('admin', 'inventory.transfers.cancel'),
  ('general_manager', 'sales.commissions.view'),
  ('general_manager', 'inventory.transfers.view'),
  ('general_manager', 'inventory.transfers.create'),
  ('general_manager', 'inventory.transfers.validate'),
  ('general_manager', 'inventory.transfers.cancel'),
  ('general_manager', 'sales.commissions.update'),
  ('general_manager', 'sales.commissions.validate'),
  ('sales_director', 'sales.commissions.view'),
  ('sales_director', 'sales.commissions.update'),
  ('finance_manager', 'sales.commissions.view'),
  ('finance_manager', 'sales.commissions.validate'),
  ('stock_manager', 'inventory.transfers.view'),
  ('stock_manager', 'inventory.transfers.create'),
  ('stock_manager', 'inventory.transfers.validate'),
  ('stock_manager', 'inventory.transfers.cancel'),
  ('sales_rep', 'sales.commissions.view'),
  ('accountant', 'sales.commissions.view'),
  ('manager', 'inventory.transfers.view'),
  ('manager', 'inventory.transfers.create'),
  ('manager', 'inventory.transfers.validate')
) AS p(role_key, permission) ON p.role_key = r.key
WHERE r.system
ON CONFLICT DO NOTHING;
