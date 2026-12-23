import { markBlocked, markSent, pending } from "./offline-store";

export type FlushResult = { sent: number; failed: { id: string; code: string } | null };
type Fetcher = (url: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

let running: Promise<FlushResult> | null = null;

/**
 * Sends the queued tickets one by one, in order. Stops at the first failure: a network or server outage (or an
 * expired login) leaves the ticket queued for the next try; any other refusal blocks the queue and keeps the ticket
 * (it is shown in red; a sequence gap or another device never resolves by retrying).
 */
export function flushQueue(fetcher: Fetcher = fetch): Promise<FlushResult> {
  running ??= send(fetcher).finally(() => { running = null; });
  return running;
}

async function send(fetcher: Fetcher): Promise<FlushResult> {
  let sent = 0;
  for (const t of await pending()) {
    if (t.state === "blocked") return { sent, failed: { id: t.id, code: t.error?.code ?? "errors.generic" } };
    let res: Response;
    try {
      res = await fetcher("/api/pos/tickets", { method: "POST", headers: { "content-type": "application/json", "x-pos-client": "1" }, body: JSON.stringify(t.body), credentials: "same-origin" });
    } catch {
      return { sent, failed: { id: t.id, code: "NETWORK" } };
    }
    const body = await res.json().catch(() => null) as { number?: string; message?: string; expected?: number } | null;
    if (res.ok && body?.number) {
      await markSent(t.id, body.number);
      sent++;
      continue;
    }
    const code = body?.message ?? "errors.generic";
    if (res.status === 401 || res.status >= 500 || !body) return { sent, failed: { id: t.id, code: res.status === 401 ? code : "NETWORK" } };
    await markBlocked(t.id, { code, ...(body.expected ? { expected: body.expected } : {}) });
    return { sent, failed: { id: t.id, code } };
  }
  return { sent, failed: null };
}
