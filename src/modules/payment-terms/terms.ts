import { z } from "zod";
import type { RequestContext } from "@/platform/auth/context";
import type { Tx } from "@/platform/db/tenant";
import { ActionError } from "@/platform/actions/errors";
import { normalizeDigits } from "@/lib/morocco/identifiers";
import { saveAttachment } from "@/modules/attachments/files";
import { SECTOR_DECREE_MAX_DAYS } from "./law";
import { paymentLawSetting } from "./settings";

// Loi 69-21 (Code de commerce art. 78-1 s.) : 60 jours à défaut de convention, 120 jours au plus par convention.
// Choix du propriétaire (24/12/2026) : au-delà de 60 jours, la convention est jointe (vérifiée puis validée) ou
// déclarée par l'utilisateur qui en prend la responsabilité.
export const LEGAL_TERM_DAYS = 60;
export const MAX_TERM_DAYS = 120;
const checkbox = (v: unknown) => v === true || v === "true" || v === "on";

export type TermState = {
  paymentTermDays: number; paymentTermMode: "LEGAL" | "DOCUMENT" | "DECLARED"; paymentTermStatus: "PENDING" | "VALIDATED" | "REJECTED" | null;
  paymentTermAttachmentId: string | null;
};

export const paymentTermFields = {
  paymentTermDays: z.preprocess(
    (v) => (v === undefined || v === null || (typeof v === "string" && v.trim() === "") ? 0 : typeof v === "string" ? Number(normalizeDigits(v)) : v),
    z.number({ message: "errors.payment_term_range" }).int({ message: "errors.payment_term_range" })
      .min(0, { message: "errors.payment_term_range" }).max(SECTOR_DECREE_MAX_DAYS, { message: "errors.payment_term_max" }),
  ),
  /** Art. 78-2 al. 5: periodic transactions of one month at most (the term runs from the 1st of the following month). */
  periodicBilling: z.preprocess(checkbox, z.boolean()),
  paymentTermMode: z.preprocess((v) => (v === "" || v === null ? undefined : v), z.enum(["DOCUMENT", "DECLARED"]).optional()),
  acceptResponsibility: z.preprocess((v) => v === true || v === "true" || v === "on", z.boolean()).optional(),
  conventionFile: z.preprocess((v) => (v instanceof File && v.size > 0 ? v : undefined), z.instanceof(File).optional()),
};
export type PaymentTermInput = { paymentTermDays: number; paymentTermMode?: "DOCUMENT" | "DECLARED"; acceptResponsibility?: boolean; conventionFile?: File; periodicBilling?: boolean };

/** Term used for due dates: the term entered when it is legal or covered by a declared or validated convention, else 60 days. */
export function effectiveTermDays(p: Pick<TermState, "paymentTermDays" | "paymentTermMode" | "paymentTermStatus">): number {
  if (p.paymentTermDays <= LEGAL_TERM_DAYS) return p.paymentTermDays;
  if (p.paymentTermMode === "DECLARED") return p.paymentTermDays;
  if (p.paymentTermMode === "DOCUMENT" && p.paymentTermStatus === "VALIDATED") return p.paymentTermDays;
  return LEGAL_TERM_DAYS;
}

const legal = { paymentTermMode: "LEGAL" as const, paymentTermStatus: null, paymentTermAttachmentId: null, paymentTermDeclaredBy: null, paymentTermDeclaredAt: null, paymentTermDecidedBy: null, paymentTermDecidedAt: null };

/**
 * Columns to store for the term entered. `before` is the stored record on update: a convention already given for the
 * same number of days is kept when nothing new is sent. A new number of days above 60 needs a new convention.
 */
export async function resolvePaymentTerm(
  tx: Tx, ctx: RequestContext, o: { entityType: "CUSTOMER" | "SUPPLIER"; entityId: string; input: PaymentTermInput; before?: TermState & { paymentTermDeclaredBy: string | null; paymentTermDeclaredAt: Date | null; paymentTermDecidedBy: string | null; paymentTermDecidedAt: Date | null } | null },
) {
  const { input, before } = o;
  const days = input.paymentTermDays;
  // 120 days at most, or the term of the sector decree declared by the company (art. 78-2 al. 2 and 6).
  const { maxConventionDays, sectorMaxDays } = await paymentLawSetting(tx, ctx.tenantId);
  if (days > maxConventionDays) {
    throw new ActionError("VALIDATION", "errors.validation", { paymentTermDays: [sectorMaxDays ? "errors.payment_term_sector_max" : "errors.payment_term_max"] });
  }
  if (days <= LEGAL_TERM_DAYS) return { paymentTermDays: days, ...legal };
  const keep = before && before.paymentTermDays === days && before.paymentTermMode !== "LEGAL" && !input.conventionFile
    && (!input.paymentTermMode || input.paymentTermMode === before.paymentTermMode);
  if (keep) {
    return {
      paymentTermDays: days, paymentTermMode: before.paymentTermMode, paymentTermStatus: before.paymentTermStatus, paymentTermAttachmentId: before.paymentTermAttachmentId,
      paymentTermDeclaredBy: before.paymentTermDeclaredBy, paymentTermDeclaredAt: before.paymentTermDeclaredAt, paymentTermDecidedBy: before.paymentTermDecidedBy, paymentTermDecidedAt: before.paymentTermDecidedAt,
    };
  }
  if (!input.paymentTermMode) throw new ActionError("VALIDATION", "errors.validation", { paymentTermMode: ["errors.payment_term_convention_required"] });
  const now = new Date();
  if (input.paymentTermMode === "DECLARED") {
    if (!input.acceptResponsibility) throw new ActionError("VALIDATION", "errors.validation", { acceptResponsibility: ["errors.payment_term_responsibility_required"] });
    return { paymentTermDays: days, ...legal, paymentTermMode: "DECLARED" as const, paymentTermStatus: "VALIDATED" as const, paymentTermDeclaredBy: ctx.membershipId, paymentTermDeclaredAt: now };
  }
  if (!input.conventionFile) throw new ActionError("VALIDATION", "errors.validation", { conventionFile: ["errors.payment_term_document_required"] });
  const a = await saveAttachment(tx, ctx, { entityType: o.entityType, entityId: o.entityId, file: input.conventionFile, field: "conventionFile" });
  return { paymentTermDays: days, ...legal, paymentTermMode: "DOCUMENT" as const, paymentTermStatus: "PENDING" as const, paymentTermAttachmentId: a.id, paymentTermDeclaredBy: ctx.membershipId, paymentTermDeclaredAt: now };
}

/** Decision on a scanned convention waiting for verification. */
export function decision(state: TermState, verdict: "VALIDATED" | "REJECTED", ctx: RequestContext) {
  if (state.paymentTermMode !== "DOCUMENT" || state.paymentTermStatus !== "PENDING") throw new ActionError("CONFLICT", "errors.payment_term_nothing_to_decide");
  return { paymentTermStatus: verdict, paymentTermDecidedBy: ctx.membershipId, paymentTermDecidedAt: new Date() };
}

export const decideInput = z.object({ id: z.uuid(), verdict: z.enum(["VALIDATED", "REJECTED"]) });

/** What the record page shows about the term. */
export type TermView = {
  days: number; effectiveDays: number; mode: TermState["paymentTermMode"]; status: TermState["paymentTermStatus"]; attachmentId: string | null;
  declaredBy: string | null; declaredAt: Date | null; decidedBy: string | null; decidedAt: Date | null;
};
export async function termView(tx: Tx, tenantId: string, c: TermState & { paymentTermDeclaredBy: string | null; paymentTermDeclaredAt: Date | null; paymentTermDecidedBy: string | null; paymentTermDecidedAt: Date | null }): Promise<TermView> {
  const ids = [c.paymentTermDeclaredBy, c.paymentTermDecidedBy].filter((x): x is string => Boolean(x));
  const names = new Map((ids.length ? await tx.membership.findMany({ where: { tenantId, id: { in: ids } }, select: { id: true, user: { select: { name: true, email: true } } } }) : []).map((m) => [m.id, m.user.name || m.user.email]));
  return {
    days: c.paymentTermDays, effectiveDays: effectiveTermDays(c), mode: c.paymentTermMode, status: c.paymentTermStatus, attachmentId: c.paymentTermAttachmentId,
    declaredBy: c.paymentTermDeclaredBy ? names.get(c.paymentTermDeclaredBy) ?? null : null, declaredAt: c.paymentTermDeclaredAt,
    decidedBy: c.paymentTermDecidedBy ? names.get(c.paymentTermDecidedBy) ?? null : null, decidedAt: c.paymentTermDecidedAt,
  };
}
