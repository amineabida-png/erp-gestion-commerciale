"use client";

import { useEffect } from "react";

/** Installs the point-of-sale service worker (scope /pos). Without support (or over plain http) the screen stays online only. */
export function RegisterServiceWorker() {
  useEffect(() => {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js", { scope: "/pos" }).catch(() => undefined);
  }, []);
  return null;
}

/**
 * Asks the service worker to keep the sales page and the files it was loaded with, so it reopens without network.
 * Resolves false when this browser cannot (no service worker) or the copy failed.
 */
export async function prepareOffline(): Promise<boolean> {
  if (!("serviceWorker" in navigator)) return false;
  const reg = await Promise.race([navigator.serviceWorker.ready, new Promise<null>((r) => setTimeout(() => r(null), 15_000))]);
  if (!reg?.active) return false;
  const urls = performance.getEntriesByType("resource").map((e) => e.name).filter((n) => n.startsWith(`${location.origin}/_next/static/`));
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = (e) => resolve(Boolean(e.data?.ok));
    reg.active!.postMessage({ type: "precache", urls }, [channel.port2]);
    setTimeout(() => resolve(false), 60_000);
  });
}
