"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { letterLinesAction, autoLetterAction, unletterAction } from "@/modules/accounting/actions";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { toast } from "@/components/ui/toast";

type Line = { id: string; date: string; number: string; label: string; debit: string; credit: string; debitLabel: string; creditLabel: string; third: string | null; thirdId: string | null; lettering: string | null; letteringId: string | null };

export function LetteringTable({ lines, canEdit }: { lines: Line[]; canEdit: boolean }) {
  const t = useTranslations("accounting");
  const tr = useTranslations();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const sel = lines.filter((l) => picked.has(l.id));
  const diff = sel.reduce((s, l) => s + Math.round(Number(l.debit) * 100) - Math.round(Number(l.credit) * 100), 0);
  const sameThird = sel.length > 0 && sel.every((l) => l.thirdId && l.thirdId === sel[0].thirdId);
  const toggle = (id: string) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const run = (fn: () => Promise<{ ok: boolean; error?: { messageKey: string } }>, ok: string) => start(async () => {
    const res = await fn();
    if (!res.ok) { toast.error(res.error && tr.has(res.error.messageKey) ? tr(res.error.messageKey) : tr("errors.generic")); return; }
    toast.success(ok); setPicked(new Set()); router.refresh();
  });
  return (
    <Card className="overflow-x-auto">
      {canEdit ? (
        <div className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-2 text-sm">
          <span role="status">{t("letteringSelection", { count: sel.length, diff: (diff / 100).toFixed(2) })}</span>
          <Button size="sm" loading={pending} disabled={sel.length < 2 || diff !== 0 || !sameThird} onClick={() => run(() => letterLinesAction({ lineIds: [...picked] }), t("lettered"))}>{t("letterSelected")}</Button>
          {sel.length > 0 && !sameThird ? <span className="text-danger">{tr("errors.lettering_same_third")}</span> : null}
        </div>
      ) : null}
      <Table>
        <thead><Tr>{canEdit ? <Th className="w-10"><span className="sr-only">{t("select")}</span></Th> : null}<Th>{t("date")}</Th><Th>{t("piece")}</Th><Th>{t("thirdParty")}</Th><Th>{t("lineLabel")}</Th><Th className="text-end">{t("debit")}</Th><Th className="text-end">{t("credit")}</Th><Th>{t("letteringCode")}</Th></Tr></thead>
        <tbody>
          {lines.map((l) => (
            <Tr key={l.id}>
              {canEdit ? <Td>{l.lettering ? null : <input type="checkbox" className="h-4 w-4 accent-[var(--color-accent)]" checked={picked.has(l.id)} onChange={() => toggle(l.id)} aria-label={t("selectLine", { number: l.number })} />}</Td> : null}
              <Td dir="ltr" className="whitespace-nowrap">{l.date}</Td>
              <Td className="font-mono whitespace-nowrap" dir="ltr">{l.number}</Td>
              <Td>{l.third ?? ""}</Td>
              <Td>{l.label}</Td>
              <Td className="text-end tabular-nums" dir="ltr">{l.debitLabel}</Td>
              <Td className="text-end tabular-nums" dir="ltr">{l.creditLabel}</Td>
              <Td className="whitespace-nowrap">
                {l.lettering ? <span className="font-mono">{l.lettering}</span> : null}
                {l.letteringId && canEdit ? <Button variant="ghost" size="sm" className="ms-2" disabled={pending} onClick={() => run(() => unletterAction({ id: l.letteringId }), t("unlettered"))}>{t("unletter")}</Button> : null}
              </Td>
            </Tr>
          ))}
        </tbody>
      </Table>
    </Card>
  );
}

export function AutoLetterButton({ account }: { account: string }) {
  const t = useTranslations("accounting");
  const tr = useTranslations();
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button variant="secondary" loading={pending} onClick={() => start(async () => {
      const res = await autoLetterAction({ account });
      if (!res.ok) { toast.error(tr.has(res.error.messageKey) ? tr(res.error.messageKey) : tr("errors.generic")); return; }
      toast.success(t("autoLettered", { count: res.data.count }));
      router.refresh();
    })}>{t("autoLetter")}</Button>
  );
}
