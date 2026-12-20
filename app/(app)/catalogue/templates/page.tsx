import { LayoutTemplate } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Breadcrumbs } from "@/components/shell/breadcrumbs";
import { CatalogueTabs } from "@/components/catalogue/catalogue-tabs";
import { PageHeader } from "@/components/shell/page-header";
import { EmptyState, Pill } from "@/components/ui/panel";
import { requirePermission } from "@/lib/auth/session";
import { listTemplates } from "@/lib/sourcing/queries";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Room Templates" };

export default async function TemplatesPage() {
  const ctx = await requirePermission("projects.manage");
  const templates = await listTemplates(ctx.studio.id);

  return (
    <>
      <Breadcrumbs items={[{ label: "Catalogue", href: "/catalogue" }, { label: "Room Templates" }]} />
      <div>
        <PageHeader eyebrow="Sourcing" title="Room Templates" intro="Rooms your studio has furnished before, saved to start the next one from. Apply a template to a room in any project." route="/catalogue/templates" />
        <CatalogueTabs current="templates" />
      </div>

      {templates.length === 0 ? (
        <EmptyState icon={LayoutTemplate} title="No Room Templates Yet">
          Open a project&apos;s Selections and choose Save as a Template on a room, or save a scheme you like from its page.
        </EmptyState>
      ) : (
        <ul aria-label="Room templates" className="rise grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
          {templates.map((t) => {
            const pictures = t.items.filter((i) => i.image).slice(0, 4);
            const gone = t.items.filter((i) => i.productName && (!i.variantId || i.discontinued || !i.available)).length;
            return (
              <li key={t.id}>
                <Link href={`/catalogue/templates/${t.id}`} className="card-link group flex h-full flex-col overflow-hidden rounded-2xl bg-card shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
                  <span className="grid aspect-[2/1] grid-cols-4 gap-px bg-border">
                    {Array.from({ length: 4 }, (_, i) =>
                      pictures[i] ? (
                        // eslint-disable-next-line @next/next/no-img-element -- our stored copy of the product picture
                        <img key={i} src={pictures[i].image!} alt="" referrerPolicy="no-referrer" loading="lazy" className="h-full w-full bg-white object-contain p-2" />
                      ) : (
                        <span key={i} className="bg-muted" />
                      ),
                    )}
                  </span>
                  <span className="flex flex-1 flex-col gap-1.5 p-5">
                    <span className="font-heading text-[1.5rem] leading-tight group-hover:underline group-hover:underline-offset-4">{t.name}</span>
                    <span className="text-sm text-muted-foreground">
                      {[t.roomType, t.items.length === 1 ? "1 item" : `${t.items.length} items`, t.source === "scheme" ? "from a scheme" : null].filter(Boolean).join(", ")}
                    </span>
                    {t.styleTags.length || gone ? (
                      <span className="mt-1 flex flex-wrap gap-1.5">
                        {t.styleTags.map((tag) => (
                          <Pill key={tag}>{tag}</Pill>
                        ))}
                        {gone ? <Pill tone="warn">{gone === 1 ? "1 Product No Longer Available" : `${gone} Products No Longer Available`}</Pill> : null}
                      </span>
                    ) : null}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
