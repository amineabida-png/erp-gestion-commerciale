import { z } from "zod";
import { platformDb } from "./db";
import { isPlatformAdmin } from "./guard";
import type { ActionResult } from "@/platform/actions/errors";
import { DEFAULT_MESSAGE } from "@/platform/actions/errors";

export const RULE_KINDS = ["tax", "stamp", "mention"] as const;
export type RuleKind = (typeof RULE_KINDS)[number];

// A rule can only be published with its full provenance (spec §7).
export const validateRuleSchema = z.object({
  kind: z.enum(RULE_KINDS),
  id: z.uuid(),
  sourceRef: z.string().trim().min(3, "errors.source_ref_required").max(300),
  sourceUrl: z.url({ protocol: /^https$/, message: "errors.source_url_required" }).max(500),
  verifiedBy: z.string().trim().min(3, "errors.verified_by_required").max(200),
});

const err = (code: "FORBIDDEN" | "VALIDATION" | "NOT_FOUND", fieldErrors?: Record<string, string[]>): ActionResult<never> => ({
  ok: false,
  error: fieldErrors ? { code, messageKey: DEFAULT_MESSAGE[code], fieldErrors } : { code, messageKey: DEFAULT_MESSAGE[code] },
});

/** Marks a fiscal rule VALIDATED with its source and validator. Platform audit row (tenant_id NULL). */
export async function validateRule(adminUserId: string, raw: unknown): Promise<ActionResult<{ id: string }>> {
  if (!(await isPlatformAdmin(adminUserId))) return err("FORBIDDEN");
  const parsed = validateRuleSchema.safeParse(raw);
  if (!parsed.success) return err("VALIDATION", z.flattenError(parsed.error).fieldErrors as Record<string, string[]>);
  const { kind, id, ...source } = parsed.data;
  const data = { ...source, status: "VALIDATED" as const, verifiedAt: new Date() };
  const where = { id, status: { not: "RETIRED" as const } };
  const res =
    kind === "tax" ? await platformDb.taxRule.updateMany({ where, data })
    : kind === "stamp" ? await platformDb.stampDutyRule.updateMany({ where, data })
    : await platformDb.invoiceMentionRule.updateMany({ where, data });
  if (res.count !== 1) return err("NOT_FOUND");
  await platformDb.auditLog.create({
    data: { tenantId: null, userId: adminUserId, action: "fiscal_rule.validate", entity: `${kind}_rule`, entityId: id, after: source },
  });
  return { ok: true, data: { id } };
}

export async function listFiscalRules() {
  const [vat, stamp, mentions] = await Promise.all([
    platformDb.taxRule.findMany({ orderBy: [{ kind: "asc" }, { effectiveFrom: "desc" }, { ratePercent: "desc" }] }),
    platformDb.stampDutyRule.findMany({ orderBy: { effectiveFrom: "desc" } }),
    platformDb.invoiceMentionRule.findMany({ orderBy: [{ appliesTo: "asc" }, { key: "asc" }] }),
  ]);
  return { vat, stamp, mentions };
}
