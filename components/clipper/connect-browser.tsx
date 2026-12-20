"use client";

import { Check, Loader2, Puzzle } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { connectThisBrowser, revokeClipperToken } from "@/app/(app)/catalogue/clipper/actions";
import { PasteKey } from "@/components/clipper/connections";
import { CONNECTION_TIP } from "@/components/clipper/setup-steps";
import { Button, buttonVariants } from "@/components/ui/button";
import { CLIPPER_VERSION } from "@/lib/clipper/connect";
import { askExtensionToCloseTab, handKeyToExtension, pingExtension } from "@/lib/clipper/extension-client";

// One click connect. Finds the Web Clipper in this browser, makes a connection for it and hands it over, so
// nobody copies or pastes anything. When the extension's id came only from the link, and is not the packaged
// Web Clipper's, the person confirms with a click first, so a link cannot send a key to some other extension.

type State = { step: "finding" } | { step: "confirm" } | { step: "connecting" } | { step: "connected"; name: string } | { step: "missing" } | { step: "failed"; message: string };

export function ConnectBrowser({ extensionId, trusted }: { extensionId: string; trusted: boolean }) {
  const [state, setState] = useState<State>({ step: "finding" });
  const started = useRef(false);

  const connect = useCallback(async () => {
    setState({ step: "connecting" });
    const made = await connectThisBrowser().catch(() => null);
    if (!made) return setState({ step: "failed", message: "Studio Anju could not make the connection just now. Try again." });
    if (!made.ok) return setState({ step: "failed", message: made.formError });
    const reply = await handKeyToExtension(extensionId, made.key);
    if (!reply.ok) {
      // The key never reached a working Web Clipper, so it is removed again rather than left unused.
      await revokeClipperToken(made.id).catch(() => null);
      return setState({ step: "failed", message: reply.error });
    }
    setState({ step: "connected", name: made.name });
    setTimeout(() => {
      askExtensionToCloseTab(extensionId);
      window.close();
    }, 1800);
  }, [extensionId]);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void pingExtension(extensionId).then((reply) => {
      if (!reply) return setState({ step: "missing" });
      if (!trusted) return setState({ step: "confirm" });
      void connect();
    });
  }, [extensionId, trusted, connect]);

  return (
    <section aria-label="Connect the Web Clipper" data-guide="clipper.connect-page" className="rise mx-auto mt-6 grid max-w-xl gap-5 rounded-2xl bg-card px-6 py-7 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] sm:px-8">
      <div className="flex items-center gap-3">
        <span aria-hidden className={state.step === "connected" ? "flex size-10 items-center justify-center rounded-full bg-[var(--success)] text-background" : "flex size-10 items-center justify-center rounded-full bg-muted text-foreground/70"}>
          {state.step === "connected" ? <Check className="size-5" strokeWidth={2.4} /> : state.step === "finding" || state.step === "connecting" ? <Loader2 className="size-5 animate-spin" strokeWidth={1.8} /> : <Puzzle className="size-5" strokeWidth={1.7} />}
        </span>
        <h1 className="font-heading text-2xl leading-tight" aria-live="polite">
          {state.step === "connected" ? "Connected" : state.step === "missing" ? "We Could Not Find the Web Clipper" : state.step === "failed" ? "That Did Not Work" : "Connect the Web Clipper"}
        </h1>
      </div>

      <div aria-live="polite" className="grid gap-4 text-[15px] leading-relaxed">
        {state.step === "finding" ? <p className="text-muted-foreground">Looking for the Web Clipper in this browser.</p> : null}
        {state.step === "connecting" ? <p className="text-muted-foreground">Connecting the Web Clipper to your account.</p> : null}
        {state.step === "confirm" ? (
          <>
            <p className="text-muted-foreground">Connect the Web Clipper in this browser to your account?</p>
            <div>
              <Button type="button" onClick={() => void connect()}>
                Connect This Browser
              </Button>
            </div>
          </>
        ) : null}
        {state.step === "connected" ? (
          <>
            <p>The Web Clipper is connected on {state.name}. This tab closes by itself.</p>
            <p className="text-sm text-muted-foreground">
              If it stays open, close it and click the Web Clipper on any product page.{" "}
              <Link href="/catalogue/clipper" className="font-medium text-foreground underline underline-offset-4">
                Back to the Web Clipper
              </Link>
            </p>
          </>
        ) : null}
        {state.step === "failed" ? (
          <>
            <p className="text-muted-foreground">{state.message}</p>
            <div className="flex flex-wrap items-center gap-4">
              <Button type="button" onClick={() => void connect()}>
                Try Again
              </Button>
              <Link href="/catalogue/clipper" className="text-sm underline underline-offset-4">
                Back to the Web Clipper
              </Link>
            </div>
          </>
        ) : null}
        {state.step === "missing" ? (
          <>
            <p className="text-muted-foreground">Install the Web Clipper in Chrome or Edge first. If it is installed, download version {CLIPPER_VERSION} and choose Reload on the extensions page.</p>
            <div>
              <Link href="/catalogue/clipper" className={buttonVariants({ variant: "outline" })}>
                Show Me the Steps
              </Link>
            </div>
          </>
        ) : null}
      </div>

      {state.step === "missing" || state.step === "failed" ? <PasteKey /> : null}
      <p className="border-t border-border/70 pt-4 text-[13px] text-muted-foreground">{CONNECTION_TIP}</p>
    </section>
  );
}
