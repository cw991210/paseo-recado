import { type Catalog, findChoice } from "../shared/catalog";
import { buildPrompt, MAX_EXTRA, SKILL_NAME, type StartInput, type StartResult } from "../shared/start";
import type { AgentInfo } from "./agents";
import type { ProjectRepos } from "./repos";

/** An open issue assigned to the user, as GitHub names it. */
export type StartIssue = { url: string; repo: string; number: number; title: string };

export type CreateWorkspace = (o: {
  cwd: string;
  projectId: string;
  workspaceTitle: string;
  idempotencyKey: string;
  agent: {
    title: string;
    prompt: string;
    labels: Record<string, string>;
    config: { provider: string; thinkingOptionId?: string; modeId?: string };
  };
}) => Promise<{ workspaceId: string }>;

export type StartDeps = {
  issue: (url: string) => Promise<{ ok: true; issue: StartIssue } | { ok: false; failure: string }>;
  projects: () => Promise<ProjectRepos>;
  catalog: () => Promise<Catalog>;
  skills: () => Promise<string[]>;
  agents: () => Promise<AgentInfo[]>;
  createWorkspace: CreateWorkspace;
  now: () => number;
};

// A retry on a poor connection can come minutes later; Paseo's own idempotency key backs this up.
const REQUEST_TTL_MS = 10 * 60_000;

class Refused extends Error {
  constructor(readonly result: StartResult & { ok: false }) {
    super(result.error);
  }
}
const refuse = (error: (StartResult & { ok: false })["error"]) => new Refused({ ok: false, error });

/** Reads Paseo; a failure here means nothing was started. */
async function fromPaseo<T>(read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (error) {
    console.error(`[recado] Could not read Paseo before starting (${error instanceof Error ? error.name : typeof error})`);
    throw refuse("paseo_unavailable");
  }
}

/**
 * Starts agents on issues. Every check runs before anything is created, and a repeated
 * request ID gets the first attempt's answer instead of a second agent.
 */
export function createStarter(): (input: StartInput, deps: StartDeps) => Promise<StartResult> {
  // A start on its way has no `at` yet: it never expires while it runs.
  const seen = new Map<string, { at: number | null; result: Promise<StartResult> }>();
  // Issues with a start on its way, so two attempts cannot both see "no agent yet".
  const starting = new Set<string>();

  async function run(input: StartInput, deps: StartDeps): Promise<StartResult> {
    const found = await deps.issue(input.url);
    if (!found.ok) throw refuse(found.failure === "not_found" ? "issue_not_found" : "github_error");
    const issue = found.issue;
    const key = issue.url.toLowerCase();
    // The form previewed the URL it sends; it must name the same issue GitHub returned.
    if (input.url.trim().toLowerCase() !== key) throw refuse("issue_not_found");

    const projectList = await fromPaseo(deps.projects);
    const projects = projectList.byRepo.get(issue.repo.toLowerCase()) ?? [];
    if (projects.length === 0) throw refuse("not_registered");
    // Pick the only match for the user only when every folder was checked: an unchecked one may
    // be the checkout they meant.
    const onlyOne = projects.length === 1 && !projectList.incomplete ? projects[0] : null;
    const auto = onlyOne !== null && onlyOne.id === input.shownProject ? onlyOne : null;
    const project = input.projectId === null ? auto : projects.find((p) => p.id === input.projectId);
    if (project === undefined) throw refuse("not_registered");
    if (project === null) throw refuse("choose_project");

    if (input.extra.length > MAX_EXTRA || input.extra.includes("\u0000")) throw refuse("extra_invalid");
    // Only names from the user's list, each once, so the prompt holds nothing the form can't show.
    const allowed = new Set(await deps.skills());
    if (!input.skills.every((s) => SKILL_NAME.test(s) && allowed.has(s)) || new Set(input.skills).size !== input.skills.length) throw refuse("skills_invalid");

    const catalog = await fromPaseo(deps.catalog);
    if (findChoice(catalog, input) === null) throw refuse("option_invalid");

    // Locked from the agent read to the end of creating, so two attempts cannot both see "no agent yet".
    if (starting.has(key)) throw refuse("agent_exists");
    starting.add(key);
    try {
      const agents = await fromPaseo(deps.agents);
      const hasAgent = agents.some((a) => a.archivedAt === null && a.labels.issue?.toLowerCase() === key);
      if (hasAgent && !input.confirmAnother) throw refuse("agent_exists");
      return await create(input, deps, issue, project);
    } finally {
      starting.delete(key);
    }
  }

  async function create(input: StartInput, deps: StartDeps, issue: StartIssue, project: { id: string; dir: string }): Promise<StartResult> {
    try {
      const name = issue.repo.slice(issue.repo.indexOf("/") + 1);
      const config: { provider: string; thinkingOptionId?: string; modeId?: string } = { provider: input.model };
      if (input.effort !== null) config.thinkingOptionId = input.effort;
      if (input.mode !== null) config.modeId = input.mode;
      const { workspaceId } = await deps.createWorkspace({
        cwd: project.dir,
        projectId: project.id,
        workspaceTitle: `#${issue.number} ${issue.title}`,
        idempotencyKey: input.requestId,
        agent: {
          title: `${name} #${issue.number} ${issue.title}`,
          prompt: buildPrompt(input.skills, input.url.trim(), input.extra),
          labels: { issue: issue.url },
          config,
        },
      });
      return { ok: true, workspaceId };
    } catch (error) {
      console.error(`[recado] Starting an agent failed (${error instanceof Error ? error.name : typeof error})`);
      return { ok: false, error: "paseo_error" };
    }
  }

  return (input, deps) => {
    const now = deps.now();
    for (const [id, entry] of seen) if (entry.at !== null && now - entry.at > REQUEST_TTL_MS) seen.delete(id);
    const cached = seen.get(input.requestId);
    if (cached) return cached.result;
    const result = run(input, deps).catch((error: unknown) => {
      if (error instanceof Refused) return error.result;
      throw error;
    });
    const entry: { at: number | null; result: Promise<StartResult> } = { at: null, result };
    seen.set(input.requestId, entry);
    // Only a start is remembered. After a refusal nothing was created, and after a Paseo failure the
    // agent may or may not exist: either way a retry with the same ID runs again, and Paseo's
    // idempotency key returns an agent it already made instead of a second one.
    const forget = () => {
      if (seen.get(input.requestId)?.result === result) seen.delete(input.requestId);
    };
    void result.then((r) => {
      if (r.ok) entry.at = deps.now();
      else forget();
    }, forget);
    return result;
  };
}
