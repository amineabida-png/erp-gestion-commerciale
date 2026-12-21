import { platformDb } from "./db";

/** True when the user is a platform (Super Admin) operator. */
export async function isPlatformAdmin(userId: string): Promise<boolean> {
  const row = await platformDb.platformAdmin.findUnique({ where: { userId }, select: { id: true } });
  return row !== null;
}
