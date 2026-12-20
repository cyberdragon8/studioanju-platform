"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowDown, ArrowUp, Bookmark, Columns3, LayoutGrid, List, ListFilter, Rows3, Search, Table2, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { FormProvider, useForm } from "react-hook-form";
import { toast } from "sonner";
import { deleteView, saveView } from "@/app/(app)/projects/[projectId]/schedule/actions";
import { applyServerErrors, CheckboxField, FormError, genericFailure, SelectField, TextField } from "@/components/form/field";
import { Button } from "@/components/ui/button";
import { ConfirmInline } from "@/components/ui/confirm-inline";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { availableColumns, defaultListFields, listFieldKeys, MAX_LIST_FIELDS } from "@/lib/selection/columns";
import { scheduleTypeLabels, scheduleTypes, type ScheduleType } from "@/lib/selection/schedule-types";
import { filterChoices, filterCount, groupKeys, groupLabels, moveColumn, noFilters, presetColumns, quickFilterLabels, quickFilters, sameConfig, savedViewSchema, toggleColumn, toggleListField, withLayout, withScheduleType, type Filters, type Layout, type QuickFilter, type SavedView, type SavedViewInput, type ViewConfig } from "@/lib/selection/views";
import { cn } from "@/lib/utils";
import { IconButton, quietLink } from "./bits";
import { useSchedule } from "./schedule-context";

// The three ways to lay the schedule out. The Financial table is the Show Costs switch beside them.
const switchLayouts = [
  { layout: "schedule", label: "Table", help: "Table: the full schedule", Icon: Table2 },
  { layout: "cards", label: "Cards", help: "Cards: large pictures", Icon: LayoutGrid },
  { layout: "list", label: "List", help: "List: compact rows with the fields you pick", Icon: List },
] as const satisfies readonly { layout: Layout; label: string; help: string; Icon: typeof Table2 }[];

const control =
  "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-sm font-medium text-foreground/85 outline-none transition-colors hover:bg-foreground/[0.05] hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 aria-expanded:bg-foreground/[0.07] pointer-coarse:h-11 [&_svg]:size-4 [&_svg]:text-muted-foreground";
const check = "flex min-h-8 cursor-pointer items-center gap-2.5 rounded-md px-2 text-sm hover:bg-muted pointer-coarse:min-h-11";
const box = "size-4 shrink-0 accent-[var(--foreground)]";

function Control({ label, icon, note, children, width = "w-72" }: { label: string; icon: ReactNode; note?: string | null; children: ReactNode; width?: string }) {
  return (
    <Popover>
      <PopoverTrigger className={control} aria-label={note ? `${label}, ${note}` : label}>
        {icon}
        <span className="max-sm:sr-only">{label}</span>
        {note ? <span className="text-xs font-normal text-muted-foreground">{note}</span> : null}
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={6} className={cn("max-h-[min(32rem,70dvh)] gap-2 overflow-y-auto p-2", width)}>
        {children}
      </PopoverContent>
    </Popover>
  );
}

const heading = "px-2 pt-1 text-xs font-medium text-muted-foreground";

function SaveViewForm({ config, editing, onSaved }: { config: ViewConfig; editing: SavedView | null; onSaved: (id: string) => void }) {
  const { projectId, refresh } = useSchedule();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<SavedViewInput>({ resolver: zodResolver(savedViewSchema), mode: "onTouched", defaultValues: { name: editing?.name ?? "", scope: editing?.scope ?? "personal", isDefault: editing?.isDefault ?? false } });
  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null);
    const result = await saveView(projectId, editing?.id ?? null, values, config).catch(() => null);
    if (!result) return setFormError(genericFailure);
    if (!result.ok) return "fieldErrors" in result ? applyServerErrors<SavedViewInput>(form.setError, result.fieldErrors) : setFormError(result.formError);
    toast.success("View saved");
    refresh();
    onSaved(result.id);
  });
  return (
    <FormProvider {...form}>
      <form onSubmit={onSubmit} noValidate aria-label="Save this view" className="grid gap-1 px-2 pb-1">
        <TextField<SavedViewInput> name="name" label="View Name" maxLength={60} placeholder="For example, Lighting for the Electrician" autoComplete="off" />
        <SelectField<SavedViewInput>
          name="scope"
          label="Who It Is For"
          placeholder="Choose who it is for"
          options={[
            { value: "personal", label: "Just Me" },
            { value: "team", label: "The Project Team" },
          ]}
        />
        <CheckboxField<SavedViewInput> name="isDefault" label="Open This View First" />
        <FormError message={formError} />
        <div className="mt-2">
          <Button type="submit" size="sm" className="pointer-coarse:h-11" disabled={form.formState.isSubmitting}>
            {form.formState.isSubmitting ? "Saving" : editing ? "Update View" : "Save View"}
          </Button>
        </div>
      </form>
    </FormProvider>
  );
}

/**
 * The bar above the schedule: which schedule is shown, the layout, how it is grouped and filtered, which columns show,
 * and views saved for yourself or the project team.
 */
export function ViewControls({
  config,
  onConfig,
  views,
  activeViewId,
  onActiveView,
  query,
  onQuery,
  quick,
  onQuick,
  quickCounts,
  collapse,
  primary,
  children,
}: {
  config: ViewConfig;
  onConfig: (config: ViewConfig) => void;
  views: SavedView[];
  activeViewId: string | null;
  onActiveView: (id: string | null) => void;
  /** Words to narrow the schedule to matching items. Not saved with a view. */
  query: string;
  onQuery: (query: string) => void;
  /** The quick filter above the schedule: everything, only what is still to choose, what is chosen, or what is at risk. */
  quick: QuickFilter;
  onQuick: (quick: QuickFilter) => void;
  quickCounts: Record<QuickFilter, number>;
  /** Collapse All or Expand All, when there is more than one room. */
  collapse?: ReactNode;
  /** The main action, at the right hand end of the bar. */
  primary?: ReactNode;
  /** More tools, in a menu beside the main action. */
  children?: ReactNode;
}) {
  const { projectId, canSeeCosts, fields, view, refresh } = useSchedule();
  const [saving, setSaving] = useState<"new" | "update" | null>(null);
  const columns = availableColumns({ canSeeCosts, fields });
  const choices = filterChoices(view);
  const filtered = filterCount(config.filters);
  const active = views.find((v) => v.id === activeViewId) ?? null;
  const changed = active ? !sameConfig(active.config, config) : false;
  const typeTabs: (ScheduleType | "all")[] = ["all", ...scheduleTypes];
  const countByType = (type: ScheduleType | "all") => view.rooms.reduce((n, r) => n + r.items.filter((i) => type === "all" || i.scheduleType === type).length, 0);
  const tableLayout = config.layout === "schedule" || config.layout === "financial";
  const listChoices = columns.filter((c) => listFieldKeys.includes(c.key) || c.key.startsWith("f:"));
  const setFilter = (name: keyof Filters, value: string) => onConfig({ ...config, filters: { ...config.filters, [name]: config.filters[name].includes(value) ? config.filters[name].filter((v) => v !== value) : [...config.filters[name], value] } });
  const filterGroups: [keyof Filters, string][] = [
    ["statuses", "Status"],
    ["rooms", "Room"],
    ["suppliers", "Supplier"],
    ["categories", "Category"],
    ["revisions", "Revision"],
  ];

  return (
    <div className="mt-5">
      <div role="group" aria-label="Schedule" className="relative flex min-w-0 items-center gap-1 overflow-x-auto border-b border-border [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" data-scroll-x>
        {typeTabs.map((type) => {
          const on = config.scheduleType === type;
          const n = countByType(type);
          return (
            <button
              key={type}
              type="button"
              aria-pressed={on}
              onClick={() => onConfig(withScheduleType(config, type))}
              className={cn(
                "relative inline-flex h-10 shrink-0 items-center gap-1.5 rounded-t-md px-3 text-sm whitespace-nowrap outline-none transition-colors after:absolute after:inset-x-3 after:-bottom-px after:h-0.5 after:rounded-full focus-visible:ring-3 focus-visible:ring-ring/50 pointer-coarse:h-11",
                on ? "font-semibold text-foreground after:bg-foreground" : n ? "font-medium text-muted-foreground hover:text-foreground" : "font-normal text-muted-foreground/70 hover:text-foreground",
              )}
            >
              {type === "all" ? "All Schedules" : scheduleTypeLabels[type]}
              <span className={cn("text-xs font-normal tabular-nums", on ? "text-muted-foreground" : "text-muted-foreground/70")}>{n}</span>
            </button>
          );
        })}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-2">
        <label className="relative flex min-w-0 flex-[1_1_12rem] items-center sm:max-w-[17rem]">
          <span className="sr-only">Search Items</span>
          <Search aria-hidden className="pointer-events-none absolute left-2.5 size-4 text-muted-foreground" />
          <input
            type="search"
            value={query}
            onChange={(e) => onQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") onQuery("");
            }}
            placeholder="Search items"
            autoComplete="off"
            className="h-9 w-full rounded-md border border-input bg-card pr-8 pl-8.5 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/40 pointer-coarse:h-11 [&::-webkit-search-cancel-button]:hidden"
          />
          {query ? (
            <button type="button" aria-label="Clear Search" onClick={() => onQuery("")} className="absolute right-1 inline-flex size-7 items-center justify-center rounded text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50">
              <X aria-hidden className="size-3.5" />
            </button>
          ) : null}
        </label>

        <div role="radiogroup" aria-label="Show" data-guide="schedule.quick-filter" className="inline-flex h-9 shrink-0 items-center rounded-md bg-foreground/[0.05] p-0.5 pointer-coarse:h-11">
          {quickFilters.map((q) => {
            const on = quick === q;
            const n = quickCounts[q];
            return (
              <button
                key={q}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => onQuick(q)}
                className={cn(
                  "inline-flex h-full items-center gap-1.5 rounded-[5px] px-2.5 text-[13px] font-medium whitespace-nowrap outline-none transition-[background-color,color,box-shadow] focus-visible:ring-3 focus-visible:ring-ring/50",
                  on ? "bg-card text-foreground shadow-[0_1px_2px_rgb(0_0_0/0.08)] ring-1 ring-foreground/[0.06]" : "text-muted-foreground hover:text-foreground",
                  q === "at_risk" && n > 0 && !on && "text-clay hover:text-clay",
                )}
              >
                {quickFilterLabels[q]}
                <span className={cn("text-xs font-normal tabular-nums", on ? "text-muted-foreground" : "opacity-75")}>{n}</span>
              </button>
            );
          })}
        </div>

        <div role="group" aria-label="Layout" className="inline-flex h-9 shrink-0 items-center rounded-md bg-foreground/[0.05] p-0.5 pointer-coarse:h-11">
          {switchLayouts.map(({ layout, label, help, Icon }) => {
            const on = layout === "schedule" ? tableLayout : config.layout === layout;
            return (
              <Tooltip key={layout}>
                <TooltipTrigger
                  render={
                    <button
                      type="button"
                      aria-label={help}
                      aria-pressed={on}
                      onClick={() => (on ? undefined : onConfig(withLayout(config, layout)))}
                      className={cn(
                        "inline-flex h-full items-center gap-1.5 rounded-[5px] px-2.5 text-[13px] font-medium outline-none transition-[background-color,color,box-shadow] focus-visible:ring-3 focus-visible:ring-ring/50 [&_svg]:size-4",
                        on ? "bg-card text-foreground shadow-[0_1px_2px_rgb(0_0_0/0.08)] ring-1 ring-foreground/[0.06]" : "text-muted-foreground hover:text-foreground",
                      )}
                    />
                  }
                >
                  <Icon aria-hidden />
                  <span className="max-xl:sr-only">{label}</span>
                </TooltipTrigger>
                <TooltipContent>{help}</TooltipContent>
              </Tooltip>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-0.5">
          <Control label="Group" icon={<Rows3 aria-hidden />} note={config.groupBy === "room" ? null : groupLabels[config.groupBy]} width="w-56">
            <PopoverTitle className={heading}>Group By</PopoverTitle>
            <div role="radiogroup" aria-label="Group by" className="grid">
              {groupKeys.map((key) => (
                <label key={key} className={check}>
                  <input type="radio" name="schedule-group" className={box} checked={config.groupBy === key} onChange={() => onConfig({ ...config, groupBy: key })} />
                  {groupLabels[key]}
                </label>
              ))}
            </div>
          </Control>

          <Control label="Filter" icon={<ListFilter aria-hidden />} note={filtered ? String(filtered) : null}>
            <div className="flex items-center justify-between">
              <PopoverTitle className={heading}>Show Only</PopoverTitle>
              {filtered ? (
                <button type="button" className={cn(quietLink, "px-2 text-[13px]")} onClick={() => onConfig({ ...config, filters: noFilters() })}>
                  Clear Filters
                </button>
              ) : null}
            </div>
            {filterGroups.map(([name, label]) =>
              choices[name].length > 1 || config.filters[name].length ? (
                <fieldset key={name} className="grid">
                  <legend className="px-2 pt-1.5 pb-0.5 text-[13px] font-semibold">{label}</legend>
                  {choices[name].map((c) => (
                    <label key={c.value || "none"} className={check}>
                      <input type="checkbox" className={box} checked={config.filters[name].includes(c.value)} onChange={() => setFilter(name, c.value)} />
                      <span className="truncate">{c.label}</span>
                    </label>
                  ))}
                </fieldset>
              ) : null,
            )}
          </Control>

          {config.layout === "cards" ? null : tableLayout ? (
            <Control label="Columns" icon={<Columns3 aria-hidden />}>
              <div className="flex items-center justify-between">
                <PopoverTitle className={heading}>Columns</PopoverTitle>
                <button type="button" className={cn(quietLink, "px-2 text-[13px]")} onClick={() => onConfig({ ...config, columns: presetColumns(config.layout, config.scheduleType) })}>
                  Reset
                </button>
              </div>
              <ul aria-label="Shown columns" className="grid">
                {config.columns
                  .filter((key) => columns.some((c) => c.key === key))
                  .map((key, i, shown) => {
                    const label = columns.find((c) => c.key === key)!.label;
                    return (
                      <li key={key} className="flex items-center gap-1">
                        <label className={cn(check, "min-w-0 flex-1")}>
                          <input type="checkbox" className={box} checked disabled={key === "item"} onChange={() => onConfig({ ...config, columns: toggleColumn(config.columns, key) })} />
                          <span className="truncate">{label}</span>
                        </label>
                        <IconButton label={`Move ${label} Earlier`} disabled={i === 0} onClick={() => onConfig({ ...config, columns: moveColumn(config.columns, key, -1) })}>
                          <ArrowUp aria-hidden />
                        </IconButton>
                        <IconButton label={`Move ${label} Later`} disabled={i === shown.length - 1} onClick={() => onConfig({ ...config, columns: moveColumn(config.columns, key, 1) })}>
                          <ArrowDown aria-hidden />
                        </IconButton>
                      </li>
                    );
                  })}
              </ul>
              <p className={heading}>More Columns</p>
              <ul aria-label="Hidden columns" className="grid">
                {columns
                  .filter((c) => !config.columns.includes(c.key))
                  .map((c) => (
                    <li key={c.key}>
                      <label className={check}>
                        <input type="checkbox" className={box} checked={false} onChange={() => onConfig({ ...config, columns: toggleColumn(config.columns, c.key) })} />
                        <span className="truncate">{c.label}</span>
                      </label>
                    </li>
                  ))}
              </ul>
            </Control>
          ) : (
            <Control label="Fields" icon={<Columns3 aria-hidden />} note={`${config.listFields.length} of ${MAX_LIST_FIELDS}`}>
              <PopoverTitle className={heading}>Fields Beside Each Item</PopoverTitle>
              <p className="px-2 text-[13px] text-muted-foreground">Pick up to {MAX_LIST_FIELDS}.</p>
              <ul className="grid">
                {listChoices.map((c) => {
                  const on = config.listFields.includes(c.key);
                  return (
                    <li key={c.key}>
                      <label className={cn(check, !on && config.listFields.length >= MAX_LIST_FIELDS && "cursor-default opacity-50")}>
                        <input type="checkbox" className={box} checked={on} disabled={!on && config.listFields.length >= MAX_LIST_FIELDS} onChange={() => onConfig({ ...config, listFields: toggleListField(config.listFields, c.key) })} />
                        <span className="truncate">{c.label}</span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </Control>
          )}

          <Control label="Views" icon={<Bookmark aria-hidden />} note={active ? `${active.name}${changed ? ", changed" : ""}` : null} width="w-80">
            <PopoverTitle className={heading}>Saved Views</PopoverTitle>
            {views.length ? (
              <ul aria-label="Saved views" className="grid">
                {views.map((v) => (
                  <li key={v.id} className="flex items-center gap-2 rounded-md px-2 hover:bg-muted">
                    <button
                      type="button"
                      aria-current={v.id === activeViewId ? "true" : undefined}
                      className="min-h-9 min-w-0 flex-1 text-left text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50 pointer-coarse:min-h-11"
                      onClick={() => {
                        onConfig(v.config);
                        onActiveView(v.id);
                        setSaving(null);
                      }}
                    >
                      <span className={cn("block truncate", v.id === activeViewId ? "font-semibold" : "font-medium")}>{v.name}</span>
                      <span className="block truncate text-xs text-muted-foreground">{[v.scope === "team" ? "Project team" : "Just me", v.isDefault ? "opens first" : null].filter(Boolean).join(", ")}</span>
                    </button>
                    {v.mine || v.scope === "team" ? (
                      <ConfirmInline
                        label="Delete"
                        ariaLabel={`Delete the view ${v.name}`}
                        confirmLabel="Confirm Delete"
                        triggerClassName="text-[13px] text-muted-foreground"
                        onConfirm={async () => {
                          const result = await deleteView(projectId, v.id).catch(() => null);
                          if (!result?.ok) return void toast.error(result?.formError ?? genericFailure);
                          if (v.id === activeViewId) onActiveView(null);
                          toast.success("View deleted");
                          refresh();
                        }}
                      />
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-2 text-[13px] text-muted-foreground">No saved views yet. Set up the layout, columns, grouping and filters you want, then save it here.</p>
            )}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border/70 px-2 pt-2">
              <button type="button" className={quietLink} aria-expanded={saving === "new"} onClick={() => setSaving(saving === "new" ? null : "new")}>
                Save as a New View
              </button>
              {active && changed ? (
                <button type="button" className={quietLink} aria-expanded={saving === "update"} onClick={() => setSaving(saving === "update" ? null : "update")}>
                  Update {active.name}
                </button>
              ) : null}
              {activeViewId || !sameConfig(config, { ...config, ...presetOf(config) }) ? (
                <button
                  type="button"
                  className={quietLink}
                  onClick={() => {
                    onConfig({ ...config, ...presetOf(config) });
                    onActiveView(null);
                  }}
                >
                  Back to Standard
                </button>
              ) : null}
            </div>
            {saving ? (
              <SaveViewForm
                key={saving}
                config={config}
                editing={saving === "update" ? active : null}
                onSaved={(id) => {
                  onActiveView(id);
                  setSaving(null);
                }}
              />
            ) : null}
          </Control>
        </div>

        <div className="ml-auto flex shrink-0 items-center gap-2">
          {collapse}
          <button
            type="button"
            role="switch"
            aria-checked={config.layout === "financial"}
            onClick={() => onConfig(withLayout(config, config.layout === "financial" ? "schedule" : "financial"))}
            className="group/switch inline-flex h-9 items-center gap-2 rounded-md px-2 text-sm font-medium text-foreground/85 outline-none transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 pointer-coarse:h-11"
          >
            <span aria-hidden className="relative inline-flex h-5 w-9 shrink-0 items-center rounded-full bg-foreground/15 transition-colors group-aria-checked/switch:bg-foreground">
              <span className="absolute left-0.5 size-4 rounded-full bg-card shadow-sm transition-transform group-aria-checked/switch:translate-x-4" />
            </span>
            {canSeeCosts ? "Show Costs" : "Show Budget Share"}
          </button>
          {children}
          {primary}
        </div>
      </div>
    </div>
  );
}

// The standard look: the Schedule layout by room with nothing filtered, keeping whichever schedule is showing.
const presetOf = (config: ViewConfig): Omit<ViewConfig, "scheduleType"> => ({ layout: "schedule", columns: presetColumns("schedule", config.scheduleType), listFields: defaultListFields, groupBy: "room", filters: noFilters() });
