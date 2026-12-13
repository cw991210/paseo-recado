import { describe, expect, test, vi } from "vitest";
import type { Exec, ExecResult } from "../server/exec";
import { readIssueText } from "../server/issue-text";

const URL = "https://github.com/octo-org/widgets/issues/7";

function comment(n: number, author: string | null = "octo-user") {
  return { author: author === null ? null : { login: author }, createdAt: `2026-01-0${n}T00:00:00Z`, body: `Comment ${n}` };
}

function page(body: string, comments: unknown[], next: string | null) {
  return JSON.stringify({
    data: { repository: { issue: { body, comments: { pageInfo: { hasNextPage: next !== null, endCursor: next }, nodes: comments } } } },
  });
}

function fakeExec(results: (ExecResult | Error)[]): { exec: Exec; calls: string[][] } {
  const calls: string[][] = [];
  const queue = [...results];
  const exec: Exec = async (_cmd, args) => {
    calls.push(args);
    const next = queue.shift();
    if (!next) throw new Error("unexpected extra call");
    if (next instanceof Error) throw next;
    return next;
  };
  return { exec, calls };
}

const ok = (stdout: string): ExecResult => ({ code: 0, stdout, stderr: "" });

describe("readIssueText", () => {
  test("returns the body and every comment, oldest first, following pages", async () => {
    const { exec, calls } = fakeExec([ok(page("Body **md**", [comment(1), comment(2)], "C1")), ok(page("Body **md**", [comment(3, null)], null))]);
    const text = await readIssueText(exec, URL);
    expect(text).toEqual({
      ok: true,
      body: "Body **md**",
      comments: [
        { author: "octo-user", createdAt: "2026-01-01T00:00:00Z", body: "Comment 1" },
        { author: "octo-user", createdAt: "2026-01-02T00:00:00Z", body: "Comment 2" },
        { author: null, createdAt: "2026-01-03T00:00:00Z", body: "Comment 3" },
      ],
    });
    expect(calls[0]).toEqual(expect.arrayContaining(["-f", "owner=octo-org", "-f", "name=widgets", "-F", "number=7"]));
    expect(calls[0]).not.toContain("after=C1");
    expect(calls[1]).toEqual(expect.arrayContaining(["-f", "after=C1"]));
  });

  test("a URL that is not a GitHub issue is not_found, without running gh", async () => {
    const { exec, calls } = fakeExec([]);
    for (const bad of ["https://github.com/octo-org/widgets/pull/7", "https://evil.example/github.com/o/n/issues/1", "https://github.com/o/n/issues/1;rm"]) {
      expect(await readIssueText(exec, bad)).toEqual({ ok: false, failure: "not_found" });
    }
    expect(calls).toEqual([]);
  });

  test("a missing issue is not_found", async () => {
    const missing = JSON.stringify({ data: { repository: null }, errors: [{ type: "NOT_FOUND", message: "Could not resolve" }] });
    const { exec } = fakeExec([{ code: 1, stdout: missing, stderr: "gh: Could not resolve" }]);
    expect(await readIssueText(exec, URL)).toEqual({ ok: false, failure: "not_found" });
  });

  test("gh failures map like the board's", async () => {
    const enoent = Object.assign(new Error("spawn gh ENOENT"), { code: "ENOENT" });
    expect(await readIssueText(fakeExec([enoent]).exec, URL)).toEqual({ ok: false, failure: "gh_missing" });
    expect(await readIssueText(fakeExec([{ code: 4, stdout: "", stderr: "To get started with GitHub CLI, please run:  gh auth login" }]).exec, URL)).toEqual({
      ok: false,
      failure: "gh_signed_out",
    });
    expect(await readIssueText(fakeExec([{ code: 1, stdout: "", stderr: "API rate limit exceeded" }]).exec, URL)).toEqual({ ok: false, failure: "rate_limited" });
  });

  test("gives up with github_error once the time budget is spent", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    let t = 0;
    const exec: Exec = async () => {
      t += 30_000;
      return ok(page("b", [comment(1)], `C${t}`));
    };
    expect(await readIssueText(exec, URL, { now: () => t, budgetMs: 45_000 })).toEqual({ ok: false, failure: "github_error" });
    log.mockRestore();
  });

  test("an unexpected response shape is github_error", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await readIssueText(fakeExec([ok("not json")]).exec, URL)).toEqual({ ok: false, failure: "github_error" });
    log.mockRestore();
  });
});
