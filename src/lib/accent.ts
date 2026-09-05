// Accent store — which colour preset the workspace wears, applied as the
// `data-accent` attribute on <html>. Mirrors lib/theme.ts: index.html sets
// the attribute before first paint from a localStorage cache; the workspace
// setting (workspace_settings.uiAccent) is the source of truth and Protected
// refreshes the cache from it on every load, so a tampered cache can never
// disagree with the store for more than one paint.
//
// The presets themselves are CSS — see the "Accent presets" blocks in
// index.css. This module only knows their names.
import { useSyncExternalStore } from "react";

export const ACCENTS = ["mint", "ocean", "violet", "rose", "graphite"] as const;
export type Accent = (typeof ACCENTS)[number];
export const DEFAULT_ACCENT: Accent = "mint";

export interface AccentInfo {
  key: Accent;
  label: string;
  /** The accent as it renders in each theme — for swatches. Generated from
   *  the same oklch table as the CSS. */
  swatch: { dark: string; light: string };
  /** The print variant, offered to pdfAccentColor when a preset is chosen.
   *  Mint keeps the brand hex; print deepens it itself (pdfBrand.ts). */
  print: string;
}

export const ACCENT_INFO: readonly AccentInfo[] = [
  { key: "mint", label: "Mint", swatch: { dark: "#3cc998", light: "#009267" }, print: "#3CC998" },
  { key: "ocean", label: "Ocean", swatch: { dark: "#3faff3", light: "#1f74bf" }, print: "#1F74BF" },
  { key: "violet", label: "Violet", swatch: { dark: "#b48df4", light: "#763ebd" }, print: "#763EBD" },
  { key: "rose", label: "Rose", swatch: { dark: "#e882c8", light: "#b73095" }, print: "#B73095" },
  { key: "graphite", label: "Graphite", swatch: { dark: "#b6becb", light: "#4f5661" }, print: "#4F5661" },
];

const STORAGE_KEY = "aa-crm-accent";
const listeners = new Set<() => void>();

export function isAccent(v: unknown): v is Accent {
  return typeof v === "string" && (ACCENTS as readonly string[]).includes(v);
}

export function getAccent(): Accent {
  const attr = document.documentElement.getAttribute("data-accent");
  return isAccent(attr) ? attr : DEFAULT_ACCENT;
}

function apply(accent: Accent): void {
  if (accent === DEFAULT_ACCENT) {
    document.documentElement.removeAttribute("data-accent");
  } else {
    document.documentElement.setAttribute("data-accent", accent);
  }
  listeners.forEach((l) => l());
}

/** Apply the workspace's accent and cache it for the pre-paint script. */
export function setAccent(accent: Accent): void {
  apply(accent);
  try {
    localStorage.setItem(STORAGE_KEY, accent);
  } catch {
    /* storage unavailable — the next load flashes, nothing worse */
  }
}

/** Apply without caching — the picker's hover preview and unsaved choice. */
export function previewAccent(accent: Accent): void {
  apply(accent);
}

/** React hook: the accent currently applied, re-rendering on change. */
export function useAccent(): Accent {
  return useSyncExternalStore(
    (onChange) => {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
    getAccent,
    () => DEFAULT_ACCENT,
  );
}
