import { PurchaseListPage } from "../_components/pages";

export default function Page({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; page?: string }> }) {
  return <PurchaseListPage type="CREDIT_NOTE" searchParams={searchParams} />;
}
