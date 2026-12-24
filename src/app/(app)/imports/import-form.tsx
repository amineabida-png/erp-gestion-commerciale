"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { CheckCircle2, Download, FileWarning } from "lucide-react";
import { decodeFieldMessage } from "@/platform/actions/field-message";
import type { ActionResult } from "@/platform/actions/errors";
import type { ImportReport } from "@/modules/imports/specs";
import { importDataAction, previewImportAction } from "@/modules/imports/actions";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { toast } from "@/components/ui/toast";

type Col = { field: string; header: string; required: boolean };

export function ImportForm({ types, columns }: { types: string[]; columns: Record<string, Col[]> }) {
  const t = useTranslations("imports");
  const tAll = useTranslations();
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const [type, setType] = useState(types[0]);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"preview" | "import" | null>(null);
  const msg = (m: string) => { const d = decodeFieldMessage(m); return tAll(d.key as never, d.params as never); };
  const header = (field: string | null) => (field ? columns[type]?.find((c) => c.field === field)?.header ?? field : "—");

  async function send(kind: "preview" | "import") {
    if (!form.current) return;
    setBusy(kind); setError(null);
    const res: ActionResult<ImportReport> = await (kind === "preview" ? previewImportAction : importDataAction)(new FormData(form.current));
    setBusy(null);
    if (!res.ok) {
      setReport(null);
      const cols = res.error.fieldErrors?.columns;
      const file = res.error.fieldErrors?.file?.[0];
      setError(`${msg(file ?? res.error.messageKey)}${cols?.length ? ` ${cols.join(", ")}` : ""}`);
      return;
    }
    setReport(res.data);
    if (kind === "import" && res.data.imported > 0) {
      toast.success(t("done", { count: res.data.imported }));
      router.refresh();
    }
  }

  const ready = report && report.issues.length === 0 && report.valid > 0 && report.imported === 0;
  return (
    <div className="space-y-4">
      <Card>
        <form ref={form} className="grid gap-4 p-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); void send("preview"); }} onChange={() => setReport(null)}>
          <label className="flex flex-col gap-1 text-sm font-medium">{t("type")}
            <select name="type" value={type} onChange={(e) => setType(e.target.value)} className="rounded-md border border-input bg-surface px-3 py-2 font-normal">
              {types.map((x) => <option key={x} value={x}>{t(`type_${x}`)}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium">{t("file")}
            <input name="file" type="file" required accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="text-sm font-normal" />
            <span className="font-normal text-muted">{t("fileHelp")}</span>
          </label>
          <div className="sm:col-span-2">
            <p className="mb-1 text-sm font-medium">{t("columns")}</p>
            <ul className="flex flex-wrap gap-1.5 text-xs">
              {columns[type]?.map((c) => <li key={c.field} className={`rounded border px-2 py-0.5 ${c.required ? "border-accent font-semibold" : "border-border text-muted"}`}>{c.header}{c.required ? " *" : ""}</li>)}
            </ul>
            <p className="mt-1 text-xs text-muted">{t("columnsHelp")}</p>
          </div>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <a href={`/imports/template?type=${type}`} className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-2 text-sm hover:bg-surface-2"><Download className="h-4 w-4" aria-hidden />{t("template")}</a>
            <Button type="submit" disabled={busy !== null}>{busy === "preview" ? t("checking") : t("check")}</Button>
          </div>
        </form>
      </Card>
      {error ? <p role="alert" className="rounded-md border border-danger/40 bg-danger-subtle p-3 text-sm text-danger">{error}</p> : null}
      {report ? (
        <Card>
          <CardHeader title={report.imported > 0 ? t("doneTitle") : t("reportTitle")}
            description={report.imported > 0 ? t("done", { count: report.imported }) : t("reportSummary", { total: report.total, valid: report.valid, errors: report.issues.length })} />
          <div className="space-y-3 px-4 pb-4 text-sm">
            {report.unknownHeaders.length ? <p className="text-warning">{t("unknownHeaders", { list: report.unknownHeaders.join(", ") })}</p> : null}
            {report.issues.length === 0 ? (
              <p className="flex items-center gap-2 text-success"><CheckCircle2 className="h-4 w-4" aria-hidden />{report.imported > 0 ? t("savedAll") : t("noError")}</p>
            ) : (
              <>
                <p className="flex items-center gap-2 text-danger"><FileWarning className="h-4 w-4" aria-hidden />{t("nothingSaved")}</p>
                <div className="overflow-x-auto">
                  <Table>
                    <thead><Tr><Th>{t("row")}</Th><Th>{t("column")}</Th><Th>{t("problem")}</Th></Tr></thead>
                    <tbody>{report.issues.map((x, i) => <Tr key={i}><Td className="tabular-nums">{x.row}</Td><Td>{header(x.field)}</Td><Td>{msg(x.messageKey)}</Td></Tr>)}</tbody>
                  </Table>
                </div>
              </>
            )}
            {ready ? <Button onClick={() => void send("import")} disabled={busy !== null}>{busy === "import" ? t("importing") : t("import", { count: report.valid })}</Button> : null}
          </div>
        </Card>
      ) : null}
    </div>
  );
}
