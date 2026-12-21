import { describe, expect, it } from "vitest";
import { decodeFieldMessage, fieldMessage } from "@/platform/actions/field-message";

describe("messages d'erreur de champ avec paramètres", () => {
  it("aller-retour d'une clé avec paramètres", () => {
    expect(decodeFieldMessage(fieldMessage("tenants.overrun_maxUsers", { used: 2, max: 1 }))).toEqual({ key: "tenants.overrun_maxUsers", params: { used: 2, max: 1 } });
  });
  it("une clé simple reste une clé simple", () => {
    expect(decodeFieldMessage("errors.required")).toEqual({ key: "errors.required", params: undefined });
  });
});
