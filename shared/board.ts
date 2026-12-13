import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";
import { StatusGroupSchema } from "./issues";

export const FailureSchema = z.enum(["gh_missing", "gh_signed_out", "rate_limited", "github_error"]);
export type BoardFailure = z.infer<typeof FailureSchema>;

export const BoardSchema = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true),
    groups: z.array(StatusGroupSchema),
    // Unarchived agents per issue, keyed by lower-cased issue URL.
    agentCounts: z.record(z.string(), z.number().int()),
    // Issues on screen (status Done left out).
    shown: z.number().int(),
    // Issues GitHub matched; search returns at most 1,000 of them.
    total: z.number().int(),
    capped: z.boolean(),
    fetchedAt: z.string(),
  }),
  z.object({ ok: z.literal(false), failure: FailureSchema }),
]);
export type Board = z.infer<typeof BoardSchema>;

export const boardRpc = defineRpc({
  name: "recado.board",
  input: z.object({}),
  output: BoardSchema,
});
