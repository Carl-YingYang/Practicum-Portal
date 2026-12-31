/** The public origin of this deployment for building links (reset links,
 * join links, QR codes). APP_ORIGIN wins when set; otherwise the request's
 * own protocol + host — joined with a proper `://`. A missing colon (the
 * old `${protocol}//host` bug) produced `http//host` whenever APP_ORIGIN
 * was unset, breaking reset links, join links and QR codes on localhost. */
export function appOriginFromRequest(
  request: { url: string; headers: { get(name: string): string | null } },
  env?: { APP_ORIGIN?: string },
): string {
  const configured = (env ?? process.env).APP_ORIGIN;
  if (configured) return configured.replace(/\/+$/, "");
  const protocol =
    request.headers.get("x-forwarded-proto") ??
    new URL(request.url).protocol.replace(":", "");
  const host = request.headers.get("host") ?? "localhost:3000";
  return `${protocol}://${host}`;
}
