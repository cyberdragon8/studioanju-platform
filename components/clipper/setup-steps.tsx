"use client";

import { Check, Download, FolderArchive, FolderOpen, Info, Pin, Puzzle, ToggleRight, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { buttonVariants } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { pingExtension } from "@/lib/clipper/extension-client";
import { cn } from "@/lib/utils";

// The three steps at the top of the Web Clipper page: Download, Install, Connect. Each shows a tick once done.
// Downloaded is remembered in this browser. Installed is known when the extension answers this page. Connected
// comes from the person's connections, so it is remembered everywhere.

const DOWNLOADED_KEY = "studio-anju:clipper-downloaded";
const DOWNLOADED_EVENT = "studio-anju:clipper-downloaded";

function subscribeDownloaded(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(DOWNLOADED_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(DOWNLOADED_EVENT, onChange);
  };
}
function readDownloaded() {
  try {
    return localStorage.getItem(DOWNLOADED_KEY) === "1";
  } catch {
    return false;
  }
}
function markDownloaded() {
  try {
    localStorage.setItem(DOWNLOADED_KEY, "1");
  } catch {
    // Private browsing can refuse storage. The tick then shows until the page is left.
  }
  window.dispatchEvent(new Event(DOWNLOADED_EVENT));
}

const howTo: { icon: LucideIcon; title: string; text: string }[] = [
  { icon: FolderArchive, title: "Unzip It", text: "Unzip the download into a folder that stays put, such as Documents." },
  { icon: Puzzle, title: "Open Extensions", text: "Go to chrome://extensions in Chrome, or edge://extensions in Edge." },
  { icon: ToggleRight, title: "Turn On Developer Mode", text: "Chrome has the switch at the top right. Edge has it on the left." },
  { icon: FolderOpen, title: "Choose Load Unpacked", text: "Pick the unzipped folder. The Web Clipper appears in the list." },
  { icon: Pin, title: "Pin It", text: "Pin the Web Clipper to the toolbar so it is one click away." },
];

export const CONNECTION_TIP = "A private key that lets the Web Clipper save to your account. It never sees your password.";

function StepTile({ n, title, done, line, tip, guide, children }: { n: number; title: string; done: boolean; line: ReactNode; tip?: ReactNode; guide: string; children: ReactNode }) {
  return (
    <li data-guide={guide} className="flex flex-col gap-3 rounded-xl bg-background/60 p-4 ring-1 ring-foreground/[0.07]">
      <div className="flex items-center gap-3">
        <span aria-hidden className={cn("flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold tabular-nums lining-nums", done ? "bg-[var(--success)] text-background" : "bg-muted text-foreground/75")}>
          {done ? <Check className="size-4" strokeWidth={2.4} /> : n}
        </span>
        <h3 className="flex items-center gap-1 font-sans text-[15px] font-semibold">
          {title}
          {tip}
        </h3>
        <span className="sr-only">{done ? "Done" : "To do"}</span>
      </div>
      <p className="text-sm leading-5 text-muted-foreground">{line}</p>
      <div className="mt-auto flex flex-wrap items-center gap-3">{children}</div>
    </li>
  );
}

export function SetupSteps({ download, version, extensionId, connectedOn }: { download: string; version: string; extensionId: string; connectedOn: string | null }) {
  const downloaded = useSyncExternalStore(subscribeDownloaded, readDownloaded, () => false);
  const [here, setHere] = useState<{ connected: boolean; version: string } | null>(null);
  const [showHow, setShowHow] = useState(false);

  // Asks the extension, if it is in this browser, whether it is there. Nothing is sent but the question.
  useEffect(() => {
    let live = true;
    void pingExtension(extensionId).then((reply) => {
      if (live && reply) setHere({ connected: reply.connected, version: reply.version });
    });
    return () => {
      live = false;
    };
  }, [extensionId]);

  const connected = Boolean(connectedOn);
  const isInstalled = Boolean(here) || connected;
  const isDownloaded = downloaded || isInstalled;

  return (
    <section aria-label="Set Up the Web Clipper" data-guide="clipper.setup" className="rise rounded-2xl bg-card px-5 py-5 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] sm:px-6">
      <header className="mb-4">
        <h2 className="font-sans text-base font-semibold leading-6">Set Up the Web Clipper</h2>
        <p className="mt-0.5 text-sm leading-5 text-muted-foreground">Three quick steps in Chrome or Edge on a computer.</p>
        <p data-guide="clipper.update" className={cn("mt-2 text-sm leading-5", here && here.version !== version ? "font-medium text-foreground" : "text-muted-foreground")}>
          {here && here.version !== version ? `This browser has version ${here.version}. ` : ""}
          Version {version} adds one click import: Import Photos and Floor Plan on The Property brings in a home&apos;s listing photos and floor plan. Already installed? Download it again, unzip it over the old folder, then choose Reload on the extensions page.
        </p>
      </header>
      <ol className="grid gap-3 md:grid-cols-3">
        <StepTile n={1} title="Download" done={isDownloaded} guide="clipper.download" line={`Version ${version}, a small zip file.`}>
          <a href={download} download onClick={markDownloaded} className={buttonVariants({ variant: isDownloaded ? "outline" : "default" })}>
            <Download aria-hidden className="size-4" strokeWidth={1.8} />
            {isDownloaded ? "Download Again" : "Download"}
          </a>
        </StepTile>
        <StepTile n={2} title="Install" done={isInstalled} guide="clipper.install" line="Load it into Chrome or Edge. It takes about two minutes.">
          <button type="button" aria-expanded={showHow} aria-controls="clipper-how" onClick={() => setShowHow((v) => !v)} className={buttonVariants({ variant: "outline" })}>
            {showHow ? "Hide Steps" : "Show Me How"}
          </button>
        </StepTile>
        <StepTile
          n={3}
          title="Connect"
          done={connected}
          guide="clipper.connect"
          line={connected ? `Connected on ${connectedOn}.` : "Connect the Web Clipper to your account."}
          tip={
            <Tooltip>
              <TooltipTrigger aria-label="What is a connection?" className="relative inline-flex size-6 items-center justify-center rounded-full text-muted-foreground hover:text-foreground pointer-coarse:after:absolute pointer-coarse:after:-inset-2 pointer-coarse:after:content-['']">
                <Info aria-hidden className="size-3.5" strokeWidth={1.8} />
              </TooltipTrigger>
              <TooltipContent className="max-w-xs">{CONNECTION_TIP}</TooltipContent>
            </Tooltip>
          }
        >
          {here?.connected ? (
            <span className="text-sm text-muted-foreground">This browser is connected.</span>
          ) : connected ? (
            <Link href="/catalogue/clipper/connect" className="text-sm font-medium underline underline-offset-4">
              Connect This Browser Too
            </Link>
          ) : (
            <Link href="/catalogue/clipper/connect" className={buttonVariants({ variant: "default" })}>
              Connect
            </Link>
          )}
        </StepTile>
      </ol>
      {showHow ? (
        <ol id="clipper-how" aria-label="How to install the Web Clipper" className="mt-4 grid gap-3 border-t border-border/70 pt-4 sm:grid-cols-2 lg:grid-cols-5">
          {howTo.map((step, i) => (
            <li key={step.title} className="flex gap-3 lg:flex-col">
              <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted text-foreground/70">
                <step.icon className="size-5" strokeWidth={1.6} />
              </span>
              <div>
                <p className="text-sm font-medium">
                  {i + 1}. {step.title}
                </p>
                <p className="mt-0.5 text-[13px] leading-5 text-muted-foreground">{step.text}</p>
              </div>
            </li>
          ))}
        </ol>
      ) : null}
    </section>
  );
}
