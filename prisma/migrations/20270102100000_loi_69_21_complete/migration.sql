-- Loi 69-21 complète (Bulletin officiel n° 7204 du 15/06/2023, lu le 24/12/2026) : départ du délai (date de livraison,
-- facturation périodique, établissement public), décret sectoriel jusqu'à 180 jours, factures en litige, chiffre
-- d'affaires pour l'amende et la déclaration trimestrielle, taux directeur de Bank Al-Maghrib.
-- Uniquement des ajouts : aucune donnée existante n'est lue, modifiée ni supprimée.

ALTER TABLE "customer" ADD COLUMN "is_public_entity" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "periodic_billing" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "purchase_document" ADD COLUMN "delivery_date" DATE,
ADD COLUMN "in_dispute" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "term_start" DATE;

ALTER TABLE "sales_document" ADD COLUMN "delivery_date" DATE,
ADD COLUMN "in_dispute" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "service_verified_at" DATE,
ADD COLUMN "term_start" DATE;

ALTER TABLE "supplier" ADD COLUMN "periodic_billing" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "tenant_settings" ADD COLUMN "annual_turnover_ht" DECIMAL(16,2),
ADD COLUMN "sector_decree_ref" TEXT,
ADD COLUMN "sector_max_days" INTEGER,
ADD COLUMN "turnover_year" INTEGER;

ALTER TABLE "tenant_settings" ADD CONSTRAINT tenant_settings_turnover_check CHECK (annual_turnover_ht IS NULL OR annual_turnover_ht >= 0);
ALTER TABLE "tenant_settings" ADD CONSTRAINT tenant_settings_sector_days_check
  CHECK ((sector_max_days IS NULL AND sector_decree_ref IS NULL) OR (sector_max_days BETWEEN 121 AND 180 AND sector_decree_ref IS NOT NULL));

-- Plafond : 120 jours, ou le délai du décret sectoriel déclaré par l'entreprise (180 jours au plus, art. 78-2 al. 6).
CREATE OR REPLACE FUNCTION payment_term_69_21_guard() RETURNS trigger
  LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE
  max_days integer := 120;
  sector integer;
BEGIN
  SELECT sector_max_days INTO sector FROM tenant_settings WHERE tenant_id = NEW.tenant_id;
  IF sector IS NOT NULL AND sector > 120 THEN max_days := LEAST(sector, 180); END IF;
  IF NEW.payment_term_days < 0 OR NEW.payment_term_days > max_days
     OR (NEW.payment_term_days > 60 AND NEW.payment_term_mode = 'LEGAL') THEN
    RAISE EXCEPTION 'délai de paiement de % jours refusé (loi 69-21)', NEW.payment_term_days USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

-- Une facture validée reste figée. Seules exceptions : l'indication « en litige devant le tribunal » (art. 78-3) et,
-- pour une facture de vente, la date du constat du service fait avec le départ du délai et l'échéance qui en
-- découlent (établissement public, art. 78-2 al. 3).
CREATE OR REPLACE FUNCTION sales_document_immutable() RETURNS trigger
  LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  IF OLD.status = 'DRAFT' THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'document de vente validé : suppression interdite';
  END IF;
  IF OLD.status = 'VALIDATED' AND NEW.status = 'CANCELLED'
     AND OLD.type IN ('QUOTE', 'SALES_ORDER', 'DELIVERY')
     AND (to_jsonb(NEW) - 'status' - 'cancelled_at' - 'updated_at') = (to_jsonb(OLD) - 'status' - 'cancelled_at' - 'updated_at') THEN
    RETURN NEW;
  END IF;
  IF OLD.status = 'VALIDATED' AND NEW.status = 'VALIDATED' AND OLD.type = 'INVOICE'
     AND (to_jsonb(NEW) - 'in_dispute' - 'service_verified_at' - 'term_start' - 'due_date' - 'updated_at')
       = (to_jsonb(OLD) - 'in_dispute' - 'service_verified_at' - 'term_start' - 'due_date' - 'updated_at') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'document de vente validé : modification interdite';
END $$;

CREATE OR REPLACE FUNCTION purchase_document_immutable() RETURNS trigger
  LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  IF OLD.status = 'DRAFT' THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'document d''achat validé : suppression interdite';
  END IF;
  IF OLD.status = 'VALIDATED' AND NEW.status = 'CANCELLED'
     AND OLD.type IN ('REQUEST', 'ORDER', 'RECEIPT')
     AND (to_jsonb(NEW) - 'status' - 'cancelled_at' - 'updated_at') = (to_jsonb(OLD) - 'status' - 'cancelled_at' - 'updated_at') THEN
    RETURN NEW;
  END IF;
  IF OLD.status = 'VALIDATED' AND NEW.status = 'VALIDATED' AND OLD.type = 'INVOICE'
     AND (to_jsonb(NEW) - 'in_dispute' - 'updated_at') = (to_jsonb(OLD) - 'in_dispute' - 'updated_at') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'document d''achat validé : modification interdite';
END $$;

-- Taux directeur de Bank Al-Maghrib (amende de l'art. 78-3), depuis la hausse de mars 2023 : marqués « non vérifiés »
-- tant que le Super Admin ne les a pas confirmés sur bkam.ma (référentiel fiscal). Date d'effet : date de la réunion du
-- Conseil, sauf mars 2025 (effet annoncé au 20/03/2025).
INSERT INTO tax_rule (code, kind, rate_percent, label, effective_from, effective_to, status, source_ref, source_url, notes, updated_at) VALUES
 ('BAM_POLICY', 'BAM_POLICY_RATE', 3.00, '{"fr":"Taux directeur Bank Al-Maghrib","ar":"سعر الفائدة الرئيسي لبنك المغرب","en":"Bank Al-Maghrib policy rate"}', '2023-03-21', '2024-06-24', 'UNVERIFIED',
  'Conseil de Bank Al-Maghrib du 21/03/2023 (relayé par Médias24)', 'https://medias24.com/2023/03/21/bank-al-maghrib-releve-son-taux-directeur-de-50-points-de-base-a-3/', 'Loi 69-21, art. 78-3', now()),
 ('BAM_POLICY', 'BAM_POLICY_RATE', 2.75, '{"fr":"Taux directeur Bank Al-Maghrib","ar":"سعر الفائدة الرئيسي لبنك المغرب","en":"Bank Al-Maghrib policy rate"}', '2024-06-25', '2024-12-16', 'UNVERIFIED',
  'Conseil de Bank Al-Maghrib du 25/06/2024 (relayé par Médias24)', 'https://medias24.com/2024/06/25/bank-al-maghrib-decide-de-le-reduire-le-taux-directeur-a-275/', 'Loi 69-21, art. 78-3', now()),
 ('BAM_POLICY', 'BAM_POLICY_RATE', 2.50, '{"fr":"Taux directeur Bank Al-Maghrib","ar":"سعر الفائدة الرئيسي لبنك المغرب","en":"Bank Al-Maghrib policy rate"}', '2024-12-17', '2025-03-19', 'UNVERIFIED',
  'Conseil de Bank Al-Maghrib du 17/12/2024 (relayé par TelQuel)', 'https://telquel.ma/instant-t/2024/12/17/bank-al-maghrib-reduit-son-taux-directeur-a-25_1909125/', 'Loi 69-21, art. 78-3', now()),
 ('BAM_POLICY', 'BAM_POLICY_RATE', 2.25, '{"fr":"Taux directeur Bank Al-Maghrib","ar":"سعر الفائدة الرئيسي لبنك المغرب","en":"Bank Al-Maghrib policy rate"}', '2025-03-20', NULL, 'UNVERIFIED',
  'Conseil de Bank Al-Maghrib du 18/03/2025, effet le 20/03/2025 ; maintenu jusqu''au Conseil du 15/12/2026 (relayé par Le360 et Médias24)', 'https://fr.le360.ma/economie/baisse-du-taux-directeur-a-225-la-decision-prendra-effet-a-partir-du-20-mars-2025_E3QFWZXE5NFMHDZFZZO3BGTTCE/', 'Loi 69-21, art. 78-3', now())
ON CONFLICT (code, effective_from) DO NOTHING;
