import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";
import { AgentResultSchema } from "./agent-results";
import { StatusGroupSchema } from "./issues";
import { WaitingItemSchema } from "./waiting";

export const FailureSchema = z.enum(["gh_missing", "gh_signed_out", "rate_limited", "github_error"]);
export type BoardFailure = z.infer<typeof FailureSchema>;

export const AgentRowSchema = z.object({
  id: z.string(),
  title: z.string().nullable(),
  // Paseo's status, or "waiting" when the agent has a pending permission or question.
  status: z.string(),
  updatedAt: z.string().nullable(),
});
export type AgentRow = z.infer<typeof AgentRowSchema>;

export const ProjectRowSchema = z.object({ id: z.string(), name: z.string() });
export type ProjectRow = z.infer<typeof ProjectRowSchema>;

export const BoardSchema = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true),
    groups: z.array(StatusGroupSchema),
    // Unarchived agents per issue, newest first, keyed by lower-cased issue URL. null when
    // Paseo's agents could not be read.
    agents: z.record(z.string(), z.array(AgentRowSchema)).nullable(),
    // Paseo projects per repository on the board, keyed by lower-case "owner/name"; an empty
    // list means no project, a missing key means unknown. null when Paseo's projects could not
    // be read.
    projects: z.record(z.string(), z.array(ProjectRowSchema)).nullable(),
    // Open issues on screen (Done left out).
    shown: z.number().int(),
    // Open issues GitHub matched; search returns at most 1,000 of them.
    total: z.number().int(),
    capped: z.boolean(),
    fetchedAt: z.string(),
    // Waiting on you: agent requests first, then issues with the waiting label.
    waiting: z.array(WaitingItemSchema),
    // Agent results: finished agents on open issues, newest first. null when Paseo's agents
    // could not be read.
    agentResults: z.array(AgentResultSchema).nullable(),
  }),
  // Without GitHub the waiting agents still show (their issues named from their labels).
  z.object({ ok: z.literal(false), failure: FailureSchema, waiting: z.array(WaitingItemSchema) }),
]);
export type Board = z.infer<typeof BoardSchema>;

export const boardRpc = defineRpc({
  name: "recado.board",
  input: z.object({}),
  output: BoardSchema,
});
