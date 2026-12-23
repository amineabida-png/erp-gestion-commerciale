import { describe, expect, it } from "vitest";
import { computeTicketPayment } from "@/modules/pos/compute";

const err = (f: () => unknown) => { try { f(); return null; } catch (e) { return (e as { messageKey?: string }).messageKey; } };

describe("paiement d'un ticket (espèces, carte, mixte ; timbre CGI art. 252-I-B)", () => {
  it("espèces : timbre 0,25 % en plus, rendu", () => {
    expect(computeTicketPayment({ totalTtc: "120.00", cashAmount: "120.00", cardAmount: "0", cashReceived: "200", stampRatePercent: "0.25" }))
      .toEqual({ stampAmount: "0.30", cashDue: "120.30", changeGiven: "79.70" });
  });

  it("mixte : timbre sur la seule part en espèces", () => {
    expect(computeTicketPayment({ totalTtc: "250.00", cashAmount: "50.00", cardAmount: "200.00", cashReceived: "50.13", stampRatePercent: "0.25" }))
      .toEqual({ stampAmount: "0.13", cashDue: "50.13", changeGiven: "0.00" });
  });

  it("carte seule : ni timbre ni rendu", () => {
    expect(computeTicketPayment({ totalTtc: "99.90", cashAmount: "0", cardAmount: "99.90", cashReceived: "0", stampRatePercent: "0.25" }))
      .toEqual({ stampAmount: "0.00", cashDue: "0.00", changeGiven: "0.00" });
  });

  it("entreprise exonérée du timbre : timbre nul", () => {
    expect(computeTicketPayment({ totalTtc: "120.00", cashAmount: "120.00", cardAmount: "0", cashReceived: "120", stampRatePercent: null }).stampAmount).toBe("0.00");
  });

  it("refus : parts ≠ TTC, espèces reçues insuffisantes, montant négatif", () => {
    expect(err(() => computeTicketPayment({ totalTtc: "120.00", cashAmount: "100", cardAmount: "10", cashReceived: "200", stampRatePercent: "0.25" }))).toBe("errors.pos_payment_mismatch");
    expect(err(() => computeTicketPayment({ totalTtc: "120.00", cashAmount: "120.00", cardAmount: "0", cashReceived: "120.29", stampRatePercent: "0.25" }))).toBe("errors.pos_cash_received_short");
    expect(err(() => computeTicketPayment({ totalTtc: "120.00", cashAmount: "130", cardAmount: "-10", cashReceived: "200", stampRatePercent: "0.25" }))).toBe("errors.amount_positive");
  });
});
