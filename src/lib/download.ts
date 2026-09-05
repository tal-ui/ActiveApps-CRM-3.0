// Getting a file to the person: a browser download on the web, the iOS share
// sheet in the native app. Inside Capacitor's WKWebView a blob: URL is a dead
// end — `<a download>` and jsPDF's save() do nothing — so the native path
// writes the bytes to the app's cache and hands the file to Share, which
// offers Quick Look, Save to Files, AirDrop and Mail. The plugins are
// imported only on native, so the web bundle does not carry them (the same
// shape as the status-bar sync in theme.ts).
import { Capacitor } from "@capacitor/core";

export type SaveResult = "downloaded" | "shared" | "cancelled";

export function isNative(): boolean {
  return Capacitor.isNativePlatform();
}

function toBlob(data: Blob | Uint8Array, mime: string): Blob {
  return data instanceof Blob ? data : new Blob([data as BlobPart], { type: mime });
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error("Could not read the file."));
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.readAsDataURL(blob);
  });
}

/** A name the filesystem accepts: the display name stays on the share sheet. */
function safeName(filename: string): string {
  return filename.replace(/[^\w.-]+/g, "_");
}

function downloadInBrowser(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Revoked later rather than at once: a large PDF may still be streaming
  // into the download when click() returns.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

async function shareNative(blob: Blob, filename: string): Promise<SaveResult> {
  const [{ Filesystem, Directory }, { Share }] = await Promise.all([
    import("@capacitor/filesystem"),
    import("@capacitor/share"),
  ]);
  const { uri } = await Filesystem.writeFile({
    path: `exports/${safeName(filename)}`,
    data: await blobToBase64(blob),
    directory: Directory.Cache,
    recursive: true,
  });
  try {
    await Share.share({ title: filename, files: [uri] });
    return "shared";
  } catch (e) {
    // Dismissing the sheet is not an error worth showing.
    if (/cancel/i.test(String((e as Error)?.message ?? e))) return "cancelled";
    throw e;
  }
}

/** Save a generated file: download in a browser, share sheet in the app. */
export async function saveOrShareFile(
  data: Blob | Uint8Array,
  filename: string,
  mime: string,
): Promise<SaveResult> {
  const blob = toBlob(data, mime);
  if (isNative()) return shareNative(blob, filename);
  downloadInBrowser(blob, filename);
  return "downloaded";
}

/** Show a generated document: a new tab in a browser, the share sheet in the app. */
export async function previewOrShareBlob(blob: Blob, filename: string): Promise<void> {
  if (isNative()) {
    await shareNative(blob, filename);
    return;
  }
  const url = URL.createObjectURL(blob);
  window.open(url, "_blank", "noopener");
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Open a web address: a new tab in a browser, the in-app browser in the app. */
export async function openExternal(url: string): Promise<void> {
  if (isNative()) {
    const { Browser } = await import("@capacitor/browser");
    await Browser.open({ url });
    return;
  }
  window.open(url, "_blank", "noopener");
}
