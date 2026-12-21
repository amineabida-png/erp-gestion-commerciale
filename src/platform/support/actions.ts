"use server";

import { defineAction } from "@/platform/actions/define-action";
import { grantSupportAccessSpec, revokeSupportAccessSpec } from "./grants";

const grant = defineAction(grantSupportAccessSpec);
const revoke = defineAction(revokeSupportAccessSpec);

export async function grantSupportAccessAction(raw: unknown) {
  return grant(raw);
}
export async function revokeSupportAccessAction(raw: unknown) {
  return revoke(raw);
}
