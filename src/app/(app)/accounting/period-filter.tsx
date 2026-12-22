import { getTranslations } from "next-intl/server";
import { Input, Select } from "@/components/ui/form-field";
import { Button } from "@/components/ui/button";

/** GET filter shared by the journal and the trial balance (journal select only on the journal). */
export async function PeriodFilter({ from, to, journal, journals }: { from?: string; to?: string; journal?: string; journals?: readonly string[] }) {
  const t = await getTranslations("accounting");
  return (
    <form className="mb-4 flex flex-wrap items-end gap-2">
      {journals ? (
        <label className="grid gap-1 text-sm font-medium">{t("journal")}
          <Select name="journal" defaultValue={journal ?? ""} className="min-w-48">
            <option value="">{t("allJournals")}</option>
            {journals.map((j) => <option key={j} value={j}>{t(`journal_${j}`)}</option>)}
          </Select>
        </label>
      ) : null}
      <label className="grid gap-1 text-sm font-medium">{t("from")}<Input type="date" name="from" defaultValue={from} dir="ltr" /></label>
      <label className="grid gap-1 text-sm font-medium">{t("to")}<Input type="date" name="to" defaultValue={to} dir="ltr" /></label>
      <Button type="submit" variant="secondary">{t("filter")}</Button>
    </form>
  );
}

export const isoOrUndefined = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);
