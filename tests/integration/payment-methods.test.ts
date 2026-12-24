import { beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/platform/actions/define-action";
import { casablancaToday } from "@/platform/fiscal/rates";
import { salesSpecs } from "@/modules/sales/documents/specs";
import { createPaymentSpec } from "@/modules/sales/payments/specs";
import { createExpenseSpec } from "@/modules/expenses/specs";
import { salesCompany, validatedInvoice } from "../helpers/sales";

// Décision du propriétaire (24/12/2026) : virement, chèque, effet et espèces seulement pour le moment (pas de carte
// tant qu'aucun contrat CMI n'est signé). Les enregistrements anciens par carte restent lisibles.
let A: Awaited<ReturnType<typeof salesCompany>>;
const TODAY = casablancaToday().toISOString().slice(0, 10);
type R = { ok: boolean; error?: { fieldErrors?: Record<string, string[]> } };
const fields = (r: unknown) => (r as R).ok ? null : (r as R).error?.fieldErrors ?? {};

beforeAll(async () => { A = await salesCompany(); });

describe("modes de paiement disponibles", () => {
  it("carte refusée sur les documents de vente, les encaissements et les dépenses", async () => {
    for (const mode of ["CARTE", "ESPECES_CARTE"]) {
      const r = await runAction(salesSpecs.INVOICE.createDraft, A.ctx, {
        customerId: A.customer, date: TODAY, paymentMode: mode,
        lines: [{ productId: A.product, description: "Ciment", unit: "UNIT", quantity: "1", unitPriceHt: "80", discountPercent: "0", vatCode: "VAT_20" }],
      });
      expect(fields(r)).toHaveProperty("paymentMode");
    }
    const invoice = await validatedInvoice(A.ctx, A.customer, A.product);
    const pay = await runAction(createPaymentSpec, A.ctx, { customerId: A.customer, date: TODAY, method: "CARTE", reference: "AUT-1", amount: "100", allocations: [{ invoiceId: invoice, amount: "100" }] });
    expect(fields(pay)).toHaveProperty("method");
    const exp = await runAction(createExpenseSpec, A.ctx, { date: TODAY, category: "TRAVEL", label: "Repas", amountHt: "100", vatCode: "VAT_10", method: "CARTE" });
    expect(fields(exp)).toHaveProperty("method");
    // Les quatre modes retenus restent acceptés.
    const ok = await runAction(createPaymentSpec, A.ctx, { customerId: A.customer, date: TODAY, method: "VIREMENT", reference: "VIR-1", amount: "100", allocations: [{ invoiceId: invoice, amount: "100" }] });
    expect(ok.ok).toBe(true);
  });
});
