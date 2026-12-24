import "server-only";
import { runAction } from "@/platform/actions/define-action";
import type { RequestContext } from "@/platform/auth/context";
import { listDocumentStockSpec, getStockValidationSpec, type DocumentStockRow, type StockValidation } from "@/modules/inventory/specs";

/**
 * Warehouse and lots for the validation dialog. Without access to the stock (module off, no right), null: the usual
 * confirmation is shown and the server applies the tracked warehouse and the FEFO order.
 */
export async function stockValidationData(ctx: RequestContext, lines: { productId: string | null; quantity: string }[]): Promise<StockValidation | null> {
  const res = await runAction(getStockValidationSpec, ctx, { lines: lines.filter((l): l is { productId: string; quantity: string } => Boolean(l.productId)) });
  return res.ok ? res.data : null;
}

/** Warehouse and lots actually moved by a validated delivery note or goods receipt (empty without access to the stock). */
export async function documentStock(ctx: RequestContext, input: { salesDocumentId?: string; purchaseDocumentId?: string }): Promise<DocumentStockRow[]> {
  const res = await runAction(listDocumentStockSpec, ctx, input);
  return res.ok ? res.data : [];
}
