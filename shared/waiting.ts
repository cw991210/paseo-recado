import { z } from "zod";

export const DEFAULT_WAITING_LABEL = "waiting-on-user";

export const WaitingItemSchema = z.object({
  // Unique within one board: "<agent id>:<request id>" or "label:<issue url>".
  id: z.string(),
  kind: z.enum(["question", "permission", "label"]),
  repo: z.string(),
  number: z.number().int(),
  // The issue's title; for an agent whose issue is not in the list, the agent's title.
  title: z.string(),
  // What the agent asks or wants to run; null for label items.
  detail: z.string().nullable(),
  // The agent to open; null for label items.
  agentId: z.string().nullable(),
  issueUrl: z.string(),
});
export type WaitingItem = z.infer<typeof WaitingItemSchema>;
