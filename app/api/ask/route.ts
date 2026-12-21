import { convertToModelMessages, createUIMessageStream, createUIMessageStreamResponse, generateText, isStepCount, safeValidateUIMessages, streamText, toUIMessageStream, type UIMessageChunk } from "ai";
import { NextResponse } from "next/server";
import { z } from "zod";
import { saveConversation } from "@/lib/assistant/conversations";
import { mockAskStream } from "@/lib/ask/mock";
import { askInstructions, contextBlock, followUpPrompt, parseFollowUps } from "@/lib/ask/prompt";
import { hitForModel, sourcesOf } from "@/lib/ask/records";
import { askTools } from "@/lib/ask/tools";
import type { AskUIMessage } from "@/lib/ask/types";
import { aiMocked, models } from "@/lib/ai/models";
import { can } from "@/lib/auth/permissions";
import { getContext } from "@/lib/auth/session";
import { audit } from "@/lib/db/audit";
import { viewerFor } from "@/lib/knowledge/access";
import { searchKnowledge } from "@/lib/knowledge/retrieve";
import { ASK_ACTION } from "@/lib/reports/ai";
import { allowRequest } from "@/lib/security/rate-limit";
import { todayInBrisbane } from "@/lib/selection/lead-time";
import { safeError } from "@/lib/log/safe-error";

// The studio assistant, from the Cmd K panel. Studio users ask about anything the studio has recorded and the
// answer streams back. Before the model answers, the studio's knowledge index is searched (by meaning and by
// words) for passages this person may read, and those passages are given to the model with their links. The model
// can search again and use exact tools for counts, dates and money. It only reads, and every tool and every passage
// is limited to the person's studio and role: trade cost and margin only for those who may see them, invoices and
// bills only for those who manage accounting. Clients never get the assistant.

export const maxDuration = 60;

// Questions a person may ask in an hour.
const QUESTIONS_PER_HOUR = 30;
// How much of a conversation is sent back to the model. Older turns are dropped.
const KEEP_MESSAGES = 16;
const MAX_QUESTION = 1000;
// Passages given to the model before it starts.
const CONTEXT_PASSAGES = 8;

const body = z.object({
  // The conversation's id, so it can be reopened from the panel's recent list.
  id: z
    .string()
    .regex(/^[A-Za-z0-9_-]{6,64}$/)
    .optional(),
  messages: z.array(z.unknown()).min(1).max(60),
  pathname: z.string().max(300).optional(),
});

const fail = (status: number, error: string) => NextResponse.json({ error }, { status });

const textOf = (m: AskUIMessage) =>
  m.parts
    .flatMap((p) => (p.type === "text" ? [p.text] : []))
    .join(" ")
    .trim();

async function pipe(stream: ReadableStream<UIMessageChunk>, write: (chunk: UIMessageChunk) => void) {
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    write(value);
  }
}

export async function POST(request: Request) {
  const ctx = await getContext();
  if (!ctx) return fail(401, "Sign in to use the assistant.");
  const actor = { platformRole: ctx.user.platformRole, role: ctx.role };
  // Clients never get the assistant. Studio users need projects or the catalogue.
  if (ctx.role === "client" || !(can(actor, "projects.manage") || can(actor, "suppliers.manage"))) return fail(403, "The assistant is for the studio team.");

  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail(400, "That request could not be read.");
  const validated = await safeValidateUIMessages<AskUIMessage>({ messages: parsed.data.messages });
  if (!validated.success) return fail(400, "That conversation could not be read.");

  // People only ever send text. Anything else they send is dropped, and the answers given earlier are kept.
  const messages = validated.data
    .filter((m) => m.role === "user" || m.role === "assistant")
    .map((m) => (m.role === "user" ? { ...m, parts: m.parts.filter((p) => p.type === "text") } : m))
    .slice(-KEEP_MESSAGES);
  const last = messages.at(-1);
  const question = last?.role === "user" ? textOf(last) : "";
  if (!question) return fail(400, "Type a question first.");
  if (question.length > MAX_QUESTION) return fail(400, `Questions can be up to ${MAX_QUESTION} characters.`);

  if (!(await allowRequest(`ask:${ctx.user.id}`, QUESTIONS_PER_HOUR, 60 * 60))) {
    return fail(429, "You have asked a lot of questions in the last hour. Try again a little later.");
  }

  // Counted for the AI Usage report: who asked, and when. The question itself is not kept here.
  await audit({ studioId: ctx.studio.id, userId: ctx.user.id, action: ASK_ACTION }).catch((error) => console.error("Counting an assistant question failed", safeError(error)));

  const owner = { studioId: ctx.studio.id, userId: ctx.user.id };
  const chatId = parsed.data.id;
  const onEnd = async ({ messages: all, isAborted }: { messages: AskUIMessage[]; isAborted: boolean }) => {
    if (!chatId || isAborted) return;
    await saveConversation(owner, chatId, all).catch((error) => console.error("Saving an assistant conversation failed", safeError(error)));
  };
  const onError = (error: unknown) => {
    console.error("The assistant failed", safeError(error));
    return "The assistant could not answer just now. Try again in a moment.";
  };

  if (aiMocked()) {
    const stream = createUIMessageStream<AskUIMessage>({
      originalMessages: messages,
      execute: ({ writer }) => pipe(mockAskStream(question, ctx.role, { delayMs: 20, signal: request.signal }), (c) => writer.write(c as never)),
      onEnd,
      onError,
    });
    return createUIMessageStreamResponse({ stream });
  }

  const pathname = parsed.data.pathname?.startsWith("/") ? parsed.data.pathname.split(/[?#]/)[0] : null;
  const projectId = pathname?.match(/^\/projects\/([0-9a-f-]{36})(\/|$)/)?.[1] ?? null;
  const tools = askTools(ctx);
  const viewer = viewerFor(actor);
  // A short follow up ("and the lounge?") is searched together with the question before it.
  const earlier = [...messages].reverse().find((m) => m.role === "user" && m !== last);
  const searchText = question.split(/\s+/).length < 6 && earlier ? `${textOf(earlier)} ${question}` : question;

  const stream = createUIMessageStream<AskUIMessage>({
    originalMessages: messages,
    onEnd,
    onError,
    execute: async ({ writer }) => {
      writer.write({ type: "start" });
      const hits = await searchKnowledge(ctx.studio.id, viewer, searchText, { limit: CONTEXT_PASSAGES, projectId });
      writer.write({ type: "data-sources", id: "sources", data: sourcesOf(hits) });

      const result = streamText({
        model: models.assistant,
        instructions: `${askInstructions({
          studioName: ctx.studio.name,
          userName: ctx.user.name,
          today: todayInBrisbane(),
          canSeeCosts: can(actor, "projects.view_costs"),
          canSeeFinance: can(actor, "studio.manage_accounting"),
          projectId,
          pathname,
        })}\n\n${contextBlock(hits.map(hitForModel))}`,
        messages: await convertToModelMessages(messages, { tools, ignoreIncompleteToolCalls: true }),
        tools,
        stopWhen: isStepCount(6),
        maxOutputTokens: 1200,
        abortSignal: request.signal,
      });
      await pipe(toUIMessageStream({ stream: result.stream, tools, sendReasoning: false, sendStart: false, sendFinish: false, onError }) as ReadableStream<UIMessageChunk>, (c) => writer.write(c as never));

      // Three short follow up questions, once the answer is in. Never holds up or breaks the answer.
      const answer = await Promise.resolve(result.text).catch(() => "");
      if (answer.trim() && !request.signal.aborted) {
        const followups = await generateText({ model: models.assistantFollowUps, prompt: followUpPrompt(question, answer), maxOutputTokens: 120, abortSignal: AbortSignal.any([request.signal, AbortSignal.timeout(8000)]) })
          .then((r) => parseFollowUps(r.text))
          .catch(() => []);
        if (followups.length) writer.write({ type: "data-followups", id: "followups", data: followups });
      }
      writer.write({ type: "finish", finishReason: await Promise.resolve(result.finishReason).catch(() => "stop" as const) });
    },
  });
  return createUIMessageStreamResponse({ stream });
}
