import type { Comment, IssueText } from "../shared/issue-text";
import type { Exec } from "./exec";
import { Failure, runGraphql } from "./github";

// https://github.com/<owner>/<name>/issues/<number>, nothing before or after.
const ISSUE_URL = /^https:\/\/github\.com\/([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+)\/issues\/(\d+)$/;

const PAGE_TIMEOUT_MS = 30_000;
// Paseo gives a plugin RPC 60 seconds; every comment page must come in well before that.
const TEXT_BUDGET_MS = 45_000;

const TEXT_QUERY = `query($owner: String!, $name: String!, $number: Int!, $after: String) {
  repository(owner: $owner, name: $name) {
    issue(number: $number) {
      body
      comments(first: 100, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes { author { login } createdAt body }
      }
    }
  }
}`;

type Options = { now?: () => number; budgetMs?: number };

/** The issue's body and all its comments, oldest first. */
export async function readIssueText(exec: Exec, url: string, opts: Options = {}): Promise<IssueText> {
  const match = ISSUE_URL.exec(url);
  if (!match) return { ok: false, failure: "not_found" };
  const [, owner, name, number] = match;
  const now = opts.now ?? Date.now;
  const deadline = now() + (opts.budgetMs ?? TEXT_BUDGET_MS);
  const comments: Comment[] = [];
  const seen = new Set<string>();
  let body = "";
  let after: string | null = null;
  try {
    do {
      const left = deadline - now();
      if (left <= 0) throw new Failure("github_error", "issue text took too long");
      // -f passes raw strings; the number is digits only, so -F (typed) is safe for it.
      const args = ["-f", `query=${TEXT_QUERY}`, "-f", `owner=${owner}`, "-f", `name=${name}`, "-F", `number=${number}`];
      if (after !== null) args.push("-f", `after=${after}`);
      const page = readPage(await runGraphql(exec, args, Math.min(PAGE_TIMEOUT_MS, left)));
      body = page.body;
      comments.push(...page.comments);
      if (page.next !== null) {
        if (seen.has(page.next)) throw new Failure("github_error", "repeated page cursor");
        seen.add(page.next);
      }
      after = page.next;
    } while (after !== null);
  } catch (error) {
    if (error instanceof Failure) {
      // Log only reasons written here: gh's output holds the issue text.
      if (error.failure === "github_error") console.error(`[recado] Reading an issue failed: ${error.message}`);
      return { ok: false, failure: error.failure };
    }
    throw error;
  }
  return { ok: true, body, comments };
}

type RawComment = { author: { login: string } | null; createdAt: string; body: string } | null;

function readPage(raw: unknown): { body: string; comments: Comment[]; next: string | null } {
  const repository = (raw as { data?: { repository?: unknown } } | undefined)?.data?.repository;
  if (repository === null) throw new Failure("not_found", "no repository");
  const issue = (repository as { issue?: unknown } | undefined)?.issue;
  if (issue === null) throw new Failure("not_found", "no issue");
  try {
    const i = issue as { body: string; comments: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: RawComment[] } };
    if (typeof i.body !== "string" || !Array.isArray(i.comments.nodes)) throw new TypeError("shape");
    const comments = i.comments.nodes
      .filter((c): c is NonNullable<RawComment> => c !== null && typeof c === "object")
      .map((c) => {
        if (typeof c.body !== "string" || typeof c.createdAt !== "string") throw new TypeError("comment shape");
        return { author: c.author?.login ?? null, createdAt: c.createdAt, body: c.body };
      });
    if (i.comments.pageInfo.hasNextPage && !i.comments.pageInfo.endCursor) throw new TypeError("next page without cursor");
    return { body: i.body, comments, next: i.comments.pageInfo.hasNextPage ? i.comments.pageInfo.endCursor : null };
  } catch {
    throw new Failure("github_error", "unexpected response");
  }
}
