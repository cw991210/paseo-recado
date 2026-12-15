import { describe, expect, test, vi } from "vitest";
import { readBoard } from "../server/board";
import { BoardSchema } from "../shared/board";
import { issue } from "./helpers";

const NOW = new Date("2026-02-03T04:05:06Z");
const noneClosed = async () => ({ ok: true as const, issues: [], hidden: [], total: 0, capped: false });

describe("readBoard", () => {
  test("combines groups, agent counts and totals", async () => {
    const board = await readBoard({
      search: async () => ({
        ok: true,
        issues: [issue({ number: 1, status: "Todo" }), issue({ number: 2, status: "Done" })],
        total: 2,
        capped: false,
      }),
      listAgents: async () => [
        { id: "a", title: null, archivedAt: null, labels: { issue: "https://github.com/octo-org/widgets/issues/1" }, status: "idle", updatedAt: null, provider: null, pending: [] },
      ],
      searchClosed: noneClosed,
      listProjects: async () => ({ byRepo: new Map(), incomplete: false }),
      waitingLabel: async () => "waiting-on-user",
      now: () => NOW,
    });
    expect(board).toMatchObject({
      ok: true,
      shown: 1,
      total: 2,
      capped: false,
      fetchedAt: NOW.toISOString(),
      agents: { "https://github.com/octo-org/widgets/issues/1": [{ id: "a", title: null, status: "idle", updatedAt: null }] },
    });
    if (!board.ok) throw new Error("expected ok");
    // The open issue with status Done is listed in Done (#74), not counted as shown.
    expect(board.groups.map((g) => g.key)).toEqual(["todo", "in progress", "in review", "done"]);
  });

  test("a Paseo failure keeps the issues, without agent counts", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const board = await readBoard({
      search: async () => ({ ok: true, issues: [issue({ number: 1, status: "Todo" })], total: 1, capped: false }),
      listAgents: async () => {
        throw new Error("daemon busy SECRET-DETAIL");
      },
      searchClosed: noneClosed,
      listProjects: async () => ({ byRepo: new Map(), incomplete: false }),
      waitingLabel: async () => "waiting-on-user",
      now: () => NOW,
    });
    expect(board).toMatchObject({ ok: true, shown: 1, agents: null, agentResults: null });
    expect(log).toHaveBeenCalled();
    expect(JSON.stringify(log.mock.calls)).not.toContain("SECRET-DETAIL");
    log.mockRestore();
  });

  test("agent results come from the whole open search, so an issue with status Done keeps its result", async () => {
    const board = await readBoard({
      search: async () => ({ ok: true, issues: [issue({ number: 1, status: "Todo" }), issue({ number: 2, status: "Done" })], total: 2, capped: false }),
      listAgents: async () => [
        { id: "a", title: null, archivedAt: null, labels: { issue: "https://github.com/octo-org/widgets/issues/2" }, status: "idle", updatedAt: "2026-02-03T04:00:00Z", provider: null, pending: [] },
        { id: "b", title: null, archivedAt: null, labels: { issue: "https://github.com/octo-org/widgets/issues/1" }, status: "running", updatedAt: null, provider: null, pending: [] },
      ],
      searchClosed: noneClosed,
      listProjects: async () => ({ byRepo: new Map(), incomplete: false }),
      waitingLabel: async () => "waiting-on-user",
      now: () => NOW,
    });
    if (!board.ok) throw new Error("expected ok");
    expect(board.agentResults).toEqual([
      { agentId: "a", repo: "octo-org/widgets", number: 2, title: "Issue 2", issueUrl: "https://github.com/octo-org/widgets/issues/2", labels: [], finishedAt: "2026-02-03T04:00:00Z" },
    ]);
  });

  test("an idle agent with a pending request is in the banner, not the results; another agent's request keeps this one a result", async () => {
    const ask = { id: "r", name: "AskUserQuestion", kind: "question", title: null, question: "Keep it?" };
    const board = await readBoard({
      search: async () => ({ ok: true, issues: [issue({ number: 1, status: "Todo" }), issue({ number: 2, status: "Todo" })], total: 2, capped: false }),
      listAgents: async () => [
        { id: "asking", title: null, archivedAt: null, labels: { issue: "https://github.com/octo-org/widgets/issues/1" }, status: "idle", updatedAt: "2026-02-03T04:00:00Z", provider: null, pending: [ask] },
        { id: "done", title: null, archivedAt: null, labels: { issue: "https://github.com/octo-org/widgets/issues/2" }, status: "idle", updatedAt: "2026-02-03T03:00:00Z", provider: null, pending: [] },
      ],
      searchClosed: noneClosed,
      listProjects: async () => ({ byRepo: new Map(), incomplete: false }),
      waitingLabel: async () => "waiting-on-user",
      now: () => NOW,
    });
    if (!board.ok) throw new Error("expected ok");
    expect(board.waiting.map((w) => [w.agentId, w.number])).toEqual([["asking", 1]]);
    expect(board.agentResults?.map((r) => [r.agentId, r.number])).toEqual([["done", 2]]);
  });

  test.each([
    ["a result without a finish time", [{ id: "a", title: null, archivedAt: null, labels: { issue: "https://github.com/octo-org/widgets/issues/1" }, status: "idle", updatedAt: null, provider: null, pending: [] }], 1],
    ["no results", [], 0],
  ])("the board RPC schema accepts %s", async (_name, agents, count) => {
    const board = await readBoard({
      search: async () => ({ ok: true, issues: [issue({ number: 1, status: "Todo" })], total: 1, capped: false }),
      listAgents: async () => agents,
      searchClosed: noneClosed,
      listProjects: async () => ({ byRepo: new Map(), incomplete: false }),
      waitingLabel: async () => "waiting-on-user",
      now: () => NOW,
    });
    const parsed = BoardSchema.parse(board);
    if (!parsed.ok) throw new Error("expected ok");
    expect(parsed.agentResults).toHaveLength(count);
  });

  test("the board RPC schema accepts unreadable agents (null results)", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const board = await readBoard({
      search: async () => ({ ok: true, issues: [issue({ number: 1, status: "Todo" })], total: 1, capped: false }),
      listAgents: async () => {
        throw new Error("down");
      },
      searchClosed: noneClosed,
      listProjects: async () => ({ byRepo: new Map(), incomplete: false }),
      waitingLabel: async () => "waiting-on-user",
      now: () => NOW,
    });
    expect(BoardSchema.parse(board)).toMatchObject({ ok: true, agentResults: null });
    log.mockRestore();
  });

  test("a GitHub failure is returned as is", async () => {
    const board = await readBoard({
      search: async () => ({ ok: false, failure: "gh_signed_out" }),
      listAgents: async () => [],
      searchClosed: noneClosed,
      listProjects: async () => ({ byRepo: new Map(), incomplete: false }),
      waitingLabel: async () => "waiting-on-user",
      now: () => NOW,
    });
    expect(board).toEqual({ ok: false, failure: "gh_signed_out", waiting: [] });
  });

  test("names the Paseo projects of each issue's repository, case-insensitively", async () => {
    const board = await readBoard({
      search: async () => ({
        ok: true,
        issues: [issue({ number: 1, status: "Todo", repo: "Octo-Org/Widgets" }), issue({ number: 2, status: "Todo", repo: "octo-org/gadgets" })],
        total: 2,
        capped: false,
      }),
      listAgents: async () => [],
      searchClosed: noneClosed,
      listProjects: async () => ({
        byRepo: new Map([
          ["octo-org/widgets", [{ id: "p1", name: "widgets", dir: "/work/widgets" }, { id: "p2", name: "app", dir: "/work/app" }]],
          ["octo-org/unrelated", [{ id: "p3", name: "unrelated", dir: "/work/unrelated" }]],
        ]),
        incomplete: false,
      }),
      waitingLabel: async () => "waiting-on-user",
      now: () => NOW,
    });
    if (!board.ok) throw new Error("expected ok");
    // Only repositories on the board are sent, without folder paths; a repository with no project has an empty list.
    expect(board.projects).toEqual({
      "octo-org/widgets": [{ id: "p1", name: "widgets" }, { id: "p2", name: "app" }],
      "octo-org/gadgets": [],
    });
  });

  test("when some project folders could not be checked, a repository without a match is unknown, not unregistered", async () => {
    const board = await readBoard({
      search: async () => ({
        ok: true,
        issues: [issue({ number: 1, status: "Todo", repo: "octo-org/widgets" }), issue({ number: 2, status: "Todo", repo: "octo-org/gadgets" })],
        total: 2,
        capped: false,
      }),
      listAgents: async () => [],
      searchClosed: noneClosed,
      listProjects: async () => ({ byRepo: new Map([["octo-org/widgets", [{ id: "p1", name: "widgets", dir: "/w" }]]]), incomplete: true }),
      waitingLabel: async () => "waiting-on-user",
      now: () => NOW,
    });
    if (!board.ok) throw new Error("expected ok");
    expect(board.projects).toEqual({ "octo-org/widgets": [{ id: "p1", name: "widgets" }] });
  });

  test("when Paseo projects cannot be read, projects is null rather than every repository unregistered", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const board = await readBoard({
      search: async () => ({ ok: true, issues: [issue({ number: 1, status: "Todo" })], total: 1, capped: false }),
      listAgents: async () => [],
      searchClosed: noneClosed,
      listProjects: async () => {
        throw new Error("daemon busy /Users/SECRET-PATH");
      },
      waitingLabel: async () => "waiting-on-user",
      now: () => NOW,
    });
    expect(board).toMatchObject({ ok: true, projects: null });
    expect(JSON.stringify(log.mock.calls)).not.toContain("SECRET-PATH");
    log.mockRestore();
  });

  test("waiting items: agent requests, then labelled issues under the label from settings", async () => {
    const board = await readBoard({
      search: async () => ({
        ok: true,
        issues: [issue({ number: 1, status: "Todo" }), issue({ number: 2, status: "Todo", labels: [{ name: "Needs Me", color: "ededed" }] })],
        total: 2,
        capped: false,
      }),
      listAgents: async () => [
        { id: "a", title: null, archivedAt: null, labels: { issue: "https://github.com/octo-org/widgets/issues/1" }, status: "running", updatedAt: null, provider: null, pending: [{ id: "r", name: "Bash", kind: "tool", title: null, question: null }] },
      ],
      searchClosed: noneClosed,
      listProjects: async () => ({ byRepo: new Map(), incomplete: false }),
      waitingLabel: async () => "needs me",
      now: () => NOW,
    });
    if (!board.ok) throw new Error("expected ok");
    expect(board.waiting.map((w) => [w.kind, w.number])).toEqual([
      ["permission", 1],
      ["label", 2],
    ]);
  });

  test("a GitHub failure still carries the waiting agents", async () => {
    const board = await readBoard({
      search: async () => ({ ok: false, failure: "rate_limited" }),
      listAgents: async () => [
        { id: "a", title: "widgets #1 Export", archivedAt: null, labels: { issue: "https://github.com/octo-org/widgets/issues/1" }, status: "running", updatedAt: null, provider: null, pending: [{ id: "r", name: "AskUserQuestion", kind: "question", title: null, question: "Keep it?" }] },
      ],
      searchClosed: noneClosed,
      listProjects: async () => ({ byRepo: new Map(), incomplete: false }),
      waitingLabel: async () => "waiting-on-user",
      now: () => NOW,
    });
    expect(board).toMatchObject({ ok: false, failure: "rate_limited", waiting: [{ kind: "question", number: 1, title: "widgets #1 Export", agentId: "a" }] });
  });

  test("unreadable settings fall back to the default waiting label", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const board = await readBoard({
      search: async () => ({ ok: true, issues: [issue({ number: 1, status: "Todo", labels: [{ name: "waiting-on-user", color: "ededed" }] })], total: 1, capped: false }),
      listAgents: async () => [],
      searchClosed: noneClosed,
      listProjects: async () => ({ byRepo: new Map(), incomplete: false }),
      waitingLabel: async () => {
        throw new Error("settings broken");
      },
      now: () => NOW,
    });
    if (!board.ok) throw new Error("expected ok");
    expect(board.waiting.map((w) => w.number)).toEqual([1]);
    log.mockRestore();
  });
});
