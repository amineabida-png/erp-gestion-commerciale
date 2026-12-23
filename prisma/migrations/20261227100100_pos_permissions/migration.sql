-- Droits « point de vente » (phase 4) accordés aux rôles système des entreprises existantes,
-- générés depuis src/platform/permissions/default-roles.ts (les nouvelles entreprises les reçoivent à l'inscription).
-- Un test (tests/unit/permission-migrations.test.ts) vérifie que ce fichier correspond aux rôles par défaut.
INSERT INTO role_permission (tenant_id, role_id, permission)
SELECT r.tenant_id, r.id, p.permission
FROM role r
JOIN (VALUES
  ('admin', 'pos.tickets.view'),
  ('admin', 'pos.tickets.create'),
  ('admin', 'pos.tickets.cancel'),
  ('admin', 'pos.tickets.invoice'),
  ('general_manager', 'pos.tickets.view'),
  ('general_manager', 'pos.tickets.create'),
  ('general_manager', 'pos.tickets.cancel'),
  ('general_manager', 'pos.tickets.invoice'),
  ('finance_manager', 'pos.tickets.view'),
  ('finance_manager', 'pos.tickets.create'),
  ('finance_manager', 'pos.tickets.cancel'),
  ('finance_manager', 'pos.tickets.invoice'),
  ('cashier', 'pos.tickets.view'),
  ('cashier', 'pos.tickets.create'),
  ('accountant', 'pos.tickets.view'),
  ('external_accountant', 'pos.tickets.view'),
  ('manager', 'pos.tickets.view'),
  ('manager', 'pos.tickets.create')
) AS p(role_key, permission) ON p.role_key = r.key
WHERE r.system
ON CONFLICT DO NOTHING;
