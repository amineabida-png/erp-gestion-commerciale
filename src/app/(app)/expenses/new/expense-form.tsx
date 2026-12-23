"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import Decimal from "decimal.js";
import { ActionForm } from "@/components/ui/action-form";
import { Checkbox, FormField, Input, Select } from "@/components/ui/form-field";
import { Card, CardBody } from "@/components/ui/card";
import { formatMoney } from "@/platform/i18n/format";
import type { Locale } from "@/platform/i18n/config";
import { normalizeAmount } from "@/lib/money";
import { createExpenseAction } from "@/modules/expenses/actions";
import { EXPENSE_CATEGORIES, EXPENSE_CATEGORY_KEYS } from "@/modules/expenses/categories";

const METHODS = ["VIREMENT", "CHEQUE", "EFFET", "ESPECES", "CARTE"] as const;
type Options = { suppliers: { id: string; name: string }[]; vatRates: { code: string; label: Record<string, string>; ratePercent: string }[]; sessions: { id: string; registerCode: string }[] };

export function ExpenseForm({ options, today }: { options: Options; today: string }) {
  const t = useTranslations("expenses");
  const tp = useTranslations("payments");
  const ts = useTranslations("supplierPayments");
  const locale = useLocale() as Locale;
  const router = useRouter();
  const [method, setMethod] = useState<(typeof METHODS)[number]>("VIREMENT");
  const [category, setCategory] = useState<string>("");
  const [amountHt, setAmountHt] = useState("");
  const [vatCode, setVatCode] = useState(options.vatRates[0]?.code ?? "");
  const ht = /^\d{1,12}(\.\d{1,2})?$/.test(normalizeAmount(amountHt)) ? new Decimal(normalizeAmount(amountHt)) : null;
  const rate = options.vatRates.find((v) => v.code === vatCode)?.ratePercent ?? "0";
  const vat = ht ? ht.times(rate).dividedBy(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP) : null;
  const cash = method === "ESPECES";

  return (
    <ActionForm
      action={createExpenseAction} submitLabel={t("record")} successMessage={t("recorded")} booleans={["vatRecoverable", "acknowledgeCashLimit"]}
      transform={(o) => ({ ...o, method, category, amountHt, vatCode })}
      onSuccess={(d) => router.push(`/expenses/${d.id}`)}
    >
      {(errors) => (
        <Card>
          <CardBody className="space-y-4">
            <div className="grid gap-4 md:grid-cols-3">
              <FormField id="date" label={tp("date")} errors={errors.date} required>{(p) => <Input {...p} name="date" type="date" max={today} defaultValue={today} dir="ltr" />}</FormField>
              <FormField id="category" label={t("category")} help={category ? t("accountHelp", { account: EXPENSE_CATEGORIES[category as keyof typeof EXPENSE_CATEGORIES] }) : undefined} errors={errors.category} required>
                {(p) => (
                  <Select {...p} value={category} onChange={(e) => setCategory(e.target.value)}>
                    <option value="">{t("chooseCategory")}</option>
                    {EXPENSE_CATEGORY_KEYS.map((c) => <option key={c} value={c}>{t(`category_${c}`)}</option>)}
                  </Select>
                )}
              </FormField>
              <FormField id="label" label={t("label")} errors={errors.label} required>{(p) => <Input {...p} name="label" maxLength={200} />}</FormField>
              <FormField id="supplierId" label={t("supplier")} help={t("supplierHelp")} errors={errors.supplierId}>
                {(p) => (
                  <Select {...p} name="supplierId" defaultValue="">
                    <option value="">{t("noSupplier")}</option>
                    {options.suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </Select>
                )}
              </FormField>
              <FormField id="payee" label={t("payee")} help={t("payeeHelp")} errors={errors.payee}>{(p) => <Input {...p} name="payee" maxLength={200} />}</FormField>
              <span />
              <FormField id="amountHt" label={t("amountHt")} errors={errors.amountHt} required>{(p) => <Input {...p} value={amountHt} onChange={(e) => setAmountHt(e.target.value)} inputMode="decimal" dir="ltr" />}</FormField>
              <FormField id="vatCode" label={t("vatRate")} errors={errors.vatCode} required>
                {(p) => <Select {...p} value={vatCode} onChange={(e) => setVatCode(e.target.value)}>{options.vatRates.map((v) => <option key={v.code} value={v.code}>{v.label[locale] ?? v.label.fr ?? v.code}</option>)}</Select>}
              </FormField>
              <div className="self-end pb-2"><Checkbox name="vatRecoverable" value="true" defaultChecked label={t("vatRecoverable")} /></div>
              <FormField id="method" label={tp("method")} errors={errors.method} required>
                {(p) => <Select {...p} value={method} onChange={(e) => setMethod(e.target.value as typeof method)}>{METHODS.map((m) => <option key={m} value={m}>{tp(`method_${m}`)}</option>)}</Select>}
              </FormField>
              {cash ? (
                <FormField id="cashSessionId" label={tp("cashSession")} help={options.sessions.length ? undefined : tp("noOpenSession")} errors={errors.cashSessionId} required>
                  {(p) => <Select {...p} name="cashSessionId" defaultValue={options.sessions[0]?.id ?? ""}>{options.sessions.length ? null : <option value="">—</option>}{options.sessions.map((s) => <option key={s.id} value={s.id}>{s.registerCode}</option>)}</Select>}
                </FormField>
              ) : (
                <FormField id="reference" label={ts(`reference_${method}`)} errors={errors.reference}>{(p) => <Input {...p} name="reference" maxLength={100} dir="ltr" />}</FormField>
              )}
            </div>
            {cash ? (
              <div className="rounded-md border border-warning/40 bg-warning-subtle p-3 text-sm text-warning" role="note">
                <p className="mb-2">{ts("cashLimitWarning")}</p>
                <Checkbox name="acknowledgeCashLimit" value="true" label={ts("cashLimitAck")} />
                {errors.acknowledgeCashLimit ? <p className="mt-1 text-danger">{errors.acknowledgeCashLimit.join(" ")}</p> : null}
              </div>
            ) : null}
            <dl className="ms-auto grid max-w-sm grid-cols-2 gap-x-6 gap-y-1 border-t border-border pt-3 text-sm tabular-nums">
              <dt className="text-muted">{t("amountHt")}</dt><dd className="text-end" dir="ltr">{ht ? formatMoney(ht.toFixed(2), locale) : "—"}</dd>
              <dt className="text-muted">{t("vatAmount")}</dt><dd className="text-end" dir="ltr">{vat ? formatMoney(vat.toFixed(2), locale) : "—"}</dd>
              <dt className="font-semibold">{t("totalTtc")}</dt><dd className="text-end font-semibold" dir="ltr">{ht && vat ? formatMoney(ht.plus(vat).toFixed(2), locale) : "—"}</dd>
            </dl>
          </CardBody>
        </Card>
      )}
    </ActionForm>
  );
}
