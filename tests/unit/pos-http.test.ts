import { describe, expect, it } from "vitest";
import { posJson, rejectForeign } from "@/modules/pos/http";

describe("réponses de l'API du poste de vente", () => {
  it("succès : 200 et les données", async () => {
    const r = posJson({ ok: true, data: { id: "x", number: "TK-C1-2026-000001", replayed: false } });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ id: "x", number: "TK-C1-2026-000001", replayed: false });
  });

  it("numéro hors suite : 409 avec le numéro attendu ; droit manquant : 403 ; validation : 400", async () => {
    const gap = posJson({ ok: false, error: { code: "CONFLICT", messageKey: "errors.pos_sequence_gap", fieldErrors: { expected: ["3"] } } });
    expect(gap.status).toBe(409);
    expect(await gap.json()).toEqual({ code: "CONFLICT", message: "errors.pos_sequence_gap", expected: 3 });
    expect(posJson({ ok: false, error: { code: "FORBIDDEN", messageKey: "errors.forbidden" } }).status).toBe(403);
    expect(posJson({ ok: false, error: { code: "VALIDATION", messageKey: "errors.validation" } }).status).toBe(400);
  });
});

describe("appel venant de l'écran de vente", () => {
  it("sans l'en-tête x-pos-client (lien ou formulaire d'un autre site) : refusé en 403", async () => {
    expect(rejectForeign(new Request("http://x/api/pos/bootstrap?registerId=a&deviceId=b"))?.status).toBe(403);
    expect(rejectForeign(new Request("http://x/api/pos/tickets", { method: "POST", body: "{}" }))?.status).toBe(403);
    expect(rejectForeign(new Request("http://x/api/pos/bootstrap", { headers: { "x-pos-client": "1" } }))).toBeNull();
  });
});
