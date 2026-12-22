"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import type { ActionResult } from "@/platform/actions/errors";
import { Button, type ButtonProps } from "./button";
import { Dialog } from "./dialog";
import { toast } from "./toast";

/** A button that opens an in-app confirmation dialog, then runs a server action. */
export function ConfirmAction<O>({
  label, title, message, confirmLabel, action, payload, successMessage, onSuccess, variant = "secondary", size = "sm",
}: {
  label: string; title: string; message: string; confirmLabel?: string;
  action: (raw: unknown) => Promise<ActionResult<O>>; payload: unknown; successMessage: string; onSuccess?: (data: O) => void;
  variant?: ButtonProps["variant"]; size?: ButtonProps["size"];
}) {
  const t = useTranslations();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); setError(undefined); }} title={title} trigger={<Button variant={variant} size={size}>{label}</Button>}>
      <p className="text-sm">{message}</p>
      {error ? <p role="alert" className="mt-3 rounded-md bg-danger-subtle px-3 py-2 text-sm text-danger">{error}</p> : null}
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="secondary" onClick={() => setOpen(false)}>{t("common.cancel")}</Button>
        <Button
          variant="danger"
          loading={pending}
          onClick={async () => {
            setPending(true);
            let res: ActionResult<O>;
            try {
              res = await action(payload);
            } catch {
              return setError(t("errors.generic"));
            } finally {
              setPending(false);
            }
            if (!res.ok) return setError(t.has(res.error.messageKey) ? t(res.error.messageKey) : t("errors.generic"));
            setOpen(false);
            toast.success(successMessage);
            onSuccess?.(res.data);
            router.refresh();
          }}
        >
          {confirmLabel ?? t("common.confirm")}
        </Button>
      </div>
    </Dialog>
  );
}
