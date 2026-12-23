import type { PosBootstrap } from "@/modules/pos/specs";
import type { ReceiptData } from "./ticket-receipt";

/**
 * Sales device storage (IndexedDB, browser only): the register's catalogue for offline sales, the queue of tickets
 * to send in order, and this device's identifier. Nothing is held in memory, so a reload resumes where it stopped.
 */
export type QueuedTicket = {
  id: string;
  sessionId: string;
  registerId: string;
  seq: number;
  number: string;
  soldAt: string;
  /** pending: to send; blocked: refused by the server (never retried on its own, never erased); sent: recorded. */
  state: "pending" | "blocked" | "sent";
  /** Body of POST /api/pos/tickets. */
  body: Record<string, unknown>;
  receipt: ReceiptData | null;
  error?: { code: string; expected?: number };
};

const DB = "erp-pos";
type Store = "catalog" | "queue" | "meta";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      db.createObjectStore("catalog");
      db.createObjectStore("queue", { keyPath: "id" });
      db.createObjectStore("meta");
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(store: Store, mode: IDBTransactionMode, op: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(store, mode);
      const req = op(tx.objectStore(store));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

type StoredBootstrap = Omit<PosBootstrap, "session"> & { session: { id: string; openedAt: string } | null };

export async function saveCatalog(b: PosBootstrap): Promise<void> {
  const stored: StoredBootstrap = { ...b, session: b.session ? { id: b.session.id, openedAt: new Date(b.session.openedAt).toISOString() } : null };
  await run("catalog", "readwrite", (s) => s.put(stored, b.register.id));
}

export async function loadCatalog(registerId: string): Promise<PosBootstrap | null> {
  const b = await run<StoredBootstrap | undefined>("catalog", "readonly", (s) => s.get(registerId));
  return b ? { ...b, session: b.session ? { id: b.session.id, openedAt: new Date(b.session.openedAt) } : null } : null;
}

export async function enqueue(t: QueuedTicket): Promise<void> {
  await run("queue", "readwrite", (s) => s.add(t));
}

const all = () => run<QueuedTicket[]>("queue", "readonly", (s) => s.getAll());
const order = (a: QueuedTicket, b: QueuedTicket) => a.soldAt.localeCompare(b.soldAt) || a.seq - b.seq;

/** Tickets not yet recorded by the server (pending and blocked), in the order they were made. */
export async function pending(): Promise<QueuedTicket[]> {
  return (await all()).filter((t) => t.state !== "sent").sort(order);
}

async function update(id: string, patch: Partial<QueuedTicket>): Promise<void> {
  const t = await run<QueuedTicket | undefined>("queue", "readonly", (s) => s.get(id));
  if (t) await run("queue", "readwrite", (s) => s.put({ ...t, ...patch }));
}

export const markSent = (id: string, number: string) => update(id, { state: "sent", number, error: undefined });
export const markBlocked = (id: string, error: QueuedTicket["error"]) => update(id, { state: "blocked", error });
/** Manual retry after a manager fixed the cause: the blocked ticket goes back to the queue. */
export async function unblock(): Promise<void> {
  for (const t of await pending()) if (t.state === "blocked") await update(t.id, { state: "pending", error: undefined });
}

/** Next number for the session: after every ticket this device made in it, and never below the server's next number. */
export async function nextLocalSeq(sessionId: string, serverNext: number | null): Promise<number> {
  const mine = (await all()).filter((t) => t.sessionId === sessionId).reduce((m, t) => Math.max(m, t.seq), 0);
  return Math.max(mine + 1, serverNext ?? 1);
}

/** Pending tickets of a session (a session is closed only once they are all sent). */
export async function pendingFor(sessionId: string): Promise<number> {
  return (await pending()).filter((t) => t.sessionId === sessionId).length;
}

/** Identifier of this browser as a sales device, created once (the earlier localStorage one is kept). */
export async function deviceId(): Promise<string> {
  const known = await run<string | undefined>("meta", "readonly", (s) => s.get("deviceId"));
  if (known) return known;
  const legacy = typeof localStorage === "undefined" ? null : localStorage.getItem("pos.deviceId");
  const id = legacy ?? crypto.randomUUID();
  await run("meta", "readwrite", (s) => s.put(id, "deviceId"));
  return id;
}

/** This browser's device identifier if it ever opened the sales screen (never creates one). */
export async function knownDeviceId(): Promise<string | null> {
  if (typeof indexedDB === "undefined") return null;
  return (await run<string | undefined>("meta", "readonly", (s) => s.get("deviceId"))) ?? null;
}
