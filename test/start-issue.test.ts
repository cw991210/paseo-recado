import { describe, expect, test } from "vitest";
import type { Exec, ExecResult } from "../server/exec";
import { readStartIssue } from "../server/start-issue";

const URL = "https://github.com/octo-org/widgets/issues/7";
const ok = (stdout: string): ExecResult => ({ code: 0, stdout, stderr: "" });

function body(issue: unknown, viewer = "octo-user") {
  return JSON.stringify({ data: { viewer: { login: viewer }, repository: { nameWithOwner: "Octo-Org/Widgets", issue } } });
}
const open = (over: object = {}) => ({
  number: 7,
  title: "Fix the thing",
  url: "https://github.com/Octo-Org/Widgets/issues/7",
  state: "OPEN",
  assignees: { nodes: [{ login: "someone" }, { login: "octo-user" }] },
  ...over,
});

function execOf(result: ExecResult | Error): { exec: Exec; calls: string[][] } {
  const calls: string[][] = [];
  return {
    calls,
    exec: async (_cmd, args) => {
      calls.push(args);
      if (result instanceof Error) throw result;
      return result;
    },
  };
}

describe("readStartIssue", () => {
  test("an open issue assigned to the signed-in user, with GitHub's own names", async () => {
    const { exec, calls } = execOf(ok(body(open())));
    expect(await readStartIssue(exec, URL)).toEqual({
      ok: true,
      issue: { url: "https://github.com/Octo-Org/Widgets/issues/7", repo: "Octo-Org/Widgets", number: 7, title: "Fix the thing" },
    });
    expect(calls[0]).toContain("owner=octo-org");
    expect(calls[0]).toContain("number=7");
  });

  test("closed, not assigned, missing or malformed: not found", async () => {
    for (const issue of [open({ state: "CLOSED" }), open({ assignees: { nodes: [{ login: "someone" }] } }), null]) {
      expect(await readStartIssue(execOf(ok(body(issue))).exec, URL)).toEqual({ ok: false, failure: "not_found" });
    }
    for (const bad of ["https://github.com/octo-org/widgets/pull/7", "https://evil.example/octo-org/widgets/issues/7", "octo-org/widgets#7"]) {
      const { exec, calls } = execOf(ok(body(open())));
      expect(await readStartIssue(exec, bad)).toEqual({ ok: false, failure: "not_found" });
      expect(calls).toHaveLength(0);
    }
  });

  test("an open issue whose status is Done, in any case: not found, like a closed one", async () => {
    for (const name of ["Done", "done", "DONE"]) {
      expect(await readStartIssue(execOf(ok(body(open({ status: { name } })))).exec, URL)).toEqual({ ok: false, failure: "not_found" });
    }
    expect((await readStartIssue(execOf(ok(body(open({ status: { name: "In progress" } })))).exec, URL)).ok).toBe(true);
    expect((await readStartIssue(execOf(ok(body(open({ status: null })))).exec, URL)).ok).toBe(true);
  });

  test("a gh failure keeps its kind", async () => {
    expect(await readStartIssue(execOf({ code: 4, stdout: "", stderr: "run gh auth login" }).exec, URL)).toEqual({ ok: false, failure: "gh_signed_out" });
    expect(await readStartIssue(execOf(ok("not json")).exec, URL)).toEqual({ ok: false, failure: "github_error" });
  });
});
