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
        { id: "a", title: null, archivedAt: null, labels: { issue: "https://github.com/octo-org/widgets/issues/1" } },
      ],
      now: () => NOW,
    });
    expect(board).toMatchObject({
      ok: true,
      shown: 1,
      total: 2,
      capped: false,
      fetchedAt: NOW.toISOString(),
      agentCounts: { "https://github.com/octo-org/widgets/issues/1": 1 },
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
      now: () => NOW,
    });
    expect(board).toMatchObject({ ok: true, shown: 1, agentCounts: {} });
    expect(log).toHaveBeenCalled();
    expect(JSON.stringify(log.mock.calls)).not.toContain("SECRET-DETAIL");
    log.mockRestore();
  });

  test("a GitHub failure is returned as is", async () => {
    const board = await readBoard({
      search: async () => ({ ok: false, failure: "gh_signed_out" }),
      listAgents: async () => [],
      now: () => NOW,
    });
    expect(board).toEqual({ ok: false, failure: "gh_signed_out" });
  });
});
