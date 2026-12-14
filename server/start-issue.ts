import type { Exec } from "./exec";
import { Failure, runGraphql } from "./github";
import { DONE_KEY } from "../shared/issues";
import type { StartIssue } from "./start";

// https://github.com/<owner>/<name>/issues/<number>, nothing before or after.
const ISSUE_URL = /^https:\/\/github\.com\/([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+)\/issues\/(\d+)$/i;
const TIMEOUT_MS = 20_000;

const QUERY = `query($owner: String!, $name: String!, $number: Int!) {
  viewer { login }
  repository(owner: $owner, name: $name) {
    nameWithOwner
    issue(number: $number) { number title url state status { name } assignees(first: 100) { nodes { login } } }
  }
}`;

type Raw = {
  data?: {
    viewer?: { login?: string };
    repository?: {
      nameWithOwner?: string;
      issue?: { number?: number; title?: string; url?: string; state?: string; status?: { name?: string } | null; assignees?: { nodes?: ({ login?: string } | null)[] } } | null;
    } | null;
  };
};

/** The issue at `url` when it is open, not in status Done (as `isDone`), and assigned to the user `gh` is signed in as. */
export async function readStartIssue(exec: Exec, url: string): Promise<{ ok: true; issue: StartIssue } | { ok: false; failure: string }> {
  const match = ISSUE_URL.exec(url);
  if (!match) return { ok: false, failure: "not_found" };
  const [, owner, name, number] = match;
  let raw: Raw;
  try {
    raw = (await runGraphql(
      exec,
      ["-f", `query=${QUERY}`, "-f", `owner=${owner.toLowerCase()}`, "-f", `name=${name.toLowerCase()}`, "-F", `number=${number}`],
      TIMEOUT_MS,
    )) as Raw;
  } catch (error) {
    if (error instanceof Failure) return { ok: false, failure: error.failure };
    throw error;
  }
  const repo = raw?.data?.repository;
  const issue = repo?.issue;
  const viewer = raw?.data?.viewer?.login;
  if (raw?.data === undefined) return { ok: false, failure: "github_error" };
  if (!issue || !repo?.nameWithOwner || typeof viewer !== "string") return { ok: false, failure: "not_found" };
  const assigned = (issue.assignees?.nodes ?? []).some((a) => a?.login?.toLowerCase() === viewer.toLowerCase());
  const done = issue.status?.name?.toLowerCase() === DONE_KEY;
  if (issue.state !== "OPEN" || done || !assigned) return { ok: false, failure: "not_found" };
  if (typeof issue.number !== "number" || typeof issue.title !== "string" || typeof issue.url !== "string") return { ok: false, failure: "github_error" };
  return { ok: true, issue: { url: issue.url, repo: repo.nameWithOwner, number: issue.number, title: issue.title } };
}
