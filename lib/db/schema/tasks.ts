import { boolean, index, integer, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { projectTasks } from "./assistants";
import { users } from "./auth";
import { projects } from "./projects";
import { studios } from "./studio";

// What hangs off a project task (checklist, files, links to records, comments, history), and the studio's
// task templates. The tasks and phases themselves are in assistants.ts.

const studioId = () =>
  uuid("studio_id")
    .notNull()
    .references(() => studios.id, { onDelete: "cascade" });
const taskId = () =>
  uuid("task_id")
    .notNull()
    .references(() => projectTasks.id, { onDelete: "cascade" });
const stamp = (name: string) => timestamp(name, { withTimezone: true });

// One line of a task's checklist.
export const taskSubtasks = pgTable(
  "task_subtasks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    studioId: studioId(),
    taskId: taskId(),
    title: text("title").notNull(),
    done: boolean("done").notNull().default(false),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: stamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("task_subtasks_task_idx").on(t.taskId, t.sortOrder)],
);

// A file attached to a task, kept in the private file store under the project's folder.
export const taskAttachments = pgTable(
  "task_attachments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    studioId: studioId(),
    taskId: taskId(),
    filename: text("filename").notNull(),
    blobPathname: text("blob_pathname").notNull(),
    contentType: text("content_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    uploadedBy: text("uploaded_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: stamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("task_attachments_task_idx").on(t.taskId)],
);

// A record a task is about. targetType is selection_item, order_line, room, invoice, meeting or mail_thread,
// and targetId is that record's id. label is what the record was called when it was linked, so the chip still
// reads well if the record is later removed.
export const taskLinks = pgTable(
  "task_links",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    studioId: studioId(),
    taskId: taskId(),
    targetType: text("target_type").notNull(),
    targetId: uuid("target_id").notNull(),
    label: text("label").notNull(),
    createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: stamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("task_links_task_idx").on(t.taskId), index("task_links_target_idx").on(t.studioId, t.targetType, t.targetId)],
);

export const taskComments = pgTable(
  "task_comments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    studioId: studioId(),
    taskId: taskId(),
    authorId: text("author_id").references(() => users.id, { onDelete: "set null" }),
    // Kept as text so the comment still reads well if the person leaves.
    authorName: text("author_name").notNull(),
    body: text("body").notNull(),
    createdAt: stamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("task_comments_task_idx").on(t.taskId, t.createdAt)],
);

// A team member named in a comment. Each one shows in that person's inbox.
export const taskMentions = pgTable(
  "task_mentions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    studioId: studioId(),
    taskId: taskId(),
    commentId: uuid("comment_id")
      .notNull()
      .references(() => taskComments.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: stamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("task_mentions_user_idx").on(t.studioId, t.userId, t.createdAt)],
);

// Who changed what on a task. action is a short key such as created, status, assignee, dates or comment.
export const taskActivity = pgTable(
  "task_activity",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    studioId: studioId(),
    taskId: taskId(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    userId: text("user_id").references(() => users.id, { onDelete: "set null" }),
    userName: text("user_name").notNull(),
    action: text("action").notNull(),
    // The change in plain words, written when it happened.
    detail: text("detail").notNull(),
    createdAt: stamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("task_activity_task_idx").on(t.taskId, t.createdAt)],
);

// A studio's named set of phases and tasks to start a project from. content holds the phases and their tasks
// with relative dates (see lib/tasks/templates.ts). seedKey marks a template the platform made for the studio,
// so it is made once and never comes back after the studio removes it. Removing a template sets archivedAt.
export const taskTemplates = pgTable(
  "task_templates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    studioId: studioId(),
    name: text("name").notNull(),
    description: text("description"),
    content: jsonb("content").notNull(),
    seedKey: text("seed_key"),
    archivedAt: stamp("archived_at"),
    createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: stamp("created_at").notNull().defaultNow(),
    updatedAt: stamp("updated_at").notNull().defaultNow(),
  },
  (t) => [index("task_templates_studio_idx").on(t.studioId, t.name)],
);

// The studio's planning defaults. One row per studio, made the first time it is saved. Until then the defaults
// below apply. defaultLeadTimeDays is used for an item whose supplier has no lead time of its own.
export const planningSettings = pgTable("planning_settings", {
  studioId: uuid("studio_id")
    .primaryKey()
    .references(() => studios.id, { onDelete: "cascade" }),
  defaultLeadTimeDays: integer("default_lead_time_days").notNull().default(56),
  updatedBy: text("updated_by").references(() => users.id, { onDelete: "set null" }),
  updatedAt: stamp("updated_at").notNull().defaultNow(),
});
