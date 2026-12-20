import Link from "next/link";
import type { ReactNode } from "react";
import { Logo } from "@/components/brand/logo";
import { AppFooter } from "@/components/shell/app-footer";
import { isConfirmed, legalEntity, sectionId } from "@/lib/legal/entity";

export type LegalSection = { title: string; body: ReactNode };

/**
 * A plain, readable page for the privacy policy and terms, open to anyone. A short summary comes first, then a
 * numbered contents list that links to each section. Built ahead of time: nothing here reads the request or the clock.
 */
export function LegalPage({ title, updated, intro, summary, sections }: { title: string; updated: string; intro: string; summary: ReactNode[]; sections: LegalSection[] }) {
  return (
    <div className="min-h-dvh px-5 sm:px-10 print:px-0">
      <div className="mx-auto max-w-3xl">
        <header className="flex items-center justify-between py-8 print:py-4">
          <Link href="/" aria-label="Studio Anju home">
            <Logo className="h-7" />
          </Link>
          <Link href="/sign-in" className="text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground print:hidden">
            Sign In
          </Link>
        </header>
        <main className="pb-10 pt-8 print:pt-2">
          <p className="eyebrow">Last updated {updated}</p>
          <h1 className="mt-4 text-5xl sm:text-6xl print:text-4xl">{title}</h1>
          <p className="mt-5 text-lg leading-relaxed text-muted-foreground">{intro}</p>

          <section aria-labelledby="in-short" className="mt-10 scroll-mt-6 rounded-2xl bg-muted/60 p-6 ring-1 ring-foreground/[0.06] sm:p-8 print:break-inside-avoid print:bg-transparent print:p-0 print:ring-0">
            <h2 id="in-short" className="text-base">
              In Short
            </h2>
            <ul className="mt-4 grid list-disc gap-2.5 pl-5 text-[15px] leading-relaxed">
              {summary.map((item, i) => (
                <li key={i}>{item}</li>
              ))}
            </ul>
            <p className="mt-4 text-sm text-muted-foreground">This summary is a guide only. The full wording below is what applies.</p>
          </section>

          <nav aria-labelledby="contents" className="mt-8 rounded-2xl p-6 ring-1 ring-foreground/[0.08] sm:p-8 print:break-inside-avoid print:p-0 print:ring-0">
            <h2 id="contents" className="text-base">
              Contents
            </h2>
            <ol className="mt-4 grid gap-x-8 gap-y-0.5 text-[15px] sm:grid-cols-2">
              {sections.map((s, i) => (
                <li key={s.title}>
                  <a href={`#${sectionId(s.title)}`} className="flex min-h-8 items-baseline gap-2.5 py-1 text-foreground/80 underline-offset-4 hover:text-foreground hover:underline pointer-coarse:min-h-11 pointer-coarse:items-center">
                    <span className="w-6 shrink-0 text-right text-muted-foreground">{i + 1}.</span>
                    <span>{s.title}</span>
                  </a>
                </li>
              ))}
            </ol>
          </nav>

          <div className="prose-help mt-8 max-w-none rounded-2xl bg-card p-6 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] sm:p-10 print:bg-transparent print:p-0 print:shadow-none print:ring-0 [&_h3]:mb-2 [&_h3]:mt-7 [&_h3]:font-sans [&_h3]:text-[1.05rem] [&_h3]:font-semibold [&_li]:break-words [&_p]:break-words">
            {sections.map((s, i) => {
              const id = sectionId(s.title);
              return (
                <section key={s.title} id={id} aria-labelledby={`${id}-heading`} className="scroll-mt-6 [&:first-child>h2]:mt-0">
                  <h2 id={`${id}-heading`} className="print:break-after-avoid">
                    {i + 1}. {s.title}
                  </h2>
                  {s.body}
                </section>
              );
            })}
          </div>
          <p className="mt-6 text-sm text-muted-foreground print:hidden">
            <a href="#in-short" className="underline underline-offset-4 hover:text-foreground">
              Back to the Top
            </a>
          </p>
        </main>
        <div className="print:hidden">
          <AppFooter audience="public" className="mt-10" />
        </div>
      </div>
    </div>
  );
}

/** An email address from the legal settings, as a link once it has a real value. */
export function LegalEmail({ value }: { value: string }) {
  return isConfirmed(value) ? <a href={`mailto:${value}`}>{value}</a> : <strong>{value}</strong>;
}

/** The business's details, the same on both pages. */
export function EntityDetails() {
  return (
    <ul>
      <li>Trading name: {legalEntity.tradingName}</li>
      {isConfirmed(legalEntity.legalName) ? <li>Legal name: {legalEntity.legalName}</li> : null}
      {isConfirmed(legalEntity.abn) ? <li>ABN: {legalEntity.abn}</li> : null}
      {isConfirmed(legalEntity.registeredAddress) ? <li>Address: {legalEntity.registeredAddress}</li> : null}
      <li>Based in: {legalEntity.location}</li>
    </ul>
  );
}
