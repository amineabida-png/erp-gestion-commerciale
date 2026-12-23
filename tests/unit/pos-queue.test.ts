import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it } from "vitest";
import { deviceId, enqueue, markSent, nextLocalSeq, pending, type QueuedTicket } from "@/components/pos/offline-store";
import { flushQueue } from "@/components/pos/sync";

const S = "11111111-1111-4111-8111-111111111111";
const ticket = (seq: number, sessionId = S): QueuedTicket => ({
  id: `00000000-0000-4000-8000-${String(seq).padStart(12, "0")}`,
  sessionId, registerId: "22222222-2222-4222-8222-222222222222", seq, number: `TK-C1-2026-${String(seq).padStart(6, "0")}`,
  soldAt: new Date(2026, 11, 23, 10, seq).toISOString(), state: "pending", body: { seq }, receipt: null,
});
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

beforeEach(() => {
  // A fresh browser database for each test.
  globalThis.indexedDB = new IDBFactory();
});

describe("file locale du point de vente", () => {
  it("numérotation locale continue après rechargement", async () => {
    expect(await nextLocalSeq(S, 1)).toBe(1);
    await enqueue(ticket(1));
    await enqueue(ticket(2));
    await markSent(ticket(1).id, ticket(1).number);
    // Nothing is kept in memory: a reload reads the same database.
    expect(await nextLocalSeq(S, 1)).toBe(3);
    expect(await nextLocalSeq(S, 7)).toBe(7); // the server is ahead (tickets from another device before binding)
    expect(await nextLocalSeq("33333333-3333-4333-8333-333333333333", null)).toBe(1);
    const id = await deviceId();
    expect(await deviceId()).toBe(id);
  });

  it("flushQueue envoie dans l'ordre et s'arrête à la première erreur réseau", async () => {
    for (const n of [3, 1, 2]) await enqueue(ticket(n));
    const seen: number[] = [];
    const fetcher = async (_url: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      seen.push(body.seq);
      if (body.seq === 2) throw new TypeError("Failed to fetch");
      return json(200, { id: "x", number: `TK-C1-2026-00000${body.seq}`, replayed: false });
    };
    expect(await flushQueue(fetcher)).toEqual({ sent: 1, failed: { id: ticket(2).id, code: "NETWORK" } });
    expect(seen).toEqual([1, 2]);
    expect((await pending()).map((t) => [t.seq, t.state])).toEqual([[2, "pending"], [3, "pending"]]);
  });

  it("409 pos_sequence_gap : file bloquée, ticket conservé", async () => {
    await enqueue(ticket(1));
    await enqueue(ticket(2));
    let calls = 0;
    const fetcher = async () => { calls++; return json(409, { code: "CONFLICT", message: "errors.pos_sequence_gap", expected: 4 }); };
    expect(await flushQueue(fetcher)).toEqual({ sent: 0, failed: { id: ticket(1).id, code: "errors.pos_sequence_gap" } });
    const left = await pending();
    expect(left.map((t) => [t.seq, t.state])).toEqual([[1, "blocked"], [2, "pending"]]);
    expect(left[0].error).toEqual({ code: "errors.pos_sequence_gap", expected: 4 });
    // A blocked queue is never sent again on its own (nor erased).
    expect(await flushQueue(fetcher)).toEqual({ sent: 0, failed: { id: ticket(1).id, code: "errors.pos_sequence_gap" } });
    expect(calls).toBe(1);
  });

  it("rejeu (replayed) : marqué envoyé", async () => {
    await enqueue(ticket(1));
    const fetcher = async () => json(200, { id: ticket(1).id, number: ticket(1).number, replayed: true });
    expect(await flushQueue(fetcher)).toEqual({ sent: 1, failed: null });
    expect(await pending()).toEqual([]);
  });
});
