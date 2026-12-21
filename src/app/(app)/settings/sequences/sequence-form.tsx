"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Input } from "@/components/ui/form-field";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { updateSequenceFormatAction } from "@/modules/settings/sequences/actions";

export function SequenceFormatForm({ id, format }: { id: string; format: string }) {
  const tr = useTranslations();
  const router = useRouter();
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);
  return (
    <form
      className="flex items-start gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setPending(true);
        let res;
        try {
          res = await updateSequenceFormatAction({ id, format: new FormData(e.currentTarget).get("format") });
        } catch {
          return setError(tr("errors.generic"));
        } finally {
          setPending(false);
        }
        if (!res.ok) {
          const k = res.error.fieldErrors?.format?.[0] ?? res.error.messageKey;
          return setError(tr.has(k) ? tr(k) : tr("errors.generic"));
        }
        setError(undefined);
        toast.success(tr("common.saved"));
        router.refresh();
      }}
    >
      <div className="flex-1">
        <Input name="format" defaultValue={format} dir="ltr" aria-label={tr("sequences.format")} aria-invalid={error ? true : undefined} className="h-8 font-mono text-xs" />
        {error ? <p className="mt-1 text-xs text-danger">{error}</p> : null}
      </div>
      <Button type="submit" size="sm" variant="secondary" loading={pending}>{tr("common.save")}</Button>
    </form>
  );
}
