import type { Issue, IssueRef } from "../shared/issues";
import type { Exec, ExecResult } from "./exec";

export const ASSIGNED_QUERY = "is:issue is:open assignee:@me";

/** Done holds issues closed this many days back, as in the web app. */
export const DONE_QUERY_DAYS = 7;

/** Issues assigned to me and closed in the last 7 days. Search cannot sort by close time, so all are fetched. */
export function doneQuery(now: Date): string {
  const since = new Date(now.getTime() - DONE_QUERY_DAYS * 86_400_000).toISOString().replace(/\.\d{3}Z$/, "Z");
  return `assignee:@me is:closed is:issue closed:>=${since}`;
}

// Closed issues that were not real work stay off the list, as in the web app.
const HIDDEN_STATE_REASONS = new Set(["NOT_PLANNED", "DUPLICATE"]);

// GitHub search returns at most this many results, whatever issueCount says.
export const SEARCH_CAP = 1000;

const PAGE_TIMEOUT_MS = 30_000;
// Paseo gives a plugin RPC 60 seconds; the whole search, every page, must end well before that.
const SEARCH_BUDGET_MS = 45_000;

const SEARCH_QUERY = `query($q: String!, $after: String) {
  search(type: ISSUE, query: $q, first: 100, after: $after) {
    issueCount
    pageInfo { hasNextPage endCursor }
    nodes {
      __typename
      ... on Issue {
        number
        title
        url
        createdAt
        closedAt
        stateReason
        repository { nameWithOwner }
        status { name }
        labels(first: 20) { nodes { name color } }
        issueDependenciesSummary { blockedBy }
        subIssuesSummary { completed total }
        parent { number title repository { nameWithOwner } }
        blockedBy(first: 20) { nodes { number title state repository { nameWithOwner } } }
      }
    }
  }
}`;

export type GitHubFailure = "gh_missing" | "gh_signed_out" | "rate_limited" | "github_error";

export type SearchResult =
  | { ok: true; issues: Issue[]; total: number; capped: boolean }
  | { ok: false; failure: GitHubFailure };

/**
 * The closed search: issues to show in Done, and the URLs of issues closed as not planned or
 * duplicate, which show nowhere (an open copy found by the other search is dropped too).
 */
export type ClosedSearchResult =
  | { ok: true; issues: Issue[]; hidden: string[]; total: number; capped: boolean }
  | { ok: false; failure: GitHubFailure };

export class Failure extends Error {
  constructor(readonly failure: GitHubFailure | "not_found", why: string) {
    super(why);
  }
}

type SearchOptions = { now?: () => number; budgetMs?: number };

/** Every open issue assigned to the user `gh` is signed in as, following pagination. */
export async function searchAssignedIssues(exec: Exec, opts: SearchOptions = {}): Promise<SearchResult> {
  const result = await searchIssues(exec, ASSIGNED_QUERY, opts);
  return result.ok ? { ok: true, issues: result.issues.map((i) => i.issue), total: result.total, capped: result.capped } : result;
}

/** Issues assigned to the same user and closed in the last 7 days, within their own time budget. */
export async function searchClosedIssues(exec: Exec, opts: SearchOptions = {}): Promise<ClosedSearchResult> {
  const result = await searchIssues(exec, doneQuery(new Date((opts.now ?? Date.now)())), opts);
  if (!result.ok) return result;
  // Search pages can overlap while issues close; keep the first copy of each issue.
  const seen = new Set<string>();
  const found = result.issues.filter((i) => {
    const key = i.issue.url.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const shown = found.filter((i) => !HIDDEN_STATE_REASONS.has(i.stateReason ?? ""));
  const hidden = found.filter((i) => HIDDEN_STATE_REASONS.has(i.stateReason ?? "")).map((i) => i.issue.url);
  return { ok: true, issues: shown.map((i) => i.issue), hidden, total: result.total, capped: result.capped };
}

type Found = { issue: Issue; stateReason: string | null };

async function searchIssues(exec: Exec, q: string, opts: SearchOptions) {
  const now = opts.now ?? Date.now;
  const deadline = now() + (opts.budgetMs ?? SEARCH_BUDGET_MS);
  const issues: Found[] = [];
  const seen = new Set<string>();
  let after: string | null = null;
  let total = 0;
  try {
    do {
      const left = deadline - now();
      if (left <= 0) throw new Failure("github_error", "search took too long");
      const page = await searchPage(exec, q, after, Math.min(PAGE_TIMEOUT_MS, left));
      issues.push(...page.issues);
      total = page.total;
      if (page.next !== null) {
        if (seen.has(page.next)) throw new Failure("github_error", "repeated page cursor");
        seen.add(page.next);
      }
      after = page.next;
    } while (after !== null);
  } catch (error) {
    if (error instanceof Failure) {
      // Log only reasons written here: gh's stdout holds issue titles, its stderr may name repositories.
      const failure = error.failure === "not_found" ? "github_error" : error.failure;
      if (failure === "github_error") console.error(`[recado] GitHub search failed: ${error.message}`);
      return { ok: false as const, failure };
    }
    throw error;
  }
  return { ok: true as const, issues, total, capped: total > SEARCH_CAP };
}

async function searchPage(exec: Exec, q: string, after: string | null, timeoutMs: number) {
  // -f passes raw strings; -F would read a value starting with "@" as a file name.
  const args = ["-f", `query=${SEARCH_QUERY}`, "-f", `q=${q}`];
  if (after !== null) args.push("-f", `after=${after}`);
  return readPage(await runGraphql(exec, args, timeoutMs));
}

/**
 * Runs `gh api graphql` with the given arguments and returns the parsed response. Throws a
 * `Failure` for a missing or signed-out gh, rate limits, a NOT_FOUND error and anything else.
 */
export async function runGraphql(exec: Exec, args: string[], timeoutMs: number): Promise<unknown> {
  let result: ExecResult;
  try {
    result = await exec("gh", ["api", "graphql", ...args], { timeoutMs });
  } catch (error) {
    const code = (error as { code?: unknown }).code;
    if (code === "ENOENT") throw new Failure("gh_missing", "gh not found");
    throw new Failure("github_error", `gh did not finish (${typeof code === "string" ? code.slice(0, 40) : "unknown"})`);
  }
  const body = parse(result.stdout);
  const errorTypes = graphqlErrorTypes(body);
  if (result.code !== 0 || errorTypes.length > 0) {
    if (result.code === 4 || result.stderr.includes("gh auth login")) {
      throw new Failure("gh_signed_out", "gh is not signed in");
    }
    if (/rate limit/i.test(result.stderr) || errorTypes.includes("RATE_LIMITED")) {
      throw new Failure("rate_limited", "rate limited");
    }
    if (errorTypes.includes("NOT_FOUND")) throw new Failure("not_found", "not found");
    const reason = errorTypes.length > 0 ? `GraphQL errors: ${errorTypes.join(", ")}` : `exit ${result.code}`;
    throw new Failure("github_error", reason);
  }
  return body;
}

function parse(stdout: string): unknown {
  try {
    return JSON.parse(stdout);
  } catch {
    return undefined;
  }
}

function graphqlErrorTypes(body: unknown): string[] {
  const errors = (body as { errors?: unknown } | undefined)?.errors;
  if (!Array.isArray(errors)) return [];
  // Types are GitHub's fixed codes (RATE_LIMITED, NOT_FOUND …); keep only that shape for the log.
  const types = errors.map((e) => String((e as { type?: unknown } | null)?.type ?? "UNKNOWN"));
  return [...new Set(types.map((t) => (/^[A-Z_]{1,40}$/.test(t) ? t : "OTHER")))].sort();
}

type RawNode = {
  __typename?: string;
  number: number;
  title: string;
  url: string;
  createdAt: string;
  closedAt: string | null;
  stateReason: string | null;
  repository: { nameWithOwner: string };
  status: { name: string } | null;
  labels: { nodes: ({ name: string; color: string } | null)[] } | null;
  issueDependenciesSummary: { blockedBy: number };
  subIssuesSummary: { completed: number; total: number };
  parent: RawRef | null;
  blockedBy: { nodes: ((RawRef & { state: string }) | null)[] };
};

type RawRef = { number: number; title: string; repository: { nameWithOwner: string } };

function toRef(node: RawRef): IssueRef {
  return { repo: node.repository.nameWithOwner, number: node.number, title: node.title };
}

function readPage(body: unknown): { issues: Found[]; total: number; next: string | null } {
  try {
    const search = (body as { data: { search: { issueCount: number; pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: (RawNode | null)[] } } }).data.search;
    if (typeof search.issueCount !== "number" || !Array.isArray(search.nodes)) throw new TypeError("shape");
    const issues = search.nodes
      .filter((n): n is RawNode => n !== null && typeof n === "object" && n.__typename === "Issue")
      .map((n) => ({ issue: toIssue(n), stateReason: n.stateReason ?? null }));
    if (search.pageInfo.hasNextPage && !search.pageInfo.endCursor) throw new TypeError("next page without cursor");
    const next = search.pageInfo.hasNextPage ? search.pageInfo.endCursor : null;
    return { issues, total: search.issueCount, next };
  } catch {
    throw new Failure("github_error", "unexpected response");
  }
}

function toIssue(node: RawNode): Issue {
  const labels = node.labels?.nodes ?? [];
  const openBlockers = node.issueDependenciesSummary.blockedBy;
  const sub = node.subIssuesSummary;
  const issue: Issue = {
    repo: node.repository.nameWithOwner,
    number: node.number,
    title: node.title,
    url: node.url,
    createdAt: node.createdAt,
    closedAt: node.closedAt ?? null,
    status: node.status?.name ?? null,
    labels: labels.filter((l) => l !== null).map((l) => ({ name: l.name, color: l.color })),
    blocked: openBlockers > 0,
    blockedBy: node.blockedBy.nodes.filter((b) => b !== null && b.state === "OPEN").map((b) => toRef(b!)),
    blockedByCount: openBlockers,
    subIssues: sub.total > 0 ? { completed: sub.completed, total: sub.total } : null,
    parent: node.parent ? toRef(node.parent) : null,
  };
  if (typeof issue.repo !== "string" || typeof issue.number !== "number" || typeof issue.title !== "string" || typeof openBlockers !== "number") {
    throw new TypeError("issue shape");
  }
  return issue;
}
