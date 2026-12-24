-- Vague D : type d'activité de l'entreprise (services, commerce, industrie, BTP, autre), choisi dans les paramètres.
-- Additif : colonne nullable, aucune donnée existante lue ni modifiée.
CREATE TYPE "ActivityType" AS ENUM ('SERVICES', 'COMMERCE', 'INDUSTRY', 'CONSTRUCTION', 'OTHER');
ALTER TABLE "tenant_settings" ADD COLUMN "activity_type" "ActivityType";
