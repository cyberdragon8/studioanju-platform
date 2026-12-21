"use client";

import Link from "next/link";
import { useEffect } from "react";

const TITLE = "Something Went Wrong | Studio Anju";

// After a new release, a tab opened earlier can ask for page code that no longer exists. That is not a real fault:
// loading the page again fixes it, so it is done once, straight away, instead of showing this screen.
const STALE = /ChunkLoadError|Loading (CSS )?chunk|dynamically imported module|Importing a module script failed|error loading dynamically|Failed to find Server Action/i;
const RELOADED_KEY = "studioanju:reloaded-after-release";

function isStaleRelease(error: Error) {
  return STALE.test(`${error.name} ${error.message}`);
}

// Shown when a page fails while loading. The reference matches the entry in the server logs.
export default function PageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  // An error screen cannot set a title the usual way, so the tab is renamed while it shows. Trying again puts the
  // page's own title back, unless the next page has already set a new one.
  useEffect(() => {
    // In the person's own browser console, where the full error helps and no server log is written.
    // eslint-disable-next-line no-restricted-syntax
    console.error("Page error", error);
    if (!error.digest) {
      // Failed in the browser, so the server never saw it: send it to the server log so it can be found and fixed.
      void fetch("/api/client-error", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ path: window.location.pathname, name: error.name, message: error.message, stack: error.stack }), keepalive: true }).catch(() => undefined);
    }
    if (!isStaleRelease(error)) return;
    const last = Number(sessionStorage.getItem(RELOADED_KEY) ?? 0);
    if (Date.now() - last < 60_000) return;
    sessionStorage.setItem(RELOADED_KEY, String(Date.now()));
    window.location.reload();
  }, [error]);
  useEffect(() => {
    const before = document.title;
    document.title = TITLE;
    return () => {
      if (document.title === TITLE) document.title = before;
    };
  }, []);
  return (
    <main className="flex min-h-dvh flex-col items-start justify-center px-6 sm:px-12">
      <p className="text-sm uppercase tracking-[0.3em] text-muted-foreground">Studio Anju</p>
      <h1 className="mt-4 max-w-2xl text-5xl leading-[1.08]">Something went wrong on our side.</h1>
      <p className="mt-5 max-w-xl text-lg text-muted-foreground">Your work up to your last save is safe. Try again, and if it keeps happening, contact support and quote the reference below.</p>
      {error.digest ? <p className="mt-4 text-sm text-muted-foreground">Reference: {error.digest}</p> : null}
      <div className="mt-8 flex flex-wrap items-center gap-x-8 gap-y-3">
        <button type="button" onClick={reset} className="bg-foreground px-5 py-2.5 text-sm font-medium text-background">
          Try Again
        </button>
        <button type="button" onClick={() => window.location.reload()} className="underline underline-offset-4">
          Reload Page
        </button>
        <Link href="/help/support" className="underline underline-offset-4">
          Contact Support
        </Link>
      </div>
    </main>
  );
}
