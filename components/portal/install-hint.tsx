"use client";

import { Share, X } from "lucide-react";
import { useState, useSyncExternalStore } from "react";

const KEY = "studio-anju:install-hint-dismissed";
const subscribeNothing = () => () => {};

// Safari on an iPhone or iPad, not already opened from the home screen, and not dismissed before.
// iPads ask for the desktop site, so they report as a Mac with a touch screen.
function shouldShow(): boolean {
  try {
    const ua = navigator.userAgent;
    const apple = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
    const safari = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|GSA\//.test(ua);
    const standalone = (navigator as Navigator & { standalone?: boolean }).standalone === true || window.matchMedia("(display-mode: standalone)").matches;
    return apple && safari && !standalone && localStorage.getItem(KEY) !== "yes";
  } catch {
    return false;
  }
}

/** A card telling iPhone and iPad Safari users how to add Studio Anju to their home screen. Shown until dismissed. */
export function InstallHint() {
  const eligible = useSyncExternalStore(subscribeNothing, shouldShow, () => false);
  const [dismissed, setDismissed] = useState(false);
  if (!eligible || dismissed) return null;

  return (
    <aside aria-label="Add to Home Screen" className="rise mb-8 flex items-start gap-4 rounded-2xl bg-card p-5 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] sm:p-6">
      {/* eslint-disable-next-line @next/next/no-img-element -- a small static icon */}
      <img src="/brand/apple-touch-icon.png" alt="" width={48} height={48} className="size-12 shrink-0 rounded-xl" />
      <div className="min-w-0 flex-1">
        <p className="font-heading text-[1.45rem] leading-tight">Add to Your Home Screen</p>
        <p className="mt-1 text-[15px] leading-relaxed text-muted-foreground">
          Open your project like an app. Tap <Share aria-label="Share" className="inline size-4 align-[-2px]" strokeWidth={1.8} /> Share in Safari, then choose <span className="font-medium text-foreground">Add to Home Screen</span>.
        </p>
      </div>
      <button
        type="button"
        aria-label="Dismiss"
        className="-mr-2 -mt-2 inline-flex size-11 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
        onClick={() => {
          try {
            localStorage.setItem(KEY, "yes");
          } catch {}
          setDismissed(true);
        }}
      >
        <X aria-hidden className="size-5" />
      </button>
    </aside>
  );
}
