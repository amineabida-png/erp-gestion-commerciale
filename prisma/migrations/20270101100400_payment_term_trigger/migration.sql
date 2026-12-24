-- Vague D : la règle de la loi 69-21 (60 jours sans convention, 120 jours au plus) ne s'applique qu'à une saisie ou une
-- modification du délai. Les contrôles NOT VALID de la migration 20270101100000 s'appliquaient à toute modification de
-- la ligne : une fiche existante à plus de 60 jours n'aurait plus pu être archivée. Ils sont remplacés par un déclencheur
-- limité aux colonnes du délai. Aucune donnée existante n'est lue ni modifiée.
ALTER TABLE customer DROP CONSTRAINT customer_payment_term_69_21_check;
ALTER TABLE supplier DROP CONSTRAINT supplier_payment_term_69_21_check;

CREATE OR REPLACE FUNCTION payment_term_69_21_guard() RETURNS trigger
  LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  IF NEW.payment_term_days < 0 OR NEW.payment_term_days > 120
     OR (NEW.payment_term_days > 60 AND NEW.payment_term_mode = 'LEGAL') THEN
    RAISE EXCEPTION 'délai de paiement de % jours refusé (loi 69-21)', NEW.payment_term_days USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER customer_payment_term_69_21 BEFORE INSERT OR UPDATE OF payment_term_days, payment_term_mode ON customer
  FOR EACH ROW EXECUTE FUNCTION payment_term_69_21_guard();
CREATE TRIGGER supplier_payment_term_69_21 BEFORE INSERT OR UPDATE OF payment_term_days, payment_term_mode ON supplier
  FOR EACH ROW EXECUTE FUNCTION payment_term_69_21_guard();
