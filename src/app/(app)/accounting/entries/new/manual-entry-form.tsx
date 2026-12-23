"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Plus, Trash2 } from "lucide-react";
import { createManualEntryAction } from "@/modules/accounting/actions";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/form-field";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { toast } from "@/components/ui/toast";

type Line = { key: number; account: string; label: string; debit: string; credit: string; thirdId: string };
type Party = { id: string; name: string; code: string };
const num = (v: string) => Number(v.replace(/\s/g, "").replace(",", ".")) || 0;
const cents = (v: string) => Math.round(num(v) * 100);

export function ManualEntryForm({ journals, today, accounts, customers, suppliers }: {
  journals: readonly string[]; today: string; accounts: { code: string; label: string }[]; customers: Party[]; suppliers: Party[];
}) {
  const t = useTranslations("accounting");
  const tr = useTranslations();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [journal, setJournal] = useState("OD");
  const [date, setDate] = useState(today);
  const [label, setLabel] = useState("");
  const [lines, setLines] = useState<Line[]>([{ key: 1, account: "", label: "", debit: "", credit: "", thirdId: "" }, { key: 2, account: "", label: "", debit: "", credit: "", thirdId: "" }]);
  const [errors, setErrors] = useState<Record<string, string[] | undefined>>({});
  const labels = useMemo(() => new Map(accounts.map((a) => [a.code, a.label])), [accounts]);
  const debit = lines.reduce((s, l) => s + cents(l.debit), 0), credit = lines.reduce((s, l) => s + cents(l.credit), 0);
  const set = (key: number, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const msg = (k?: string[]) => (k?.[0] ? (tr.has(k[0]) ? tr(k[0]) : tr("errors.generic")) : null);

  function submit() {
    setErrors({});
    start(async () => {
      const res = await createManualEntryAction({
        journal, date, label,
        lines: lines.map((l) => ({
          account: l.account.trim(), label: l.label, debit: l.debit, credit: l.credit,
          customerId: l.account.startsWith("342") ? l.thirdId : "", supplierId: l.account.startsWith("441") ? l.thirdId : "",
        })),
      });
      if (!res.ok) {
        setErrors(res.error.fieldErrors ?? {});
        toast.error(tr.has(res.error.messageKey) ? tr(res.error.messageKey) : tr("errors.generic"));
        return;
      }
      toast.success(t("entryCreated", { number: res.data.number }));
      router.push("/accounting");
    });
  }

  return (
    <Card className="p-4">
      <div className="mb-4 grid gap-3 sm:grid-cols-[12rem_10rem_1fr]">
        <label className="grid gap-1 text-sm font-medium">{t("journal")}
          <Select value={journal} onChange={(e) => setJournal(e.target.value)}>{journals.map((j) => <option key={j} value={j}>{j} — {t(`journal_${j}`)}</option>)}</Select>
        </label>
        <label className="grid gap-1 text-sm font-medium">{t("date")}
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} dir="ltr" required />
          {msg(errors.date) ? <span className="text-xs text-danger">{msg(errors.date)}</span> : null}
        </label>
        <label className="grid gap-1 text-sm font-medium">{t("entryLabel")}
          <Input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={200} required />
          {msg(errors.label) ? <span className="text-xs text-danger">{msg(errors.label)}</span> : null}
        </label>
      </div>
      <datalist id="ledger-accounts">{accounts.map((a) => <option key={a.code} value={a.code}>{a.label}</option>)}</datalist>
      <div className="overflow-x-auto">
        <Table>
          <thead><Tr><Th>{t("account")}</Th><Th>{t("lineLabel")}</Th><Th>{t("thirdParty")}</Th><Th className="text-end">{t("debit")}</Th><Th className="text-end">{t("credit")}</Th><Th /></Tr></thead>
          <tbody>
            {lines.map((l, i) => {
              const parties = l.account.startsWith("342") ? customers : l.account.startsWith("441") ? suppliers : null;
              const err = msg(errors[`lines.${i}.account`]) ?? msg(errors[`lines.${i}.debit`]) ?? msg(errors[`lines.${i}.customerId`]) ?? msg(errors[`lines.${i}.supplierId`]);
              return (
                <Tr key={l.key}>
                  <Td className="min-w-48">
                    <Input list="ledger-accounts" value={l.account} onChange={(e) => set(l.key, { account: e.target.value })} dir="ltr" inputMode="numeric" aria-label={t("account")} aria-invalid={!!err} />
                    <span className="mt-1 block text-xs text-muted">{labels.get(l.account.trim()) ?? ""}</span>
                    {err ? <span role="alert" className="block text-xs text-danger">{err}</span> : null}
                  </Td>
                  <Td className="min-w-48"><Input value={l.label} onChange={(e) => set(l.key, { label: e.target.value })} placeholder={label} maxLength={200} aria-label={t("lineLabel")} /></Td>
                  <Td className="min-w-44">
                    {parties ? (
                      <Select value={l.thirdId} onChange={(e) => set(l.key, { thirdId: e.target.value })} aria-label={t("thirdParty")}>
                        <option value="">—</option>
                        {parties.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.code})</option>)}
                      </Select>
                    ) : <span className="text-xs text-muted">—</span>}
                  </Td>
                  <Td className="w-36"><Input value={l.debit} onChange={(e) => set(l.key, { debit: e.target.value, credit: e.target.value ? "" : l.credit })} dir="ltr" inputMode="decimal" className="text-end" aria-label={t("debit")} /></Td>
                  <Td className="w-36"><Input value={l.credit} onChange={(e) => set(l.key, { credit: e.target.value, debit: e.target.value ? "" : l.debit })} dir="ltr" inputMode="decimal" className="text-end" aria-label={t("credit")} /></Td>
                  <Td className="w-10">
                    {lines.length > 2 ? <Button type="button" variant="ghost" size="sm" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} aria-label={t("removeLine")}><Trash2 className="h-4 w-4" aria-hidden /></Button> : null}
                  </Td>
                </Tr>
              );
            })}
          </tbody>
          <tfoot>
            <Tr>
              <Td colSpan={3} className="font-semibold">{t("totals")}</Td>
              <Td className="text-end font-semibold tabular-nums" dir="ltr">{(debit / 100).toFixed(2)}</Td>
              <Td className="text-end font-semibold tabular-nums" dir="ltr">{(credit / 100).toFixed(2)}</Td>
              <Td />
            </Tr>
          </tfoot>
        </Table>
      </div>
      <p className={`mt-2 text-sm ${debit === credit && debit > 0 ? "text-success" : "text-danger"}`} role="status">
        {debit === credit && debit > 0 ? t("balanced") : t("unbalancedBy", { amount: (Math.abs(debit - credit) / 100).toFixed(2) })}
      </p>
      {msg(errors.lines) ? <p role="alert" className="text-sm text-danger">{msg(errors.lines)}</p> : null}
      <div className="mt-4 flex flex-wrap gap-2">
        <Button type="button" variant="secondary" onClick={() => setLines((ls) => [...ls, { key: Math.max(...ls.map((x) => x.key)) + 1, account: "", label: "", debit: "", credit: "", thirdId: "" }])}>
          <Plus className="h-4 w-4" aria-hidden />{t("addLine")}
        </Button>
        <Button type="button" loading={pending} disabled={debit !== credit || debit === 0 || !label.trim()} onClick={submit}>{t("saveEntry")}</Button>
      </div>
      <p className="mt-4 text-xs text-muted">{t("entryImmutable")}</p>
    </Card>
  );
}
