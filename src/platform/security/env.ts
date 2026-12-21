/** Refuses to start in production with a missing or unsafe configuration (host poisoning, empty secrets). */
export function assertProductionEnv(env: Record<string, string | undefined>): void {
  if (env.NODE_ENV !== "production") return;
  const problems: string[] = [];
  if ((env.BETTER_AUTH_SECRET ?? "").length < 32) problems.push("BETTER_AUTH_SECRET (32 caractères minimum)");
  for (const k of ["BETTER_AUTH_URL", "APP_URL"]) if (!/^https:\/\/[^/\s]+/.test(env[k] ?? "")) problems.push(`${k} (URL https)`);
  if (!env.SMTP_URL) problems.push("SMTP_URL");
  if (problems.length) throw new Error(`Configuration de production incomplète : ${problems.join(", ")}`);
}
