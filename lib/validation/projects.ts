import { z } from "zod";
import { stepLabel } from "@/lib/projects/steps";
import { optionalAuPhone, optionalEmail, optionalMoney, optionalPercent, percent, percentToBps } from "./common";

const text = (max: number) => z.string().trim().max(max, `Keep this under ${max.toLocaleString("en-AU")} characters`);

export const moneyText = optionalMoney("Enter an amount like 45000 or 45,000.50");

export const percentText = percent({ max: 90, message: "Enter a percentage between 0 and 90, like 25 or 27.5" });

const dateText = z
  .string()
  .trim()
  .refine((v) => v === "" || (/^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v))), "Enter a valid date");

export const metresText = z
  .string()
  .trim()
  .refine((v) => v === "" || (/^\d{1,3}(\.\d{1,3})?$/.test(v) && Number(v) >= 0.1 && Number(v) <= 100), "Enter metres between 0.1 and 100, like 4.2");

const datesInOrder = (v: { startDate: string; targetDate: string }) => !v.startDate || !v.targetDate || v.targetDate >= v.startDate;
const datesMessage = { path: ["targetDate"], message: "The target date cannot be before the start date" };

export const clientSchema = z.object({
  name: z.string().trim().min(2, "Enter the client's name").max(120, "Keep the name under 120 characters"),
  email: optionalEmail,
  phone: optionalAuPhone,
  address: text(300),
  notes: text(4000),
});
export type ClientInput = z.infer<typeof clientSchema>;

const projectFields = {
  name: z.string().trim().min(2, "Enter a project name").max(120, "Keep the name under 120 characters"),
  siteAddress: text(300),
  budget: moneyText,
  gstInclusive: z.boolean(),
  startDate: dateText,
  targetDate: dateText,
  brief: text(10000),
  scope: text(10000),
  constraints: text(10000),
};

export const projectSchema = z
  .object({
    ...projectFields,
    // "" for no client yet, "new" to create one, otherwise an existing client id.
    clientId: z.string(),
    newClientName: z.string().trim().max(120, "Keep the name under 120 characters"),
    targetMargin: percentText,
    sellPolicy: z.enum(["retail", "markup", "discount"], "Choose how client prices are set"),
    sellAdjust: optionalPercent({ max: 300, message: "Enter a percentage, like 30 or 12.5" }),
    // Only on the new project form: a project template whose phases and tasks are added once the project exists.
    templateId: z.union([z.literal(""), z.uuid()], "Choose a template from the list").optional(),
  })
  .refine((v) => v.sellPolicy === "retail" || (v.sellAdjust !== "" && Number(v.sellAdjust) > 0), { path: ["sellAdjust"], message: "Enter the percentage to use" })
  .refine((v) => v.sellPolicy !== "discount" || Number(v.sellAdjust || 0) <= 90, { path: ["sellAdjust"], message: "A discount off retail can be 90% at most" })
  .refine((v) => v.clientId !== "new" || v.newClientName.length >= 2, { path: ["newClientName"], message: "Enter the new client's name" })
  .refine(datesInOrder, datesMessage);
export type ProjectInput = z.infer<typeof projectSchema>;

export const roomSchema = z.object({
  name: z.string().trim().min(2, "Enter a room name, like Living Room").max(80, "Keep the name under 80 characters"),
  type: text(60),
  length: metresText,
  width: metresText,
  height: metresText,
  budget: moneyText,
  notes: text(2000),
});
export type RoomInput = z.infer<typeof roomSchema>;

export const documentKinds = [
  { value: "proposal", label: "Client Proposal" },
  { value: "specification", label: "Specification or Scope" },
  { value: "other", label: "Other Brief Document" },
] as const;
const kind = z.enum(["proposal", "specification", "other"], "Choose what kind of document this is");

export const importTextSchema = z.object({
  kind,
  text: z.string().trim().min(80, "Paste at least a few sentences so there is something to read").max(200000, "That is too long to paste. Upload it as a file instead"),
});
export type ImportTextInput = z.infer<typeof importTextSchema>;

export const uploadMeta = {
  maxBytes: 25 * 1024 * 1024,
  types: {
    "application/pdf": "PDF",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "Word",
    "text/plain": "Text",
    "text/markdown": "Text",
  } as Record<string, string>,
};

export function checkUpload(file: { type: string; size: number; name: string }): string | null {
  if (!uploadMeta.types[file.type]) return "Upload a PDF, Word (.docx) or text file";
  if (file.size > uploadMeta.maxBytes) return "That file is larger than 25 MB. Try a smaller export";
  if (file.size === 0) return "That file is empty";
  return null;
}

export const registerUploadSchema = z.object({
  projectId: z.uuid(),
  kind,
  pathname: z.string().min(1).max(600),
  filename: z.string().trim().min(1).max(200),
  contentType: z.string().refine((t) => Boolean(uploadMeta.types[t]), "Unsupported file type"),
  sizeBytes: z.number().int().positive().max(uploadMeta.maxBytes),
});

export const draftRoomSchema = roomSchema.extend({ include: z.boolean() });
export const draftSchema = z
  .object({
    ...projectFields,
    clientName: z.string().trim().max(120, "Keep the name under 120 characters"),
    clientEmail: optionalEmail,
    clientPhone: optionalAuPhone,
    rooms: z.array(draftRoomSchema).max(60),
  })
  .refine(datesInOrder, datesMessage);
export type DraftInput = z.infer<typeof draftSchema>;

export const proposalNotesSchema = z.object({
  notes: text(4000),
  designFee: moneyText,
});
export type ProposalNotesInput = z.infer<typeof proposalNotesSchema>;

export const proposalContentSchema = z.object({
  title: z.string().trim().min(3, "Enter a title").max(160, "Keep the title under 160 characters"),
  sections: z
    .array(
      z.object({
        heading: z.string().trim().min(2, "Enter a heading").max(120, "Keep the heading under 120 characters"),
        body: z.string().trim().min(1, "Add some text or remove this section").max(8000, "Keep each section under 8,000 characters"),
      }),
    )
    .min(1, "A proposal needs at least one section")
    .max(20, "Keep to 20 sections or fewer"),
});
export type ProposalContentInput = z.infer<typeof proposalContentSchema>;

// The seven stored stages, as the database keeps them. The studio never shows these names: every screen shows the six
// steps from lib/projects/steps.ts instead, so stageLabel gives the step's name (Concept and Selection read as Design).
export const stages = [
  { value: "brief", label: "Brief" },
  { value: "concept", label: "Concept" },
  { value: "selection", label: "Selection" },
  { value: "presentation", label: "Presentation" },
  { value: "approved", label: "Approved" },
  { value: "ordering", label: "Ordering" },
  { value: "complete", label: "Complete" },
] as const;
export type Stage = (typeof stages)[number]["value"];
export const stageSchema = z.enum(stages.map((s) => s.value) as [Stage, ...Stage[]]);
/** The step name the studio sees for a stored stage, such as "Design" for selection. Pass deliveriesComplete where it is known, so Ordering reads Installation once everything has arrived. */
export const stageLabel = (value: string, deliveriesComplete = false) => stepLabel(value, deliveriesComplete);

// Converters shared by server actions.
export const metresToMm = (v: string) => (v === "" ? null : Math.round(Number(v) * 1000));
export const mmToMetres = (mm: number | null | undefined) => (mm == null ? "" : String(mm / 1000));
export { percentToBps };
export const blank = (v: string) => (v === "" ? null : v);
