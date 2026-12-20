import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { Breadcrumbs } from "@/components/shell/breadcrumbs";
import { PageHeader } from "@/components/shell/page-header";
import { PhotoSearch } from "@/components/sourcing/photo-search";
import { SimilarFilterFields } from "@/components/sourcing/similar-filters";
import { SimilarResults, type SimilarTarget } from "@/components/sourcing/similar-results";
import { Button } from "@/components/ui/button";
import { EmptyState, Panel } from "@/components/ui/panel";
import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { PRODUCT_TYPES } from "@/lib/catalogue/product-types";
import { listProductTypes, listSuppliers } from "@/lib/catalogue/queries";
import { getProject } from "@/lib/projects/queries";
import { getSlot } from "@/lib/selection/queries";
import { similarToProduct } from "@/lib/sourcing/find-similar";
import { similarFilterSchema, toSimilarFilter, toSimilarView } from "@/lib/sourcing/similar-view";
import { projectPrefix } from "@/lib/storage";
import { trendContextFor } from "@/lib/trends/queries";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Find Similar" };

type Search = Record<string, string | undefined>;

export default async function FindSimilarPage({ searchParams }: { searchParams: Promise<Search> }) {
  const ctx = await requirePermission("suppliers.manage");
  const search = await searchParams;
  const uuid = z.uuid();
  const productId = uuid.safeParse(search.product).success ? search.product! : null;
  const parsedFilter = similarFilterSchema.safeParse(search);
  const values = parsedFilter.success ? parsedFilter.data : {};
  const canProjects = can({ platformRole: ctx.user.platformRole, role: ctx.role }, "projects.manage");

  // Opened from an item on a project, results can be added to that item as options.
  const projectId = canProjects && uuid.safeParse(search.project).success ? search.project! : null;
  const slotId = projectId && uuid.safeParse(search.slot).success ? search.slot! : null;
  // Picking for a project item: the approved Trend Brief may nudge the order, only when trends are switched on for
  // that project. Otherwise null, and the results are exactly as without trends.
  const trend = productId && projectId && slotId ? await trendContextFor(ctx.studio.id, projectId, "products") : null;
  const [suppliers, held, found, project, slot] = await Promise.all([
    listSuppliers(ctx.studio.id),
    listProductTypes(ctx.studio.id),
    productId ? similarToProduct(ctx.studio.id, productId, toSimilarFilter(values), 24, trend) : Promise.resolve(null),
    projectId ? getProject(ctx.studio.id, projectId) : Promise.resolve(null),
    projectId && slotId ? getSlot(ctx.studio.id, projectId, slotId) : Promise.resolve(null),
  ]);
  const types = PRODUCT_TYPES.filter((t) => held.includes(t.key)).map((t) => ({ key: t.key, name: t.name }));
  const supplierOptions = suppliers.map((s) => ({ id: s.supplier.id, name: s.supplier.name }));
  const target: SimilarTarget | null = project && slot ? { projectId: project.project.id, slotId: slot.slot.id, slotName: slot.slot.name } : null;
  const results = found?.results.map(toSimilarView) ?? [];
  const filtered = Object.entries(values).some(([, v]) => v);

  return (
    <>
      <Breadcrumbs items={[{ label: "Catalogue", href: "/catalogue" }, ...(found ? [{ label: found.source.name, href: `/catalogue/${found.source.id}` }] : []), { label: "Find Similar" }]} />
      <div>
        <PageHeader
          title="Find Similar"
          intro={found ? `The closest products to ${found.source.name} from your suppliers, matched on how they look.` : "Match a photo against every product from your suppliers. Choose, take or paste a picture."}
          route="/catalogue/similar"
        />
      </div>

      {target && project ? (
        <p className="rise -mt-6 mb-8 max-w-3xl rounded-2xl bg-brand/[0.06] px-5 py-4 leading-relaxed ring-1 ring-brand/20">
          Finding options for <span className="font-medium">{target.slotName}</span> in {slot!.room.name}, {project.project.name}. Add as an Option puts a product on the item, ready to select.{" "}
          <Link href={`/projects/${project.project.id}/schedule`} className="underline underline-offset-4">
            Back to Selections
          </Link>
        </p>
      ) : null}

      {productId && !found ? (
        <EmptyState title="That Product Is No Longer in the Catalogue">
          <Link href="/catalogue" className="underline underline-offset-4">
            Back to the Catalogue
          </Link>
        </EmptyState>
      ) : found ? (
        <>
          <Panel className="rise" title="Filters" description="Narrow the matches by category, supplier, price, size and stock.">
            <form method="get" action="/catalogue/similar" aria-label="Filter similar products" className="grid gap-5">
              <input type="hidden" name="product" value={found.source.id} />
              {target ? (
                <>
                  <input type="hidden" name="project" value={target.projectId} />
                  <input type="hidden" name="slot" value={target.slotId} />
                </>
              ) : null}
              <SimilarFilterFields values={values} types={types} suppliers={supplierOptions} />
              <div className="flex flex-wrap items-center gap-4">
                <Button type="submit" className="pointer-coarse:h-11">
                  Apply Filters
                </Button>
                {filtered ? (
                  <Link href={`/catalogue/similar?product=${found.source.id}${target ? `&project=${target.projectId}&slot=${target.slotId}` : ""}`} className="inline-flex min-h-11 items-center text-sm underline underline-offset-4">
                    Clear Filters
                  </Link>
                ) : null}
              </div>
            </form>
          </Panel>

          <section aria-label="Matches" className="rise mt-10">
            <h2 className="text-[1.75rem]">{results.length === 1 ? "1 Match" : `${results.length} Matches`}</h2>
            {found.source.described ? null : <p className="mt-1 text-sm text-muted-foreground">This product has not been described from its photo yet, so it is matched on its wording for now.</p>}
            {results.length ? (
              <div className="mt-6">
                <SimilarResults results={results} target={target} />
              </div>
            ) : (
              <p className="mt-4 text-muted-foreground">{filtered ? "Nothing matches with those filters. Try removing one." : "There is nothing else like this in the catalogue yet."}</p>
            )}
          </section>
        </>
      ) : (
        <Panel className="rise" title="Match a Photo">
          <PhotoSearch inline types={types} suppliers={supplierOptions} target={target} inspiration={project ? { projectId: project.project.id, uploadPrefix: projectPrefix(ctx.studio.id, project.project.id) } : null} />
        </Panel>
      )}
    </>
  );
}
