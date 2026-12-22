import { beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/platform/actions/define-action";
import {
  addContactSpec, archiveCustomerSpec, createCustomerSpec, getCustomerSpec, listCustomersSpec,
  listSalesRepOptionsSpec, removeContactSpec, restoreCustomerSpec, updateContactSpec, updateCustomerSpec,
} from "@/modules/crm/customers/specs";
import { platformDb } from "@/platform/admin/db";
import { adminContext, memberContext } from "../helpers/context";

type R = { ok: boolean; error?: { code: string; fieldErrors?: Record<string, string[]> } };
const code = (r: R) => (r.ok ? "OK" : r.error!.code);
const field = (r: R, f: string) => r.error?.fieldErrors?.[f]?.[0];
const dataOf = <T,>(r: { ok: true; data: T } | { ok: false }) => {
  if (!r.ok) throw new Error(`échec inattendu : ${JSON.stringify(r)}`);
  return r.data;
};

let A: Awaited<ReturnType<typeof adminContext>>;
let B: Awaited<ReturnType<typeof adminContext>>;

beforeAll(async () => {
  A = await adminContext();
  B = await adminContext();
});

const company = (over: Record<string, unknown> = {}) => ({
  kind: "COMPANY", name: "Atlas Négoce", ice: "001523456000078", billingCity: "Casablanca", paymentTermDays: "30", ...over,
});

describe("clients : création et validation", () => {
  it("création d'une société : code CLI-000001 généré, ICE normalisé depuis des chiffres arabes", async () => {
    const res = await runAction(createCustomerSpec, A.ctx, company({ ice: "٠٠١ ٥٢٣ ٤٥٦ ٠٠٠ ٠٧٨" }));
    const { id, code: c } = dataOf(res);
    expect(c).toBe("CLI-000001");
    const row = await platformDb.customer.findUniqueOrThrow({ where: { id } });
    expect(row.ice).toBe("001523456000078");
    expect(row.paymentTermDays).toBe(30);
    expect(await platformDb.auditLog.count({ where: { tenantId: A.tenantId, action: "customer.create", entityId: id } })).toBe(1);
  });

  it("société sans ICE → VALIDATION, ice = errors.ice_required", async () => {
    const res = await runAction(createCustomerSpec, A.ctx, company({ ice: "" }));
    expect(code(res)).toBe("VALIDATION");
    expect(field(res, "ice")).toBe("errors.ice_required");
  });

  it("particulier sans ICE accepté", async () => {
    expect(code(await runAction(createCustomerSpec, A.ctx, { kind: "INDIVIDUAL", name: "Karim Benali", phone: "06 12 34 56 78" }))).toBe("OK");
  });

  it("ICE en double, même archivé → CONFLICT sur ice ; même ICE dans l'entreprise B → OK", async () => {
    const first = dataOf(await runAction(createCustomerSpec, A.ctx, company({ name: "Doublon 1", ice: "002000000000099" })));
    await runAction(archiveCustomerSpec, A.ctx, { id: first.id });
    const dup = await runAction(createCustomerSpec, A.ctx, company({ name: "Doublon 2", ice: "002000000000099" }));
    expect(code(dup)).toBe("CONFLICT");
    expect(field(dup, "ice")).toBe("errors.ice_taken");
    expect(code(await runAction(createCustomerSpec, B.ctx, company({ name: "Autre société", ice: "002000000000099" })))).toBe("OK");
  });

  it("deux créations simultanées → codes distincts et consécutifs", async () => {
    const [r1, r2] = await Promise.all([
      runAction(createCustomerSpec, B.ctx, { kind: "INDIVIDUAL", name: "Simultané 1" }),
      runAction(createCustomerSpec, B.ctx, { kind: "INDIVIDUAL", name: "Simultané 2" }),
    ]);
    const codes = [dataOf(r1).code, dataOf(r2).code].sort();
    const n = codes.map((c) => Number(c.slice(4)));
    expect(codes[0]).not.toBe(codes[1]);
    expect(n[1] - n[0]).toBe(1);
  });

  it("code saisi : normalisé en majuscules ; code en double → CONFLICT sur code", async () => {
    const r = dataOf(await runAction(createCustomerSpec, A.ctx, { kind: "INDIVIDUAL", name: "Code manuel", code: "vip-01" }));
    expect(r.code).toBe("VIP-01");
    const dup = await runAction(createCustomerSpec, A.ctx, { kind: "INDIVIDUAL", name: "Code manuel 2", code: "VIP-01" });
    expect(code(dup)).toBe("CONFLICT");
    expect(field(dup, "code")).toBe("errors.code_taken");
  });

  it("plafond « 12 500,50 » enregistré 12500.50 ; délai 400 → VALIDATION", async () => {
    const { id } = dataOf(await runAction(createCustomerSpec, A.ctx, company({ name: "Plafond", ice: "003000000000011", creditLimitMad: "12 500,50" })));
    expect((await platformDb.customer.findUniqueOrThrow({ where: { id } })).creditLimitMad?.toFixed(2)).toBe("12500.50");
    const bad = await runAction(createCustomerSpec, A.ctx, company({ name: "Délai", ice: "003000000000022", paymentTermDays: "400" }));
    expect(code(bad)).toBe("VALIDATION");
    expect(field(bad, "paymentTermDays")).toBe("errors.payment_term_range");
  });

  it("commercial d'une autre entreprise → NOT_FOUND ; commercial de l'entreprise accepté", async () => {
    const repB = await memberContext(B.tenantId, "sales_rep");
    const mB = await platformDb.membership.findFirstOrThrow({ where: { tenantId: B.tenantId, userId: repB.userId } });
    expect(code(await runAction(createCustomerSpec, A.ctx, company({ name: "Rep B", ice: "004000000000011", salesRepId: mB.id })))).toBe("NOT_FOUND");
    const repA = await memberContext(A.tenantId, "sales_rep");
    const mA = await platformDb.membership.findFirstOrThrow({ where: { tenantId: A.tenantId, userId: repA.userId } });
    const options = dataOf(await runAction(listSalesRepOptionsSpec, A.ctx, {}));
    expect(options.map((o) => o.id)).toContain(mA.id);
    expect(options.map((o) => o.id)).not.toContain(mB.id);
    expect(code(await runAction(createCustomerSpec, A.ctx, company({ name: "Rep A", ice: "004000000000022", salesRepId: mA.id })))).toBe("OK");
  });
});

describe("clients : commercial désactivé", () => {
  it("modifier un client dont le commercial a été désactivé conserve ce commercial ; en choisir un désactivé est refusé", async () => {
    const rep = await memberContext(A.tenantId, "sales_rep");
    const m = await platformDb.membership.findFirstOrThrow({ where: { tenantId: A.tenantId, userId: rep.userId } });
    const { id } = dataOf(await runAction(createCustomerSpec, A.ctx, { kind: "INDIVIDUAL", name: "Suivi par Karim", salesRepId: m.id }));
    await platformDb.membership.update({ where: { id: m.id }, data: { status: "DISABLED" } });
    expect(code(await runAction(updateCustomerSpec, A.ctx, { id, kind: "INDIVIDUAL", name: "Suivi par Karim", phone: "0612345678", salesRepId: m.id }))).toBe("OK");
    expect((await platformDb.customer.findUniqueOrThrow({ where: { id } })).salesRepId).toBe(m.id);
    const other = dataOf(await runAction(createCustomerSpec, A.ctx, { kind: "INDIVIDUAL", name: "Autre client" }));
    expect(code(await runAction(updateCustomerSpec, A.ctx, { id: other.id, kind: "INDIVIDUAL", name: "Autre client", salesRepId: m.id }))).toBe("NOT_FOUND");
    expect(dataOf(await runAction(getCustomerSpec, A.ctx, { id })).salesRepActive).toBe(false);
  });
});

describe("clients : isolation, recherche, archivage", () => {
  it("modifier, lire ou archiver le client de B → NOT_FOUND", async () => {
    const { id } = dataOf(await runAction(createCustomerSpec, B.ctx, { kind: "INDIVIDUAL", name: "Client de B" }));
    expect(code(await runAction(updateCustomerSpec, A.ctx, { id, kind: "INDIVIDUAL", name: "Piraté" }))).toBe("NOT_FOUND");
    expect(code(await runAction(getCustomerSpec, A.ctx, { id }))).toBe("NOT_FOUND");
    expect(code(await runAction(archiveCustomerSpec, A.ctx, { id }))).toBe("NOT_FOUND");
    expect((await platformDb.customer.findUniqueOrThrow({ where: { id } })).name).toBe("Client de B");
  });

  it("modification : nouvelles valeurs enregistrées, audit avant/après", async () => {
    const { id } = dataOf(await runAction(createCustomerSpec, A.ctx, { kind: "INDIVIDUAL", name: "Avant" }));
    expect(code(await runAction(updateCustomerSpec, A.ctx, { id, kind: "INDIVIDUAL", name: "Après", deliveryCity: "Tanger" }))).toBe("OK");
    const row = await platformDb.customer.findUniqueOrThrow({ where: { id } });
    expect([row.name, row.deliveryCity]).toEqual(["Après", "Tanger"]);
    expect(await platformDb.auditLog.count({ where: { tenantId: A.tenantId, action: "customer.update", entityId: id } })).toBe(1);
  });

  it("la recherche « 50% » ne renvoie que le client dont le nom contient « 50% »", async () => {
    const C = await adminContext();
    await runAction(createCustomerSpec, C.ctx, { kind: "INDIVIDUAL", name: "Remise 50% Sarl" });
    await runAction(createCustomerSpec, C.ctx, { kind: "INDIVIDUAL", name: "Client 500 dirhams" });
    await runAction(createCustomerSpec, C.ctx, { kind: "INDIVIDUAL", name: "A_B commerce" });
    const res = dataOf(await runAction(listCustomersSpec, C.ctx, { q: "50%" }));
    expect(res.rows.map((r) => r.name)).toEqual(["Remise 50% Sarl"]);
    const under = dataOf(await runAction(listCustomersSpec, C.ctx, { q: "_" }));
    expect(under.rows.map((r) => r.name)).toEqual(["A_B commerce"]);
  });

  it("liste paginée par 30, filtre actifs / archivés, restauration", async () => {
    const C = await adminContext();
    for (let i = 0; i < 31; i++) await runAction(createCustomerSpec, C.ctx, { kind: "INDIVIDUAL", name: `Client ${String(i).padStart(2, "0")}` });
    const p1 = dataOf(await runAction(listCustomersSpec, C.ctx, {}));
    expect([p1.rows.length, p1.total, p1.pageSize]).toEqual([30, 31, 30]);
    const p2 = dataOf(await runAction(listCustomersSpec, C.ctx, { page: "2" }));
    expect(p2.rows.length).toBe(1);
    const target = p1.rows[0];
    await runAction(archiveCustomerSpec, C.ctx, { id: target.id });
    expect(dataOf(await runAction(listCustomersSpec, C.ctx, {})).total).toBe(30);
    expect(dataOf(await runAction(listCustomersSpec, C.ctx, { status: "archived" })).rows.map((r) => r.id)).toEqual([target.id]);
    expect(dataOf(await runAction(listCustomersSpec, C.ctx, { status: "all" })).total).toBe(31);
    expect(code(await runAction(restoreCustomerSpec, C.ctx, { id: target.id }))).toBe("OK");
    expect(dataOf(await runAction(listCustomersSpec, C.ctx, {})).total).toBe(31);
  });

  it("contacts : ajout, modification, suppression ; contact sur un client de B → NOT_FOUND", async () => {
    const { id } = dataOf(await runAction(createCustomerSpec, A.ctx, company({ name: "Avec contacts", ice: "005000000000011" })));
    const c = dataOf(await runAction(addContactSpec, A.ctx, { customerId: id, name: "Samira Alaoui", jobTitle: "Acheteuse", phone: "0522 00 11 22", email: "samira@atlas.ma" }));
    expect(code(await runAction(updateContactSpec, A.ctx, { id: c.id, name: "Samira El Alaoui" }))).toBe("OK");
    const detail = dataOf(await runAction(getCustomerSpec, A.ctx, { id }));
    expect(detail.contacts.map((x) => [x.name, x.phone])).toEqual([["Samira El Alaoui", null]]);
    expect(code(await runAction(removeContactSpec, A.ctx, { id: c.id }))).toBe("OK");
    expect(dataOf(await runAction(getCustomerSpec, A.ctx, { id })).contacts).toEqual([]);

    const bCustomer = dataOf(await runAction(createCustomerSpec, B.ctx, { kind: "INDIVIDUAL", name: "B avec contact" }));
    expect(code(await runAction(addContactSpec, A.ctx, { customerId: bCustomer.id, name: "Intrus" }))).toBe("NOT_FOUND");
    const bContact = dataOf(await runAction(addContactSpec, B.ctx, { customerId: bCustomer.id, name: "Contact B" }));
    expect(code(await runAction(updateContactSpec, A.ctx, { id: bContact.id, name: "Piraté" }))).toBe("NOT_FOUND");
    expect(code(await runAction(removeContactSpec, A.ctx, { id: bContact.id }))).toBe("NOT_FOUND");
  });
});

describe("clients : droits et module", () => {
  it("le commercial crée mais ne peut pas archiver ; le caissier ne peut pas créer", async () => {
    const rep = await memberContext(A.tenantId, "sales_rep");
    const { id } = dataOf(await runAction(createCustomerSpec, rep.ctx, { kind: "INDIVIDUAL", name: "Créé par le commercial" }));
    expect(code(await runAction(archiveCustomerSpec, rep.ctx, { id }))).toBe("FORBIDDEN");
    const cashier = await memberContext(A.tenantId, "cashier");
    expect(code(await runAction(createCustomerSpec, cashier.ctx, { kind: "INDIVIDUAL", name: "Refusé" }))).toBe("FORBIDDEN");
    expect(code(await runAction(listCustomersSpec, cashier.ctx, {}))).toBe("OK");
  });

  it("module crm désactivé → MODULE_DISABLED", async () => {
    const C = await adminContext();
    await platformDb.tenantModule.update({ where: { tenantId_moduleKey: { tenantId: C.tenantId, moduleKey: "crm" } }, data: { enabled: false } });
    expect(code(await runAction(listCustomersSpec, C.ctx, {}))).toBe("MODULE_DISABLED");
    expect(code(await runAction(createCustomerSpec, C.ctx, { kind: "INDIVIDUAL", name: "Refusé" }))).toBe("MODULE_DISABLED");
  });
});
