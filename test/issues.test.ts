import { describe, expect, test } from "vitest";
import { groupByStatus } from "../shared/issues";
import { issue } from "./helpers";

const keys = (issues: Parameters<typeof groupByStatus>[0]) => groupByStatus(issues).map((g) => g.key);

describe("groupByStatus", () => {
  test("leading order with optional groups", () => {
    const groups = groupByStatus([
      issue({ number: 1, status: "In review" }),
      issue({ number: 2, status: "Backlog" }),
      issue({ number: 3, status: null }),
      issue({ number: 4, status: "Todo" }),
      issue({ number: 5, status: "In progress" }),
    ]);
    expect(groups.map((g) => g.name)).toEqual(["No status", "Backlog", "Todo", "In progress", "In review"]);
  });

  test("base groups show when empty", () => {
    expect(groupByStatus([])).toEqual([
      { key: "todo", name: "Todo", issues: [] },
      { key: "in progress", name: "In progress", issues: [] },
      { key: "in review", name: "In review", issues: [] },
    ]);
  });

  test("unknown statuses merge case-insensitively and sort after leading", () => {
    const groups = groupByStatus([
      issue({ number: 1, status: "blocked" }),
      issue({ number: 2, status: "Waiting" }),
      issue({ number: 3, status: "Blocked" }),
      issue({ number: 4, status: "Todo" }),
      issue({ number: 5, status: "archive" }),
    ]);
    expect(groups.map((g) => g.key)).toEqual(["todo", "in progress", "in review", "archive", "blocked", "waiting"]);
    const blocked = groups.find((g) => g.key === "blocked")!;
    expect(blocked.name).toBe("blocked");
    expect(blocked.issues.map((i) => i.number)).toEqual([1, 3]);
  });

  test("leading statuses match case-insensitively and keep their own name", () => {
    const groups = groupByStatus([issue({ number: 1, status: "IN PROGRESS" })]);
    expect(groups.find((g) => g.key === "in progress")).toMatchObject({ name: "In progress" });
    expect(groups.find((g) => g.key === "in progress")!.issues).toHaveLength(1);
  });

  test("optional groups hidden when empty", () => {
    expect(keys([issue({ number: 1, status: "Todo" })])).toEqual(["todo", "in progress", "in review"]);
  });

  test("open issues with status Done go to the Done group, last (#74)", () => {
    const groups = groupByStatus([issue({ number: 1, status: "Done" }), issue({ number: 2, status: "done" })]);
    expect(groups.map((g) => g.key)).toEqual(["todo", "in progress", "in review", "done"]);
    expect(groups.at(-1)!.issues.map((i) => i.number)).toEqual([1, 2]);
  });

  test("null status goes to No status", () => {
    const groups = groupByStatus([issue({ number: 7, status: null })]);
    expect(groups[0]).toMatchObject({ key: "no-status", name: "No status" });
    expect(groups[0].issues.map((i) => i.number)).toEqual([7]);
  });

  test("issues keep search order inside a group", () => {
    const groups = groupByStatus([3, 1, 2].map((n) => issue({ number: n, status: "Todo" })));
    expect(groups[0].issues.map((i) => i.number)).toEqual([3, 1, 2]);
  });
});
