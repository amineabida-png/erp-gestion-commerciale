-- Session support : la session d'un Super Admin porte l'autorisation (support_grant) qu'il utilise.
-- Pas de clé étrangère : l'autorisation est revérifiée à chaque requête (active, non révoquée, même tenant).
ALTER TABLE "session" ADD COLUMN "support_grant_id" UUID;
