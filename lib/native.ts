// Bridge to the TripMate Android app (a plain WebView app, no Chrome needed).
// In a normal browser these fall back to the usual web behaviour.
type Bridge = { print: (title: string) => void; saveFile: (name: string, text: string) => void };

export const nativeApp = (): Bridge | null =>
  typeof window !== "undefined" && (window as any).TripMateAndroid ? ((window as any).TripMateAndroid as Bridge) : null;

export function printPage(title?: string) {
  const n = nativeApp();
  if (title) document.title = title;
  if (n) n.print(title || document.title || "TripMate");
  else window.print();
}

/** Opens an in-app page: a new tab on the web, the same view (with Back) in the Android app. */
export function openPage(url: string) {
  if (nativeApp()) location.href = url;
  else window.open(url, "_blank");
}

export function saveText(name: string, text: string, type = "application/json") {
  const n = nativeApp();
  if (n) return n.saveFile(name, text);
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
}
