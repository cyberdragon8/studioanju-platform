import type { Metadata } from "next";
import { cacheLife } from "next/cache";
import { Logo } from "@/components/brand/logo";
import { ArrowUpRight, ChevronDown, LifeBuoy, Mail } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import { publicPage } from "@/lib/metadata";
import { ConnectionDetails, ConnectionDetailsPlaceholder } from "./connection-details";
import { SignInForm } from "./sign-in-form";

// Anyone may open this page, but there is nothing here for a search engine to list.
export const metadata: Metadata = publicPage({ title: "Sign In", description: "Sign in to your Studio Anju client portal with a code sent to your email, or with a passkey.", path: "/sign-in", index: false });

// The year for the copyright line, cached so the page can still be built ahead of time.
async function CopyrightYear() {
  "use cache";
  cacheLife("days");
  return <>{new Date().getFullYear()}</>;
}

export default function SignInPage() {
  return (
    <main className="grid min-h-dvh grid-rows-[auto_1fr] lg:h-dvh lg:grid-cols-[1fr_32rem] xl:grid-cols-[1fr_38rem] lg:grid-rows-1 lg:overflow-hidden">
      {/* On phones and tablets the room is a band across the top; on wide screens it fills the left side. */}
      <aside className="relative h-24 overflow-hidden bg-[#141311] text-[#f4f2ee] sm:h-[26dvh] lg:h-auto">
        {/* One of the studio's own finished projects, the same photography as the studio website. */}
        <Image src="/brand/sign-in-waverley.jpg" alt="" fill priority sizes="(min-width: 1024px) 62vw, 100vw" className="object-cover object-[50%_40%]" />
        <div className="absolute inset-0 bg-[linear-gradient(180deg,rgb(20_19_17/0.55)_0%,rgb(20_19_17/0.05)_35%,rgb(20_19_17/0.15)_60%,rgb(20_19_17/0.8)_100%)]" />
        <div className="relative flex h-full flex-col justify-between p-5 sm:p-10 lg:p-12">
          <a href="https://studioanju.com.au" rel="noreferrer noopener" aria-label="Studio Anju, back to the website" className="group self-start rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f4f2ee]">
            <Logo tone="light" className="h-8 transition-opacity group-hover:opacity-85 lg:h-10" />
            <p className="mt-2 pl-0.5 text-[10px] font-medium uppercase tracking-[0.2em] text-[#f4f2ee]/80 lg:text-[11px] lg:tracking-[0.22em]">Client Portal</p>
          </a>
          <div>
            <p className="hidden max-w-lg font-heading leading-[1.05] sm:block sm:text-5xl lg:text-6xl lg:leading-[1.02]">
              Your project, <em>in one place.</em>
            </p>
            <p className="mt-5 hidden max-w-md text-[15px] text-[#f4f2ee]/80 lg:block">Presentations, approvals, documents and deliveries, shared with you as your home comes together.</p>
          </div>
        </div>
      </aside>
      <section className="flex flex-col px-6 py-3 sm:px-10 lg:min-h-0 lg:overflow-y-auto lg:px-10 lg:py-7 [@media(max-height:860px)]:lg:py-4 [@media(max-height:740px)]:lg:py-3">
        <div className="flex flex-1 items-center py-6 lg:py-6 [@media(max-height:860px)]:py-4">
          <div className="rise mx-auto w-full max-w-[24rem]">
            <SignInForm />
            <div className="mt-5 grid gap-1 border-t border-border pt-4 text-[12px] [@media(max-height:860px)]:mt-4 [@media(max-height:860px)]:pt-3">
              <p className="text-muted-foreground">No account yet? Your designer will invite you.</p>
              <a href="https://studioanju.com.au/contact" rel="noreferrer noopener" className="inline-flex w-fit items-center gap-1 font-medium text-foreground underline-offset-4 hover:underline">
                Start a new project
                <ArrowUpRight aria-hidden className="size-3.5" strokeWidth={1.8} />
              </a>
            </div>
            <div className="mt-5 [@media(max-height:860px)]:mt-4">
              <Suspense fallback={<ConnectionDetailsPlaceholder />}>
                <ConnectionDetails />
              </Suspense>
            </div>
          </div>
        </div>
        <details className="group mx-auto mb-3 w-full max-w-[24rem] text-[12px]">
          <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
            <LifeBuoy aria-hidden className="size-3.5" strokeWidth={1.7} />
            Trouble signing in?
            <ChevronDown aria-hidden className="size-3.5 transition-transform group-open:rotate-180" strokeWidth={1.7} />
          </summary>
          <dl className="mt-2 divide-y divide-border rounded-md border border-border px-3.5 text-[11px]">
            {[
              ["Code not arrived?", "Check spam or junk. It can take a minute."],
              ["Code expired?", "Codes last 10 minutes. Use the newest one."],
              ["Changed email?", "Ask your designer to update it."],
            ].map(([q, a]) => (
              <div key={q} className="py-2">
                <dt className="font-medium text-foreground">{q}</dt>
                <dd className="mt-0.5 text-muted-foreground">{a}</dd>
              </div>
            ))}
            <div className="py-2">
              <dt className="font-medium text-foreground">Still stuck?</dt>
              <dd className="mt-0.5">
                <a href="mailto:hello@studioanju.com.au" className="inline-flex items-center gap-1.5 text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
                  <Mail aria-hidden className="size-3" strokeWidth={1.8} />
                  hello@studioanju.com.au
                </a>
              </dd>
            </div>
          </dl>
        </details>
        <footer className="mx-auto grid w-full max-w-[24rem] gap-0.5 border-t border-border pt-3 text-[11px] text-muted-foreground">
          <p>
            &copy; <CopyrightYear /> Studio Anju. All rights reserved.
          </p>
          <p>
            By signing in you agree to the{" "}
            <Link href="/terms" className="text-foreground underline-offset-4 hover:underline">
              Terms of Use
            </Link>{" "}
            and{" "}
            <Link href="/privacy" className="text-foreground underline-offset-4 hover:underline">
              Privacy Policy
            </Link>
            .
          </p>
        </footer>
      </section>
    </main>
  );
}
