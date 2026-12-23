"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { fileVatReturnAction, updateVatSettingsAction } from "@/modules/accounting/actions";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/form-field";
import { ConfirmAction } from "@/components/ui/confirm-action";
import { toast } from "@/components/ui/toast";

type Settings = { regime: "MONTHLY" | "QUARTERLY"; basis: "ENCAISSEMENT" | "DEBIT"; prorata: string };

export function VatSettingsForm({ settings, canEdit }: { settings: Settings; canEdit: boolean }) {
  const t = useTranslations("accounting");
  const tr = useTranslations();
  const router = useRouter();
  const [s, setS] = useState(settings);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const save = () => start(async () => {
    setError(null);
    const res = await updateVatSettingsAction(s);
    if (!res.ok) { const k = res.error.fieldErrors?.prorata?.[0] ?? res.error.messageKey; setError(tr.has(k) ? tr(k) : tr("errors.generic")); return; }
    toast.success(t("vatSettingsSaved")); router.refresh();
  });
  return (
    <Card className="p-3 text-sm">
      <p className="mb-2 font-semibold">{t("vatSettings")}</p>
      <div className="grid grid-cols-2 gap-2">
        <label className="grid gap-1">{t("vatRegime")}
          <Select value={s.regime} disabled={!canEdit} onChange={(e) => setS({ ...s, regime: e.target.value as Settings["regime"] })}>
            <option value="MONTHLY">{t("regime_MONTHLY")}</option><option value="QUARTERLY">{t("regime_QUARTERLY")}</option>
          </Select>
        </label>
        <label className="grid gap-1">{t("vatBasis")}
          <Select value={s.basis} disabled={!canEdit} onChange={(e) => setS({ ...s, basis: e.target.value as Settings["basis"] })}>
            <option value="ENCAISSEMENT">{t("basis_ENCAISSEMENT")}</option><option value="DEBIT">{t("basis_DEBIT")}</option>
          </Select>
        </label>
        <label className="grid gap-1">{t("vatProrata")}
          <Input value={s.prorata} disabled={!canEdit} onChange={(e) => setS({ ...s, prorata: e.target.value })} inputMode="decimal" dir="ltr" />
        </label>
        {canEdit ? <div className="flex items-end"><Button size="sm" variant="secondary" loading={pending} onClick={save}>{t("save")}</Button></div> : null}
      </div>
      {error ? <p role="alert" className="mt-2 text-danger">{error}</p> : null}
      <p className="mt-2 text-xs text-muted">{t("vatSettingsHelp")}</p>
    </Card>
  );
}

export function FileVatReturnButton({ year, period, label, due, credit }: { year: number; period: number; label: string; due: string; credit: string }) {
  const t = useTranslations("accounting");
  return (
    <ConfirmAction
      label={t("fileVat")} confirmLabel={t("fileVat")} title={t("fileVatTitle")}
      message={t("fileVatConfirm", { period: label, year, due, credit })}
      action={fileVatReturnAction} payload={{ year, period }} successMessage={t("vatFiledDone")}
    />
  );
}
