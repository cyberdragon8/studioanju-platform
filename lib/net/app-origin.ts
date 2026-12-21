// The app's own address, from configuration. Links in emails, texts and payment pages are built from it, never from
// the Host or X-Forwarded-Host of the request, which the person making the request controls.
export function configuredOrigin(): string {
  const configured = process.env.BETTER_AUTH_URL?.trim();
  if (configured) {
    try {
      return new URL(configured).origin;
    } catch {
      // Fall through to the platform's own addresses.
    }
  }
  const live = `https://app.${process.env.NEXT_PUBLIC_ROOT_DOMAIN ?? "studioanju.com.au"}`;
  if (process.env.VERCEL_ENV === "production") return live;
  // A preview deployment's own fixed address, set by the platform.
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  if (process.env.NODE_ENV === "production") return live;
  return `http://localhost:${process.env.PORT ?? "3000"}`;
}
