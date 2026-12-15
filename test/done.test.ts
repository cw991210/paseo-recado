// The Done fold (cw991210/issue-board#74), ported from the web app: board.py's build_board,
// service.py's done_query and search_both, and list-view.ts's Done rows.
import { describe, expect, test } from "vitest";
import { readBoard } from "../server/board";
import type { Exec, ExecResult } from "../server/exec";
import { DONE_QUERY_DAYS, doneQuery, searchClosedIssues } from "../server/github";
import { filterGroups, labelOptions, repoOptions } from "../shared/filters";
import { DONE_KEY, type Issue, groupByStatus, isDone } from "../shared/issues";
import { repoSections } from "../shared/layout";
import { closedText } from "../client/time";
import { issue } from "./helpers";

const NOW = new Date("2026-02-10T12:00:00Z");

function node(n: number, over: Record<string, unknown> = {}) {
  return {
    __typename: "Issue",
    number: n,
    title: `Issue ${n}`,
    url: `https://github.com/octo-org/widgets/issues/${n}`,
    createdAt: "2026-01-02T03:04:05Z",
    closedAt: "2026-02-09T10:00:00Z",
    stateReason: "COMPLETED",
    repository: { nameWithOwner: "octo-org/widgets" },
    status: { name: "Done" },
    labels: { nodes: [] },
    issueDependenciesSummary: { blockedBy: 0 },
    subIssuesSummary: { completed: 0, total: 0 },
    parent: null,
    blockedBy: { nodes: [] },
    ...over,
  };
}

const page = (nodes: unknown[]): ExecResult => ({
  code: 0,
  stdout: JSON.stringify({ data: { search: { issueCount: nodes.length, pageInfo: { hasNextPage: false, endCursor: null }, nodes } } }),
  stderr: "",
});

function fakeExec(results: ExecResult[]): { exec: Exec; calls: string[][] } {
  const calls: string[][] = [];
  const exec: Exec = async (_cmd, args) => {
    calls.push(args);
    const next = results.shift();
    if (!next) throw new Error("unexpected extra call");
    return next;
  };
  return { exec, calls };
}

const arg = (args: string[], name: string) => args.find((a) => a.startsWith(`${name}=`))?.slice(name.length + 1);

/** A closed issue, closed `hoursAgo` hours before NOW. */
function closed(number: number, hoursAgo: number, over: Partial<Issue> = {}): Issue {
  return issue({ number, status: "Done", closedAt: new Date(NOW.getTime() - hoursAgo * 3_600_000).toISOString(), ...over });
}

describe("the closed-issue search", () => {
  test("asks for issues assigned to me and closed in the last 7 days, as the web app does", () => {
    expect(DONE_QUERY_DAYS).toBe(7);
    expect(doneQuery(NOW)).toBe("assignee:@me is:closed is:issue closed:>=2026-02-03T12:00:00Z");
  });

  test("sends that query and keeps each issue's close time", async () => {
    const { exec, calls } = fakeExec([page([node(3)])]);
    const result = await searchClosedIssues(exec, { now: () => NOW.getTime() });
    expect(arg(calls[0], "q")).toBe(doneQuery(NOW));
    expect(arg(calls[0], "query")).toContain("closedAt");
    expect(arg(calls[0], "query")).toContain("stateReason");
    if (!result.ok) throw new Error("expected ok");
    expect(result.issues.map((i) => [i.number, i.closedAt])).toEqual([[3, "2026-02-09T10:00:00Z"]]);
    expect(result.hidden).toEqual([]);
  });

  test("leaves out issues closed as not planned or duplicate, but names them so the open copy is dropped too", async () => {
    const { exec } = fakeExec([page([node(1), node(2, { stateReason: "NOT_PLANNED" }), node(3, { stateReason: "DUPLICATE" }), node(4, { stateReason: null })])]);
    const result = await searchClosedIssues(exec, { now: () => NOW.getTime() });
    if (!result.ok) throw new Error("expected ok");
    expect(result.issues.map((i) => i.number)).toEqual([1, 4]);
    expect(result.hidden).toEqual(["https://github.com/octo-org/widgets/issues/2", "https://github.com/octo-org/widgets/issues/3"]);
  });

  test("an issue found on two result pages shows once", async () => {
    const two = (nodes: unknown[], next: string | null): ExecResult => ({
      code: 0,
      stdout: JSON.stringify({ data: { search: { issueCount: 3, pageInfo: { hasNextPage: next !== null, endCursor: next }, nodes } } }),
      stderr: "",
    });
    const { exec } = fakeExec([two([node(2), node(1)], "C1"), two([node(2)], null)]);
    const result = await searchClosedIssues(exec, { now: () => NOW.getTime() });
    if (!result.ok) throw new Error("expected ok");
    expect(result.issues.map((i) => i.number)).toEqual([2, 1]);
  });

  test("reports gh signed out like the open search", async () => {
    const { exec } = fakeExec([{ code: 4, stdout: "", stderr: "To get started with GitHub CLI, please run:  gh auth login" }]);
    expect(await searchClosedIssues(exec, { now: () => NOW.getTime() })).toEqual({ ok: false, failure: "gh_signed_out" });
  });
});

describe("grouping with Done", () => {
  test("Done comes last: closed issues newest closed first, then open issues with status Done", () => {
    const groups = groupByStatus(
      [issue({ number: 1, status: "Todo" }), issue({ number: 2, status: "done" })],
      [closed(3, 50), closed(4, 2), closed(5, 20)],
    );
    expect(groups.map((g) => g.key)).toEqual(["todo", "in progress", "in review", DONE_KEY]);
    expect(groups.at(-1)).toMatchObject({ key: "done", name: "Done" });
    expect(groups.at(-1)!.issues.map((i) => i.number)).toEqual([4, 5, 3, 2]);
  });

  test("an issue closed between the two searches shows once, as closed", () => {
    const groups = groupByStatus([issue({ number: 1, status: "In progress" })], [closed(1, 1)]);
    expect(groups.find((g) => g.key === "in progress")!.issues).toEqual([]);
    expect(groups.find((g) => g.key === DONE_KEY)!.issues.map((i) => [i.number, i.closedAt !== null])).toEqual([[1, true]]);
  });

  test("the closed copy wins even when its close reason keeps it off the list", () => {
    const groups = groupByStatus([issue({ number: 1, status: "Todo" })], [], ["https://github.com/octo-org/widgets/issues/1"]);
    expect(groups.flatMap((g) => g.issues)).toEqual([]);
  });

  test("no Done group without Done issues", () => {
    expect(groupByStatus([issue({ number: 1, status: "Todo" })], []).map((g) => g.key)).not.toContain(DONE_KEY);
  });

  test("isDone: closed, or open with status Done", () => {
    expect(isDone(closed(1, 1))).toBe(true);
    expect(isDone(issue({ number: 2, status: "DONE" }))).toBe(true);
    expect(isDone(issue({ number: 3, status: "Todo" }))).toBe(false);
  });
});

describe("readBoard with Done", () => {
  const base = {
    listAgents: async () => [],
    listProjects: async () => ({ byRepo: new Map(), incomplete: false }),
    waitingLabel: async () => "waiting-on-user",
    now: () => NOW,
  };
  const openOk = (issues: Issue[]) => async () => ({ ok: true as const, issues, total: issues.length, capped: false });

  test("runs both searches at once and puts the Done group last; shown counts open issues only", async () => {
    const started: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const pending = readBoard({
      ...base,
      search: async () => {
        started.push("open");
        await gate;
        return { ok: true, issues: [issue({ number: 1, status: "Todo" })], total: 1, capped: false };
      },
      searchClosed: async () => {
        started.push("closed");
        await gate;
        return { ok: true, issues: [closed(2, 3)], hidden: [], total: 1, capped: false };
      },
    });
    await Promise.resolve();
    expect(started.sort()).toEqual(["closed", "open"]);
    release();
    const board = await pending;
    if (!board.ok) throw new Error("expected ok");
    expect(board.shown).toBe(1);
    expect(board.groups.at(-1)!.issues.map((i) => i.number)).toEqual([2]);
  });

  test("a failed closed search fails the board like the open search", async () => {
    const board = await readBoard({ ...base, search: openOk([issue({ number: 1 })]), searchClosed: async () => ({ ok: false, failure: "rate_limited" }) });
    expect(board).toEqual({ ok: false, failure: "rate_limited", waiting: [] });
  });

  test("when both fail, a missing or signed-out gh is reported first, as the web app reports a rejected token", async () => {
    const board = await readBoard({
      ...base,
      search: async () => ({ ok: false, failure: "github_error" }),
      searchClosed: async () => ({ ok: false, failure: "gh_signed_out" }),
    });
    expect(board).toMatchObject({ ok: false, failure: "gh_signed_out" });
  });

  test("the waiting label skips closed issues but keeps open ones with status Done, as the web app", async () => {
    const label = [{ name: "waiting-on-user", color: "ededed" }];
    const board = await readBoard({
      ...base,
      search: openOk([
        issue({ number: 1, status: "Done", labels: label }),
        issue({ number: 3, status: "Todo", labels: label }),
        issue({ number: 4, status: "Todo", labels: label }),
      ]),
      // #3 closed between the searches; #4 closed as not planned.
      searchClosed: async () => ({ ok: true, issues: [closed(3, 1, { labels: label })], hidden: ["https://github.com/octo-org/widgets/issues/4"], total: 2, capped: false }),
    });
    if (!board.ok) throw new Error("expected ok");
    expect(board.waiting.map((w) => w.number)).toEqual([1]);
  });

  test("agent results skip an issue closed between the two searches", async () => {
    const agent = (n: number) => ({ id: `a${n}`, title: null, archivedAt: null, labels: { issue: `https://github.com/octo-org/widgets/issues/${n}` }, status: "idle", updatedAt: null, provider: null, pending: [] });
    const board = await readBoard({
      ...base,
      listAgents: async () => [agent(1), agent(2)],
      search: openOk([issue({ number: 1, status: "Done" }), issue({ number: 2, status: "Todo" })]),
      searchClosed: async () => ({ ok: true, issues: [closed(2, 1)], hidden: [], total: 1, capped: false }),
    });
    if (!board.ok) throw new Error("expected ok");
    expect(board.agentResults?.map((r) => r.number)).toEqual([1]);
  });

  test("the waiting label lists open issues only", async () => {
    const label = [{ name: "waiting-on-user", color: "ededed" }];
    const board = await readBoard({
      ...base,
      search: openOk([issue({ number: 1, status: "Todo", labels: label })]),
      searchClosed: async () => ({ ok: true, issues: [closed(2, 1, { labels: label })], hidden: [], total: 1, capped: false }),
    });
    if (!board.ok) throw new Error("expected ok");
    expect(board.waiting.map((w) => w.issueUrl)).toEqual(["https://github.com/octo-org/widgets/issues/1"]);
  });
});

describe("the list's Done part", () => {
  const groups = groupByStatus(
    [
      issue({ number: 1, repo: "octo/a", status: "Todo", createdAt: "2026-02-01T00:00:00Z" }),
      issue({ number: 2, repo: "octo/a", status: "Todo", createdAt: "2026-02-02T00:00:00Z", blocked: true, blockedByCount: 1, blockedBy: [{ repo: "octo/a", number: 3, title: "Issue 3" }] }),
    ],
    [
      closed(3, 5, { repo: "octo/a", url: "https://github.com/octo/a/issues/3" }),
      closed(4, 1, { repo: "octo/a", url: "https://github.com/octo/a/issues/4", labels: [{ name: "bug", color: "d73a4a" }] }),
      closed(9, 2, { repo: "octo/z", url: "https://github.com/octo/z/issues/9" }),
    ],
  );

  test("each repository keeps its Done issues apart, newest closed first; a Done-only repository still has a section", () => {
    const sections = repoSections(groups);
    expect(sections.map((s) => [s.name, s.open, s.done.map((i) => i.number)])).toEqual([
      ["a", 2, [4, 3]],
      ["z", 0, [9]],
    ]);
    expect(sections[1].groups).toEqual([]);
  });

  test("Done issues stay out of the tree: a blocker in Done leaves its row in place, counted by +N", () => {
    const [a] = repoSections(groups);
    const row2 = a.rows.find((r) => r.issue.number === 2)!;
    expect(a.rows.map((r) => r.issue.number)).toEqual([2, 1]);
    expect(row2).toMatchObject({ depth: 0, parent: null, otherBlockers: 1, unblocks: 0 });
  });

  test("the status mix ends with Done", () => {
    const [a, z] = repoSections(groups);
    expect(a.mix).toEqual([
      { key: "todo", name: "Todo", count: 2 },
      { key: "done", name: "Done", count: 2 },
    ]);
    expect(z.mix).toEqual([{ key: "done", name: "Done", count: 1 }]);
  });

  test("chips count open issues only, but list repositories and labels seen only in Done with 0", () => {
    expect(repoOptions(groups, []).map((o) => [o.name, o.count])).toEqual([["a", 2], ["z", 0]]);
    expect(labelOptions(groups, []).map((o) => [o.name, o.count])).toEqual([["bug", 0]]);
  });

  test("the filters narrow Done too", () => {
    const narrowed = filterGroups(groups, [], ["bug"]);
    expect(narrowed.find((g) => g.key === DONE_KEY)!.issues.map((i) => i.number)).toEqual([4]);
    expect(repoSections(filterGroups(groups, ["octo/z"], [])).map((s) => s.name)).toEqual(["z"]);
  });
});

describe("closedText", () => {
  const now = NOW.getTime();
  test("says how long ago an issue closed", () => {
    expect(closedText("2026-02-10T11:59:30Z", now)).toBe("closed just now");
    expect(closedText("2026-02-10T11:30:00Z", now)).toBe("closed 30 min ago");
    expect(closedText("2026-02-10T11:00:00Z", now)).toBe("closed 1 h ago");
    expect(closedText("2026-02-09T13:00:00Z", now)).toBe("closed 23 h ago");
    expect(closedText("2026-02-09T12:00:00Z", now)).toBe("closed 1 day ago");
    expect(closedText("2026-02-04T12:00:00Z", now)).toBe("closed 6 days ago");
  });
  test("an unreadable close time is not passed off as just now", () => {
    expect(closedText("not a date", now)).toBe("closed");
  });
  test("an open issue with status Done has no close time", () => {
    expect(closedText(null, now)).toBe("status Done");
  });
});
