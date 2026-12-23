"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { formatMoney } from "@/platform/i18n/format";
import type { Locale } from "@/platform/i18n/config";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ActionForm } from "@/components/ui/action-form";
import { FormField, Input, Select, Textarea } from "@/components/ui/form-field";
import { addMovementAction, closeSessionAction } from "@/modules/cash/actions";
import { knownDeviceId, pendingFor } from "@/components/pos/offline-store";

export function AddMovement({ sessionId }: { sessionId: string }) {
  const t = useTranslations("cash");
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen} title={t("addMovement")} trigger={<Button variant="secondary">{t("addMovement")}</Button>}>
      <ActionForm action={addMovementAction} submitLabel={t("record")} successMessage={t("movementRecorded")} onSuccess={() => setOpen(false)} transform={(o) => ({ ...o, sessionId })}>
        {(errors) => (
          <>
            <FormField id="kind" label={t("kind")} errors={errors.kind} required>
              {(p) => <Select {...p} name="kind" defaultValue="CASH_IN">{["CASH_IN", "BANK_DEPOSIT", "EXPENSE"].map((k) => <option key={k} value={k}>{t(`kind_${k}`)}</option>)}</Select>}
            </FormField>
            <FormField id="amount" label={t("amount")} errors={errors.amount} required>{(p) => <Input {...p} name="amount" inputMode="decimal" dir="ltr" />}</FormField>
            <FormField id="label" label={t("label")} errors={errors.label} required>{(p) => <Input {...p} name="label" maxLength={200} />}</FormField>
            <FormField id="reference" label={t("reference")} help={t("referenceHelp")} errors={errors.reference}>{(p) => <Input {...p} name="reference" maxLength={100} dir="ltr" />}</FormField>
          </>
        )}
      </ActionForm>
    </Dialog>
  );
}

export function CloseSession({ sessionId, expected }: { sessionId: string; expected: string }) {
  const t = useTranslations("cash");
  const locale = useLocale() as Locale;
  const [open, setOpen] = useState(false);
  // A session bound to a sales device is closed from it: this browser's device id goes with the request, and the
  // tickets it still has to send must be sent first (they would be refused once the session is closed).
  const [device, setDevice] = useState<{ id: string | null; pending: number }>({ id: null, pending: 0 });
  const onOpenChange = (o: boolean) => {
    setOpen(o);
    if (o) void Promise.all([knownDeviceId(), pendingFor(sessionId)]).then(([id, n]) => setDevice({ id, pending: n }), () => undefined);
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t("closeSession")} description={t("closeHelp")} trigger={<Button>{t("closeSession")}</Button>}>
      {device.pending ? <p role="alert" className="rounded-md bg-danger-subtle px-3 py-2 text-sm text-danger">{t("closePending", { count: device.pending })}</p> : (
      <ActionForm action={closeSessionAction} submitLabel={t("closeSession")} successMessage={t("sessionClosed")} onSuccess={() => setOpen(false)} transform={(o) => ({ ...o, sessionId, ...(device.id ? { deviceId: device.id } : {}) })}>
        {(errors) => (
          <>
            <p className="text-sm">{t("expectedIs", { amount: formatMoney(expected, locale) })}</p>
            <FormField id="countedAmount" label={t("counted")} errors={errors.countedAmount} required>{(p) => <Input {...p} name="countedAmount" inputMode="decimal" dir="ltr" />}</FormField>
            <FormField id="notes" label={t("closingNotes")} errors={errors.notes}>{(p) => <Textarea {...p} name="notes" rows={2} maxLength={500} />}</FormField>
          </>
        )}
      </ActionForm>
      )}
    </Dialog>
  );
}
