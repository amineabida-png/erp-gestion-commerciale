"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Copy, Plus } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ActionForm } from "@/components/ui/action-form";
import { Checkbox, FormField, Input, Select } from "@/components/ui/form-field";
import { createTenantByAdminAction } from "@/platform/admin/actions";

/** Account created by the Super Admin: the client receives a link to choose their password. */
export function NewAccountDialog({ plans }: { plans: { code: string; label: string }[] }) {
  const t = useTranslations("tenants");
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<{ url: string; emailed: boolean } | null>(null);
  const [copied, setCopied] = useState(false);
  return (
    <Dialog
      open={open} onOpenChange={(o) => { setOpen(o); if (!o) { setResult(null); setCopied(false); } }}
      title={t("newAccount")} trigger={<Button><Plus className="h-4 w-4" aria-hidden />{t("newAccount")}</Button>}
    >
      {result ? (
        <div className="space-y-3">
          <p className="text-sm">{result.emailed ? t("accountCreatedEmailed") : t("accountCreatedLink")}</p>
          <Input readOnly value={result.url} dir="ltr" aria-label={t("inviteLink")} onFocus={(e) => e.currentTarget.select()} />
          <Button variant="secondary" onClick={async () => { await navigator.clipboard.writeText(result.url); setCopied(true); }}>
            <Copy className="h-4 w-4" aria-hidden />{copied ? t("linkCopied") : t("copyLink")}
          </Button>
        </div>
      ) : (
        <ActionForm
          action={createTenantByAdminAction} submitLabel={t("createAccount")} successMessage={t("accountCreated")}
          booleans={["withVoucher"]}
          onSuccess={(d) => setResult({ url: d.inviteUrl, emailed: d.emailed })}
        >
          {(errors) => (
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField id="legalName" label={t("legalName")} errors={errors.legalName} required>{(p) => <Input {...p} name="legalName" />}</FormField>
              <FormField id="ice" label={t("ice")} errors={errors.ice} required>{(p) => <Input {...p} name="ice" dir="ltr" inputMode="numeric" maxLength={15} />}</FormField>
              <FormField id="city" label={t("city")} errors={errors.city} required>{(p) => <Input {...p} name="city" />}</FormField>
              <FormField id="ownerName" label={t("ownerName")} errors={errors.ownerName} required>{(p) => <Input {...p} name="ownerName" />}</FormField>
              <FormField id="email" label={t("ownerEmail")} errors={errors.email} required>{(p) => <Input {...p} name="email" type="email" dir="ltr" autoComplete="off" />}</FormField>
              <FormField id="planCode" label={t("plan")} errors={errors.planCode} required>
                {(p) => <Select {...p} name="planCode" defaultValue={plans[0]?.code}>{plans.map((pl) => <option key={pl.code} value={pl.code}>{pl.label}</option>)}</Select>}
              </FormField>
              <FormField id="start" label={t("start")} errors={errors.start} required>
                {(p) => <Select {...p} name="start" defaultValue="TRIAL"><option value="TRIAL">{t("start_TRIAL")}</option><option value="ACTIVE">{t("start_ACTIVE")}</option></Select>}
              </FormField>
              <div className="flex items-end pb-2"><Checkbox name="withVoucher" value="true" defaultChecked label={t("withVoucher")} /></div>
            </div>
          )}
        </ActionForm>
      )}
    </Dialog>
  );
}
