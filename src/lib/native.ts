// What the native shell needs that the web app does not know about. Called
// once from main.tsx; does nothing in a browser.
import { Capacitor } from "@capacitor/core";
import { openExternal } from "./download";

/**
 * External links: Capacitor's WKWebView hands a target="_blank" link to
 * Safari, which drops the person out of the app. Routing the click through
 * the in-app browser keeps them in it, with a Done button back. Capturing,
 * because some link components stop propagation.
 */
export function installNativeBridges(): void {
  if (!Capacitor.isNativePlatform()) return;
  document.addEventListener(
    "click",
    (e) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const target = e.target as Element | null;
      const a = target?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target !== "_blank" || !/^https?:\/\//i.test(a.href)) return;
      e.preventDefault();
      void openExternal(a.href);
    },
    true,
  );
}
