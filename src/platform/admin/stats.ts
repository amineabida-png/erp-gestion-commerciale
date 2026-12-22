import { platformDb } from "./db";
import { Prisma } from "@/generated/prisma/client";
import { effectiveTenantStatus, type EffectiveStatus } from "@/platform/tenancy/status";

const TZ = "Africa/Casablanca";
const Decimal = Prisma.Decimal;
type Decimal = Prisma.Decimal;

export type PlatformStats = {
  tenantsByStatus: Record<EffectiveStatus, number>;
  /** Monthly-equivalent revenue HT of the companies effectively ACTIVE (yearly price / 12, lifetime not counted). */
  mrrHt: Decimal;
  activeUsers30d: number;
  /** Vouchers marked paid during the current month (Casablanca). */
  collectedThisMonth: Decimal;
  /** Vouchers still waiting for their payment. */
  pendingVouchers: Decimal;
  lifetime: { sold: number; max: number | null };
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
 * gives zeros. Months are Casablanca calendar months.
 */
export async function getPlatformStats(now: Date): Promise<PlatformStats> {
  const tenants = await platformDb.$queryRaw<{ status: EffectiveStatus; trial_ends_at: Date | null; price: Prisma.Decimal; period: string }[]>`
    SELECT t.status::text AS status, t.trial_ends_at, p.price_mad AS price, p.period::text AS period
    FROM tenant t JOIN plan p ON p.id = t.plan_id
    WHERE t.created_at <= ${now}`;
  const tenantsByStatus: Record<EffectiveStatus, number> = { TRIAL: 0, ACTIVE: 0, READ_ONLY: 0, SUSPENDED: 0 };
  let mrrHt = new Decimal(0);
  for (const t of tenants) {
    const { status } = effectiveTenantStatus({ status: t.status, trialEndsAt: t.trial_ends_at }, now);
    tenantsByStatus[status] += 1;
    if (status !== "ACTIVE") continue;
    if (t.period === "MONTH") mrrHt = mrrHt.plus(t.price);
    else if (t.period === "YEAR") mrrHt = mrrHt.plus(new Decimal(t.price).div(12));
  }
  mrrHt = mrrHt.toDecimalPlaces(2);

  const [money] = await platformDb.$queryRaw<{ collected: Prisma.Decimal | null; pending: Prisma.Decimal | null; lifetime_sold: bigint; lifetime_max: number | null; active_users: bigint }[]>`
    SELECT
      (SELECT sum(amount_mad) FROM payment_voucher
        WHERE status = 'PAID' AND paid_at <= ${now}
          AND date_trunc('month', paid_at AT TIME ZONE ${TZ}) = date_trunc('month', ${now}::timestamptz AT TIME ZONE ${TZ})) AS collected,
      (SELECT sum(amount_mad) FROM payment_voucher WHERE status = 'PENDING' AND created_at <= ${now}) AS pending,
      (SELECT count(*) FROM payment_voucher WHERE status = 'PAID' AND period = 'LIFETIME' AND paid_at <= ${now}) AS lifetime_sold,
      (SELECT max(max_subscriptions) FROM plan WHERE period = 'LIFETIME' AND active) AS lifetime_max,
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
    collectedThisMonth: new Decimal(money.collected ?? 0),
    pendingVouchers: new Decimal(money.pending ?? 0),
    lifetime: { sold: Number(money.lifetime_sold), max: money.lifetime_max },
    signupsByMonth: signupSeries(signups.map((s) => ({ month: s.month, count: Number(s.count) })), now),
  };
}
