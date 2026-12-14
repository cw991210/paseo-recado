// Ported from the issue-board web app's dependency-layout.spec.ts and list-view.spec.ts, so the
// Recado list lays out the same issues the same way as the web list view.
import { describe, expect, test } from "vitest";
import type { Issue, StatusGroup } from "../shared/issues";
import { DIVIDER_WIDTH, MAX_DEPTH, MIN_DETAIL_WIDTH, MIN_LIST_WIDTH, clampListWidth, issueKey, layoutLane, refNumber, repoSections, subIssueText, treeLines, unblockCounts } from "../shared/layout";
import { issue as makeIssue } from "./helpers";

const REPO = "octo-org/app";

/** A creation time `minute` minutes into a fixed day; later is newer. */
function at(minute: number): string {
  return new Date(Date.UTC(2026, 10, 1, 0, minute)).toISOString();
}

/**
 * An issue blocked by the given issue numbers in the same repository. Unless given, its creation
 * time grows with its number, as on GitHub, so newest first is the highest number first.
 */
function card(number: number, blockers: number[] = [], created = at(number), repo = REPO): Issue {
  return makeIssue({
    repo,
    number,
    createdAt: created,
    blocked: blockers.length > 0,
    blockedBy: blockers.map((n) => ({ repo, number: n, title: `Issue ${n}` })),
    blockedByCount: blockers.length,
  });
}

/** One lane: layoutLane plus the counts the list adds over the same issues. */
function lane(issues: Issue[]) {
  const counts = unblockCounts(issues);
  return layoutLane(issues).map((item) => ({
    ...item,
    unblocks: counts.unblocks.get(item.key) ?? 0,
    start: item.key === counts.start,
  }));
}

const numbers = (items: { issue: Issue }[]) => items.map((item) => item.issue.number);

describe("dependency layout", () => {
  test("orders a lane without links newest created first", () => {
    const items = lane([card(1), card(3), card(2)]);
    expect(numbers(items)).toEqual([3, 2, 1]);
    expect(items.every((item) => item.depth === 0 && !item.groupStart && !item.start)).toBe(true);
  });

  test("orders unlinked issues newest created first across repositories, not by number", () => {
    const items = lane([card(9, [], at(10), "octo-org/a"), card(1, [], at(50), "octo-org/b"), card(2, [], at(30), "octo-org/a")]);
    expect(items.map((item) => item.key)).toEqual(["octo-org/b#1", "octo-org/a#2", "octo-org/a#9"]);
  });

  test("breaks a tie in creation time by repository, then the higher number", () => {
    const same = at(5);
    const items = lane([card(9, [], same, "octo-org/b"), card(2, [], same, "octo-org/a"), card(4, [], same, "octo-org/a")]);
    expect(items.map((item) => item.key)).toEqual(["octo-org/a#4", "octo-org/a#2", "octo-org/b#9"]);
  });

  test("orders the roots of a group newest first", () => {
    // 5 and 3 each block only 9. 9 hangs from 5, the blocker GitHub lists first.
    expect(numbers(lane([card(9, [5, 3]), card(5), card(3)]))).toEqual([5, 9, 3]);
  });

  test("orders sibling issues under one blocker newest first, whatever they unblock", () => {
    // 7 unblocks 8; 9 unblocks nothing. Both wait on 5.
    expect(numbers(lane([card(7, [5]), card(8, [7]), card(9, [5]), card(5)]))).toEqual([5, 9, 7, 8]);
  });

  test("hangs an issue from its newest blocker on a tie, whatever order the server sends", () => {
    for (const issues of [
      [card(1), card(2), card(3, [1, 2])],
      [card(2), card(1), card(3, [2, 1])],
    ]) {
      const items = lane(issues);
      expect(numbers(items)).toEqual([2, 3, 1]);
      expect(items[1].parent).toBe(issueKey({ repo: REPO, number: 2 }));
    }
  });

  test("places a group where its top issue is created, among the unlinked issues", () => {
    const items = lane([card(10), card(40, [20]), card(30), card(20)]);
    expect(numbers(items)).toEqual([30, 20, 40, 10]);
    expect(items.map((item) => item.groupStart)).toEqual([false, true, false, true]);
  });

  test("puts each issue under its deepest blocker, indented by depth", () => {
    const items = lane([card(9), card(20, [18, 19]), card(19, [18]), card(18), card(7)]);
    expect(numbers(items)).toEqual([18, 19, 20, 9, 7]);
    expect(items.map((item) => item.depth)).toEqual([0, 1, 2, 0, 0]);
    const twenty = items.find((item) => item.issue.number === 20)!;
    expect(twenty.parent).toBe(issueKey({ repo: REPO, number: 19 }));
    expect(twenty.otherBlockers).toBe(1);
    expect(twenty.blockers).toEqual([18, 19].map((n) => issueKey({ repo: REPO, number: n })));
    expect(items.map((item) => item.groupStart)).toEqual([true, false, false, true, false]);
  });

  test("keeps everything under an issue right below it, the newest branch first", () => {
    const items = lane([card(4, [1]), card(3, [2]), card(2, [1]), card(1)]);
    expect(numbers(items)).toEqual([1, 4, 2, 3]);
    expect(items.map((item) => item.depth)).toEqual([0, 1, 1, 2]);
  });

  test("keeps a long chain in one line, the newest root of the group first", () => {
    const items = lane([
      card(108, [19, 106, 107]),
      card(107, [105, 106]),
      card(106, [20, 105]),
      card(105),
      card(20, [18, 19]),
      card(19, [18]),
      card(18),
    ]);
    expect(numbers(items)).toEqual([105, 18, 19, 20, 106, 107, 108]);
    expect(items.map((item) => item.depth)).toEqual([0, 0, 1, 2, 3, 4, 5]);
    expect(items.map((item) => item.parent?.split("#")[1] ?? null)).toEqual([null, null, "18", "19", "20", "106", "107"]);
  });

  test("puts the newer group on top, not the one that unblocks the most", () => {
    const items = lane([card(11), card(12, [11]), card(13, [11]), card(31), card(32, [31])]);
    expect(numbers(items)).toEqual([31, 32, 11, 13, 12]);
    expect(items.map((item) => item.groupStart)).toEqual([true, false, true, false, false]);
  });

  test("counts what each issue unblocks down its chains and marks the unblocked issue that unblocks the most", () => {
    const items = lane([card(1), card(2, [1]), card(3, [2]), card(5), card(6, [5])]);
    const byNumber = new Map(items.map((item) => [item.issue.number, item]));
    expect(byNumber.get(1)!.unblocks).toBe(2);
    expect(byNumber.get(2)!.unblocks).toBe(1);
    expect(byNumber.get(3)!.unblocks).toBe(0);
    expect(byNumber.get(5)!.unblocks).toBe(1);
    expect(items.filter((item) => item.start).map((item) => item.issue.number)).toEqual([1]);
  });

  test("keeps the start mark on the issue that unblocks the most, wherever it sits", () => {
    const items = lane([card(1), card(2, [1]), card(3, [1]), card(10)]);
    expect(numbers(items)).toEqual([10, 1, 3, 2]);
    expect(items.filter((item) => item.start).map((item) => item.issue.number)).toEqual([1]);
  });

  test("gives the start mark to the newest issue on a tie, whatever order the server sends", () => {
    const items = lane([card(1), card(2, [1]), card(3), card(4, [3])]);
    expect(numbers(items)).toEqual([3, 4, 1, 2]);
    expect(items.filter((item) => item.start).map((item) => item.issue.number)).toEqual([3]);
  });

  test("marks no start issue when nothing blocks anything", () => {
    expect(lane([card(1), card(2)]).some((item) => item.start)).toBe(false);
  });

  test("caps the indent", () => {
    const chain = [card(1), ...[2, 3, 4, 5, 6, 7, 8, 9].map((n) => card(n, [n - 1]))];
    expect(Math.max(...lane(chain).map((item) => item.depth))).toBe(MAX_DEPTH);
  });

  test("survives a blocking cycle and starts the issue cut loose at the left edge", () => {
    // 1 -> 2 -> 3 -> 1, and 3 blocks 4.
    const items = lane([card(1, [3]), card(2, [1]), card(3, [2]), card(4, [3])]);
    expect(numbers(items).sort()).toEqual([1, 2, 3, 4]);
    for (const item of items) expect(item.depth === 0).toBe(item.parent === null);
  });

  test("past the indent cap draws a line only into the issue right under its parent", () => {
    const chain = [card(1), ...[2, 3, 4, 5, 6, 7].map((n) => card(n, [n - 1]))];
    const items = lane([...chain, card(8, [7]), card(9, [7])]);
    const byNumber = new Map(items.map((item) => [item.issue.number, item]));
    const linked = [8, 9].filter((n) => byNumber.get(n)!.parent !== null);
    expect(linked.length).toBe(1);
    const cut = [8, 9].find((n) => !linked.includes(n))!;
    expect(byNumber.get(cut)).toMatchObject({ parent: null, otherBlockers: 1, depth: MAX_DEPTH });
    expect(numbers(items).indexOf(linked[0])).toBe(numbers(items).indexOf(7) + 1);
  });

  test("counts blockers GitHub did not list or that are off the list", () => {
    const partial = { ...card(2, [1]), blockedByCount: 3 };
    const offList = card(3, [77]);
    const items = lane([card(1), partial, offList]);
    expect(items.find((i) => i.issue.number === 2)).toMatchObject({ otherBlockers: 2 });
    expect(items.find((i) => i.issue.number === 3)).toMatchObject({ parent: null, otherBlockers: 1 });
  });

  test("draws nothing into an issue that GitHub does not report as blocked", () => {
    const stale = { ...card(2, [1]), blocked: false, blockedByCount: 0 };
    const items = lane([card(1), stale]);
    expect(items.every((item) => item.parent === null && item.unblocks === 0)).toBe(true);
  });

  test("matches blockers in other repositories by owner, name and number", () => {
    const other = card(1, [], at(1), "octo-org/other");
    const blocked = { ...card(2), blocked: true, blockedByCount: 1, blockedBy: [{ repo: "octo-org/other", number: 1, title: "x" }] };
    expect(lane([blocked, other]).map((item) => item.key)).toEqual(["octo-org/other#1", "octo-org/app#2"]);
  });
});

/** An issue in `octo-org/{repo}` whose creation time grows with its number, as on GitHub. */
function inRepo(repo: string, number: number, blockers: (number | string)[] = []): Issue {
  const refs = blockers.map((b) => {
    const [r, n] = typeof b === "number" ? [repo, b] : b.split("#");
    return { repo: `octo-org/${r}`, number: Number(n), title: `${r} ${n}` };
  });
  return makeIssue({
    repo: `octo-org/${repo}`,
    number,
    title: `${repo} ${number}`,
    createdAt: at(number),
    blocked: refs.length > 0,
    blockedBy: refs,
    blockedByCount: refs.length,
  });
}

const group = (key: string, name: string, issues: Issue[]): StatusGroup => ({ key, name, issues });

const shape = (rows: { issue: Issue; depth: number; parent: string | null; otherBlockers: number }[]) =>
  rows.map((r) => [r.issue.number, r.depth, r.parent?.split("#")[1] ?? null, r.otherBlockers]);

describe("repoSections", () => {
  const groups = [
    group("no-status", "No status", [inRepo("b", 9)]),
    group("todo", "Todo", [inRepo("b", 7), inRepo("a", 3), inRepo("b", 2)]),
    group("in progress", "In progress", [inRepo("b", 5)]),
    group("in review", "In review", []),
  ];

  test("makes one section per repository, by name", () => {
    expect(repoSections(groups).map((s) => s.name)).toEqual(["a", "b"]);
    expect(repoSections(groups).map((s) => s.repo)).toEqual(["octo-org/a", "octo-org/b"]);
  });

  test("orders rows newest created first, whatever their status", () => {
    const b = repoSections(groups).find((s) => s.name === "b")!;
    expect(b.rows.map((r) => r.issue.number)).toEqual([9, 7, 5, 2]);
    expect(b.rows.map((r) => r.statusKey)).toEqual(["no-status", "todo", "in progress", "todo"]);
    expect(b.rows[2].statusName).toBe("In progress");
  });

  test("orders by creation time, not by number", () => {
    const late = { ...inRepo("a", 1), createdAt: "2026-12-01T00:00:00.000Z" };
    const [a] = repoSections([group("todo", "Todo", [inRepo("a", 3), late])]);
    expect(a.rows.map((r) => r.issue.number)).toEqual([1, 3]);
  });

  test("counts open issues and the status mix, skipping statuses without issues", () => {
    const [a, b] = repoSections(groups);
    expect(b.open).toBe(4);
    expect(b.mix).toEqual([
      { key: "no-status", name: "No status", count: 1 },
      { key: "todo", name: "Todo", count: 2 },
      { key: "in progress", name: "In progress", count: 1 },
    ]);
    expect(a.open).toBe(1);
  });

  test("gives no sections for a list without issues", () => {
    expect(repoSections([group("todo", "Todo", [])])).toEqual([]);
  });

  test("keeps two owners' repositories with one name apart, and names their owners", () => {
    const mine = makeIssue({ repo: "octo-org/app", number: 1 });
    const theirs = makeIssue({ repo: "acme/app", number: 2 });
    const other = makeIssue({ repo: "octo-org/tools", number: 3 });
    const sections = repoSections([group("todo", "Todo", [mine, theirs, other])]);
    expect(sections.map((s) => [s.repo, s.name])).toEqual([
      ["acme/app", "acme/app"],
      ["octo-org/app", "octo-org/app"],
      ["octo-org/tools", "tools"],
    ]);
  });

  test("indents a chain under the blocker it hangs from, the group in its top row's place", () => {
    const [a] = repoSections([group("todo", "Todo", [inRepo("a", 1), inRepo("a", 2, [1]), inRepo("a", 3, [2]), inRepo("a", 5)])]);
    expect(shape(a.rows)).toEqual([
      [5, 0, null, 0],
      [1, 0, null, 0],
      [2, 1, "1", 0],
      [3, 2, "2", 0],
    ]);
    expect(a.rows[2].key).toBe("octo-org/a#2");
  });

  test("links rows across statuses, since the list mixes them", () => {
    const [a] = repoSections([group("todo", "Todo", [inRepo("a", 4, [2])]), group("in progress", "In progress", [inRepo("a", 2)])]);
    expect(shape(a.rows)).toEqual([
      [2, 0, null, 0],
      [4, 1, "2", 0],
    ]);
    expect(a.rows.map((r) => r.statusKey)).toEqual(["in progress", "todo"]);
  });

  test("keeps a row blocked from another repository in its own place, counted by the lock, and keeps the start mark list-wide", () => {
    const sections = repoSections([group("todo", "Todo", [inRepo("a", 1), inRepo("b", 2, ["a#1"])])]);
    const b = sections.find((s) => s.name === "b")!;
    expect(shape(b.rows)).toEqual([[2, 0, null, 1]]);
    const a = sections.find((s) => s.name === "a")!;
    expect(a.rows[0]).toMatchObject({ unblocks: 1, start: true });
  });

  test("hangs a row with two blockers from the newest one and counts the other", () => {
    const [a] = repoSections([group("todo", "Todo", [inRepo("a", 1), inRepo("a", 2), inRepo("a", 3, [1, 2])])]);
    expect(shape(a.rows)).toEqual([
      [2, 0, null, 0],
      [3, 1, "2", 1],
      [1, 0, null, 0],
    ]);
  });

  test("caps the indent at MAX_DEPTH, as on the board", () => {
    const chain = [inRepo("a", 1), ...[2, 3, 4, 5, 6, 7, 8, 9].map((n) => inRepo("a", n, [n - 1]))];
    const [a] = repoSections([group("todo", "Todo", chain)]);
    expect(Math.max(...a.rows.map((r) => r.depth))).toBe(MAX_DEPTH);
  });

  test("does not indent a row whose blockers are all closed", () => {
    // GitHub's open count is 0 although a closed blocker is still linked.
    const stale = { ...inRepo("a", 2, [1]), blocked: false, blockedByCount: 0 };
    const [a] = repoSections([group("todo", "Todo", [inRepo("a", 1), stale])]);
    expect(shape(a.rows)).toEqual([
      [2, 0, null, 0],
      [1, 0, null, 0],
    ]);
  });

  test("marks the first row of a dependency group and the unlinked row after one", () => {
    const [a] = repoSections([group("todo", "Todo", [inRepo("a", 1), inRepo("a", 2, [1]), inRepo("a", 0)])]);
    expect(a.rows.map((r) => [r.issue.number, r.groupStart])).toEqual([
      [1, true],
      [2, false],
      [0, true],
    ]);
  });
});

describe("treeLines", () => {
  const row = (key: string, depth: number, parent: string | null = null) => ({ key, depth, parent });

  test("draws a line down from a blocker, through the rows between, into the row hanging from it", () => {
    // 1 blocks 2 and 4; 2 blocks 3. Rows: 1, 4, 2, 3.
    const lines = treeLines([row("1", 0), row("4", 1, "1"), row("2", 1, "1"), row("3", 2, "2")]);
    expect(lines).toEqual([
      [{ column: 0, kind: "down" }],
      [
        { column: 0, kind: "into", to: 1 },
        { column: 0, kind: "through" },
      ],
      [
        { column: 0, kind: "into", to: 1 },
        { column: 1, kind: "down" },
      ],
      [{ column: 1, kind: "into", to: 2 }],
    ]);
  });

  test("runs a line past rows of other branches", () => {
    // 1 blocks 2 and 5; 2 blocks 3: the line from 1 to 5 passes rows 2 and 3.
    const lines = treeLines([row("1", 0), row("2", 1, "1"), row("3", 2, "2"), row("5", 1, "1")]);
    expect(lines[2]).toContainEqual({ column: 0, kind: "through" });
    expect(lines[3]).toEqual([{ column: 0, kind: "into", to: 1 }]);
  });

  test("draws nothing for a parent that is not among the rows", () => {
    expect(treeLines([row("1", 0, "elsewhere")])).toEqual([[]]);
  });
});

describe("clampListWidth", () => {
  test("keeps the list and the issue page at least their minimum width", () => {
    expect(clampListWidth(900, 1280)).toBe(1280 - DIVIDER_WIDTH - MIN_DETAIL_WIDTH);
    expect(clampListWidth(100, 1280)).toBe(MIN_LIST_WIDTH);
    expect(clampListWidth(500.4, 1280)).toBe(500);
  });

  test("rounds the most the list may take down, so a fractional window never squeezes the issue page", () => {
    expect(clampListWidth(900, 1280.5)).toBe(859);
  });

  test("gives the list its minimum when the window is too narrow for both", () => {
    expect(clampListWidth(500, MIN_LIST_WIDTH + MIN_DETAIL_WIDTH - 50)).toBe(MIN_LIST_WIDTH);
  });
});

describe("repoSections ordering across statuses", () => {
  test("lays out a section newest created first whatever status group an issue comes in, as the web list", () => {
    // An older Todo #1 and a newer In progress #2 block each other (a cycle across statuses).
    const one = inRepo("a", 1, [2]);
    const two = inRepo("a", 2, [1]);
    const [a] = repoSections([group("todo", "Todo", [one]), group("in progress", "In progress", [two])]);
    const [b] = repoSections([group("in progress", "In progress", [two]), group("todo", "Todo", [one])]);
    expect(a.rows.map((r) => r.issue.number)).toEqual(b.rows.map((r) => r.issue.number));
    expect(shape(a.rows)).toEqual(shape(b.rows));
  });
});

/** An issue under the parent issue `parent` of the same repository, or "repo#number". */
function childOf(issue: Issue, parent: number | string): Issue {
  const [r, n] = typeof parent === "number" ? [issue.repo, parent] : parent.split("#");
  const repo = r.includes("/") ? r : `octo-org/${r}`;
  return { ...issue, parent: { repo, number: Number(n), title: `Parent ${n}` } };
}

const groupShape = (section: { groups: { parent: { number: number } | null; heading: boolean; rows: { issue: Issue }[] }[] }) =>
  section.groups.map((g) => [g.parent?.number ?? null, g.heading, g.rows.map((r) => r.issue.number)]);

// Ported from the web app's list-view.spec.ts "repoSections parent groups (#39)". Its Done case
// waits for Recado's Done fold (#74).
describe("repoSections parent groups", () => {
  test('groups rows under their parent, groups by their newest row, "No parent" last', () => {
    const [a] = repoSections([
      group("todo", "Todo", [inRepo("a", 9), childOf(inRepo("a", 3), 1), childOf(inRepo("a", 7), 2), childOf(inRepo("a", 5), 1), inRepo("a", 4)]),
    ]);
    // 9 is the newest row, yet rows without a parent come last; parent 2's newest row (7) beats
    // parent 1's (5).
    expect(groupShape(a)).toEqual([
      [2, true, [7]],
      [1, true, [5, 3]],
      [null, true, [9, 4]],
    ]);
    expect(a.groups[1].parent).toEqual({ repo: "octo-org/a", number: 1, title: "Parent 1" });
    // `rows` is every row in the order shown, group by group.
    expect(a.rows.map((r) => r.issue.number)).toEqual([7, 5, 3, 9, 4]);
    expect(a.open).toBe(5);
  });

  test("gives a section where no row has a parent one group without a heading", () => {
    const [a] = repoSections([group("todo", "Todo", [inRepo("a", 2), inRepo("a", 1)])]);
    expect(groupShape(a)).toEqual([[null, false, [2, 1]]]);
  });

  test('leaves out the "No parent" group when every row has a parent', () => {
    const [a] = repoSections([group("todo", "Todo", [childOf(inRepo("a", 2), 1), childOf(inRepo("a", 3), 1)])]);
    expect(groupShape(a)).toEqual([[1, true, [3, 2]]]);
  });

  test("tells apart parents with the same number in different repositories", () => {
    const [a] = repoSections([group("todo", "Todo", [childOf(inRepo("a", 3), 1), childOf(inRepo("a", 2), "b#1")])]);
    expect(a.groups.map((g) => g.parent?.repo)).toEqual(["octo-org/a", "octo-org/b"]);
  });

  test("keeps a chain together inside its group", () => {
    const [a] = repoSections([
      group("todo", "Todo", [childOf(inRepo("a", 1), 9), childOf(inRepo("a", 2, [1]), 9), childOf(inRepo("a", 5), 9)]),
    ]);
    expect(shape(a.groups[0].rows)).toEqual([
      [5, 0, null, 0],
      [1, 0, null, 0],
      [2, 1, "1", 0],
    ]);
  });

  test("leaves a row whose blocker is in another group in its place, counted by the lock", () => {
    const [a] = repoSections([
      group("todo", "Todo", [childOf(inRepo("a", 1), 8), childOf(inRepo("a", 3, [1]), 9), childOf(inRepo("a", 2), 9)]),
    ]);
    expect(groupShape(a)).toEqual([
      [9, true, [3, 2]],
      [8, true, [1]],
    ]);
    expect(shape(a.groups[0].rows)).toEqual([
      [3, 0, null, 1],
      [2, 0, null, 0],
    ]);
  });

  test("keeps unblock counts and the start mark across groups", () => {
    // 1 blocks 3 from another group: the line is not drawn, the count still is.
    const [a] = repoSections([group("todo", "Todo", [childOf(inRepo("a", 1), 8), childOf(inRepo("a", 3, [1]), 9)])]);
    const one = a.rows.find((r) => r.issue.number === 1)!;
    expect(one).toMatchObject({ unblocks: 1, start: true });
  });

  test("makes one tree across statuses inside a group", () => {
    const [a] = repoSections([group("todo", "Todo", [childOf(inRepo("a", 3, [2]), 9)]), group("in progress", "In progress", [childOf(inRepo("a", 2), 9)])]);
    expect(groupShape(a)).toEqual([[9, true, [2, 3]]]);
    expect(shape(a.groups[0].rows)).toEqual([
      [2, 0, null, 0],
      [3, 1, "2", 0],
    ]);
    expect(a.groups[0].rows.map((r) => r.statusKey)).toEqual(["in progress", "todo"]);
  });

  test("draws tree lines inside a group only", () => {
    const [a] = repoSections([
      group("todo", "Todo", [childOf(inRepo("a", 1), 9), childOf(inRepo("a", 2, [1]), 9), childOf(inRepo("a", 4, [1]), 8)]),
    ]);
    const lines = a.groups.map((g) => treeLines(g.rows));
    expect(groupShape(a)).toEqual([
      [8, true, [4]],
      [9, true, [1, 2]],
    ]);
    expect(lines[0]).toEqual([[]]);
    expect(lines[1]).toEqual([[{ column: 0, kind: "down" }], [{ column: 0, kind: "into", to: 1 }]]);
  });
});

describe("refNumber", () => {
  const ref = (repo: string, number: number) => ({ repo, number, title: "t" });
  test('is "#3" in the same repository', () => expect(refNumber(ref("octo-org/a", 3), "octo-org/a")).toBe("#3"));
  test("names another repository of the same owner by its name", () => expect(refNumber(ref("octo-org/b", 3), "octo-org/a")).toBe("b #3"));
  test("names another owner's repository in full", () => expect(refNumber(ref("acme/b", 3), "octo-org/a")).toBe("acme/b #3"));
});

describe("subIssueText", () => {
  test("reads the progress out", () => expect(subIssueText({ completed: 2, total: 4 })).toBe("2 of 4 sub-issues done"));
});
