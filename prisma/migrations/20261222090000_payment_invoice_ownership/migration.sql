-- Une déclaration de paiement doit porter sur une facture à régler de la même entreprise :
-- la clé étrangère seule ne suffit pas (elle est vérifiée hors RLS).
DROP POLICY tenant_declare ON subscription_payment;
CREATE POLICY tenant_declare ON subscription_payment FOR INSERT WITH CHECK (
  tenant_id = app_tenant_id() AND status = 'DECLARED' AND recorded_by_admin = false
  AND decided_by IS NULL AND decided_at IS NULL AND rejection_reason IS NULL
  AND EXISTS (
    SELECT 1 FROM subscription_invoice i
    WHERE i.id = invoice_id AND i.tenant_id = app_tenant_id() AND i.kind = 'INVOICE' AND i.status = 'ISSUED'
  ));
