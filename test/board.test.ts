import { describe, expect, test, vi } from "vitest";
import { readBoard } from "../server/board";
import { issue } from "./helpers";

const NOW = new Date("2026-02-03T04:05:06Z");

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
        { id: "a", title: null, archivedAt: null, labels: { issue: "https://github.com/octo-org/widgets/issues/1" }, status: "idle", updatedAt: null, waiting: false },
      ],
      listProjects: async () => ({ byRepo: new Map(), incomplete: false }),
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
    expect(board.groups.map((g) => g.key)).toEqual(["todo", "in progress", "in review"]);
  });

  test("a Paseo failure keeps the issues, without agent counts", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const board = await readBoard({
      search: async () => ({ ok: true, issues: [issue({ number: 1, status: "Todo" })], total: 1, capped: false }),
      listAgents: async () => {
        throw new Error("daemon busy SECRET-DETAIL");
      },
      listProjects: async () => ({ byRepo: new Map(), incomplete: false }),
      now: () => NOW,
    });
    expect(board).toMatchObject({ ok: true, shown: 1, agents: null });
    expect(log).toHaveBeenCalled();
    expect(JSON.stringify(log.mock.calls)).not.toContain("SECRET-DETAIL");
    log.mockRestore();
  });

  test("a GitHub failure is returned as is", async () => {
    const board = await readBoard({
      search: async () => ({ ok: false, failure: "gh_signed_out" }),
      listAgents: async () => [],
      listProjects: async () => ({ byRepo: new Map(), incomplete: false }),
      now: () => NOW,
    });
    expect(board).toEqual({ ok: false, failure: "gh_signed_out" });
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
      listProjects: async () => ({
        byRepo: new Map([
          ["octo-org/widgets", [{ id: "p1", name: "widgets", dir: "/work/widgets" }, { id: "p2", name: "app", dir: "/work/app" }]],
          ["octo-org/unrelated", [{ id: "p3", name: "unrelated", dir: "/work/unrelated" }]],
        ]),
        incomplete: false,
      }),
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
      listProjects: async () => ({ byRepo: new Map([["octo-org/widgets", [{ id: "p1", name: "widgets", dir: "/w" }]]]), incomplete: true }),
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
      listProjects: async () => {
        throw new Error("daemon busy /Users/SECRET-PATH");
      },
      now: () => NOW,
    });
    expect(board).toMatchObject({ ok: true, projects: null });
    expect(JSON.stringify(log.mock.calls)).not.toContain("SECRET-PATH");
    log.mockRestore();
  });
});
