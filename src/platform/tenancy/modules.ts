import type { Tx } from "@/platform/db/tenant";
import { ActionError } from "@/platform/actions/errors";

export type ModuleKey =
  | "crm" | "catalog" | "sales" | "purchases" | "inventory" | "cash" | "expenses"
  | "accounting" | "sales_team" | "reports" | "documents" | "pos";

export type ModuleDef = { key: ModuleKey; implemented: boolean; requires?: ModuleKey[] };

// implemented: false → shown as "coming soon", never linked. Flipped by the phase that builds it.
export const MODULES: readonly ModuleDef[] = [
  { key: "crm", implemented: false },
  { key: "catalog", implemented: false },
  { key: "sales", implemented: false, requires: ["crm", "catalog"] },
  { key: "purchases", implemented: false, requires: ["catalog"] },
  { key: "inventory", implemented: false, requires: ["catalog"] },
  { key: "cash", implemented: false },
  { key: "expenses", implemented: false },
  { key: "accounting", implemented: false },
  { key: "sales_team", implemented: false, requires: ["sales"] },
  { key: "reports", implemented: false },
  { key: "documents", implemented: false },
  { key: "pos", implemented: false, requires: ["sales", "cash", "inventory"] },
];

export function isModuleKey(value: string): value is ModuleKey {
  return MODULES.some((m) => m.key === value);
}

export async function isModuleEnabled(tx: Tx, key: ModuleKey): Promise<boolean> {
  const row = await tx.tenantModule.findFirst({ where: { moduleKey: key }, select: { enabled: true } });
  return row?.enabled === true;
}

export async function assertModuleEnabled(tx: Tx, key: ModuleKey): Promise<void> {
  if (!(await isModuleEnabled(tx, key))) throw new ActionError("MODULE_DISABLED", "errors.moduleDisabled");
}
