import { describe, expect, test, vi } from "vitest";
import type { Exec, ExecResult } from "../server/exec";
import { ASSIGNED_QUERY, searchAssignedIssues } from "../server/github";

type Call = { cmd: string; args: string[] };

function node(n: number, over: Record<string, unknown> = {}) {
  return {
    __typename: "Issue",
    number: n,
    title: `Issue ${n}`,
    url: `https://github.com/octo-org/widgets/issues/${n}`,
    createdAt: "2026-01-02T03:04:05Z",
    repository: { nameWithOwner: "octo-org/widgets" },
    status: { name: "Todo" },
    labels: { nodes: [{ name: "bug", color: "d73a4a" }] },
    issueDependenciesSummary: { blockedBy: 0 },
    subIssuesSummary: { completed: 0, total: 0 },
    parent: null,
    blockedBy: { nodes: [] },
    ...over,
  };
}

function page(nodes: unknown[], next: string | null, issueCount = nodes.length) {
  return JSON.stringify({
    data: { search: { issueCount, pageInfo: { hasNextPage: next !== null, endCursor: next }, nodes } },
  });
}

function fakeExec(results: (ExecResult | Error)[]): { exec: Exec; calls: Call[] } {
  const calls: Call[] = [];
  const queue = [...results];
  const exec: Exec = async (cmd, args) => {
    calls.push({ cmd, args });
    const next = queue.shift();
    if (!next) throw new Error("unexpected extra call");
    if (next instanceof Error) throw next;
    return next;
  };
  return { exec, calls };
}

const ok = (stdout: string): ExecResult => ({ code: 0, stdout, stderr: "" });
const fail = (code: number, stderr: string, stdout = ""): ExecResult => ({ code, stdout, stderr });

function argValue(args: string[], name: string): string | undefined {
  const hit = args.find((a, i) => args[i - 1]?.startsWith("-") && a.startsWith(`${name}=`));
  return hit?.slice(name.length + 1);
}

describe("searchAssignedIssues", () => {
  test("follows pagination", async () => {
    const { exec, calls } = fakeExec([ok(page([node(1)], "CUR1", 2)), ok(page([node(2)], null, 2))]);
    const result = await searchAssignedIssues(exec);
    expect(result).toMatchObject({ ok: true, total: 2, capped: false });
    if (!result.ok) throw new Error("expected ok");
    expect(result.issues.map((i) => i.number)).toEqual([1, 2]);
    expect(calls).toHaveLength(2);
    expect(argValue(calls[0].args, "after")).toBeUndefined();
    expect(argValue(calls[1].args, "after")).toBe("CUR1");
  });

  test("query is assigned open issues only, passed as raw strings", async () => {
    const { exec, calls } = fakeExec([ok(page([], null))]);
    await searchAssignedIssues(exec);
    expect(calls[0].cmd).toBe("gh");
    expect(calls[0].args.slice(0, 2)).toEqual(["api", "graphql"]);
    expect(argValue(calls[0].args, "q")).toBe("is:issue is:open assignee:@me");
    expect(ASSIGNED_QUERY).toBe("is:issue is:open assignee:@me");
    const qIndex = calls[0].args.findIndex((a) => a.startsWith("q="));
    expect(calls[0].args[qIndex - 1]).toBe("-f");
    expect(argValue(calls[0].args, "query")).toContain("first: 100");
  });

  test("maps issue fields", async () => {
    const { exec } = fakeExec([ok(page([node(5, { status: null })], null))]);
    const result = await searchAssignedIssues(exec);
    if (!result.ok) throw new Error("expected ok");
    expect(result.issues[0]).toEqual({
      repo: "octo-org/widgets",
      number: 5,
      title: "Issue 5",
      url: "https://github.com/octo-org/widgets/issues/5",
      createdAt: "2026-01-02T03:04:05Z",
      closedAt: null,
      status: null,
      labels: [{ name: "bug", color: "d73a4a" }],
      blocked: false,
      blockedBy: [],
      blockedByCount: 0,
      subIssues: null,
      parent: null,
    });
  });

  test("asks for blockers, the parent and the sub-issue summary", async () => {
    const { exec, calls } = fakeExec([ok(page([], null))]);
    await searchAssignedIssues(exec);
    const query = argValue(calls[0].args, "query")!.replace(/\s+/g, " ");
    expect(query).toContain("issueDependenciesSummary { blockedBy }");
    expect(query).toContain("subIssuesSummary { completed total }");
    expect(query).toContain("parent { number title repository { nameWithOwner } }");
    expect(query).toContain("blockedBy(first: 20) { nodes { number title state repository { nameWithOwner } } }");
  });

  test("maps relations: open blockers only, the full open count, parent and sub-issue progress", async () => {
    const { exec } = fakeExec([
      ok(
        page(
          [
            node(7, {
              issueDependenciesSummary: { blockedBy: 3 },
              blockedBy: {
                nodes: [
                  { number: 2, title: "Open one", state: "OPEN", repository: { nameWithOwner: "octo-org/widgets" } },
                  { number: 3, title: "Closed one", state: "CLOSED", repository: { nameWithOwner: "octo-org/widgets" } },
                  null,
                  { number: 4, title: "Elsewhere", state: "OPEN", repository: { nameWithOwner: "other-org/gadgets" } },
                ],
              },
              parent: { number: 1, title: "Epic", repository: { nameWithOwner: "octo-org/widgets" } },
              subIssuesSummary: { completed: 2, total: 4 },
            }),
          ],
          null,
        ),
      ),
    ]);
    const result = await searchAssignedIssues(exec);
    if (!result.ok) throw new Error("expected ok");
    expect(result.issues[0]).toMatchObject({
      blocked: true,
      blockedBy: [
        { repo: "octo-org/widgets", number: 2, title: "Open one" },
        { repo: "other-org/gadgets", number: 4, title: "Elsewhere" },
      ],
      blockedByCount: 3,
      parent: { repo: "octo-org/widgets", number: 1, title: "Epic" },
      subIssues: { completed: 2, total: 4 },
    });
  });

  test("an issue GitHub does not count as blocked is not blocked, whatever it lists", async () => {
    const { exec } = fakeExec([
      ok(
        page(
          [node(8, { blockedBy: { nodes: [{ number: 2, title: "x", state: "OPEN", repository: { nameWithOwner: "octo-org/widgets" } }] } })],
          null,
        ),
      ),
    ]);
    const result = await searchAssignedIssues(exec);
    if (!result.ok) throw new Error("expected ok");
    expect(result.issues[0]).toMatchObject({ blocked: false, blockedByCount: 0 });
  });

  test("skips null and non-issue nodes", async () => {
    const { exec } = fakeExec([ok(page([null, { __typename: "PullRequest", number: 9 }, node(3)], null))]);
    const result = await searchAssignedIssues(exec);
    if (!result.ok) throw new Error("expected ok");
    expect(result.issues.map((i) => i.number)).toEqual([3]);
  });

  test("null labels means none, null label nodes skipped", async () => {
    const { exec } = fakeExec([
      ok(page([node(1, { labels: null }), node(2, { labels: { nodes: [null, { name: "x", color: "000000" }] } })], null)),
    ]);
    const result = await searchAssignedIssues(exec);
    if (!result.ok) throw new Error("expected ok");
    expect(result.issues[0].labels).toEqual([]);
    expect(result.issues[1].labels).toEqual([{ name: "x", color: "000000" }]);
  });

  test("capped when issueCount over 1000", async () => {
    const { exec } = fakeExec([ok(page([node(1)], null, 1500))]);
    expect(await searchAssignedIssues(exec)).toMatchObject({ ok: true, total: 1500, capped: true });
  });

  test("exactly 1000 is not capped", async () => {
    const { exec } = fakeExec([ok(page([node(1)], null, 1000))]);
    expect(await searchAssignedIssues(exec)).toMatchObject({ capped: false });
  });

  test("missing gh", async () => {
    const { exec } = fakeExec([Object.assign(new Error("spawn gh ENOENT"), { code: "ENOENT" })]);
    expect(await searchAssignedIssues(exec)).toEqual({ ok: false, failure: "gh_missing" });
  });

  test("signed out by message", async () => {
    const { exec } = fakeExec([fail(1, "To get started with GitHub CLI, please run:  gh auth login\n")]);
    expect(await searchAssignedIssues(exec)).toEqual({ ok: false, failure: "gh_signed_out" });
  });

  test("signed out by exit code 4", async () => {
    const { exec } = fakeExec([fail(4, "")]);
    expect(await searchAssignedIssues(exec)).toEqual({ ok: false, failure: "gh_signed_out" });
  });

  test("rate limited by message", async () => {
    const { exec } = fakeExec([fail(1, "GraphQL: API rate limit exceeded for user ID 1.\n")]);
    expect(await searchAssignedIssues(exec)).toEqual({ ok: false, failure: "rate_limited" });
  });

  test("rate limited by graphql error type", async () => {
    const body = JSON.stringify({ errors: [{ type: "RATE_LIMITED", message: "slow down" }] });
    const { exec } = fakeExec([fail(1, "", body)]);
    expect(await searchAssignedIssues(exec)).toEqual({ ok: false, failure: "rate_limited" });
  });

  test("rate limit on a later page fails the whole search", async () => {
    const { exec } = fakeExec([ok(page([node(1)], "CUR1", 2)), fail(1, "HTTP 403: API rate limit exceeded")]);
    expect(await searchAssignedIssues(exec)).toEqual({ ok: false, failure: "rate_limited" });
  });

  test("malformed output is github_error, logged without stdout", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { exec } = fakeExec([ok("not json SECRET-BODY")]);
    expect(await searchAssignedIssues(exec)).toEqual({ ok: false, failure: "github_error" });
    expect(log).toHaveBeenCalled();
    expect(JSON.stringify(log.mock.calls)).not.toContain("SECRET-BODY");
    log.mockRestore();
  });

  test("graphql errors are github_error", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { exec } = fakeExec([ok(JSON.stringify({ errors: [{ type: "INTERNAL", message: "x" }] }))]);
    expect(await searchAssignedIssues(exec)).toEqual({ ok: false, failure: "github_error" });
    log.mockRestore();
  });

  test("other failure is github_error", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { exec } = fakeExec([fail(1, "HTTP 502: Bad Gateway")]);
    expect(await searchAssignedIssues(exec)).toEqual({ ok: false, failure: "github_error" });
    log.mockRestore();
  });

  test("hasNextPage without a cursor is github_error, not a short list", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { exec } = fakeExec([ok(page([node(1)], null, 200).replace('"hasNextPage":false', '"hasNextPage":true'))]);
    expect(await searchAssignedIssues(exec)).toEqual({ ok: false, failure: "github_error" });
    log.mockRestore();
  });

  test("a repeated cursor is github_error, not an endless loop", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { exec, calls } = fakeExec([ok(page([node(1)], "SAME", 3)), ok(page([node(2)], "SAME", 3))]);
    expect(await searchAssignedIssues(exec)).toEqual({ ok: false, failure: "github_error" });
    expect(calls).toHaveLength(2);
    log.mockRestore();
  });

  test("gh stderr and stdout never reach the log", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { exec } = fakeExec([fail(1, "could not resolve octo-org/SECRET-REPO", "SECRET-OUT")]);
    await searchAssignedIssues(exec);
    expect(log).toHaveBeenCalled();
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/SECRET/);
    log.mockRestore();
  });

  test("the whole search stays inside one time budget", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    let clock = 0;
    const timeouts: (number | undefined)[] = [];
    const exec: Exec = async (_cmd, _args, opts) => {
      timeouts.push(opts?.timeoutMs);
      clock += 20_000;
      return ok(page([node(timeouts.length)], `C${timeouts.length}`, 1000));
    };
    const result = await searchAssignedIssues(exec, { now: () => clock, budgetMs: 45_000 });
    expect(result).toEqual({ ok: false, failure: "github_error" });
    expect(timeouts).toEqual([30_000, 25_000, 5_000]);
    log.mockRestore();
  });

  test("a thrown non-ENOENT error is github_error", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { exec } = fakeExec([Object.assign(new Error("timed out"), { code: "ETIMEDOUT" })]);
    expect(await searchAssignedIssues(exec)).toEqual({ ok: false, failure: "github_error" });
    log.mockRestore();
  });
});
