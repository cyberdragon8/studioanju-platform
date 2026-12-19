import { boolean, date, index, integer, jsonb, pgTable, text, timestamp, unique, uniqueIndex, uuid, type AnyPgColumn } from "drizzle-orm/pg-core";
import { users } from "./auth";
import { projects } from "./projects";
import { studios } from "./studio";

// Tables for the AI assistants: meeting notes, project tasks and the weekly project summary.

const studioId = () =>
  uuid("studio_id")
    .notNull()
    .references(() => studios.id, { onDelete: "cascade" });
const projectId = () =>
  uuid("project_id")
    .notNull()
    .references(() => projects.id, { onDelete: "cascade" });
const stamp = (name: string) => timestamp(name, { withTimezone: true });

// A site visit conversation or a client call, recorded, uploaded or typed up, then summarised by AI.
// status: capturing (being recorded or written), processing (being transcribed and summarised),
// ready (a draft is waiting for the designer), failed (could not be read).
export const projectMeetings = pgTable(
  "project_meetings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    studioId: studioId(),
    projectId: projectId(),
    // site_visit, client_call or other.
    kind: text("kind").notNull().default("client_call"),
    title: text("title").notNull(),
    heldAt: stamp("held_at").notNull().defaultNow(),
    // recording, upload or notes: how the meeting was captured.
    source: text("source").notNull().default("notes"),
    status: text("status").notNull().default("capturing"),
    // What the designer typed or pasted.
    notes: text("notes"),
    // The joined transcript of every audio part. Cleared by Delete Transcript.
    transcript: text("transcript"),
    // The short summary, editable once the draft is ready.
    summary: text("summary"),
    // The AI draft and what the designer has done with each part (see lib/meetings/draft.ts).
    // Nothing in it reaches the brief or the task list until the designer accepts it.
    draft: jsonb("draft"),
    error: text("error"),
    createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: stamp("created_at").notNull().defaultNow(),
    updatedAt: stamp("updated_at").notNull().defaultNow(),
  },
  (t) => [index("project_meetings_project_idx").on(t.projectId, t.heldAt)],
);

// One piece of a meeting's audio. A recording made in the browser is saved in parts of a few minutes each,
// so a long meeting uploads as it goes and each part is transcribed on its own. An uploaded file is one part.
export const meetingAudioParts = pgTable(
  "meeting_audio_parts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    studioId: studioId(),
    meetingId: uuid("meeting_id")
      .notNull()
      .references(() => projectMeetings.id, { onDelete: "cascade" }),
    // The order the parts were recorded in, from 0.
    seq: integer("seq").notNull().default(0),
    // Pathname in the private file store.
    blobPathname: text("blob_pathname").notNull(),
    contentType: text("content_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    durationSeconds: integer("duration_seconds"),
    transcript: text("transcript"),
    // Set once transcription has been tried, whether or not it produced any text.
    transcribedAt: stamp("transcribed_at"),
    createdAt: stamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("meeting_audio_parts_meeting_idx").on(t.meetingId, t.seq)],
);

// The phases a project's work is planned in. Every project gets one phase for each stage (Brief to Complete),
// made the first time its Tasks tab is opened, and can add its own, such as Defects or Styling Day.
export const projectPhases = pgTable(
  "project_phases",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    studioId: studioId(),
    projectId: projectId(),
    name: text("name").notNull(),
    // The project stage this phase stands for (brief, concept and so on). Empty for a custom phase.
    stage: text("stage"),
    plannedStart: date("planned_start"),
    plannedEnd: date("planned_end"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: stamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("project_phases_project_idx").on(t.projectId, t.sortOrder), uniqueIndex("project_phases_stage_idx").on(t.projectId, t.stage)],
);

// A project's tasks. Tasks are added by hand, from a template, copied from another project, or accepted from a
// meeting's draft. done and status are kept in step: a task is done exactly when done is true.
export const projectTasks = pgTable(
  "project_tasks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    studioId: studioId(),
    projectId: projectId(),
    title: text("title").notNull(),
    notes: text("notes"),
    // Who is doing it, as written: a team member's name, "Client", a trade. Kept as text so it reads well if a person leaves.
    owner: text("owner"),
    // The team member, when the owner is one.
    ownerUserId: text("owner_user_id").references(() => users.id, { onDelete: "set null" }),
    // When the task was last given to the team member above, and by whom, for their inbox.
    assignedAt: stamp("assigned_at"),
    assignedBy: text("assigned_by").references(() => users.id, { onDelete: "set null" }),
    startDate: date("start_date"),
    dueDate: date("due_date"),
    // low, normal or high.
    priority: text("priority").notNull().default("normal"),
    // todo, in_progress, waiting or done. Rows from before this column read as done when done is true.
    status: text("status").notNull().default("todo"),
    phaseId: uuid("phase_id").references(() => projectPhases.id, { onDelete: "set null" }),
    tags: jsonb("tags").$type<string[]>().notNull().default([]),
    // The one task this follows. When that task's dates move, this one moves by the same number of days.
    dependsOnId: uuid("depends_on_id").references((): AnyPgColumn => projectTasks.id, { onDelete: "set null" }),
    // Position within its column on the board, lowest first.
    sortOrder: integer("sort_order").notNull().default(0),
    done: boolean("done").notNull().default(false),
    doneAt: stamp("done_at"),
    // manual, meeting, template or copy.
    source: text("source").notNull().default("manual"),
    // Set when the task stands for a dated moment in the project rather than work: "installation" or
    // "target_completion". At most one of each per project, so making them again never adds a second.
    milestone: text("milestone"),
    meetingId: uuid("meeting_id").references(() => projectMeetings.id, { onDelete: "set null" }),
    createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: stamp("created_at").notNull().defaultNow(),
    updatedAt: stamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("project_tasks_project_idx").on(t.projectId, t.done, t.dueDate),
    index("project_tasks_owner_idx").on(t.studioId, t.ownerUserId, t.done, t.dueDate),
    index("project_tasks_due_idx").on(t.studioId, t.done, t.dueDate),
    uniqueIndex("project_tasks_milestone_idx").on(t.projectId, t.milestone),
  ],
);

// One summary per project per week. weekStart is the Monday of the week in Brisbane.
// facts are the figures read from the database. content is the wording written from those facts.
export const weeklySummaries = pgTable(
  "weekly_summaries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    studioId: studioId(),
    projectId: projectId(),
    weekStart: date("week_start").notNull(),
    facts: jsonb("facts").notNull(),
    content: jsonb("content").notNull(),
    // cron for the Monday run, or manual when someone chose Summarise This Week.
    trigger: text("trigger").notNull().default("manual"),
    generatedBy: text("generated_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: stamp("created_at").notNull().defaultNow(),
    updatedAt: stamp("updated_at").notNull().defaultNow(),
  },
  (t) => [unique("weekly_summaries_project_week").on(t.projectId, t.weekStart), index("weekly_summaries_studio_idx").on(t.studioId, t.weekStart)],
);

// Each person's choice about the Monday summary email, and the last week it was sent for so it never goes twice.
// No row means the email is on.
export const weeklySummaryPreferences = pgTable(
  "weekly_summary_preferences",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    studioId: studioId(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    emailEnabled: boolean("email_enabled").notNull().default(true),
    lastEmailedWeek: date("last_emailed_week"),
    updatedAt: stamp("updated_at").notNull().defaultNow(),
  },
  (t) => [unique("weekly_summary_preferences_unique").on(t.studioId, t.userId)],
);
