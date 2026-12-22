"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import Decimal from "decimal.js";
import { ActionForm } from "@/components/ui/action-form";
import { Checkbox, FormField, Input, Select, Textarea } from "@/components/ui/form-field";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { formatMoney } from "@/platform/i18n/format";
import type { Locale } from "@/platform/i18n/config";
import { normalizeAmount } from "@/lib/money";
import { cashStamp } from "@/modules/sales/payments/stamp";
import { createPaymentAction } from "@/modules/sales/payments/actions";

type Invoice = { id: string; number: string | null; date: Date | string; totalTtc: string; remaining: string };
const METHODS = ["ESPECES", "CHEQUE", "EFFET", "VIREMENT", "CARTE"] as const;
const parse = (v: string) => { const n = normalizeAmount(v); return /^\d{1,12}(\.\d{1,2})?$/.test(n) ? new Decimal(n) : null; };

export function PaymentForm({ customerId, customerKind, invoices, preselected, stamp, stampExempt, cashLimit, sessions, cashEnabled, today }: {
  customerId: string; customerKind: "COMPANY" | "INDIVIDUAL"; invoices: Invoice[]; preselected: string | null;
  stamp: { ratePercent: string; status: string } | null; stampExempt: boolean; cashLimit: string;
  sessions: { id: string; label: string }[]; cashEnabled: boolean; today: string;
}) {
  const t = useTranslations("payments");
  const locale = useLocale() as Locale;
  const router = useRouter();
  const [method, setMethod] = useState<(typeof METHODS)[number]>("ESPECES");
  const [alloc, setAlloc] = useState<Record<string, string>>(() => (preselected && invoices.some((i) => i.id === preselected) ? { [preselected]: invoices.find((i) => i.id === preselected)!.remaining } : {}));
  const total = useMemo(() => Object.values(alloc).reduce((a, v) => a.plus(parse(v) ?? 0), new Decimal(0)), [alloc]);
  const cash = method === "ESPECES";
  const stampAmount = cash && stamp ? cashStamp(total, stamp.ratePercent) : "0.00";
  const overLimit = cash && customerKind === "COMPANY" && invoices.some((i) => (parse(alloc[i.id] ?? "")?.gt(0) ?? false) && new Decimal(i.totalTtc).gte(cashLimit));

  if (invoices.length === 0) return <Card><CardBody><p className="text-sm text-muted">{t("noOpenInvoice")}</p></CardBody></Card>;
  return (
    <ActionForm
      action={createPaymentAction} submitLabel={t("record")} successMessage={t("recorded")} booleans={["acknowledgeCashLimit"]}
      transform={(o) => {
        const allocations = invoices.flatMap((i) => { const v = parse(alloc[i.id] ?? ""); return v && v.gt(0) ? [{ invoiceId: i.id, amount: v.toFixed(2) }] : []; });
        return { ...o, customerId, method, amount: total.toFixed(2), allocations };
      }}
      onSuccess={(d) => router.push(`/sales/payments/${d.id}`)}
    >
      {(errors) => (
        <div className="space-y-4">
          <Card className="overflow-x-auto">
            <CardHeader title={t("invoicesToSettle")} description={t("invoicesHelp")} />
            <Table>
              <thead><Tr><Th>{t("invoice")}</Th><Th className="text-end">{t("totalTtc")}</Th><Th className="text-end">{t("remaining")}</Th><Th className="text-end">{t("amountToApply")}</Th><Th><span className="sr-only">{t("settleAll")}</span></Th></Tr></thead>
              <tbody>
                {invoices.map((i) => (
                  <Tr key={i.id}>
                    <Td dir="ltr" className="font-medium">{i.number}</Td>
                    <Td className="text-end tabular-nums" dir="ltr">{formatMoney(i.totalTtc, locale)}</Td>
                    <Td className="text-end tabular-nums" dir="ltr">{formatMoney(i.remaining, locale)}</Td>
                    <Td className="text-end">
                      <Input aria-label={t("amountFor", { number: i.number ?? "" })} inputMode="decimal" dir="ltr" className="ms-auto w-36 text-end"
                        value={alloc[i.id] ?? ""} onChange={(e) => setAlloc((a) => ({ ...a, [i.id]: e.target.value }))} placeholder="0,00" />
                    </Td>
                    <Td><Button type="button" size="sm" variant="ghost" onClick={() => setAlloc((a) => ({ ...a, [i.id]: i.remaining }))}>{t("settleAll")}</Button></Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
            {errors.allocations ? <p role="alert" className="px-4 pb-3 text-sm text-danger">{errors.allocations.join(" ")}</p> : null}
          </Card>

          <Card>
            <CardBody>
              <div className="grid gap-4 md:grid-cols-3">
                <FormField id="date" label={t("date")} errors={errors.date} required>{(p) => <Input {...p} name="date" type="date" max={today} defaultValue={today} dir="ltr" />}</FormField>
                <FormField id="method" label={t("method")} errors={errors.method} required>
                  {(p) => <Select {...p} name="method" value={method} onChange={(e) => setMethod(e.target.value as typeof method)}>{METHODS.map((m) => <option key={m} value={m}>{t(`method_${m}`)}</option>)}</Select>}
                </FormField>
                {cash ? (
                  <FormField id="cashSessionId" label={t("cashSession")} help={sessions.length ? undefined : cashEnabled ? t("noOpenSession") : t("cashModuleOff")} errors={errors.cashSessionId} required>
                    {(p) => <Select {...p} name="cashSessionId" defaultValue={sessions[0]?.id ?? ""}>{sessions.length ? null : <option value="">—</option>}{sessions.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</Select>}
                  </FormField>
                ) : (
                  <FormField id="reference" label={t(`reference_${method}`)} errors={errors.reference} required={method !== "CARTE"}>{(p) => <Input {...p} name="reference" maxLength={100} dir="ltr" />}</FormField>
                )}
                {method === "CHEQUE" || method === "EFFET" ? (
                  <>
                    <FormField id="bankName" label={t("bankName")} errors={errors.bankName}>{(p) => <Input {...p} name="bankName" maxLength={100} />}</FormField>
                    <FormField id="dueDate" label={t("dueDate")} help={t("dueDateHelp")} errors={errors.dueDate}>{(p) => <Input {...p} name="dueDate" type="date" dir="ltr" />}</FormField>
                  </>
                ) : null}
                <div className="md:col-span-3">
                  <FormField id="notes" label={t("notes")} errors={errors.notes}>{(p) => <Textarea {...p} name="notes" rows={2} maxLength={500} />}</FormField>
                </div>
              </div>
              {overLimit ? (
                <div className="mt-4 rounded-md border border-warning/40 bg-warning-subtle p-3 text-sm text-warning" role="note">
                  <p className="mb-2">{t("cashLimitWarning", { limit: formatMoney(cashLimit, locale) })}</p>
                  <Checkbox name="acknowledgeCashLimit" value="true" label={t("cashLimitAck")} />
                  {errors.acknowledgeCashLimit ? <p className="mt-1 text-danger">{errors.acknowledgeCashLimit.join(" ")}</p> : null}
                </div>
              ) : null}
              <dl className="ms-auto mt-4 grid max-w-sm grid-cols-2 gap-x-6 gap-y-1 border-t border-border pt-3 text-sm tabular-nums">
                <dt className="text-muted">{t("amount")}</dt><dd className="text-end" dir="ltr">{formatMoney(total.toFixed(2), locale)}</dd>
                {cash ? (
                  <>
                    <dt className="text-muted">{stampExempt ? t("stampExempt") : stamp ? t("stampAt", { rate: Number(stamp.ratePercent).toLocaleString(locale) }) : t("stampMissing")}</dt>
                    <dd className="text-end" dir="ltr">{formatMoney(stampAmount, locale)}</dd>
                  </>
                ) : null}
                <dt className="font-semibold">{t("toCollect")}</dt><dd className="text-end font-semibold" dir="ltr">{formatMoney(total.plus(stampAmount).toFixed(2), locale)}</dd>
              </dl>
              {cash && stamp?.status === "UNVERIFIED" ? <p className="mt-2 text-end text-xs text-muted">{t("stampUnverified")}</p> : null}
            </CardBody>
          </Card>
        </div>
      )}
    </ActionForm>
  );
}
