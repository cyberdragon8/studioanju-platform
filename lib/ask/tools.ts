import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { tool } from "ai";
import { and, asc, desc, eq, ilike } from "drizzle-orm";
import { z } from "zod";
import { articlesFor } from "@/content/help/registry";
import { can, type Actor } from "@/lib/auth/permissions";
import type { StudioContext } from "@/lib/auth/session";
import { PRODUCT_TYPES } from "@/lib/catalogue/product-types";
import { listSuppliers as listSupplierRows } from "@/lib/catalogue/queries";
import { smartSearch } from "@/lib/catalogue/search";
import { productImageSrc } from "@/lib/catalogue/upsert";
import { db } from "@/lib/db";
import { projects, roomSchemes, suppliers } from "@/lib/db/schema";
import { formatDate, formatTimestamp } from "@/lib/format";
import { listInspiration } from "@/lib/inspiration/queries";
import { summariseBudget } from "@/lib/pricing/budget";
import { formatMoney } from "@/lib/pricing/money";
import { loadProjectActivity } from "@/lib/projects/activity";
import { loadProjectFlow } from "@/lib/projects/flow";
import { nextStep } from "@/lib/projects/next-step";
import { getProject as getProjectRow, listProjects as listProjectRows } from "@/lib/projects/queries";
import { againstBudget } from "@/lib/selection/figures";
import { arrivalCheck, todayInBrisbane } from "@/lib/selection/lead-time";
import { loadSchedule, type ScheduleRoom } from "@/lib/selection/queries";
import { deliveriesComplete, installingIds } from "@/lib/projects/installation";
import { phaseFor, phases, type Phase } from "@/lib/projects/steps";
import { stageLabel } from "@/lib/validation/projects";
import { viewerFor } from "@/lib/knowledge/access";
import { searchKnowledge } from "@/lib/knowledge/retrieve";
import { SOURCE_TYPES, type SourceType } from "@/lib/knowledge/types";
import { listLeads as listLeadRows } from "@/lib/leads/queries";
import { loadReceiving } from "@/lib/deliveries/queries";
import { listThreads } from "@/lib/mail/queries";
import { loadStudioFinance } from "@/lib/finance/queries";
import { loadMyTasks, loadStudioTasks } from "@/lib/tasks/queries";
import { PICTURE_SOURCES, SOURCE_NAMES } from "@/lib/pictures/refs";
import { searchPictures, similarPictures } from "@/lib/pictures/retrieve";
import { canSearchPictures } from "@/lib/pictures/scope";
import { isAppHref } from "./markdown";
import { financeFigures, hitForModel, taskMatches } from "./records";
import { forViewer, hrefs, matchHelp, mdxToText, shapeBudget, shapeFigures, shapeProduct, shapeSupplier } from "./shape";

// The tools Ask AI may call. Every one only reads, and every query is limited to the signed-in studio.
// Each answer goes through forViewer, so trade cost and margin never reach someone without "projects.view_costs".

const like = (term: string) => `%${term.replace(/[%_\\]/g, "\\$&")}%`;
const isUuid = (v: string) => z.uuid().safeParse(v).success;
// The six steps the studio sees. The stored stages behind them are never named to the assistant.
const stageValues = phases.map((s) => s.key) as [Phase, ...Phase[]];

// A project by its id, or by its name: an exact name first, then the most recently worked on partial match.
async function findProject(studioId: string, ref: string) {
  const term = ref.trim().slice(0, 120);
  if (!term) return null;
  if (isUuid(term)) return (await getProjectRow(studioId, term))?.project ?? null;
  const rows = await db
    .select()
    .from(projects)
    .where(and(eq(projects.studioId, studioId), ilike(projects.name, like(term))))
    .orderBy(desc(projects.updatedAt))
    .limit(5);
  return rows.find((p) => p.name.toLowerCase() === term.toLowerCase()) ?? rows[0] ?? null;
}

const notFound = (what: string) => ({ found: false as const, message: `No ${what} by that name in this studio.` });

function findRoom(rooms: ScheduleRoom[], name: string) {
  const n = name.trim().toLowerCase();
  return rooms.find((r) => r.id === name.trim()) ?? rooms.find((r) => r.name.toLowerCase() === n) ?? rooms.find((r) => r.name.toLowerCase().includes(n)) ?? null;
}

const selectedOf = (slot: ScheduleRoom["slots"][number]) => slot.options.find((o) => o.selected) ?? null;

export function askTools(ctx: StudioContext) {
  const studioId = ctx.studio.id;
  const actor: Actor = { platformRole: ctx.user.platformRole, role: ctx.role };
  const canSeeCosts = can(actor, "projects.view_costs");
  const canCatalogue = can(actor, "suppliers.manage");
  const canProjects = can(actor, "projects.manage");
  const out = <T>(value: T) => forViewer(value, canSeeCosts);
  const noAccess = (area: string) => ({ error: `Your role does not include ${area}.` });
  const canFinance = can(actor, "studio.manage_accounting");
  const viewer = viewerFor(actor);

  return {
    searchProducts: tool({
      description:
        "Search the studio's catalogue of supplier products by description, the same smart search as the Catalogue. Understands words like 'oak dining chair' and price limits. Returns products with client prices (AUD including GST), supplier and links.",
      inputSchema: z.object({
        query: z.string().min(1).max(200).describe("What to look for, in plain words, for example 'black steel dining chair'"),
        minPrice: z.number().nonnegative().optional().describe("Lowest client price in dollars including GST"),
        maxPrice: z.number().positive().optional().describe("Highest client price in dollars including GST"),
        supplier: z.string().max(120).optional().describe("Only this supplier, by name"),
        type: z.string().max(60).optional().describe(`A product type, one of: ${PRODUCT_TYPES.map((t) => t.name).join(", ")}`),
        limit: z.number().int().min(1).max(12).default(6),
      }),
      execute: async ({ query, minPrice, maxPrice, supplier, type, limit }) => {
        if (!canCatalogue) return noAccess("the catalogue");
        let supplierId: string | undefined;
        if (supplier?.trim()) {
          const [match] = await db
            .select({ id: suppliers.id })
            .from(suppliers)
            .where(and(eq(suppliers.studioId, studioId), ilike(suppliers.name, like(supplier.trim()))))
            .orderBy(asc(suppliers.name))
            .limit(1);
          if (!match) return { products: [], total: 0, message: `No supplier called ${supplier.trim()} in this studio.` };
          supplierId = match.id;
        }
        const t = type?.trim().toLowerCase();
        const productType = t ? PRODUCT_TYPES.find((p) => p.key === t || p.name.toLowerCase() === t)?.key : undefined;
        const result = await smartSearch(
          studioId,
          {
            q: query,
            status: "current",
            supplierId,
            productType,
            minCents: minPrice == null ? null : Math.round(minPrice * 100),
            maxCents: maxPrice == null ? null : Math.round(maxPrice * 100),
          },
          limit,
        );
        const params = new URLSearchParams({ q: query });
        if (supplierId) params.set("supplier", supplierId);
        return out({
          total: result.total,
          products: result.rows.map((p) => shapeProduct({ ...p, image: productImageSrc(p) ?? null }, canSeeCosts)),
          catalogueHref: `/catalogue?${params}`,
        });
      },
    }),

    listProjects: tool({
      description:
        "List the studio's projects, most recently worked on first, with stage, client, budget, target date and links. Optionally only one stage. A project has six stages: Brief, Design, Presentation, Ordering, Installation and Handover. Installation starts by itself once everything on order has arrived.",
      inputSchema: z.object({ stage: z.enum(stageValues).optional().describe(`One of: ${phases.map((s) => `${s.key} (${s.label})`).join(", ")}`) }),
      execute: async ({ stage }) => {
        if (!canProjects) return noAccess("projects");
        const rows = await listProjectRows(studioId);
        const arrived = await installingIds(studioId, rows.map((r) => r.project));
        const list = rows.filter((r) => !stage || phaseFor(r.project.stage, arrived.has(r.project.id)) === stage);
        return out({
          total: list.length,
          projects: list.slice(0, 40).map(({ project: p, clientName }) => ({
            id: p.id,
            name: p.name,
            href: hrefs.project(p.id),
            client: clientName,
            stage: stageLabel(p.stage, arrived.has(p.id)),
            budget: p.budgetCents == null ? "Not set" : `${formatMoney(p.budgetCents)} ${p.gstInclusive ? "including" : "before"} GST`,
            targetDate: formatDate(p.targetDate),
            updated: formatTimestamp(p.updatedAt),
          })),
        });
      },
    }),

    getProject: tool({
      description:
        "Everything about one project: stage, budget summary, rooms with budget and selected spend, items waiting on the client's decision, items that would arrive after the target date, the suggested next step and recent activity.",
      inputSchema: z.object({ project: z.string().min(1).max(120).describe("The project's id, or its name") }),
      execute: async ({ project: ref }) => {
        if (!canProjects) return noAccess("projects");
        const project = await findProject(studioId, ref);
        if (!project) return notFound("project");
        const [flow, inspiration, activity] = await Promise.all([
          loadProjectFlow(studioId, project.id),
          listInspiration(studioId, project.id),
          loadProjectActivity(studioId, project.id, { limit: 6, canSeeCosts }),
        ]);
        const rooms = flow.schedule.rooms;
        const budget = summariseBudget({ budgetCents: project.budgetCents, gstInclusive: project.gstInclusive, targetMarginBps: project.targetMarginBps, roomBudgets: rooms.map((r) => r.budgetCents) });
        const step = nextStep({ projectId: project.id, hasBudget: budget.hasBudget, inspirationCount: inspiration.length, canSeeCosts, ...flow });
        const today = todayInBrisbane();
        const waiting = new Set(flow.waitingSlotIds);

        const waitingItems: { item: string; room: string; product: string | null; href: string }[] = [];
        const lateItems: { item: string; room: string; product: string; supplier: string; arrives: string; daysLate: number; href: string }[] = [];
        for (const room of rooms) {
          for (const slot of room.slots) {
            const chosen = selectedOf(slot);
            if (waiting.has(slot.id)) waitingItems.push({ item: slot.name, room: room.name, product: chosen?.productName ?? null, href: hrefs.presentations(project.id) });
            if (!chosen) continue;
            const arrival = arrivalCheck({ leadTimeDays: chosen.leadTimeDays, targetDate: project.targetDate, today });
            if (arrival?.late) lateItems.push({ item: slot.name, room: room.name, product: chosen.productName, supplier: chosen.supplierName, arrives: formatDate(arrival.arrives), daysLate: arrival.daysLate, href: hrefs.selections(project.id) });
          }
        }

        return out({
          found: true,
          id: project.id,
          name: project.name,
          href: hrefs.project(project.id),
          stage: stageLabel(project.stage, project.stage === "ordering" && (await deliveriesComplete(studioId, project.id))),
          dates: { start: formatDate(project.startDate), target: formatDate(project.targetDate) },
          budget: shapeBudget(budget, canSeeCosts),
          budgetBasis: project.gstInclusive ? "Budgets include GST" : "Budgets are before GST",
          selected: {
            items: flow.schedule.totals.items,
            spendIncGst: formatMoney(flow.schedule.totals.sellCents),
            marginExGst: formatMoney(flow.schedule.totals.marginExGstCents),
            tradeCostIncGst: formatMoney(flow.schedule.totals.costCents),
          },
          rooms: rooms.map((r) => {
            const spent = againstBudget(r.totals.sellCents, project.gstInclusive);
            return {
              id: r.id,
              name: r.name,
              href: hrefs.selections(project.id),
              schemesHref: hrefs.schemes(project.id, r.id),
              budget: r.budgetCents == null ? "Not set" : formatMoney(r.budgetCents),
              selectedSpend: formatMoney(spent),
              overBudget: r.budgetCents != null && spent > r.budgetCents,
              items: r.slots.length,
              itemsWithoutSelection: r.slots.filter((s) => !selectedOf(s)).length,
              hasChosenScheme: flow.rooms.find((x) => x.id === r.id)?.hasChosenScheme ?? false,
            };
          }),
          clientDecisions: { ...flow.approvals, presentationsPublished: flow.publishedPresentations, waitingItems: waitingItems.slice(0, 30), presentationsHref: hrefs.presentations(project.id) },
          lateItems: project.targetDate ? lateItems.slice(0, 30) : "No target date is set, so late items cannot be worked out.",
          nextStep: step ? { title: step.title, text: step.text, action: step.action, href: step.href } : null,
          recentActivity: activity.items.map((a) => ({ text: a.text, when: formatTimestamp(a.at), href: a.href })),
        });
      },
    }),

    getRoom: tool({
      description: "One room in a project: its items, the product selected for each with client price, the room budget against selected spend, and the chosen scheme.",
      inputSchema: z.object({
        project: z.string().min(1).max(120).describe("The project's id, or its name"),
        room: z.string().min(1).max(120).describe("The room's name, for example 'Lounge', or its id"),
      }),
      execute: async ({ project: ref, room: roomName }) => {
        if (!canProjects) return noAccess("projects");
        const project = await findProject(studioId, ref);
        if (!project) return notFound("project");
        const schedule = await loadSchedule(studioId, project.id);
        const room = findRoom(schedule.rooms, roomName);
        if (!room) return { found: false, message: `No room called ${roomName} in ${project.name}.`, rooms: schedule.rooms.map((r) => r.name) };
        const [scheme] = await db
          .select({ id: roomSchemes.id, name: roomSchemes.name, description: roomSchemes.description })
          .from(roomSchemes)
          .where(and(eq(roomSchemes.studioId, studioId), eq(roomSchemes.projectId, project.id), eq(roomSchemes.roomId, room.id), eq(roomSchemes.status, "chosen")))
          .orderBy(desc(roomSchemes.createdAt))
          .limit(1);
        const spent = againstBudget(room.totals.sellCents, project.gstInclusive);
        return out({
          found: true,
          id: room.id,
          name: room.name,
          project: { id: project.id, name: project.name, href: hrefs.project(project.id) },
          href: hrefs.selections(project.id),
          schemesHref: hrefs.schemes(project.id, room.id),
          budget: room.budgetCents == null ? "Not set" : formatMoney(room.budgetCents),
          selectedSpend: formatMoney(spent),
          budgetBasis: project.gstInclusive ? "Including GST" : "Before GST",
          leftInBudget: room.budgetCents == null ? null : formatMoney(room.budgetCents - spent),
          overBudget: room.budgetCents != null && spent > room.budgetCents,
          marginExGst: formatMoney(room.totals.marginExGstCents),
          chosenScheme: scheme ? { name: scheme.name, description: scheme.description, href: hrefs.scheme(project.id, scheme.id) } : null,
          items: room.slots.map((slot) => {
            const chosen = selectedOf(slot);
            return {
              name: slot.name,
              quantity: slot.quantity,
              optionsShortlisted: slot.options.length,
              selected: chosen
                ? {
                    product: chosen.productName,
                    variant: chosen.variantName,
                    href: hrefs.product(chosen.productId),
                    supplier: chosen.supplierName,
                    supplierHref: hrefs.supplier(chosen.supplierId),
                    leadTime: chosen.leadTimeDays == null ? "Not set" : `${chosen.leadTimeDays} days`,
                    available: chosen.available,
                    discontinued: chosen.discontinued,
                    ...shapeFigures(chosen.figures, slot.quantity, canSeeCosts),
                  }
                : null,
            };
          }),
        });
      },
    }),

    listSuppliers: tool({
      description: "The studio's suppliers with lead time, product count and whether they are active.",
      inputSchema: z.object({}),
      execute: async () => {
        if (!canCatalogue) return noAccess("suppliers");
        const rows = await listSupplierRows(studioId);
        return out({ suppliers: rows.map(({ supplier, productCount }) => shapeSupplier({ ...supplier, productCount: Number(productCount) }, canSeeCosts)) });
      },
    }),

    searchHelp: tool({
      description: "Search Studio Anju's help articles on how to use the app. Returns the best matches with links, and the text of the best one so its steps can be quoted.",
      inputSchema: z.object({ query: z.string().min(1).max(200).describe("What the person wants to do or understand") }),
      execute: async ({ query }) => {
        const matches = matchHelp(articlesFor(ctx.role), query, 3);
        let text: string | null = null;
        if (matches[0]) {
          try {
            text = mdxToText(await readFile(join(process.cwd(), "content", "help", `${matches[0].slug}.mdx`), "utf8"));
          } catch {
            text = null;
          }
        }
        return out({
          articles: matches.map((a) => ({ slug: a.slug, title: a.title, summary: a.summary, href: hrefs.help(a.slug) })),
          topArticleText: text,
        });
      },
    }),

    searchRecords: tool({
      description:
        "Search everything the studio has recorded, by meaning and by words: projects, briefs, clients, leads and website enquiries, rooms and selections, schemes, documents, meeting notes and transcripts, site visit notes, project emails, tasks, orders and deliveries, suppliers, help articles and lessons. Use it for any question about what was said, decided, asked for or written down. Returns passages with a title, project and link.",
      inputSchema: z.object({
        query: z.string().min(2).max(300).describe("What to look for, in plain words"),
        types: z.array(z.enum(SOURCE_TYPES)).max(6).optional().describe("Only these kinds of record, for example ['mail'] or ['meeting', 'site_visit']"),
        project: z.string().max(120).optional().describe("Only this project, by id or name"),
      }),
      execute: async ({ query, types, project: ref }) => {
        const project = ref?.trim() ? await findProject(studioId, ref) : null;
        if (ref?.trim() && !project) return notFound("project");
        const hits = await searchKnowledge(studioId, viewer, project ? `${project.name} ${query}` : query, { limit: 8, types: types as SourceType[] | undefined, projectId: project?.id });
        const scopedHits = project ? hits.filter((h) => h.projectId === project.id || h.projectId === null) : hits;
        return out({ results: scopedHits.map(hitForModel), message: scopedHits.length ? undefined : "Nothing in the studio's records matches that." });
      },
    }),

    searchProjectPictures: tool({
      description:
        "Search the pictures of a project, or of every project, by what is in them: site photos and listing photos of the client's home, site visit photos, floor plans, renders, photo tour pictures and inspiration. Each picture has been described in detail: the room, style, colours with hex codes, materials, finishes, every piece of furniture with its colour, material, rough size and place, the light and the mood, and for floor plans each room's size and the openings. Use it to answer what a room looks like now, what is in a picture, or to find pictures like one another. Returns descriptions with links.",
      inputSchema: z.object({
        query: z.string().max(300).optional().describe("What to look for, in plain words, for example 'kitchen benchtop' or 'green velvet sofa'"),
        project: z.string().max(120).optional().describe("Only this project, by id or name"),
        room: z.string().max(80).optional().describe("Only pictures of this room, by name. Needs a project"),
        kinds: z.array(z.enum(PICTURE_SOURCES)).max(6).optional().describe("Only these kinds of picture"),
        likePicture: z.object({ kind: z.enum(PICTURE_SOURCES), id: z.uuid() }).optional().describe("Find pictures that look like this one instead of searching by words"),
      }),
      execute: async ({ query, project: ref, room: roomName, kinds, likePicture }) => {
        if (!canSearchPictures(actor)) return noAccess("projects");
        const project = ref?.trim() ? await findProject(studioId, ref) : null;
        if (ref?.trim() && !project) return notFound("project");
        let roomId: string | null = null;
        if (roomName?.trim() && project) {
          const room = findRoom((await loadSchedule(studioId, project.id)).rooms, roomName);
          if (!room) return notFound("room");
          roomId = room.id;
        }
        const scope = { studioId, projectId: project?.id ?? null, roomId, sources: kinds };
        const hits = likePicture ? await similarPictures(scope, likePicture.kind, likePicture.id, 6) : query?.trim() ? await searchPictures(scope, query, 6) : [];
        return out({
          results: hits.map((h) => ({ kind: SOURCE_NAMES[h.source], id: h.sourceId, project: h.projectName, room: h.roomName, description: h.text?.slice(0, 1500) ?? null, href: h.href })),
          message: hits.length ? undefined : "No project pictures match that yet. Pictures are described shortly after they are added.",
        });
      },
    }),

    listTasks: tool({
      description: "Open tasks with who is doing them and when they are due. Optionally only one project, only the person asking, only overdue tasks, or tasks due within some days.",
      inputSchema: z.object({
        project: z.string().max(120).optional().describe("The project's id or name"),
        mine: z.boolean().optional().describe("Only tasks given to the person asking"),
        overdue: z.boolean().optional().describe("Only tasks past their due date"),
        dueWithinDays: z.number().int().min(0).max(90).optional().describe("Only tasks due in the next this many days, including overdue ones"),
      }),
      execute: async ({ project: ref, mine, overdue, dueWithinDays }) => {
        if (!canProjects) return noAccess("projects");
        const project = ref?.trim() ? await findProject(studioId, ref) : null;
        if (ref?.trim() && !project) return notFound("project");
        const rows = mine ? await loadMyTasks(studioId, ctx.user.id) : await loadStudioTasks(studioId, { projectId: project?.id ?? null });
        const today = todayInBrisbane();
        const list = rows.filter((t) => (!project || t.projectId === project.id) && taskMatches(t, today, { overdue, dueWithinDays }));
        list.sort((a, b) => (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999"));
        return out({
          total: list.length,
          tasks: list.slice(0, 40).map((t) => ({
            title: t.title,
            project: t.projectName,
            who: t.owner ?? "Nobody yet",
            due: formatDate(t.dueDate),
            overdue: Boolean(t.dueDate && t.dueDate < today),
            status: t.status.replace(/_/g, " "),
            href: `/projects/${t.projectId}/tasks/${t.id}`,
          })),
        });
      },
    }),

    listLeads: tool({
      description: "Leads and website enquiries: who asked, where they came from, what they want, their rough budget, status and when they arrived. Newest first.",
      inputSchema: z.object({
        status: z.enum(["new", "proposal_drafted", "proposal_sent", "signed", "lost"]).optional(),
        source: z.string().max(40).optional().describe("For example website, referral or instagram"),
      }),
      execute: async ({ status, source }) => {
        if (!canProjects) return noAccess("leads");
        const rows = await listLeadRows(studioId);
        const list = rows.filter((r) => (!status || r.status === status) && (!source || r.lead.source === source.trim().toLowerCase()));
        list.sort((a, b) => b.lead.createdAt.getTime() - a.lead.createdAt.getTime());
        return out({
          total: list.length,
          leads: list.slice(0, 30).map(({ lead: l, status: st }) => ({
            name: l.clientName,
            source: l.source === "website" ? "Website enquiry" : l.source.replace(/_/g, " "),
            wants: l.proposalType?.replace(/_/g, " ") ?? null,
            rooms: l.rooms,
            budget: l.budgetCents == null ? null : formatMoney(l.budgetCents),
            status: st.replace(/_/g, " "),
            received: formatTimestamp(l.createdAt),
            href: `/leads/${l.id}`,
          })),
        });
      },
    }),

    listDeliveries: tool({
      description: "Ordered items and their deliveries: expected arrival, booked delivery, what has arrived and what is late. Optionally one project, only late items, or items expected in the next some days.",
      inputSchema: z.object({
        project: z.string().max(120).optional().describe("The project's id or name"),
        late: z.boolean().optional().describe("Only items that are late"),
        arrivingWithinDays: z.number().int().min(0).max(120).optional().describe("Only items expected in the next this many days"),
      }),
      execute: async ({ project: ref, late, arrivingWithinDays }) => {
        if (!canProjects) return noAccess("orders");
        const project = ref?.trim() ? await findProject(studioId, ref) : null;
        if (ref?.trim() && !project) return notFound("project");
        const today = todayInBrisbane();
        const until = arrivingWithinDays == null ? null : new Date(Date.parse(`${today}T00:00:00Z`) + arrivingWithinDays * 86_400_000).toISOString().slice(0, 10);
        const rows = await loadReceiving(studioId, today, project?.id);
        const list = rows.filter((l) => l.progress.outstandingQty > 0 && (!late || l.late) && (!until || (l.expectedDeliveryDate != null && l.expectedDeliveryDate <= until)));
        list.sort((a, b) => (a.expectedDeliveryDate ?? "9999").localeCompare(b.expectedDeliveryDate ?? "9999"));
        return out({
          total: list.length,
          items: list.slice(0, 40).map((l) => ({
            item: l.itemName,
            product: l.productName,
            room: l.roomName,
            project: l.projectName,
            supplier: l.supplierName,
            order: l.poNumber,
            stillToArrive: l.progress.outstandingQty,
            expected: formatDate(l.expectedDeliveryDate),
            booked: l.bookedDate ? formatDate(l.bookedDate) : null,
            late: l.late,
            href: `/projects/${l.projectId}/orders/${l.requestId}`,
          })),
        });
      },
    }),

    emailsNeedingReply: tool({
      description: "Project email threads waiting on a reply from the studio, oldest first, with project and who they are from. Optionally one project or only threads given to the person asking.",
      inputSchema: z.object({ project: z.string().max(120).optional(), mine: z.boolean().optional() }),
      execute: async ({ project: ref, mine }) => {
        if (!canProjects) return noAccess("project mail");
        const project = ref?.trim() ? await findProject(studioId, ref) : null;
        if (ref?.trim() && !project) return notFound("project");
        const rows = await listThreads(studioId, ctx.user.id, { view: "needs_reply", projectId: project?.id ?? null, mine: Boolean(mine) }, 60);
        rows.sort((a, b) => a.lastMessageAt.getTime() - b.lastMessageAt.getTime());
        return out({
          total: rows.length,
          threads: rows.slice(0, 30).map((t) => ({
            subject: t.subject,
            project: t.projectName ?? "Not filed to a project",
            with: t.kind,
            lastMessage: formatTimestamp(t.lastMessageAt),
            href: t.projectId ? `/projects/${t.projectId}/mail?thread=${t.id}` : `/inbox/email?view=all&thread=${t.id}`,
          })),
        });
      },
    }),

    financeSummary: tool({
      description: "Money owed to and by the studio: client invoices still open and overdue, supplier bills due and overdue, with totals. Optionally one project. Studio admins who manage accounting only.",
      inputSchema: z.object({ project: z.string().max(120).optional() }),
      execute: async ({ project: ref }) => {
        if (!canFinance) return noAccess("finance");
        const project = ref?.trim() ? await findProject(studioId, ref) : null;
        if (ref?.trim() && !project) return notFound("project");
        const data = await loadStudioFinance(studioId);
        const names = new Map(data.projects.map((p) => [p.id, p.name]));
        return financeFigures({ invoices: data.invoices, bills: data.bills, projectNames: names, projectId: project?.id ?? null, today: todayInBrisbane() });
      },
    }),

    suggestAction: tool({
      description: "Offer the person one button for a clear next step, such as opening a project's Selections or proposing schemes for a room. Only suggests: the person chooses whether to click it.",
      inputSchema: z.object({
        kind: z.enum(["open", "selections", "schemes", "presentations", "render", "help"]).describe("What the button does"),
        label: z.string().min(2).max(60).describe("Short Title Case button text, for example 'Open Selections for Lounge'"),
        href: z.string().min(1).max(300).describe("A link a tool returned"),
      }),
      execute: async ({ kind, label, href }) => {
        if (!isAppHref(href)) return { error: "Only links inside Studio Anju can be suggested." };
        return { kind, label: label.replace(/[–—]/g, ",").trim(), href };
      },
    }),
  };
}

export type AskTools = ReturnType<typeof askTools>;
