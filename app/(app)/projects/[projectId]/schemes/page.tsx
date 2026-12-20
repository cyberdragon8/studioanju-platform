import type { Metadata } from "next";
import Link from "next/link";
import { SectionHeader } from "@/components/shell/page-header";
import { RoomSchemeList } from "@/components/schemes/room-scheme-list";
import { EmptyState } from "@/components/ui/panel";
import { can } from "@/lib/auth/permissions";
import { getMarginSettings } from "@/lib/finance/margin-guard";
import { catalogueMarginTargetBps } from "@/lib/pricing/guardrail";
import { loadProject } from "@/lib/projects/load";
import { listRooms } from "@/lib/projects/queries";
import { loadRoomJourneys } from "@/lib/projects/room-journey-data";
import { projectSchemeOverview, schemeSupplierFacts } from "@/lib/schemes/queries";
import { redactItems } from "@/lib/schemes/scheme-items";
import { redactMix, supplierMix, type SupplierMix } from "@/lib/schemes/supplier-mix";
import { loadSupplierLogos } from "@/lib/suppliers/logo";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Schemes" };

/** Every room's schemes in one place: which room has one chosen, which has some to look at, and which has none yet. */
export default async function SchemesPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { ctx, project } = await loadProject(params);
  const base = `/projects/${project.id}`;
  // Trade cost and margin are only for people who may see costs. Everyone else sees client prices and suppliers.
  const showCosts = can({ platformRole: ctx.user.platformRole, role: ctx.role }, "projects.view_costs");
  const [rooms, { summaries, pieces, items }, journeys, marginSettings] = await Promise.all([
    listRooms(ctx.studio.id, project.id),
    projectSchemeOverview(ctx.studio.id, project.id),
    loadRoomJourneys(ctx.studio.id, project.id),
    showCosts ? getMarginSettings(ctx.studio.id) : Promise.resolve(null),
  ]);
  // Who supplies each scheme: where they are, how long they take and their logos.
  const supplierIds = Object.values(pieces).flatMap((list) => list.map((p) => p.supplierId));
  const [facts, logos] = await Promise.all([schemeSupplierFacts(ctx.studio.id, supplierIds), loadSupplierLogos(ctx.studio.id, supplierIds)]);
  const shape = (mix: SupplierMix) => (showCosts ? mix : redactMix(mix));
  const mixes = Object.fromEntries(Object.entries(pieces).map(([schemeId, list]) => [schemeId, shape(supplierMix(list, facts))]));
  // Every supplier across the chosen schemes, for Group by Supplier.
  const chosenPieces = Object.values(summaries).flatMap((s) => (s.chosen ? (pieces[s.chosen.id] ?? []) : []));
  const chosenMix = shape(supplierMix(chosenPieces, facts));
  const shownItems = Object.fromEntries(Object.entries(items).map(([schemeId, list]) => [schemeId, showCosts ? list : redactItems(list)]));
  // A room with no inspiration yet can still have schemes, but they follow the look better with some.
  const needs = Object.fromEntries(
    rooms.map((r) => {
      const step = journeys.get(r.id)?.steps.find((s) => s.key === "inspiration");
      return [r.id, step && !step.done ? { text: "Needs inspiration", action: "Add Inspiration", href: step.href } : null];
    }),
  );

  return (
    <>
      <SectionHeader title="Schemes" intro="A scheme is one way to furnish a room, made of products your suppliers sell. Get three for a room, then choose one." route="/projects/[projectId]/schemes" />
      {rooms.length ? (
        <>
          <div className="rise">
            <RoomSchemeList
              base={base}
              projectId={project.id}
              rooms={rooms.map((r) => ({ id: r.id, name: r.name, type: r.type, budgetCents: r.budgetCents }))}
              summaries={summaries}
              needs={needs}
              projectBudgetCents={project.budgetCents}
              suppliers={{ mixes, items: shownItems, chosen: chosenMix, logos, showCosts, marginFloorBps: catalogueMarginTargetBps(marginSettings) }}
            />
          </div>
        </>
      ) : (
        <EmptyState
          title="Add the Rooms First"
          action={
            <Link href={`${base}/rooms`} className="inline-flex h-11 items-center rounded-lg bg-foreground px-5 text-sm font-medium text-background hover:opacity-90">
              Add Rooms
            </Link>
          }
        >
          Schemes are made one room at a time.
        </EmptyState>
      )}
    </>
  );
}
