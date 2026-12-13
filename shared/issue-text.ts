import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";
import { FailureSchema } from "./board";

export const CommentSchema = z.object({
  // null when the author's account is gone.
  author: z.string().nullable(),
  createdAt: z.string(),
  body: z.string(),
});
export type Comment = z.infer<typeof CommentSchema>;

export const IssueTextFailureSchema = z.union([FailureSchema, z.literal("not_found")]);
export type IssueTextFailure = z.infer<typeof IssueTextFailureSchema>;

export const IssueTextSchema = z.discriminatedUnion("ok", [
  // Comments oldest first, as on GitHub.
  z.object({ ok: z.literal(true), body: z.string(), comments: z.array(CommentSchema) }),
  z.object({ ok: z.literal(false), failure: IssueTextFailureSchema }),
]);
export type IssueText = z.infer<typeof IssueTextSchema>;

export const issueTextRpc = defineRpc({
  name: "recado.issue-text",
  input: z.object({ url: z.string().max(300) }),
  output: IssueTextSchema,
});
