/**
 * PostgreSQL schema holding the ERP tables. Empty in development (Prisma's default: public).
 * In production the database is SHARED with other applications: DATABASE_SCHEMA=erp_gestion makes every generated
 * query target that schema (raw queries follow the search_path set on the erp_* roles).
 */
export function dbSchemaFromEnv(value: string | undefined): string | undefined {
  if (!value) return undefined;
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(value)) throw new Error(`DATABASE_SCHEMA invalide : ${JSON.stringify(value)}`);
  return value;
}

export const DB_SCHEMA = dbSchemaFromEnv(process.env.DATABASE_SCHEMA);
