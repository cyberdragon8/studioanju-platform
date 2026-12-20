import { Children, cloneElement, isValidElement, type ReactElement, type ReactNode } from "react";

type Injected = { number?: number; last?: boolean };

/**
 * Numbered how-to steps: a large terracotta number in a circle for each, joined by a fine vertical line.
 * Children are Step elements. Their numbers are filled in here, so an article never numbers them by hand.
 */
export function Steps({ children }: { children: ReactNode }) {
  const items = Children.toArray(children).filter(isValidElement) as ReactElement<Injected>[];
  return (
    <ol role="list" className="!my-7 !list-none !p-0">
      {items.map((child, i) => cloneElement(child, { number: i + 1, last: i === items.length - 1 }))}
    </ol>
  );
}

export function Step({ title, children, number, last }: { title: string; children?: ReactNode } & Injected) {
  return (
    <li className={`relative !m-0 flex gap-4 ${last ? "" : "pb-7"}`}>
      {last ? null : <span aria-hidden className="absolute bottom-0 left-5 top-12 w-px -translate-x-1/2 bg-brand/25" />}
      <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-full bg-brand font-heading text-[1.3rem] leading-none text-primary-foreground shadow-[var(--shadow-soft)]">
        {number}
      </span>
      <div className="min-w-0 flex-1 pt-1.5">
        <div className="text-[1.05rem] font-semibold leading-snug text-foreground">
          <span className="sr-only">Step {number}: </span>
          {title}
        </div>
        {children ? <div className="mt-1.5 text-[15px] leading-relaxed text-foreground/80 [&_p]:!mb-2 [&>*:last-child]:!mb-0">{children}</div> : null}
      </div>
    </li>
  );
}
