// Permission catalogue: "<module>.<resource>.<action>".
// Each later phase appends its resources here; a data migration then grants them to "admin".

export type Action = "view" | "create" | "update" | "delete" | "validate" | "cancel" | "export";

const RESOURCES = {
  "settings.company": ["view", "update"],
  "settings.branches": ["view", "create", "update", "delete"],
  "settings.warehouses": ["view", "create", "update", "delete"],
  "settings.fiscal_years": ["view", "create", "update", "validate"],
  "settings.sequences": ["view", "update"],
  "settings.modules": ["view", "update"],
  "settings.taxes": ["view", "update"],
  "settings.subscription": ["view", "update"],
  "users.members": ["view", "create", "update", "delete"],
  "users.roles": ["view", "create", "update", "delete"],
  "audit.logs": ["view", "export"],
  "support.grants": ["view", "create", "delete"],
  "crm.customers": ["view", "create", "update", "delete"],
  "catalog.products": ["view", "create", "update", "delete"],
  "catalog.categories": ["view", "create", "update", "delete"],
  "catalog.costs": ["view"],
  // Quotes, orders and deliveries can be cancelled once validated; invoices and credit notes never
  // (an invoice is corrected by a credit note: continuous series, CGI art. 145-III).
  "sales.quotes": ["view", "create", "update", "validate", "cancel"],
  "sales.orders": ["view", "create", "update", "validate", "cancel"],
  "sales.deliveries": ["view", "create", "update", "validate", "cancel"],
  "sales.invoices": ["view", "create", "update", "validate"],
  "sales.credit_notes": ["view", "create", "update", "validate"],
  // Payments are never deleted: a mistake is cancelled with a reason (phase 3 lot C).
  "sales.payments": ["view", "create", "cancel"],
  "cash.registers": ["view", "create", "update"],
  // create = open a session; update = record movements and close it.
  "cash.sessions": ["view", "create", "update"],
} as const satisfies Record<string, readonly Action[]>;

type Resources = typeof RESOURCES;
export type Resource = keyof Resources;
export type Permission = {
  [R in Resource]: `${R}.${Resources[R][number]}`;
}[Resource];

export const PERMISSIONS: readonly Permission[] = Object.entries(RESOURCES).flatMap(([resource, actions]) =>
  actions.map((action) => `${resource}.${action}` as Permission),
);

export function isPermission(value: string): value is Permission {
  return (PERMISSIONS as readonly string[]).includes(value);
}
