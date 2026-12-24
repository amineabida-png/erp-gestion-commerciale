"use server";

import { revalidatePath } from "next/cache";
import { defineAction } from "@/platform/actions/define-action";
import { createApiKeySpec, revokeApiKeySpec } from "./specs";

const _create = defineAction(createApiKeySpec);
const _revoke = defineAction(revokeApiKeySpec);
export async function createApiKeyAction(raw: unknown) { const r = await _create(raw); if (r.ok) revalidatePath("/settings/api-keys"); return r; }
export async function revokeApiKeyAction(raw: unknown) { const r = await _revoke(raw); if (r.ok) revalidatePath("/settings/api-keys"); return r; }
