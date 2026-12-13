import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

export const MAX_EXTRA = 4000;
export const MAX_SKILLS = 50;

// One skill or slash command name: letters, digits, ".", "_", "-", and ":" for a plugin's
// namespace (e.g. "pstack:poteto-mode"). No spaces or line breaks, so one chip is one token.
export const SKILL_NAME = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$/;

/** The agent's first message: `/<skill> ... <issue url>[ <extra>]`, as the web app sends it. */
export function buildPrompt(skills: string[], issueUrl: string, extra: string): string {
  const text = extra.trim();
  return [...skills.map((s) => `/${s}`), issueUrl, ...(text ? [text] : [])].join(" ");
}

export const StartInputSchema = z.object({
  // One per start attempt, so a double tap or a retry starts one agent.
  requestId: z.string().min(8).max(100),
  url: z.string().max(300),
  // The chosen project when several match the repository; null lets the server pick the only one.
  projectId: z.string().max(200).nullable(),
  // With projectId null: the project the form picked by itself (required). The server starts only
  // when its own complete lookup finds exactly that one project.
  shownProject: z.string().max(200).nullable(),
  skills: z.array(z.string().max(200)).max(MAX_SKILLS),
  model: z.string().max(300),
  effort: z.string().max(100).nullable(),
  mode: z.string().max(100).nullable(),
  // Checked on the server (length, NUL), so an over-long text gets its own error.
  extra: z.string().max(100_000),
  // The user confirmed starting another agent on an issue that already has one.
  confirmAnother: z.boolean(),
});
export type StartInput = z.infer<typeof StartInputSchema>;

export const StartErrorSchema = z.enum([
  // Not an open issue assigned to the user.
  "issue_not_found",
  // GitHub could not be asked about the issue.
  "github_error",
  "not_registered",
  "choose_project",
  "skills_invalid",
  "extra_invalid",
  "option_invalid",
  "agent_exists",
  // Paseo could not be read before starting: nothing was started.
  "paseo_unavailable",
  // Paseo failed while creating: the agent may or may not exist.
  "paseo_error",
]);
export type StartError = z.infer<typeof StartErrorSchema>;

export const StartResultSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), workspaceId: z.string() }),
  z.object({ ok: z.literal(false), error: StartErrorSchema }),
]);
export type StartResult = z.infer<typeof StartResultSchema>;

export const startRpc = defineRpc({
  name: "recado.start",
  input: StartInputSchema,
  output: StartResultSchema,
});
