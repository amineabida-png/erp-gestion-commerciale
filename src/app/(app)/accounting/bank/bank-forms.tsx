"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Upload } from "lucide-react";
import { autoMatchStatementAction, importBankStatementAction, matchBankLineAction, unmatchBankLineAction } from "@/modules/accounting/actions";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/form-field";
import { toast } from "@/components/ui/toast";

const MAX = 1_000_000;

export function ImportStatementForm() {
  const t = useTranslations("accounting");
  const tr = useTranslations();
  const router = useRouter();
  const file = useRef<HTMLInputElement>(null);
  const [endBalance, setEndBalance] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  function submit() {
    setError(null);
    const f = file.current?.files?.[0];
    if (!f) return setError(t("statementPickFile"));
    if (f.size > MAX) return setError(tr("errors.bank_csv_too_big"));
    start(async () => {
      // Les banques exportent en UTF-8 ou en Windows-1252 : on essaie UTF-8, puis Windows-1252 si des caractères sont invalides.
      const buf = await f.arrayBuffer();
      let content = new TextDecoder("utf-8").decode(buf);
      if (content.includes("\uFFFD")) content = new TextDecoder("windows-1252").decode(buf);
      const res = await importBankStatementAction({ fileName: f.name, content, endBalance });
      if (!res.ok) return setError(tr.has(res.error.messageKey) ? tr(res.error.messageKey) : tr("errors.generic"));
      toast.success(t("statementImported", { lines: res.data.lines, matched: res.data.matched }));
      router.push(`/accounting/bank/${res.data.id}`);
    });
  }
  return (
    <Card className="mb-4 p-4">
      <p className="mb-3 text-sm font-medium">{t("importStatement")}</p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-sm">{t("statementFile")}<Input ref={file} type="file" accept=".csv,.txt,text/csv,text/plain" /></label>
        <label className="grid gap-1 text-sm">{t("statementEndBalance")}<Input value={endBalance} onChange={(e) => setEndBalance(e.target.value)} inputMode="decimal" dir="ltr" className="w-40" /></label>
        <Button type="button" loading={pending} onClick={submit}><Upload className="h-4 w-4" aria-hidden />{t("import")}</Button>
      </div>
      {error ? <p role="alert" className="mt-3 rounded-md bg-danger-subtle px-3 py-2 text-sm text-danger">{error}</p> : null}
      <p className="mt-3 text-xs text-muted">{t("statementHelp")}</p>
    </Card>
  );
}

type Book = { id: string; label: string };
function useRun() {
  const tr = useTranslations();
  const router = useRouter();
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ ok: true } | { ok: false; error: { messageKey: string } }>, ok: string) => start(async () => {
    const res = await fn();
    if (!res.ok) { toast.error(tr.has(res.error.messageKey) ? tr(res.error.messageKey) : tr("errors.generic")); return; }
    toast.success(ok); router.refresh();
  });
  return { pending, run };
}

/** Pointage manuel d'une ligne du relevé avec une écriture 5141 de même montant. */
export function MatchLine({ bankLineId, candidates }: { bankLineId: string; candidates: Book[] }) {
  const t = useTranslations("accounting");
  const [choice, setChoice] = useState("");
  const { pending, run } = useRun();
  if (!candidates.length) return <span className="text-xs text-muted">{t("noCandidate")}</span>;
  return (
    <span className="flex flex-wrap items-center gap-1">
      <Select value={choice} onChange={(e) => setChoice(e.target.value)} aria-label={t("matchWith")} className="h-8 max-w-64 text-xs">
        <option value="">{t("matchWith")}</option>
        {candidates.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
      </Select>
      <Button size="sm" variant="secondary" disabled={!choice} loading={pending} onClick={() => run(() => matchBankLineAction({ bankLineId, journalLineId: choice }), t("matched"))}>{t("match")}</Button>
    </span>
  );
}

export function UnmatchLine({ bankLineId }: { bankLineId: string }) {
  const t = useTranslations("accounting");
  const { pending, run } = useRun();
  return <Button size="sm" variant="ghost" loading={pending} onClick={() => run(() => unmatchBankLineAction({ bankLineId }), t("unmatched"))}>{t("unmatch")}</Button>;
}

export function AutoMatchButton({ id }: { id: string }) {
  const t = useTranslations("accounting");
  const tr = useTranslations();
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button variant="secondary" loading={pending} onClick={() => start(async () => {
      const res = await autoMatchStatementAction({ id });
      if (!res.ok) { toast.error(tr.has(res.error.messageKey) ? tr(res.error.messageKey) : tr("errors.generic")); return; }
      toast.success(t("autoMatched", { count: res.data.matched })); router.refresh();
    })}>{t("autoMatch")}</Button>
  );
}
