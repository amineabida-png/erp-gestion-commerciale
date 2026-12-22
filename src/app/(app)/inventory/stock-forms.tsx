"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { PackagePlus, ClipboardCheck } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ActionForm } from "@/components/ui/action-form";
import { FormField, Input, Select } from "@/components/ui/form-field";
import { adjustStockAction, recordStockEntryAction, setStockWarehouseAction } from "@/modules/inventory/actions";

type Product = { id: string; reference: string; name: string };
const ProductSelect = ({ products, p }: { products: Product[]; p: Record<string, unknown> }) => {
  const t = useTranslations("inventory");
  return (
    <Select {...p} name="productId" defaultValue="">
      <option value="" disabled>{t("chooseProduct")}</option>
      {products.map((x) => <option key={x.id} value={x.id}>{x.reference} — {x.name}</option>)}
    </Select>
  );
};

export function WarehouseSetting({ warehouses }: { warehouses: { id: string; code: string; name: string }[] }) {
  const t = useTranslations("inventory");
  return (
    <ActionForm action={setStockWarehouseAction} submitLabel={t("startTracking")} successMessage={t("trackingStarted")}>
      {(errors) => (
        <FormField id="warehouseId" label={t("warehouse")} help={t("warehouseHelp")} errors={errors.warehouseId} required>
          {(p) => <Select {...p} name="warehouseId" defaultValue={warehouses[0]?.id}>{warehouses.map((w) => <option key={w.id} value={w.id}>{w.code} — {w.name}</option>)}</Select>}
        </FormField>
      )}
    </ActionForm>
  );
}

export function StockEntry({ products }: { products: Product[] }) {
  const t = useTranslations("inventory");
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState("RECEIPT");
  return (
    <Dialog open={open} onOpenChange={setOpen} title={t("entryTitle")} description={t("entryHelp")} trigger={<Button><PackagePlus className="h-4 w-4" aria-hidden />{t("entryTitle")}</Button>}>
      <ActionForm action={recordStockEntryAction} submitLabel={t("record")} successMessage={t("entryRecorded")} onSuccess={() => setOpen(false)}>
        {(errors) => (
          <>
            <FormField id="kind" label={t("kind")} errors={errors.kind} required>
              {(p) => <Select {...p} name="kind" value={kind} onChange={(e) => setKind(e.target.value)}>{["OPENING", "RECEIPT", "RETURN_IN"].map((k) => <option key={k} value={k}>{t(`kind_${k}`)}</option>)}</Select>}
            </FormField>
            <FormField id="productId" label={t("product")} errors={errors.productId} required>{(p) => <ProductSelect products={products} p={p} />}</FormField>
            <FormField id="quantity" label={t("quantity")} errors={errors.quantity} required>{(p) => <Input {...p} name="quantity" inputMode="decimal" dir="ltr" />}</FormField>
            {kind === "RETURN_IN" ? <p className="text-sm text-muted">{t("returnHelp")}</p> : (
              <FormField id="unitCost" label={t("unitCostHt")} help={t("unitCostHelp")} errors={errors.unitCost} required>{(p) => <Input {...p} name="unitCost" inputMode="decimal" dir="ltr" />}</FormField>
            )}
            <FormField id="reference" label={t("moveReference")} help={t("moveReferenceHelp")} errors={errors.reference}>{(p) => <Input {...p} name="reference" maxLength={100} dir="ltr" />}</FormField>
            <FormField id="notes" label={t("notes")} errors={errors.notes}>{(p) => <Input {...p} name="notes" maxLength={200} />}</FormField>
          </>
        )}
      </ActionForm>
    </Dialog>
  );
}

export function AdjustStock({ products }: { products: Product[] }) {
  const t = useTranslations("inventory");
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen} title={t("adjustTitle")} description={t("adjustHelp")} trigger={<Button variant="secondary"><ClipboardCheck className="h-4 w-4" aria-hidden />{t("adjustTitle")}</Button>}>
      <ActionForm action={adjustStockAction} submitLabel={t("record")} successMessage={t("adjustRecorded")} onSuccess={() => setOpen(false)}>
        {(errors) => (
          <>
            <FormField id="productId" label={t("product")} errors={errors.productId} required>{(p) => <ProductSelect products={products} p={p} />}</FormField>
            <FormField id="countedQuantity" label={t("countedQuantity")} errors={errors.countedQuantity} required>{(p) => <Input {...p} name="countedQuantity" inputMode="decimal" dir="ltr" />}</FormField>
            <FormField id="reason" label={t("reason")} errors={errors.reason} required>{(p) => <Input {...p} name="reason" maxLength={200} />}</FormField>
          </>
        )}
      </ActionForm>
    </Dialog>
  );
}
