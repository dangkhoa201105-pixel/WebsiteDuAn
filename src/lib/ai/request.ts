// Next.js may normalize request.nextUrl.hostname to localhost behind a proxy.
// Compare browser Origin with the actual HTTP Host, not the internal URL.
export function isSameOrigin(headers: Headers) {
  const origin = headers.get("origin");
  const host = headers.get("host");
  if (!origin || !host || headers.get("sec-fetch-site") === "cross-site") return false;
  try {
    const url = new URL(origin);
    return (url.protocol === "https:" || url.protocol === "http:") && url.host.toLowerCase() === host.toLowerCase();
  } catch { return false; }
}
