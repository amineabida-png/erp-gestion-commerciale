"use client";

import { useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Printer } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { Button, buttonClass } from "@/components/ui/button";
import { ActionForm } from "@/components/ui/action-form";
import { ConfirmAction } from "@/components/ui/confirm-action";
import { FormField, Input, Select } from "@/components/ui/form-field";
import { cancelVoucherAction, createVoucherAction, markVoucherPaidAction } from "@/platform/admin/actions";

const METHODS = ["VIREMENT", "WAFACASH", "CASHPLUS", "AUTRE"] as const;

/** Print, mark paid (method + reference) or cancel a voucher that is still waiting for its payment. */
export function VoucherActions({ voucherId, number, pending }: { voucherId: string; number: string; pending: boolean }) {
  const t = useTranslations("vouchers");
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-wrap justify-end gap-2">
      <Link href={`/admin/vouchers/${voucherId}`} className={buttonClass("ghost", "sm")}><Printer className="h-4 w-4" aria-hidden />{t("print")}</Link>
      {pending ? (
        <>
          <Dialog open={open} onOpenChange={setOpen} title={t("markPaidTitle", { number })} trigger={<Button size="sm">{t("markPaid")}</Button>}>
            <ActionForm action={markVoucherPaidAction} submitLabel={t("markPaid")} successMessage={t("paidDone")} onSuccess={() => setOpen(false)} transform={(o) => ({ ...o, voucherId })}>
              {(errors) => (
                <>
                  <p className="text-sm text-muted">{t("markPaidHelp")}</p>
                  <FormField id="method" label={t("method")} errors={errors.method} required>
                    {(p) => <Select {...p} name="method" defaultValue="VIREMENT">{METHODS.map((m) => <option key={m} value={m}>{t(`method_${m}`)}</option>)}</Select>}
                  </FormField>
                  <FormField id="reference" label={t("reference")} help={t("referenceHelp")} errors={errors.reference}>
                    {(p) => <Input {...p} name="reference" maxLength={120} />}
                  </FormField>
                </>
              )}
            </ActionForm>
          </Dialog>
          <ConfirmAction label={t("cancel")} title={t("cancelTitle", { number })} message={t("cancelMessage")} confirmLabel={t("cancel")}
            action={cancelVoucherAction} payload={{ voucherId }} successMessage={t("cancelled")} />
        </>
      ) : null}
    </div>
  );
}

/** New voucher for a company: the amount comes from the chosen offer. */
export function NewVoucherDialog({ tenantId, plans, defaultPlan }: { tenantId: string; plans: { code: string; label: string }[]; defaultPlan: string }) {
  const t = useTranslations("vouchers");
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen} title={t("new")} trigger={<Button size="sm">{t("new")}</Button>}>
      <ActionForm action={createVoucherAction} submitLabel={t("create")} successMessage={t("created")} onSuccess={() => setOpen(false)} transform={(o) => ({ ...o, tenantId })}>
        {(errors) => (
          <FormField id="planCode" label={t("plan")} help={t("planHelp")} errors={errors.planCode} required>
            {(p) => <Select {...p} name="planCode" defaultValue={defaultPlan}>{plans.map((pl) => <option key={pl.code} value={pl.code}>{pl.label}</option>)}</Select>}
          </FormField>
        )}
      </ActionForm>
    </Dialog>
  );
}
