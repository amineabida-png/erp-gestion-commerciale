import type { RequestContext } from "@/platform/auth/context";
import { loadForPage } from "@/platform/actions/page";
import { getStockSettingsSpec, listLotChoicesSpec, stockProductsSpec } from "@/modules/inventory/specs";

/** Data of the transfer form: stocked products, active warehouses and lots in stock of the tracked products. */
export async function transferFormData(ctx: RequestContext) {
  const settings = await loadForPage(getStockSettingsSpec, {}, ctx);
  const products = await loadForPage(stockProductsSpec, {}, ctx);
  const tracked = products.filter((p) => p.tracking !== "NONE").map((p) => p.id);
  const lots = tracked.length ? await loadForPage(listLotChoicesSpec, { productIds: tracked }, ctx) : [];
  return { settings, products, lots };
}
