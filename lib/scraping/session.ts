import "server-only";
import { assertPublicUrl, FetchBlockedError } from "@/lib/net/safe-fetch";
import { CookieJar, findLoginForm, hasPasswordBox, sameSite } from "./login-form";
import { BOT_USER_AGENT } from "@/lib/net/user-agent";

const userAgent = BOT_USER_AGENT;

export class LoginError extends Error {}

// One request that carries the session's cookies, follows redirects by hand so every hop is checked
// against private addresses, and never sends the cookies to a different site.
async function sessionRequest(jar: CookieJar, host: string, input: string, init: { method: "GET" | "POST"; body?: string; referer?: string }) {
  let url = await assertPublicUrl(input);
  let method = init.method;
  let body = init.body;
  for (let hop = 0; hop < 6; hop++) {
    const own = sameSite(url.toString(), host);
    const response = await fetch(url, {
      method,
      body,
      redirect: "manual",
      signal: AbortSignal.timeout(25000),
      headers: {
        "User-Agent": userAgent,
        Accept: "text/html,application/xhtml+xml",
        ...(own && jar.size ? { Cookie: jar.header() } : {}),
        ...(body ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
        ...(init.referer ? { Referer: init.referer, Origin: new URL(init.referer).origin } : {}),
      },
    });
    if (own) jar.absorb(response.headers.getSetCookie());
    if (response.status >= 300 && response.status < 400 && response.headers.get("location")) {
      url = await assertPublicUrl(new URL(response.headers.get("location")!, url));
      // After a form post, a redirect is followed with a plain page request.
      method = "GET";
      body = undefined;
      continue;
    }
    const text = (await response.text()).slice(0, 3_000_000);
    return { status: response.status, url: url.toString(), text };
  }
  throw new FetchBlockedError("The portal redirected too many times.");
}

// Signs in to a supplier's trade portal through its ordinary sign in form and returns the session cookies.
// This works for portals that render their sign in form in the page. Portals that build the form with
// scripts, or that add a captcha or a code sent by text, cannot be signed in to this way.
export async function signInToPortal(input: { loginUrl: string; username: string; password: string }): Promise<{ cookie: string; host: string }> {
  const host = new URL(input.loginUrl).hostname;
  const jar = new CookieJar();
  let page;
  try {
    page = await sessionRequest(jar, host, input.loginUrl, { method: "GET" });
  } catch (error) {
    throw new LoginError(error instanceof FetchBlockedError ? `The sign in page could not be opened. ${error.message}` : "The sign in page could not be opened.");
  }
  const form = findLoginForm(page.text, page.url);
  if (!form) throw new LoginError("No sign in form was found on that page. Check the sign in page address. If the form only appears after the page loads, this portal needs a custom setup.");

  const values = new URLSearchParams({ ...form.fields, [form.userField]: input.username, [form.passwordField]: input.password });
  const result =
    form.method === "post"
      ? await sessionRequest(jar, host, form.action, { method: "POST", body: values.toString(), referer: page.url })
      : await sessionRequest(jar, host, `${form.action}${form.action.includes("?") ? "&" : "?"}${values}`, { method: "GET", referer: page.url });

  // Being shown a password box again means the sign in was turned down.
  if (result.status >= 400 || hasPasswordBox(result.text)) throw new LoginError("The portal did not accept the login. Check the username and password saved for this supplier.");
  if (!jar.size) throw new LoginError("The portal did not start a session after signing in.");
  return { cookie: jar.header(), host };
}
