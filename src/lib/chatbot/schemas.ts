import { z } from "zod";
import { INTENTS } from "./types";
export const messageSchema = z
  .object({
    conversationId: z.uuid(),
    requestId: z.uuid(),
    message: z.string().trim().min(1).max(1500),
  })
  .strict();
export const answerSchema = z
  .object({
    status: z.enum([
      "answered",
      "clarification_required",
      "insufficient_context",
      "handoff_required",
      "out_of_scope",
    ]),
    answer: z.string().min(1).max(8000),
    sources: z.array(z.string()).max(6),
    missingSlots: z.array(z.string().max(60)).max(10),
    suggestedActions: z
      .array(z.enum(["contact_service", "booking_form"]))
      .max(2),
  })
  .strict();
export const classificationSchema = z
  .object({ intent: z.enum(INTENTS), confidence: z.number().min(0).max(1) })
  .strict();
export function validateAnswer(raw: unknown, ids: string[]) {
  const a = answerSchema.parse(raw);
  if (
    a.sources.some((id) => !ids.includes(id)) ||
    (a.status === "answered" && !a.sources.length)
  )
    throw new Error("Ungrounded output");
  return a;
}
