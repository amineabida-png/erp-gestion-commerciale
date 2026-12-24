import { getLocale, getTranslations } from "next-intl/server";
import { formatDate } from "@/platform/i18n/format";
import type { Locale } from "@/platform/i18n/config";
import type { DocumentStockRow } from "@/modules/inventory/specs";
import { Card, CardHeader } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";

/** Warehouse and lots actually delivered or received by a validated note (nothing when no move or no access). */
export async function DocumentStockCard({ rows }: { rows: DocumentStockRow[] }) {
  if (!rows.length) return null;
  const t = await getTranslations("stockValidate");
  const ti = await getTranslations("inventory");
  const locale = (await getLocale()) as Locale;
  return (
    <Card className="mb-4 overflow-x-auto">
      <CardHeader title={t("movesTitle")} />
      <Table>
        <thead><Tr><Th>{ti("product")}</Th><Th>{ti("warehouseCol")}</Th><Th>{ti("lot")}</Th><Th>{ti("expiryDate")}</Th><Th>{ti("kind")}</Th><Th className="text-end">{ti("quantity")}</Th></Tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <Tr key={i}>
              <Td><span dir="ltr" className="font-mono text-sm">{r.reference}</span> <span className="text-muted">{r.name}</span></Td>
              <Td dir="ltr" className="font-mono text-sm">{r.warehouse}</Td>
              <Td dir="ltr" className="font-mono text-sm">{r.lot ?? "—"}</Td>
              <Td>{r.expiryDate ? formatDate(r.expiryDate, locale) : "—"}</Td>
              <Td>{ti(`kind_${r.kind}`)}</Td>
              <Td className="text-end tabular-nums" dir="ltr">{Number(r.quantity)}</Td>
            </Tr>
          ))}
        </tbody>
      </Table>
    </Card>
  );
}
