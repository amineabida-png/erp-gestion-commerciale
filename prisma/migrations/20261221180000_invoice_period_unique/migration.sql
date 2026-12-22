-- Une facture annulée par avoir ne bloque plus la réémission de sa période.
DROP INDEX "subscription_invoice_one_per_period";
CREATE UNIQUE INDEX "subscription_invoice_one_per_period"
  ON "subscription_invoice" ("tenant_id", "period_start") WHERE "kind" = 'INVOICE' AND "status" <> 'CANCELLED';
