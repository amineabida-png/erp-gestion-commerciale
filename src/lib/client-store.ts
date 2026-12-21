"use client";

import { useSyncExternalStore } from "react";

// Tiny browser-side stores read with useSyncExternalStore (no setState-in-effect, no hydration mismatch:
// the server snapshot is used for the first render, then the real value).
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  window.addEventListener("storage", l);
  return () => {
    listeners.delete(l);
    window.removeEventListener("storage", l);
  };
};

export function useSidebarCollapsed(): [boolean, () => void] {
  const collapsed = useSyncExternalStore(subscribe, () => localStorage.getItem("sidebar-collapsed") === "1", () => false);
  return [collapsed, () => { localStorage.setItem("sidebar-collapsed", collapsed ? "0" : "1"); emit(); }];
}

function isDark() {
  const root = document.documentElement;
  return root.classList.contains("dark") || (!root.classList.contains("light") && matchMedia("(prefers-color-scheme: dark)").matches);
}

export function useDarkTheme(): [boolean, () => void] {
  const dark = useSyncExternalStore(subscribe, isDark, () => false);
  return [dark, () => {
    const next = !dark;
    const root = document.documentElement;
    root.classList.toggle("dark", next);
    root.classList.toggle("light", !next);
    document.cookie = `theme=${next ? "dark" : "light"}; path=/; max-age=31536000; samesite=lax`;
    emit();
  }];
}
