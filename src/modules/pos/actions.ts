"use server";

import { revalidatePath } from "next/cache";
import { defineAction } from "@/platform/actions/define-action";
import type { ActionResult } from "@/platform/actions/errors";
import { cancelTicketSpec, createTicketSpec, invoiceTicketSpec, releaseDeviceSpec, resolveShortageSpec } from "./specs";

const refresh = <O,>(res: ActionResult<O>, ...paths: string[]) => {
  if (res.ok) for (const p of paths) revalidatePath(p, "layout");
  return res;
};
const specs = {
  create: defineAction(createTicketSpec), cancel: defineAction(cancelTicketSpec), invoice: defineAction(invoiceTicketSpec),
  release: defineAction(releaseDeviceSpec), resolve: defineAction(resolveShortageSpec),
};

export async function createTicketAction(raw: unknown) { return specs.create(raw); }
export async function cancelTicketAction(raw: unknown) { return refresh(await specs.cancel(raw), "/pos/tickets", "/cash"); }
export async function invoiceTicketAction(raw: unknown) { return refresh(await specs.invoice(raw), "/pos/tickets", "/sales/invoices"); }
export async function releaseDeviceAction(raw: unknown) { return refresh(await specs.release(raw), "/cash"); }
export async function resolveShortageAction(raw: unknown) { return refresh(await specs.resolve(raw), "/inventory"); }
