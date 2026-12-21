"use client";

import { useEffect } from "react";

// A little under the five minutes the signed session cookie lasts (session.cookieCache in lib/auth).
const EVERY_MS = 4 * 60 * 1000;

/**
 * Keeps the short-lived session cookie fresh while the app is open, so pages can read the session without a
 * database lookup. Pages cannot set cookies themselves, so this asks the sign in service, which checks the session
 * in the database and writes a new cookie. A session that was signed out elsewhere gets its cookies cleared here.
 * Draws nothing.
 */
export function SessionKeepAlive() {
  useEffect(() => {
    let last = 0;
    const refresh = () => {
      if (document.visibilityState !== "visible" || Date.now() - last < EVERY_MS - 5000) return;
      last = Date.now();
      fetch("/api/auth/get-session?disableCookieCache=true", { cache: "no-store", credentials: "same-origin" })
        // Read the small answer to the end, so the request is finished and its connection freed.
        .then((res) => res.text())
        .catch(() => {});
    };
    refresh();
    const timer = window.setInterval(refresh, EVERY_MS);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  return null;
}
