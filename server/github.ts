import type { Issue, IssueRef } from "../shared/issues";
import type { Exec, ExecResult } from "./exec";

export const ASSIGNED_QUERY = "is:issue is:open assignee:@me";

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

export class Failure extends Error {
  constructor(readonly failure: GitHubFailure | "not_found", why: string) {
    super(why);
  }
}

type SearchOptions = { now?: () => number; budgetMs?: number };

/** Every open issue assigned to the user `gh` is signed in as, following pagination. */
export async function searchAssignedIssues(exec: Exec, opts: SearchOptions = {}): Promise<SearchResult> {
  const now = opts.now ?? Date.now;
  const deadline = now() + (opts.budgetMs ?? SEARCH_BUDGET_MS);
  const issues: Issue[] = [];
  const seen = new Set<string>();
  let after: string | null = null;
  let total = 0;
  try {
    do {
      const left = deadline - now();
      if (left <= 0) throw new Failure("github_error", "search took too long");
      const page = await searchPage(exec, after, Math.min(PAGE_TIMEOUT_MS, left));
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
      return { ok: false, failure };
    }
    throw error;
  }
  return { ok: true, issues, total, capped: total > SEARCH_CAP };
}

async function searchPage(exec: Exec, after: string | null, timeoutMs: number) {
  // -f passes raw strings; -F would read a value starting with "@" as a file name.
  const args = ["-f", `query=${SEARCH_QUERY}`, "-f", `q=${ASSIGNED_QUERY}`];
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

function readPage(body: unknown): { issues: Issue[]; total: number; next: string | null } {
  try {
    const search = (body as { data: { search: { issueCount: number; pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: (RawNode | null)[] } } }).data.search;
    if (typeof search.issueCount !== "number" || !Array.isArray(search.nodes)) throw new TypeError("shape");
    const issues = search.nodes
      .filter((n): n is RawNode => n !== null && typeof n === "object" && n.__typename === "Issue")
      .map(toIssue);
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
