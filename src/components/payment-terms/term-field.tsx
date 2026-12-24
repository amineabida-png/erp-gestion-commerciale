"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { FormField, Input } from "@/components/ui/form-field";
import type { FieldErrors } from "@/components/ui/action-form";

const LEGAL = 60;
const MAX = 120;

/**
 * Payment term (loi 69-21): free up to 60 days; from 61 to 120 days, a convention is required, either scanned and
 * attached (checked before it applies) or declared by the user, who takes responsibility for it.
 */
export function PaymentTermField({ errors, initialDays, current }: {
  errors: FieldErrors; initialDays: number;
  current?: { days: number; mode: "LEGAL" | "DOCUMENT" | "DECLARED" };
}) {
  const t = useTranslations("paymentTerms");
  const [days, setDays] = useState(String(initialDays));
  const [mode, setMode] = useState<"" | "DOCUMENT" | "DECLARED">("");
  const n = Number(days);
  const over = Number.isFinite(n) && n > LEGAL;
  const kept = current && current.mode !== "LEGAL" && current.days === n;
  return (
    <div className="space-y-3">
      <FormField id="paymentTermDays" label={t("days")} help={t("daysHelp")} errors={errors.paymentTermDays}>
        {(p) => <Input {...p} name="paymentTermDays" value={days} onChange={(e) => setDays(e.target.value)} dir="ltr" inputMode="numeric" />}
      </FormField>
      {over && n <= MAX ? (
        <fieldset className="space-y-2 rounded-md border border-warning/40 bg-warning-subtle p-3 text-sm">
          <legend className="px-1 font-medium">{t("conventionTitle")}</legend>
          <p className="text-muted">{kept ? t("conventionKept") : t("conventionHelp")}</p>
          <label className="flex items-start gap-2">
            <input type="radio" name="paymentTermMode" value="DOCUMENT" checked={mode === "DOCUMENT"} onChange={() => setMode("DOCUMENT")} className="mt-1" />
            <span>{t("modeDocument")}</span>
          </label>
          {mode === "DOCUMENT" ? (
            <FormField id="conventionFile" label={t("conventionFile")} help={t("conventionFileHelp")} errors={errors.conventionFile} required>
              {(p) => <input {...p} name="conventionFile" type="file" accept="application/pdf,image/png,image/jpeg" className="block w-full text-sm" />}
            </FormField>
          ) : null}
          <label className="flex items-start gap-2">
            <input type="radio" name="paymentTermMode" value="DECLARED" checked={mode === "DECLARED"} onChange={() => setMode("DECLARED")} className="mt-1" />
            <span>{t("modeDeclared")}</span>
          </label>
          {mode === "DECLARED" ? (
            <label className="flex items-start gap-2 ps-6">
              <input type="checkbox" name="acceptResponsibility" className="mt-1" aria-invalid={errors.acceptResponsibility ? true : undefined} />
              <span>{t("responsibility", { days: n })}</span>
            </label>
          ) : null}
          {errors.paymentTermMode ? <p role="alert" className="text-danger">{errors.paymentTermMode.join(" ")}</p> : null}
          {errors.acceptResponsibility ? <p role="alert" className="text-danger">{errors.acceptResponsibility.join(" ")}</p> : null}
        </fieldset>
      ) : null}
    </div>
  );
}
