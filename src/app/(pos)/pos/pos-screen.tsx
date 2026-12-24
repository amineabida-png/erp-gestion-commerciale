"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import Decimal from "decimal.js";
import { Minus, Plus, Printer, ScanBarcode, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/form-field";
import { Badge } from "@/components/ui/badge";
import { TicketReceipt, type ReceiptData } from "@/components/pos/ticket-receipt";
import { formatMoney } from "@/platform/i18n/format";
import type { Locale } from "@/platform/i18n/config";
import { computeTotals } from "@/modules/sales/totals";
import { computeTicketPayment } from "@/modules/pos/compute";
import { cashStamp } from "@/modules/sales/payments/stamp";
import { createTicketAction } from "@/modules/pos/actions";
import { ticketNumber } from "@/modules/pos/number";
import { deviceId, enqueue, loadCatalog, nextLocalSeq, pending as queued, saveCatalog, unblock, type QueuedTicket } from "@/components/pos/offline-store";
import { flushQueue } from "@/components/pos/sync";
import { prepareOffline } from "@/components/pos/register-sw";
import type { PosBootstrap, PosProduct, PosRegister } from "@/modules/pos/specs";

type CartLine = { product: PosProduct; quantity: string; discountPercent: string };
type Mode = "cash" | "card" | "mixed";
/** Cash only for now (owner's decision of 24/12/2026: no card until a CMI contract is signed). */
const POS_MODES: readonly Mode[] = ["cash"];

const REGISTER_KEY = "pos.registerId";
const amount = (v: string) => (/^\d+([.,]\d{0,2})?$/.test(v.trim()) ? v.trim().replace(",", ".") : null);

type BootResult = { ok: true; boot: PosBootstrap; cached: boolean } | { ok: false; key: string | null };

/**
 * Loads a register for this device; `key` is the server's message key (null when the network failed). Without
 * network, an offline-capable register opens from the copy kept on the device.
 */
async function fetchBoot(id: string): Promise<BootResult> {
  const device = await deviceId().catch(() => crypto.randomUUID());
  const res = await fetch(`/api/pos/bootstrap?registerId=${id}&deviceId=${device}`, { cache: "no-store", headers: { "x-pos-client": "1" } }).catch(() => null);
  const body = res ? await res.json().catch(() => null) : null;
  if (!res || !body) {
    const kept = await loadCatalog(id).catch(() => null);
    return kept ? { ok: true, boot: kept, cached: true } : { ok: false, key: null };
  }
  if (!res.ok) return { ok: false, key: typeof body.message === "string" ? body.message : null };
  return { ok: true, cached: false, boot: { ...body, session: body.session ? { ...body.session, openedAt: new Date(body.session.openedAt) } : null } };
}

const subscribeOnline = (cb: () => void) => {
  addEventListener("online", cb);
  addEventListener("offline", cb);
  return () => { removeEventListener("online", cb); removeEventListener("offline", cb); };
};
type QueueView = { count: number; blocked: QueuedTicket | null };

export function PosScreen({ registers, locale, canViewTickets }: { registers: PosRegister[]; locale: Locale; canViewTickets: boolean }) {
  const t = useTranslations("pos");
  const te = useTranslations();
  const money = (v: Decimal.Value) => formatMoney(v, locale);
  const [registerId, setRegisterId] = useState<string | null>(null);
  const [boot, setBoot] = useState<PosBootstrap | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [search, setSearch] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>("cash");
  const [received, setReceived] = useState("");
  const [cashPart, setCashPart] = useState("");
  const [cardReference, setCardReference] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);
  const [queue, setQueue] = useState<QueueView>({ count: 0, blocked: null });
  /** Offline-capable register: null while the device keeps its copy, then whether it can sell without network. */
  const [ready, setReady] = useState<boolean | null>(null);
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
  const scanRef = useRef<HTMLInputElement>(null);
  const tx = (key: string) => (te.has(key) ? te(key) : te("errors.generic"));

  const apply = useCallback((id: string, r: BootResult) => {
    setChoosing(false);
    if (!r.ok) return setLoadError(r.key ? (te.has(r.key) ? te(r.key) : te("errors.generic")) : t("loadFailed"));
    setLoadError(null);
    setRegisterId(id);
    setBoot(r.boot);
    if (!r.boot.register.offlineAllowed) return;
    if (r.cached) return setReady(true);
    setReady(null);
    void saveCatalog(r.boot).then(prepareOffline).then(setReady, () => setReady(false));
  }, [t, te]);

  const offlineReg = Boolean(boot?.register.offlineAllowed);
  /** Sends what is queued, then shows what is left. */
  const sync = useCallback(() => flushQueue().catch(() => null).then(() => queued()).then(
    (p) => setQueue({ count: p.length, blocked: p.find((q) => q.state === "blocked") ?? null }),
    () => undefined,
  ), []);
  useEffect(() => {
    if (!offlineReg) return;
    const kick = () => { void sync(); };
    const first = setTimeout(kick, 0);
    const timer = setInterval(kick, 15_000);
    addEventListener("online", kick);
    return () => { clearTimeout(first); clearInterval(timer); removeEventListener("online", kick); };
  }, [offlineReg, sync]);

  useEffect(() => {
    const saved = localStorage.getItem(REGISTER_KEY);
    if (saved && registers.some((r) => r.id === saved && r.sessionId)) fetchBoot(saved).then((r) => apply(saved, r));
  }, [registers, apply]);

  const choose = (id: string) => { localStorage.setItem(REGISTER_KEY, id); setChoosing(true); void fetchBoot(id).then((r) => apply(id, r)); };
  const leave = () => { localStorage.removeItem(REGISTER_KEY); setRegisterId(null); setBoot(null); setCart([]); setReady(null); };

  const totals = useMemo(() => computeTotals(cart.map((l) => ({
    quantity: l.quantity || "0", unitPriceHt: l.product.salePriceHt, discountPercent: l.discountPercent || "0", vatCode: l.product.vatCode, vatRate: l.product.vatRate,
  }))), [cart]);
  const ttc = totals.totalTtc;
  const cashAmount = mode === "cash" ? ttc : mode === "card" ? "0" : amount(cashPart) ?? "0";
  const cardAmount = new Decimal(ttc).minus(cashAmount).toFixed(2);
  // Nothing typed: the customer hands over the exact amount due (cash part + stamp), no change.
  const exactDue = new Decimal(cashAmount).plus(boot?.stamp.ratePercent && new Decimal(cashAmount).gt(0) ? cashStamp(cashAmount, boot.stamp.ratePercent) : 0).toFixed(2);
  const receivedValue = mode === "card" ? "0" : amount(received) ?? exactDue;
  const preview = useMemo(() => {
    try {
      return { ok: true as const, ...computeTicketPayment({ totalTtc: ttc, cashAmount, cardAmount, cashReceived: receivedValue, stampRatePercent: boot?.stamp.ratePercent ?? null }) };
    } catch (e) {
      return { ok: false as const, error: (e as { messageKey?: string }).messageKey ?? "errors.generic" };
    }
  }, [ttc, cashAmount, cardAmount, receivedValue, boot]);

  const add = (p: PosProduct) => {
    setNotice(null);
    setCart((c) => {
      const i = c.findIndex((l) => l.product.id === p.id);
      if (i === -1) return [...c, { product: p, quantity: "1", discountPercent: "0" }];
      return c.map((l, j) => (j === i ? { ...l, quantity: new Decimal(l.quantity || "0").plus(1).toString() } : l));
    });
  };
  const matches = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = boot?.products ?? [];
    return (q ? list.filter((p) => p.name.toLowerCase().includes(q) || p.reference.toLowerCase().includes(q) || p.barcode === search.trim()) : list).slice(0, 60);
  }, [search, boot]);

  const onScan = (e: React.FormEvent) => {
    e.preventDefault();
    const code = search.trim();
    if (!code || !boot) return;
    const exact = boot.products.find((p) => p.barcode === code) ?? boot.products.find((p) => p.reference.toLowerCase() === code.toLowerCase());
    const hit = exact ?? (matches.length === 1 ? matches[0] : null);
    if (hit) { add(hit); setSearch(""); } else setNotice(t("notFound", { code }));
  };

  const setLine = (i: number, patch: Partial<CartLine>) => setCart((c) => c.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const reset = () => { setCart([]); setReceived(""); setCashPart(""); setCardReference(""); setMode("cash"); setError(null); setReceipt(null); scanRef.current?.focus(); };

  async function validate() {
    if (!boot?.session || !cart.length || !preview.ok) return;
    setPending(true);
    setError(null);
    const id = crypto.randomUUID();
    const lines = cart.map((l) => ({ productId: l.product.id, quantity: l.quantity, discountPercent: l.discountPercent || "0" }));
    if (boot.register.offlineAllowed) return queueSale(id, lines).finally(() => setPending(false));
    try {
      const res = await createTicketAction({ id, sessionId: boot.session.id, lines, cashAmount, cardAmount, cashReceived: receivedValue, cardReference });
      if (!res.ok) return setError(tx(res.error.messageKey));
      setReceipt(receiptOf(res.data.number, false));
    } catch {
      setError(t("offlineBlocked"));
    } finally {
      setPending(false);
    }
  }

  /**
   * Offline-capable register: every sale is numbered on the device, kept in its queue, then sent in order (now if the
   * network is there). The ticket handed over carries the device's number, which the server checks and keeps.
   */
  async function queueSale(id: string, lines: { productId: string; quantity: string; discountPercent: string }[]) {
    const b = boot!;
    if (!b.fiscalYear) return setError(tx("errors.fiscal_year_missing"));
    try {
      const device = await deviceId();
      const seq = await nextLocalSeq(b.session!.id, b.nextSeq);
      const number = ticketNumber(b.register.code, b.fiscalYear.year, seq);
      const soldAt = new Date();
      const r = receiptOf(number, true, soldAt);
      const body = {
        id, sessionId: b.session!.id, deviceId: device, seq, soldAt: soldAt.toISOString(), cashAmount, cardAmount, cashReceived: receivedValue, cardReference,
        lines: cart.map((l, i) => ({ ...lines[i], unitPriceHt: l.product.salePriceHt, vatCode: l.product.vatCode, vatRate: l.product.vatRate })),
      };
      await enqueue({ id, sessionId: b.session!.id, registerId: b.register.id, seq, number, soldAt: body.soldAt, state: "pending", body, receipt: r });
      setReceipt(r);
      setQueue((q) => ({ ...q, count: q.count + 1 }));
      void sync();
    } catch {
      setError(t("queueFailed"));
    }
  }

  function receiptOf(number: string, offline: boolean, soldAt = new Date()): ReceiptData {
    return {
      number, soldAt, seller: boot!.seller, registerCode: boot!.register.code, status: "VALIDATED", offline,
      lines: cart.map((l, i) => ({ description: l.product.name, quantity: l.quantity, unitPriceHt: l.product.salePriceHt, discountPercent: l.discountPercent || "0", lineHt: totals.lines[i].lineHt, vatRate: l.product.vatRate })),
      vat: totals.vat, totalHt: totals.totalHt, totalVat: totals.totalVat, totalTtc: ttc,
      cashAmount: new Decimal(cashAmount).toFixed(2), cardAmount, stampAmount: preview.ok ? preview.stampAmount : "0.00",
      cashReceived: new Decimal(receivedValue).toFixed(2), changeGiven: preview.ok ? preview.changeGiven : "0.00",
    };
  }

  // ── Choix de la caisse ──
  if (!registerId || !boot) {
    const open = registers.filter((r) => r.sessionId);
    return (
      <main className="mx-auto max-w-3xl p-6">
        <header className="mb-6 flex items-center justify-between gap-4">
          <h1 className="text-2xl font-semibold">{t("title")}</h1>
          <Link href="/" className="text-accent hover:underline">{t("backToApp")}</Link>
        </header>
        {loadError ? <p role="alert" className="mb-4 rounded-md bg-danger-subtle px-3 py-2 text-sm text-danger">{loadError}</p> : null}
        {choosing ? <p role="status" className="text-muted">{t("loading")}</p> : null}
        {open.length === 0 ? (
          <div className="rounded-lg border border-border bg-surface p-6">
            <p className="mb-3">{t("noOpenSession")}</p>
            <Link href="/cash" className="text-accent hover:underline">{t("openCash")}</Link>
          </div>
        ) : (
          <>
            <p className="mb-3 text-muted">{t("chooseRegister")}</p>
            <div className="grid gap-3 sm:grid-cols-2">
              {open.map((r) => (
                <button key={r.id} type="button" onClick={() => choose(r.id)} className="min-h-16 rounded-lg border border-border bg-surface p-4 text-start text-lg font-medium hover:border-accent focus-visible:outline-2 focus-visible:outline-accent">
                  <bdi dir="ltr" className="font-mono">{r.code}</bdi> — {r.name}
                  {r.offlineAllowed ? <span className="mt-1 block text-sm font-normal text-muted">{t("offlineCapable")}</span> : null}
                </button>
              ))}
            </div>
          </>
        )}
      </main>
    );
  }

  // ── Écran de vente ──
  const disabled = !boot.session || !cart.length || !preview.ok || pending || (!offlineReg && !online);
  return (
    <div className="flex h-dvh flex-col">
      <header className="flex flex-wrap items-center gap-3 border-b border-border bg-surface px-4 py-2">
        <h1 className="text-lg font-semibold">{t("title")}</h1>
        <span className="text-muted"><bdi dir="ltr" className="font-mono">{boot.register.code}</bdi> — {boot.register.name}</span>
        {online ? <Badge tone="success">{t("online")}</Badge> : <Badge tone="warning">{t("offline")}</Badge>}
        <span className="ms-auto flex items-center gap-3 text-sm">
          {canViewTickets ? <Link href="/pos/tickets" className="text-accent hover:underline">{t("tickets")}</Link> : null}
          <button type="button" onClick={leave} className="text-accent hover:underline">{t("changeRegister")}</button>
          <Link href="/" className="text-accent hover:underline">{t("backToApp")}</Link>
        </span>
      </header>
      {!boot.session ? <p role="alert" className="bg-danger-subtle px-4 py-2 text-danger">{t("sessionClosed")}</p> : null}
      {!offlineReg && !online ? <p role="alert" className="bg-danger-subtle px-4 py-2 text-danger">{t("offlineBlocked")}</p> : null}
      {offlineReg ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-border bg-muted-subtle px-4 py-2 text-sm" role="status">
          <span>{ready === null ? t("preparingOffline") : ready ? t("offlineReady") : t("offlineUnavailable")}</span>
          <span className="font-medium">{queue.count ? t("toSend", { count: queue.count }) : t("allSent")}</span>
        </div>
      ) : null}
      {queue.blocked ? (
        <div role="alert" className="flex flex-wrap items-center gap-3 bg-danger-subtle px-4 py-2 text-sm text-danger">
          <span>{t("queueBlocked", { number: queue.blocked.number, reason: tx(queue.blocked.error?.code ?? "errors.generic") })}{queue.blocked.error?.expected ? ` ${t("expectedSeq", { expected: queue.blocked.error.expected })}` : ""}</span>
          <Button size="sm" variant="secondary" onClick={() => void unblock().then(sync)}>{t("retrySend")}</Button>
        </div>
      ) : null}
      <div className="grid min-h-0 flex-1 lg:grid-cols-[1fr_26rem]">
        <section className="flex min-h-0 flex-col p-4" aria-label={t("products")}>
          <form onSubmit={onScan} className="mb-3 flex gap-2">
            <label htmlFor="pos-scan" className="sr-only">{t("scanLabel")}</label>
            <div className="relative flex-1">
              <ScanBarcode className="pointer-events-none absolute start-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted" aria-hidden />
              <Input id="pos-scan" ref={scanRef} autoFocus autoComplete="off" value={search} onChange={(e) => { setSearch(e.target.value); setNotice(null); }} placeholder={t("scanPlaceholder")} className="h-12 ps-10 text-lg" aria-label={t("scanLabel")} />
            </div>
            <Button type="submit" size="lg">{t("add")}</Button>
          </form>
          {notice ? <p role="status" className="mb-2 text-sm text-danger">{notice}</p> : null}
          <ul className="grid min-h-0 flex-1 auto-rows-min grid-cols-2 gap-2 overflow-y-auto sm:grid-cols-3 xl:grid-cols-4">
            {matches.map((p) => (
              <li key={p.id}>
                <button type="button" onClick={() => add(p)} className="flex min-h-20 w-full flex-col justify-between rounded-lg border border-border bg-surface p-3 text-start hover:border-accent focus-visible:outline-2 focus-visible:outline-accent">
                  <span className="font-medium">{p.name}</span>
                  <span className="flex justify-between text-sm text-muted"><bdi dir="ltr" className="font-mono">{p.reference}</bdi><bdi dir="ltr">{money(p.priceTtc)}</bdi></span>
                </button>
              </li>
            ))}
          </ul>
        </section>

        <aside className="flex min-h-0 flex-col border-s border-border bg-surface" aria-label={t("cart")}>
          <ul className="min-h-0 flex-1 divide-y divide-border overflow-y-auto">
            {cart.length === 0 ? <li className="p-4 text-muted">{t("emptyCart")}</li> : null}
            {cart.map((l, i) => (
              <li key={l.product.id} className="space-y-2 p-3">
                <div className="flex items-start justify-between gap-2">
                  <span className="font-medium">{l.product.name}</span>
                  <bdi dir="ltr" className="tabular-nums">{money(new Decimal(totals.lines[i]?.lineHt ?? 0).times(new Decimal(100).plus(l.product.vatRate)).dividedBy(100).toDecimalPlaces(2))}</bdi>
                </div>
                <div className="flex items-center gap-2">
                  <Button size="sm" variant="secondary" aria-label={t("decrease", { name: l.product.name })} onClick={() => setLine(i, { quantity: Decimal.max(new Decimal(l.quantity || "1").minus(1), 1).toString() })}><Minus className="h-4 w-4" aria-hidden /></Button>
                  <Input aria-label={t("quantityOf", { name: l.product.name })} value={l.quantity} onChange={(e) => setLine(i, { quantity: e.target.value.replace(",", ".") })} inputMode="decimal" className="h-10 w-20 text-center" dir="ltr" />
                  <Button size="sm" variant="secondary" aria-label={t("increase", { name: l.product.name })} onClick={() => setLine(i, { quantity: new Decimal(l.quantity || "0").plus(1).toString() })}><Plus className="h-4 w-4" aria-hidden /></Button>
                  <Input aria-label={t("discountOf", { name: l.product.name })} value={l.discountPercent} onChange={(e) => setLine(i, { discountPercent: e.target.value.replace(",", ".") })} inputMode="decimal" className="h-10 w-16 text-center" dir="ltr" />
                  <span className="text-sm text-muted">%</span>
                  <Button size="sm" variant="ghost" aria-label={t("remove", { name: l.product.name })} onClick={() => setCart((c) => c.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" aria-hidden /></Button>
                </div>
              </li>
            ))}
          </ul>
          <div className="space-y-3 border-t border-border p-4">
            <div className="flex items-baseline justify-between text-sm text-muted"><span>{t("totalHt")}</span><bdi dir="ltr">{money(totals.totalHt)}</bdi></div>
            <div className="flex items-baseline justify-between"><span className="text-lg font-semibold">{t("total")}</span><bdi dir="ltr" data-testid="pos-total" className="text-3xl font-bold tabular-nums">{money(ttc)}</bdi></div>
            {POS_MODES.length > 1 ? <div className="grid grid-cols-3 gap-2" role="group" aria-label={t("paymentMode")}>
              {POS_MODES.map((m) => (
                <Button key={m} size="lg" variant={mode === m ? "primary" : "secondary"} aria-pressed={mode === m} onClick={() => setMode(m)}>{t(m)}</Button>
              ))}
            </div> : <p className="text-sm text-muted">{t("cashOnly")}</p>}
            {mode === "mixed" ? (
              <label className="block text-sm">{t("cashPart")}
                <Input value={cashPart} onChange={(e) => setCashPart(e.target.value)} inputMode="decimal" dir="ltr" className="mt-1 h-11 text-lg" />
              </label>
            ) : null}
            {mode !== "card" ? (
              <label className="block text-sm">{t("received")}
                <Input value={received} onChange={(e) => setReceived(e.target.value)} inputMode="decimal" dir="ltr" className="mt-1 h-11 text-lg" />
              </label>
            ) : null}
            {mode !== "cash" ? (
              <label className="block text-sm">{t("cardReference")}
                <Input value={cardReference} onChange={(e) => setCardReference(e.target.value)} maxLength={60} dir="ltr" className="mt-1 h-11" />
              </label>
            ) : null}
            {mode !== "card" && preview.ok ? (
              <dl className="space-y-1 text-sm">
                <div className="flex justify-between"><dt>{t("stamp")}</dt><dd dir="ltr" data-testid="pos-stamp">{money(preview.stampAmount)}</dd></div>
                <div className="flex justify-between"><dt>{t("cashDue")}</dt><dd dir="ltr">{money(preview.cashDue)}</dd></div>
                <div className="flex justify-between text-lg font-semibold"><dt>{t("change")}</dt><dd dir="ltr" data-testid="pos-change">{money(preview.changeGiven)}</dd></div>
              </dl>
            ) : null}
            {!preview.ok && cart.length ? <p role="status" className="text-sm text-danger">{tx(preview.error)}</p> : null}
            {error ? <p role="alert" className="rounded-md bg-danger-subtle px-3 py-2 text-sm text-danger">{error}</p> : null}
            <Button size="lg" className="h-14 w-full text-lg" disabled={disabled} loading={pending} onClick={validate}>{t("validate")}</Button>
          </div>
        </aside>
      </div>

      <Dialog open={Boolean(receipt)} onOpenChange={(o) => { if (!o) reset(); }} title={t("receiptTitle")}>
        {receipt ? (
          <>
            <div className="receipt-print max-h-[60vh] overflow-y-auto border border-border"><TicketReceipt ticket={receipt} locale={locale} tr={(k, v) => t(k, v)} /></div>
            <div className="mt-4 flex justify-end gap-2">
              <Button variant="secondary" onClick={() => window.print()}><Printer className="h-4 w-4" aria-hidden />{t("print")}</Button>
              <Button onClick={reset}>{t("newSale")}</Button>
            </div>
          </>
        ) : null}
      </Dialog>
    </div>
  );
}
