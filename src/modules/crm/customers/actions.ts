"use server";

import { revalidatePath } from "next/cache";
import { defineAction } from "@/platform/actions/define-action";
import type { ActionResult } from "@/platform/actions/errors";
import {
  addContactSpec, archiveCustomerSpec, createCustomerSpec, decideCustomerTermSpec, removeContactSpec, restoreCustomerSpec,
  updateContactSpec, updateCustomerSpec,
} from "./specs";

const refresh = <O,>(res: ActionResult<O>, id?: string) => {
  if (res.ok) {
    revalidatePath("/customers");
    if (id) revalidatePath(`/customers/${id}`);
  }
  return res;
};

const idOf = (raw: unknown, key = "id") => (raw && typeof raw === "object" && typeof (raw as Record<string, unknown>)[key] === "string" ? ((raw as Record<string, string>)[key]) : undefined);

const _create = defineAction(createCustomerSpec);
export async function createCustomerAction(raw: unknown) {
  return refresh(await _create(raw));
}

const _update = defineAction(updateCustomerSpec);
export async function updateCustomerAction(raw: unknown) {
  return refresh(await _update(raw), idOf(raw));
}

const _archive = defineAction(archiveCustomerSpec);
export async function archiveCustomerAction(raw: unknown) {
  return refresh(await _archive(raw), idOf(raw));
}

const _restore = defineAction(restoreCustomerSpec);
export async function restoreCustomerAction(raw: unknown) {
  return refresh(await _restore(raw), idOf(raw));
}

const _addContact = defineAction(addContactSpec);
export async function addContactAction(raw: unknown) {
  return refresh(await _addContact(raw), idOf(raw, "customerId"));
}

const _updateContact = defineAction(updateContactSpec);
export async function updateContactAction(raw: unknown) {
  return refresh(await _updateContact(raw), idOf(raw, "customerId"));
}

const _removeContact = defineAction(removeContactSpec);
export async function removeContactAction(raw: unknown) {
  return refresh(await _removeContact(raw), idOf(raw, "customerId"));
}

const _decide = defineAction(decideCustomerTermSpec);
export async function decideCustomerTermAction(raw: unknown) {
  return refresh(await _decide(raw), idOf(raw));
}
