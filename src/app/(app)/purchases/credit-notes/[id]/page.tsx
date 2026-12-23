import { PurchaseDetailPage } from "../../_components/pages";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <PurchaseDetailPage type="CREDIT_NOTE" id={(await params).id} />;
}
