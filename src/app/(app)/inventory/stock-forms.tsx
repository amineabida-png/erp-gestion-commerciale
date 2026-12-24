"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { PackagePlus, ClipboardCheck } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ActionForm } from "@/components/ui/action-form";
import { FormField, Input, Select } from "@/components/ui/form-field";
import { adjustStockAction, recordStockEntryAction, setStockWarehouseAction } from "@/modules/inventory/actions";

export type Product = { id: string; reference: string; name: string; tracking: "NONE" | "LOT" | "SERIAL" };
export type Warehouse = { id: string; code: string; name: string };
export type LotChoice = { productId: string; warehouseId: string; lotId: string; number: string; expiryDate: string | null; quantity: string };

const ProductSelect = ({ products, p, value, onChange }: { products: Product[]; p: Record<string, unknown>; value: string; onChange: (v: string) => void }) => {
  const t = useTranslations("inventory");
  return (
    <Select {...p} name="productId" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="" disabled>{t("chooseProduct")}</option>
      {products.map((x) => <option key={x.id} value={x.id}>{x.reference} — {x.name}</option>)}
    </Select>
  );
};

/** Warehouse of the move: shown only when the company has more than one (the tracked one first). */
function WarehouseField({ warehouses, mainId, value, onChange, errors }: { warehouses: Warehouse[]; mainId: string; value: string; onChange: (v: string) => void; errors?: string[] }) {
  const t = useTranslations("inventory");
  if (warehouses.length < 2) return <input type="hidden" name="warehouseId" value={mainId} />;
  return (
    <FormField id="warehouseId" label={t("warehouseCol")} errors={errors} required>
      {(p) => <Select {...p} name="warehouseId" value={value} onChange={(e) => onChange(e.target.value)}>{warehouses.map((w) => <option key={w.id} value={w.id}>{w.code} — {w.name}{w.id === mainId ? ` (${t("mainWarehouse")})` : ""}</option>)}</Select>}
    </FormField>
  );
}

export function WarehouseSetting({ warehouses }: { warehouses: Warehouse[] }) {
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

export function StockEntry({ products, warehouses, mainId }: { products: Product[]; warehouses: Warehouse[]; mainId: string }) {
  const t = useTranslations("inventory");
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState("RECEIPT");
  const [productId, setProductId] = useState("");
  const [warehouseId, setWarehouseId] = useState(mainId);
  const tracking = products.find((p) => p.id === productId)?.tracking ?? "NONE";
  return (
    <Dialog open={open} onOpenChange={setOpen} title={t("entryTitle")} description={t("entryHelp")} trigger={<Button><PackagePlus className="h-4 w-4" aria-hidden />{t("entryTitle")}</Button>}>
      <ActionForm action={recordStockEntryAction} submitLabel={t("record")} successMessage={t("entryRecorded")} onSuccess={() => setOpen(false)}>
        {(errors) => (
          <>
            <FormField id="kind" label={t("kind")} errors={errors.kind} required>
              {(p) => <Select {...p} name="kind" value={kind} onChange={(e) => setKind(e.target.value)}>{["OPENING", "RECEIPT", "RETURN_IN"].map((k) => <option key={k} value={k}>{t(`kind_${k}`)}</option>)}</Select>}
            </FormField>
            <WarehouseField warehouses={warehouses} mainId={mainId} value={warehouseId} onChange={setWarehouseId} errors={errors.warehouseId} />
            <FormField id="productId" label={t("product")} errors={errors.productId} required>{(p) => <ProductSelect products={products} p={p} value={productId} onChange={setProductId} />}</FormField>
            <FormField id="quantity" label={t("quantity")} help={tracking === "SERIAL" ? t("serialOneHelp") : undefined} errors={errors.quantity} required>{(p) => <Input {...p} name="quantity" inputMode="decimal" dir="ltr" />}</FormField>
            {tracking !== "NONE" ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField id="lotNumber" label={t(tracking === "SERIAL" ? "serialNumber" : "lotNumber")} errors={errors.lotNumber} required>{(p) => <Input {...p} name="lotNumber" maxLength={60} dir="ltr" />}</FormField>
                <FormField id="expiryDate" label={t("expiryDate")} help={t("expiryHelp")} errors={errors.expiryDate}>{(p) => <Input {...p} name="expiryDate" type="date" />}</FormField>
              </div>
            ) : null}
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

export function AdjustStock({ products, warehouses, mainId, lots }: { products: Product[]; warehouses: Warehouse[]; mainId: string; lots: LotChoice[] }) {
  const t = useTranslations("inventory");
  const [open, setOpen] = useState(false);
  const [productId, setProductId] = useState("");
  const [warehouseId, setWarehouseId] = useState(mainId);
  const [lotId, setLotId] = useState("");
  const tracking = products.find((p) => p.id === productId)?.tracking ?? "NONE";
  const choices = lots.filter((l) => l.productId === productId && l.warehouseId === warehouseId);
  return (
    <Dialog open={open} onOpenChange={setOpen} title={t("adjustTitle")} description={t("adjustHelp")} trigger={<Button variant="secondary"><ClipboardCheck className="h-4 w-4" aria-hidden />{t("adjustTitle")}</Button>}>
      <ActionForm action={adjustStockAction} submitLabel={t("record")} successMessage={t("adjustRecorded")} onSuccess={() => setOpen(false)}>
        {(errors) => (
          <>
            <WarehouseField warehouses={warehouses} mainId={mainId} value={warehouseId} onChange={(v) => { setWarehouseId(v); setLotId(""); }} errors={errors.warehouseId} />
            <FormField id="productId" label={t("product")} errors={errors.productId} required>{(p) => <ProductSelect products={products} p={p} value={productId} onChange={(v) => { setProductId(v); setLotId(""); }} />}</FormField>
            {tracking !== "NONE" ? (
              <>
                <FormField id="lotId" label={t(tracking === "SERIAL" ? "serialNumber" : "lotNumber")} help={t("countLotHelp")} errors={errors.lotId}>
                  {(p) => (
                    <Select {...p} name="lotId" value={lotId} onChange={(e) => setLotId(e.target.value)}>
                      <option value="">{t("newLot")}</option>
                      {choices.map((l) => <option key={l.lotId} value={l.lotId}>{l.number}{l.expiryDate ? ` · ${l.expiryDate}` : ""} ({Number(l.quantity)})</option>)}
                    </Select>
                  )}
                </FormField>
                {lotId === "" ? (
                  <div className="grid gap-4 sm:grid-cols-2">
                    <FormField id="lotNumber" label={t("newLotNumber")} errors={errors.lotNumber} required>{(p) => <Input {...p} name="lotNumber" maxLength={60} dir="ltr" />}</FormField>
                    <FormField id="expiryDate" label={t("expiryDate")} errors={errors.expiryDate}>{(p) => <Input {...p} name="expiryDate" type="date" />}</FormField>
                  </div>
                ) : null}
              </>
            ) : null}
            <FormField id="countedQuantity" label={t("countedQuantity")} errors={errors.countedQuantity} required>{(p) => <Input {...p} name="countedQuantity" inputMode="decimal" dir="ltr" />}</FormField>
            <FormField id="reason" label={t("reason")} errors={errors.reason} required>{(p) => <Input {...p} name="reason" maxLength={200} />}</FormField>
          </>
        )}
      </ActionForm>
    </Dialog>
  );
}
