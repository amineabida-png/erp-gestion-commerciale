import { SalesListPage } from "../_components/pages";

export default function Page({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; page?: string }> }) {
  return <SalesListPage type="SALES_ORDER" searchParams={searchParams} />;
}
