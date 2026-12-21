import { platformDb } from "./db";
import { Prisma } from "@/generated/prisma/client";
import { DEFAULT_GRACE_DAYS, effectiveTenantStatus, type EffectiveStatus } from "@/platform/tenancy/status";

const TZ = "Africa/Casablanca";
const Decimal = Prisma.Decimal;
type Decimal = Prisma.Decimal;

export type PlatformStats = {
  tenantsByStatus: Record<EffectiveStatus, number>;
  mrrHt: Decimal;
  activeUsers30d: number;
  invoicedThisMonthTtc: Decimal;
  collectedThisMonth: Decimal;
  overdueTtc: Decimal;
  signupsByMonth: { month: string; count: number }[];
};

/** "YYYY-MM" of a date in Casablanca time. */
function casablancaMonth(d: Date): string {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit" }).formatToParts(d);
  return `${p.find((x) => x.type === "year")!.value}-${p.find((x) => x.type === "month")!.value}`;
}

/** The 12 months ending with the month of `now` (Casablanca), missing months at 0. */
export function signupSeries(rows: { month: string; count: number }[], now: Date): { month: string; count: number }[] {
  const byMonth = new Map(rows.map((r) => [r.month, r.count]));
  const [y, m] = casablancaMonth(now).split("-").map(Number);
  return Array.from({ length: 12 }, (_, i) => {
    const d = new Date(Date.UTC(y, m - 1 - (11 - i), 1));
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
    return { month: key, count: byMonth.get(key) ?? 0 };
  });
}

/**
 * Platform dashboard figures as of `now`: only data that existed at `now` is counted, so a date before any data
 * gives zeros. Months are Casablanca calendar months. MRR = HT price of the plans of companies effectively ACTIVE.
 */
export async function getPlatformStats(now: Date): Promise<PlatformStats> {
  const settings = await platformDb.platformSetting.findUnique({ where: { id: 1 }, select: { graceDays: true } });
  const graceDays = settings?.graceDays ?? DEFAULT_GRACE_DAYS;

  const tenants = await platformDb.$queryRaw<{ status: EffectiveStatus; trial_ends_at: Date | null; price: Prisma.Decimal; oldest_due: Date | null }[]>`
    SELECT t.status::text AS status, t.trial_ends_at, p.price_monthly_mad AS price,
           (SELECT min(i.due_at) FROM subscription_invoice i
             WHERE i.tenant_id = t.id AND i.kind = 'INVOICE' AND i.status = 'ISSUED' AND i.issued_at <= ${now}) AS oldest_due
    FROM tenant t JOIN plan p ON p.id = t.plan_id
    WHERE t.created_at <= ${now}`;
  const tenantsByStatus: Record<EffectiveStatus, number> = { TRIAL: 0, ACTIVE: 0, READ_ONLY: 0, SUSPENDED: 0 };
  let mrrHt = new Decimal(0);
  for (const t of tenants) {
    const { status } = effectiveTenantStatus({ status: t.status, trialEndsAt: t.trial_ends_at, oldestUnpaidDueAt: t.oldest_due }, now, graceDays);
    tenantsByStatus[status] += 1;
    if (status === "ACTIVE") mrrHt = mrrHt.plus(t.price);
  }

  const [money] = await platformDb.$queryRaw<{ invoiced: Prisma.Decimal | null; collected: Prisma.Decimal | null; overdue: Prisma.Decimal | null; active_users: bigint }[]>`
    SELECT
      (SELECT sum(amount_ttc) FROM subscription_invoice
        WHERE issued_at <= ${now}
          AND date_trunc('month', issued_at AT TIME ZONE ${TZ}) = date_trunc('month', ${now}::timestamptz AT TIME ZONE ${TZ})) AS invoiced,
      (SELECT sum(amount) FROM subscription_payment
        WHERE status = 'VALIDATED' AND decided_at <= ${now}
          AND date_trunc('month', decided_at AT TIME ZONE ${TZ}) = date_trunc('month', ${now}::timestamptz AT TIME ZONE ${TZ})) AS collected,
      (SELECT sum(amount_ttc) FROM subscription_invoice
        WHERE kind = 'INVOICE' AND status = 'ISSUED' AND issued_at <= ${now} AND due_at < ${now}) AS overdue,
      (SELECT count(DISTINCT user_id) FROM session
        WHERE updated_at <= ${now} AND updated_at > ${now}::timestamptz - interval '30 days' AND support_grant_id IS NULL) AS active_users`;

  const signups = await platformDb.$queryRaw<{ month: string; count: bigint }[]>`
    SELECT to_char(created_at AT TIME ZONE ${TZ}, 'YYYY-MM') AS month, count(*) AS count
    FROM tenant
    WHERE created_at <= ${now} AND created_at > ${now}::timestamptz - interval '13 months'
    GROUP BY 1`;

  return {
    tenantsByStatus,
    mrrHt,
    activeUsers30d: Number(money.active_users),
    invoicedThisMonthTtc: new Decimal(money.invoiced ?? 0),
    collectedThisMonth: new Decimal(money.collected ?? 0),
    overdueTtc: new Decimal(money.overdue ?? 0),
    signupsByMonth: signupSeries(signups.map((s) => ({ month: s.month, count: Number(s.count) })), now),
  };
}
