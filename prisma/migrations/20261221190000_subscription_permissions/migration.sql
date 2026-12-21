-- Permissions de la page « Abonnement » accordées aux rôles système des entreprises existantes
-- (les nouvelles entreprises les reçoivent à l'inscription, depuis default-roles.ts).
INSERT INTO role_permission (tenant_id, role_id, permission)
SELECT r.tenant_id, r.id, p.permission
FROM role r
JOIN (VALUES
  ('admin', 'settings.subscription.view'), ('admin', 'settings.subscription.update'),
  ('general_manager', 'settings.subscription.view'), ('general_manager', 'settings.subscription.update'),
  ('finance_manager', 'settings.subscription.view'), ('finance_manager', 'settings.subscription.update'),
  ('accountant', 'settings.subscription.view'),
  ('external_accountant', 'settings.subscription.view')
) AS p(role_key, permission) ON p.role_key = r.key
WHERE r.system = true
ON CONFLICT DO NOTHING;
