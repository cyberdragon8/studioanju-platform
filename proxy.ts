import { NextResponse, type NextRequest } from "next/server";
import { inboxPathForMail } from "@/lib/inbox/redirects";

const rootDomain = process.env.NEXT_PUBLIC_ROOT_DOMAIN ?? "studioanju.com.au";
// Every signed-in area of the product. A new top-level folder under app/(app) belongs here.
const protectedPaths = [
  "/dashboard",
  "/inbox",
  "/leads",
  "/proposals",
  "/projects",
  "/clients",
  "/calendar",
  "/arriving",
  "/time",
  "/tasks",
  "/catalogue",
  "/suppliers",
  "/finishes",
  "/finance",
  "/reports",
  "/supplier-payments",
  "/portal",
  "/messages",
  "/settings",
  "/help",
];
// Everything the app host serves: the signed-in areas, plus the pages people reach without signing in.
// /unsubscribe is public on purpose: the link in an email must work without signing in.
// /mail is the old home of project email. It now redirects to the Email tab of the Inbox.
const appPaths = ["/present", "/sign", "/sign-in", "/unsubscribe", "/mail", ...protectedPaths];
const sessionCookies = ["better-auth.session_token", "__Secure-better-auth.session_token"];

const under = (paths: string[], pathname: string) => paths.some((p) => pathname === p || pathname.startsWith(`${p}/`));

// www serves the marketing site, app serves the product. Other hosts (local, previews) serve everything.
export function proxy(request: NextRequest) {
  const host = (request.headers.get("host") ?? "").toLowerCase();
  const { pathname, search } = request.nextUrl;

  if (host === `app.${rootDomain}` && pathname === "/") {
    return NextResponse.redirect(new URL("/dashboard", request.url));
  }
  if ((host === rootDomain || host === `www.${rootDomain}`) && under(appPaths, pathname)) {
    return NextResponse.redirect(`https://app.${rootDomain}${pathname}${search}`);
  }
  // Mail moved into the Inbox. Old links, bookmarks and emails land on the same view there.
  const moved = inboxPathForMail(pathname, search);
  if (moved) return NextResponse.redirect(new URL(moved, request.url));
  // A quick check that a session cookie exists. The real session check happens on the server for every page and action.
  if (under(protectedPaths, pathname) && !sessionCookies.some((name) => request.cookies.has(name))) {
    return NextResponse.redirect(new URL("/sign-in", request.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|brand|favicon.ico|.well-known/workflow/).*)"],
};
