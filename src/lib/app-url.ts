const DEFAULT_BASE_URL = "https://wholesale-orders-4a71.apps.grok.bot";

// For links inside emails only. The host forwards requests with its own address in Host,
// so the request cannot tell us the site's address.
export function appBaseUrl(): string {
  const configured = process.env.APP_BASE_URL?.trim() ?? "";
  if (configured !== "") {
    try {
      const url = new URL(configured);
      if (url.protocol === "https:" || url.protocol === "http:") return url.origin;
    } catch {
      // Falls back to the published address below.
    }
  }
  return DEFAULT_BASE_URL;
}
