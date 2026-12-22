-- L'application ne modifie que le nom de l'entreprise : statut, abonnement, essai et période payée
-- ne sont modifiables que par la plateforme (erp_platform).
REVOKE UPDATE ON tenant FROM erp_app;
GRANT UPDATE (name, updated_at) ON tenant TO erp_app;
