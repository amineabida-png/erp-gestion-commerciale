import { SalesDetailPage } from "../../_components/pages";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <SalesDetailPage type="CREDIT_NOTE" id={(await params).id} />;
}
