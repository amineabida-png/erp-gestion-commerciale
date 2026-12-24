-- Droits « vérification des conventions de délai de paiement » (vague D) accordés aux rôles système des entreprises existantes,
-- générés depuis src/platform/permissions/default-roles.ts (les nouvelles entreprises les reçoivent à l'inscription).
-- Un test (tests/unit/permission-migrations.test.ts) vérifie que ce fichier correspond aux rôles par défaut.
INSERT INTO role_permission (tenant_id, role_id, permission)
SELECT r.tenant_id, r.id, p.permission
FROM role r
JOIN (VALUES
  ('admin', 'crm.customers.validate'),
  ('admin', 'purchases.suppliers.validate'),
  ('general_manager', 'crm.customers.validate'),
  ('general_manager', 'purchases.suppliers.validate'),
  ('finance_manager', 'crm.customers.validate'),
  ('finance_manager', 'purchases.suppliers.validate')
) AS p(role_key, permission) ON p.role_key = r.key
WHERE r.system
ON CONFLICT DO NOTHING;
