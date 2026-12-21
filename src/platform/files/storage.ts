import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

// Tenant files on disk under STORAGE_DIR/<tenantId>/<kind>/<uuid>.<ext>.
// In production STORAGE_DIR must point to a persistent volume (see docs/deploiement.md).
// turbopackIgnore: runtime data directory, not part of the build output trace.
const root = () => path.resolve(/* turbopackIgnore: true */ process.env.STORAGE_DIR ?? path.join(/* turbopackIgnore: true */ process.cwd(), "storage"));

export const IMAGE_TYPES = {
  "image/png": { ext: "png", magic: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  "image/jpeg": { ext: "jpg", magic: [0xff, 0xd8, 0xff] },
  "image/webp": { ext: "webp", magic: [0x52, 0x49, 0x46, 0x46] },
} as const;
export type ImageType = keyof typeof IMAGE_TYPES;

/** Detects the real image type from its first bytes (the browser-supplied type is not trusted). */
export function sniffImageType(bytes: Uint8Array): ImageType | null {
  for (const [type, { magic }] of Object.entries(IMAGE_TYPES)) {
    if (magic.every((b, i) => bytes[i] === b)) {
      if (type === "image/webp" && String.fromCharCode(...bytes.slice(8, 12)) !== "WEBP") continue;
      return type as ImageType;
    }
  }
  return null;
}

const KEY = /^[0-9a-f-]{36}\/[a-z]+\/[0-9a-f-]{36}\.(png|jpg|webp)$/;

export async function saveTenantFile(tenantId: string, kind: string, bytes: Uint8Array, type: ImageType): Promise<string> {
  const key = `${tenantId}/${kind}/${randomUUID()}.${IMAGE_TYPES[type].ext}`;
  const file = path.join(root(), key);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, bytes);
  return key;
}

/** Returns the file only if the key belongs to tenantId; null otherwise (never throws on bad keys). */
export async function readTenantFile(tenantId: string, key: string): Promise<{ bytes: Buffer; contentType: ImageType } | null> {
  if (!KEY.test(key) || !key.startsWith(`${tenantId}/`)) return null;
  const file = path.join(root(), key);
  if (!file.startsWith(root() + path.sep)) return null;
  try {
    const bytes = await readFile(file);
    const contentType = sniffImageType(bytes);
    return contentType ? { bytes, contentType } : null;
  } catch {
    return null;
  }
}
