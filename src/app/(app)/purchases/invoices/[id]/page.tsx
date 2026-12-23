import { PurchaseDetailPage } from "../../_components/pages";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <PurchaseDetailPage type="INVOICE" id={(await params).id} />;
}
