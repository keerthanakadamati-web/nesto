let cachedLogoPromise: Promise<string | null> | null = null;

/** Loads `/sadancloud-logo.png` as a base64 Data URL for jsPDF headers. Returns null in non-browser/test environments. */
export function loadPdfLogoDataUrl(): Promise<string | null> {
  if (typeof window === "undefined" || typeof fetch === "undefined" || typeof FileReader === "undefined") {
    return Promise.resolve(null);
  }
  if (!cachedLogoPromise) {
    cachedLogoPromise = fetch("/sadancloud-logo.png?v=3")
      .then((res) => (res.ok ? res.blob() : null))
      .then((blob) => {
        if (!blob) return null;
        return new Promise<string | null>((resolve) => {
          const reader = new FileReader();
          reader.onloadend = () => resolve(typeof reader.result === "string" ? reader.result : null);
          reader.onerror = () => resolve(null);
          reader.readAsDataURL(blob);
        });
      })
      .catch(() => null);
  }
  return cachedLogoPromise;
}
