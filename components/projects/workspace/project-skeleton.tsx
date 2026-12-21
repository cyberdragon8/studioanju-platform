/**
 * A project's shape while its header and menu load: the breadcrumb, the name, the key facts, the row of areas and
 * a page below. Same spacing as the real header, so nothing jumps when it arrives. No words, just shapes.
 */
export function ProjectSkeleton() {
  return (
    <div role="status" aria-label="Loading" className="-mt-2 animate-pulse motion-reduce:animate-none sm:-mt-5">
      <div className="h-4 w-40 rounded bg-muted" />
      <div className="mt-3 h-9 w-80 max-w-full rounded-lg bg-muted" />
      <div className="mt-2.5 h-4 w-96 max-w-full rounded bg-muted" />
      <div className="mt-4 flex flex-wrap gap-x-7 gap-y-3">
        {[28, 24, 24, 28, 24].map((w, i) => (
          <div key={i}>
            <div className="h-3 w-16 rounded bg-muted" />
            <div className="mt-2 h-5 rounded bg-muted" style={{ width: `${w * 4}px` }} />
          </div>
        ))}
      </div>
      <div className="mt-6 mb-6 flex gap-3 border-b border-border/80 pb-3">
        {[20, 24, 20, 22, 18, 20].map((w, i) => (
          <div key={i} className="h-8 rounded-md bg-muted" style={{ width: `${w * 4}px` }} />
        ))}
      </div>
      <div className="h-7 w-48 max-w-full rounded-lg bg-muted" />
      <div className="mt-2.5 h-4 w-96 max-w-full rounded bg-muted" />
      <div className="mt-6 h-28 rounded-xl bg-muted" />
      <div className="mt-5 h-64 rounded-xl bg-muted" />
      <span className="sr-only">Loading</span>
    </div>
  );
}
