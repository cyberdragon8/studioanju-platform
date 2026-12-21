import "server-only";
import { and, eq, sql, type SQL } from "drizzle-orm";
import { cacheLife } from "next/cache";
import { db } from "@/lib/db";
import { products, suppliers } from "@/lib/db/schema";
import { COLOUR_FAMILIES, emptyFacets, isKnownMaterial, MATERIAL_OPTIONS, pgPattern, type FacetCounts, type FacetKind, type FacetOption } from "./facets";
import { catalogueConditions, type CatalogueFilter } from "./queries";
import { planSearch, searchBase, searchText } from "./search";
import { safeError } from "@/lib/log/safe-error";

// How many products each Colour and Material choice would show, given every other filter in use. One grouped query
// per facet: the matching products are first counted per distinct colour (or materials) text, which is a few
// thousand rows at most, and only those are tested against each choice's words. Cached for a minute per studio and
// filter, so opening a picker or going back a page never counts again.

/** The filters that decide the counts. Plain values only, so the cache can key on them. */
export type FacetFilter = Pick<CatalogueFilter, "supplierId" | "productType" | "status" | "colour" | "material" | "minCents" | "maxCents" | "includePoa" | "shape" | "size" | "favouritesOnly" | "added" | "updatedRecently"> & { q?: string };

const COLUMNS = { colour: products.colour, material: products.materials } as const;
const OTHER_LIMIT = 8;

/**
 * Which products a facet counts: the studio's products under every filter except the facet's own, so choosing
 * Grey still shows how many are Black. With words, the same filters and word match as the search itself.
 */
export function facetWhere(studioId: string, filter: FacetFilter, without: FacetKind): SQL | undefined {
  const rest = { ...filter, [without]: undefined };
  const q = rest.q?.trim();
  if (q) {
    const plan = planSearch(studioId, { ...rest, q });
    return and(searchBase(plan), searchText(plan.parsed).where);
  }
  return and(catalogueConditions(studioId, rest), rest.productType ? eq(products.productType, rest.productType) : undefined);
}

const optionValues = (options: readonly FacetOption[]) => sql.join(options.map((o) => sql`(${o.key}, ${pgPattern(o.words)})`), sql`, `);

/** The one grouped query for a facet. Materials also return the most used single materials, for the Other group. */
export function facetQuery(studioId: string, filter: FacetFilter, kind: FacetKind): SQL {
  const column = COLUMNS[kind];
  const options = kind === "colour" ? COLOUR_FAMILIES : MATERIAL_OPTIONS;
  const counted = sql`select ${column} as v, count(*)::int as n from ${products} inner join ${suppliers} on ${products.supplierId} = ${suppliers.id} where ${and(facetWhere(studioId, filter, kind), sql`coalesce(${column}, '') <> ''`)} group by ${column}`;
  const known = sql`select 'option' as kind, p.key as value, sum(c.n)::int as n from c join (values ${optionValues(options)}) as p(key, pattern) on c.v ~* p.pattern group by p.key`;
  if (kind === "colour") return sql`with c as (${counted}) ${known}`;
  const words = sql`select 'word' as kind, w.value, sum(c.n)::int as n from c cross join lateral (select lower(trim(t)) as value from unnest(string_to_array(c.v, ',')) t) w where length(w.value) between 3 and 40 group by w.value order by n desc limit 60`;
  return sql`with c as (${counted}) (${known}) union all (${words})`;
}

type Row = { kind: "option" | "word"; value: string; n: number };

/** Reads one facet's counts. */
async function countFacet(studioId: string, filter: FacetFilter, kind: FacetKind): Promise<Row[]> {
  const result = await db.execute<Row>(facetQuery(studioId, filter, kind));
  return result.rows.map((r) => ({ ...r, n: Number(r.n) }));
}

/** Turns the rows into what the pickers show. */
export function readFacetRows(colour: Row[], material: Row[]): FacetCounts {
  const counts = (rows: Row[]) => Object.fromEntries(rows.filter((r) => r.kind === "option").map((r) => [r.value, r.n]));
  const otherMaterials = material
    .filter((r) => r.kind === "word" && !isKnownMaterial(r.value))
    .slice(0, OTHER_LIMIT)
    .map((r) => ({ value: r.value, count: r.n }));
  return { colour: counts(colour), material: counts(material), otherMaterials };
}

async function facetsCached(studioId: string, filter: FacetFilter): Promise<FacetCounts> {
  "use cache";
  cacheLife({ stale: 30, revalidate: 60, expire: 120 });
  const [colour, material] = await Promise.all([countFacet(studioId, filter, "colour"), countFacet(studioId, filter, "material")]);
  return readFacetRows(colour, material);
}

/** Both facets' counts for the catalogue's filter bar. A problem counting shows no counts rather than an error, and is not kept. */
export function catalogueFacets(studioId: string, filter: FacetFilter): Promise<FacetCounts> {
  return facetsCached(studioId, filter).catch((error) => {
    console.error("Counting catalogue filter choices failed", safeError(error));
    return emptyFacets();
  });
}
