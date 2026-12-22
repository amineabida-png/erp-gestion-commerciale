"use client";

import { decodeFieldMessage } from "@/platform/actions/field-message";
import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import type { ActionResult } from "@/platform/actions/errors";
import { toast } from "./toast";
import { Button } from "./button";

export type FieldErrors = Record<string, string[] | undefined>;

/** Converts FormData to a plain object: repeated names become arrays, "on" checkboxes become true. */
export function formToObject(fd: FormData, arrays: string[] = [], booleans: string[] = []) {
  const out: Record<string, unknown> = {};
  for (const name of new Set(fd.keys())) {
    const all = fd.getAll(name).map((v) => (typeof v === "string" ? v : v));
    out[name] = arrays.includes(name) ? all : all[0];
  }
  for (const a of arrays) out[a] ??= [];
  for (const b of booleans) out[b] = fd.get(b) === "on" || fd.get(b) === "true";
  return out;
}

export function ActionForm<O>({
  action, children, submitLabel, successMessage, onSuccess, arrays, booleans, transform, className, submitVariant = "primary",
}: {
  action: (raw: unknown) => Promise<ActionResult<O>>;
  children: (errors: FieldErrors) => ReactNode;
  submitLabel: string;
  successMessage?: string;
  onSuccess?: (data: O) => void;
  arrays?: string[];
  booleans?: string[];
  transform?: (o: Record<string, unknown>) => unknown;
  className?: string;
  submitVariant?: "primary" | "danger" | "secondary";
}) {
  const tr = useTranslations();
  const router = useRouter();
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string>();
  const [pending, setPending] = useState(false);
  const t = (k: string, params?: Record<string, string | number>) => (tr.has(k) ? tr(k, params) : tr("errors.generic"));

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPending(true);
    setErrors({});
    setFormError(undefined);
    const obj = formToObject(new FormData(e.currentTarget), arrays, booleans);
    let res: ActionResult<O>;
    try {
      res = await action(transform ? transform(obj) : obj);
    } catch {
      // Network failure, body too large, server crash: never leave the button spinning.
      setFormError(tr("errors.generic"));
      return;
    } finally {
      setPending(false);
    }
    if (!res.ok) {
      const fe = Object.fromEntries(Object.entries(res.error.fieldErrors ?? {}).map(([k, v]) => [k, v?.map((m) => { const d = decodeFieldMessage(m); return t(d.key, d.params); })]));
      setErrors(fe);
      if (!Object.keys(fe).length || res.error.code !== "VALIDATION") setFormError(t(res.error.messageKey));
      return;
    }
    if (successMessage) toast.success(successMessage);
    onSuccess?.(res.data);
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} noValidate className={className ?? "space-y-4"}>
      {formError ? <p role="alert" className="rounded-md bg-danger-subtle px-3 py-2 text-sm text-danger">{formError}</p> : null}
      {children(errors)}
      <div className="flex justify-end">
        <Button type="submit" loading={pending} variant={submitVariant}>{submitLabel}</Button>
      </div>
    </form>
  );
}
