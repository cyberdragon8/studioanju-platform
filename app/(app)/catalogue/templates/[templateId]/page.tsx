import { and, desc, eq, ne } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { Breadcrumbs } from "@/components/shell/breadcrumbs";
import { PageHeader } from "@/components/shell/page-header";
import { TemplateApply, TemplateDetails } from "@/components/sourcing/template-apply";
import { Panel, PanelList, PanelRow, Pill } from "@/components/ui/panel";
import { requirePermission } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { projects } from "@/lib/db/schema";
import { formatMoney } from "@/lib/pricing/money";
import { findTemplate, recordTitle } from "@/lib/metadata/records";
import { isPriceOnApplication, POA_LABEL } from "@/lib/pricing/poa";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export async function generateMetadata({ params }: { params: Promise<{ templateId: string }> }): Promise<Metadata> {
  return recordTitle("projects.manage", (await params).templateId, findTemplate, (template) => template.name, "Room Template");
}

export default async function TemplatePage({ params }: { params: Promise<{ templateId: string }> }) {
  const ctx = await requirePermission("projects.manage");
  const { templateId } = await params;
  const template = z.uuid().safeParse(templateId).success ? await findTemplate(ctx.studio.id, templateId) : null;
  if (!template) notFound();
  const open = await db.select({ id: projects.id, name: projects.name }).from(projects).where(and(eq(projects.studioId, ctx.studio.id), ne(projects.stage, "complete"))).orderBy(desc(projects.updatedAt)).limit(100);

  return (
    <>
      <Breadcrumbs items={[{ label: "Catalogue", href: "/catalogue" }, { label: "Room Templates", href: "/catalogue/templates" }, { label: template.name }]} />
      <div>
        <PageHeader eyebrow="Room Template" title={template.name} intro={template.description ?? [template.roomType, template.styleTags.join(", ")].filter(Boolean).join(". ")} route="/catalogue/templates/[templateId]" />
      </div>

      <div className="grid gap-6 sm:gap-8">
        <Panel className="rise" title="Apply to a Room" description="Adds the template's items to a room. Items the room does not have are added with their product selected. Nothing already there is replaced.">
          <TemplateApply templateId={template.id} projects={open} />
        </Panel>

        <Panel className="rise" title="Items" description="Retail prices are today's. A template never stores a price." flush>
          <PanelList label="Template items">
            {template.items.map((item) => {
              const flag = !item.productName ? null : !item.variantId ? "No Longer in the Catalogue" : item.discontinued ? "No Longer Listed" : !item.available ? "Out of Stock" : null;
              return (
                <PanelRow key={item.id} className="items-start">
                  <div className="flex min-w-0 items-center gap-4">
                    {item.image ? (
                      // eslint-disable-next-line @next/next/no-img-element -- our stored copy of the product picture
                      <img src={item.image} alt="" referrerPolicy="no-referrer" loading="lazy" className="size-14 shrink-0 rounded-lg bg-white object-contain ring-1 ring-foreground/[0.06]" />
                    ) : (
                      <span aria-hidden className="size-14 shrink-0 rounded-lg border border-dashed border-foreground/15 bg-background" />
                    )}
                    <div className="min-w-0">
                      <p className="font-medium">
                        {item.name}
                        {item.quantity > 1 ? <span className="font-normal text-muted-foreground"> × {item.quantity}</span> : null}
                      </p>
                      <p className="mt-0.5 text-sm text-muted-foreground">
                        {item.productName ? (
                          item.productId ? (
                            <Link href={`/catalogue/${item.productId}`} className="underline-offset-4 hover:underline">
                              {item.productName}
                            </Link>
                          ) : (
                            item.productName
                          )
                        ) : (
                          "No product chosen"
                        )}
                        {item.supplierName ? `, ${item.supplierName}` : ""}
                      </p>
                      {item.notes ? <p className="mt-1 text-sm">{item.notes}</p> : null}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                    {flag ? <Pill tone="warn">{flag}</Pill> : null}
                    <span>{isPriceOnApplication(item.retailCents) ? POA_LABEL : `${formatMoney(item.retailCents)} each`}</span>
                  </div>
                </PanelRow>
              );
            })}
          </PanelList>
        </Panel>

        <Panel className="rise" title="Details">
          <TemplateDetails templateId={template.id} initial={{ name: template.name, roomType: template.roomType ?? "", styleTags: template.styleTags.join(", "), description: template.description ?? "" }} />
        </Panel>
      </div>
    </>
  );
}
