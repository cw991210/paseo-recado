import type { Issue } from "../shared/issues";
import type { Exec, ExecResult } from "./exec";

export const ASSIGNED_QUERY = "is:issue is:open assignee:@me";

// GitHub search returns at most this many results, whatever issueCount says.
export const SEARCH_CAP = 1000;

const PAGE_TIMEOUT_MS = 30_000;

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
      }
    }
  }
}`;

export type GitHubFailure = "gh_missing" | "gh_signed_out" | "rate_limited" | "github_error";

export type SearchResult =
  | { ok: true; issues: Issue[]; total: number; capped: boolean }
  | { ok: false; failure: GitHubFailure };

class Failure extends Error {
  constructor(readonly failure: GitHubFailure, why: string) {
    super(why);
  }
}

/** Every open issue assigned to the user `gh` is signed in as, following pagination. */
export async function searchAssignedIssues(exec: Exec): Promise<SearchResult> {
  const issues: Issue[] = [];
  let after: string | null = null;
  let total = 0;
  try {
    do {
      const page = await searchPage(exec, after);
      issues.push(...page.issues);
      total = page.total;
      after = page.next;
    } while (after !== null);
  } catch (error) {
    if (error instanceof Failure) {
      // Never log gh's stdout: it holds issue titles. The reason is written here.
      if (error.failure === "github_error") console.error(`[recado] GitHub search failed: ${error.message}`);
      return { ok: false, failure: error.failure };
    }
    throw error;
  }
  return { ok: true, issues, total, capped: total > SEARCH_CAP };
}

async function searchPage(exec: Exec, after: string | null) {
  // -f passes raw strings; -F would read a value starting with "@" as a file name.
  const args = ["api", "graphql", "-f", `query=${SEARCH_QUERY}`, "-f", `q=${ASSIGNED_QUERY}`];
  if (after !== null) args.push("-f", `after=${after}`);
  let result: ExecResult;
  try {
    result = await exec("gh", args, { timeoutMs: PAGE_TIMEOUT_MS });
  } catch (error) {
    const code = (error as { code?: unknown }).code;
    if (code === "ENOENT") throw new Failure("gh_missing", "gh not found");
    throw new Failure("github_error", `gh did not finish (${String(code ?? "unknown")})`);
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
    const reason = errorTypes.length > 0 ? `GraphQL errors: ${errorTypes.join(", ")}` : `exit ${result.code}`;
    throw new Failure("github_error", `${reason}; ${firstLine(result.stderr)}`);
  }
  return readPage(body);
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
  return [...new Set(errors.map((e) => String((e as { type?: unknown } | null)?.type ?? "UNKNOWN")))].sort();
}

function firstLine(text: string): string {
  return text.split("\n")[0]?.slice(0, 200) ?? "";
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
};

function readPage(body: unknown): { issues: Issue[]; total: number; next: string | null } {
  try {
    const search = (body as { data: { search: { issueCount: number; pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: (RawNode | null)[] } } }).data.search;
    if (typeof search.issueCount !== "number" || !Array.isArray(search.nodes)) throw new TypeError("shape");
    const issues = search.nodes
      .filter((n): n is RawNode => n !== null && typeof n === "object" && n.__typename === "Issue")
      .map(toIssue);
    const next = search.pageInfo.hasNextPage && search.pageInfo.endCursor ? search.pageInfo.endCursor : null;
    return { issues, total: search.issueCount, next };
  } catch {
    throw new Failure("github_error", "unexpected response");
  }
}

function toIssue(node: RawNode): Issue {
  const labels = node.labels?.nodes ?? [];
  const issue: Issue = {
    repo: node.repository.nameWithOwner,
    number: node.number,
    title: node.title,
    url: node.url,
    createdAt: node.createdAt,
    status: node.status?.name ?? null,
    labels: labels.filter((l) => l !== null).map((l) => ({ name: l.name, color: l.color })),
  };
  if (typeof issue.repo !== "string" || typeof issue.number !== "number" || typeof issue.title !== "string") {
    throw new TypeError("issue shape");
  }
  return issue;
}
