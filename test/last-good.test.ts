import { describe, expect, test } from "vitest";
import { readBoard, type BoardDeps } from "../server/board";
import { nextShown } from "../shared/last-good";
import { issue } from "./helpers";

const T1 = new Date("2026-02-03T04:00:00Z");
const T2 = new Date("2026-02-03T04:01:00Z");
const ask = { id: "r", name: "AskUserQuestion", kind: "question", title: null, question: "Keep it?" };

// One board read through the real server code: issue 1 and 2 open, an idle agent on 2 (a result)
// and, when asked, an agent on 1 waiting on a question.
function deps(over: Partial<BoardDeps> & { asking?: boolean } = {}): BoardDeps {
  return {
    search: async () => ({ ok: true, issues: [issue({ number: 1, status: "Todo", labels: [{ name: "bug", color: "d73a4a" }] }), issue({ number: 2, status: "Todo" })], total: 2, capped: false }),
    searchClosed: async () => ({ ok: true, issues: [], hidden: [], total: 0, capped: false }),
    listAgents: async () => [
      { id: "done", title: null, archivedAt: null, labels: { issue: "https://github.com/octo-org/widgets/issues/2" }, status: "idle", updatedAt: "2026-02-03T03:00:00Z", provider: null, pending: [] },
      ...(over.asking ? [{ id: "asking", title: null, archivedAt: null, labels: { issue: "https://github.com/octo-org/widgets/issues/1" }, status: "idle", updatedAt: null, provider: null, pending: [ask] }] : []),
    ],
    listProjects: async () => ({ byRepo: new Map(), incomplete: false }),
    waitingLabel: async () => "waiting-on-user",
    now: () => T1,
    ...over,
  };
}
const rateLimited = { search: async () => ({ ok: false as const, failure: "rate_limited" as const }) };

describe("nextShown", () => {
  test("a good board shows as it is, with no failure", async () => {
    const good = await readBoard(deps());
    expect(nextShown(good, undefined)).toEqual({ board: good, failure: null });
  });

  test("a failed refresh after a good load keeps the issues, agent results and time of the good one", async () => {
    const good = await readBoard(deps());
    const failed = await readBoard(deps({ ...rateLimited, now: () => T2 }));
    const shown = nextShown(failed, nextShown(good, undefined));
    expect(shown.failure).toBe("rate_limited");
    if (!shown.board.ok || !good.ok) throw new Error("expected the good board");
    expect(shown.board.groups).toEqual(good.groups);
    expect(shown.board.agentResults?.map((r) => [r.agentId, r.number])).toEqual([["done", 2]]);
    // The list's time stays the good load's, so "updated …" says how old it is.
    expect(shown.board.fetchedAt).toBe(T1.toISOString());
  });

  test("the Waiting on you banner takes agent requests from the failed refresh and labelled issues from the kept list", async () => {
    const labelled = { search: async () => ({ ok: true as const, issues: [issue({ number: 2, status: "Todo", labels: [{ name: "waiting-on-user", color: "d73a4a" }] })], total: 1, capped: false }) };
    const good = await readBoard(deps(labelled));
    const failed = await readBoard(deps({ ...rateLimited, asking: true }));
    const shown = nextShown(failed, nextShown(good, undefined));
    // Agent requests first, then labelled issues, as on a good board.
    expect(shown.board.waiting.map((w) => [w.kind, w.agentId, w.number])).toEqual([
      ["question", "asking", 1],
      ["label", null, 2],
    ]);
  });

  test("several failures in a row keep the same good list and name the latest failure", async () => {
    const good = await readBoard(deps());
    let shown = nextShown(good, undefined);
    shown = nextShown(await readBoard(deps(rateLimited)), shown);
    shown = nextShown(await readBoard(deps({ search: async () => ({ ok: false, failure: "gh_signed_out" }) })), shown);
    expect(shown.failure).toBe("gh_signed_out");
    expect(shown.board).toMatchObject({ ok: true, fetchedAt: T1.toISOString() });
  });

  test("a good refresh after a failure clears the failure", async () => {
    const good = await readBoard(deps());
    const failed = nextShown(await readBoard(deps(rateLimited)), nextShown(good, undefined));
    const again = await readBoard(deps({ now: () => T2 }));
    expect(nextShown(again, failed)).toEqual({ board: again, failure: null });
  });

  test("before any good load the failure shows as today, with no agent results", async () => {
    const failed = await readBoard(deps(rateLimited));
    expect(nextShown(failed, undefined)).toEqual({ board: failed, failure: null });
    expect(nextShown(failed, nextShown(failed, undefined))).toEqual({ board: failed, failure: null });
    expect(failed).not.toHaveProperty("agentResults");
  });
});
