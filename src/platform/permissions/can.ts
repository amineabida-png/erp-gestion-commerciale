import type { Permission } from "./catalog";

export function can(perms: ReadonlySet<string>, permission: Permission): boolean {
  return perms.has(permission);
}
