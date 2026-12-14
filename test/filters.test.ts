import { describe, expect, it } from "vitest";
import { filterGroups, labelOptions, repoOptions, toggled, toggledRepo } from "../shared/filters";
import type { StatusGroup } from "../shared/issues";
import { repoSections } from "../shared/layout";
import { issue } from "./helpers";

// Ported from the web app's repo-filter.spec.ts, with full "owner/name" repositories: Recado
// searches all of GitHub, so two owners can share a repository name.
const at = (repo: string, number: number, labels: string[] = []) =>
  issue({
    repo,
    number,
    createdAt: new Date(Date.UTC(2026, 10, 1, 0, number)).toISOString(),
    labels: labels.map((name) => ({ name, color: name === "bug" ? "d73a4a" : "0e8a16" })),
  });

const groups: StatusGroup[] = [
  { key: "todo", name: "Todo", issues: [at("octo/a", 1), at("octo/b", 2), at("octo/a", 3)] },
  { key: "in review", name: "In review", issues: [] },
  { key: "in progress", name: "In progress", issues: [at("octo/c", 4), at("octo/a", 5)] },
];

const numbers = (gs: StatusGroup[]) => gs.map((g) => [g.key, g.issues.map((i) => i.number)]);

describe("repository filter", () => {
  it("lists every repository with its open count, plus selected names without issues", () => {
    expect(repoOptions(groups, ["octo/zeta"])).toEqual([
      { repo: "octo/a", name: "a", count: 3, selected: false },
      { repo: "octo/b", name: "b", count: 1, selected: false },
      { repo: "octo/c", name: "c", count: 1, selected: false },
      { repo: "octo/zeta", name: "zeta", count: 0, selected: true },
    ]);
  });

  it("adds the owner only when two shown repositories share a name", () => {
    const shared: StatusGroup[] = [{ key: "todo", name: "Todo", issues: [at("octo/app", 1), at("acme/app", 2), at("octo/web", 3)] }];
    expect(repoOptions(shared, []).map((o) => o.name)).toEqual(["acme/app", "octo/app", "web"]);
    // A selected name with no issues counts as shown.
    expect(repoOptions(groups, ["other/a"]).map((o) => o.name)).toEqual(["octo/a", "other/a", "b", "c"]);
  });

  it("matches a selected repository whatever its case, as GitHub does", () => {
    expect(repoOptions(groups, ["Octo/A"]).filter((o) => o.selected)).toEqual([{ repo: "octo/a", name: "a", count: 3, selected: true }]);
    expect(numbers(filterGroups(groups, ["OCTO/a"], []))).toEqual([
      ["todo", [1, 3]],
      ["in review", []],
      ["in progress", [5]],
    ]);
  });

  it("keeps only the selected repositories in every group", () => {
    expect(numbers(filterGroups(groups, ["octo/a", "octo/c"], []))).toEqual([
      ["todo", [1, 3]],
      ["in review", []],
      ["in progress", [4, 5]],
    ]);
  });

  it("returns the groups untouched with nothing selected", () => {
    expect(filterGroups(groups, [], [])).toBe(groups);
  });

  it("adds a name when off and removes it when on", () => {
    expect(toggled(["a"], "b")).toEqual(["a", "b"]);
    expect(toggled(["a", "b"], "a")).toEqual(["b"]);
    // A repository saved as "Octo/A" is turned off by the chip of "octo/a".
    expect(toggledRepo(["Octo/A", "octo/b"], "octo/a")).toEqual(["octo/b"]);
    expect(toggledRepo(["octo/b"], "octo/a")).toEqual(["octo/b", "octo/a"]);
  });
});

describe("label filter", () => {
  const labelled: StatusGroup[] = [
    { key: "todo", name: "Todo", issues: [at("octo/a", 1, ["bug"]), at("octo/b", 2, ["docs", "bug"]), at("octo/a", 3, ["docs"])] },
    { key: "in progress", name: "In progress", issues: [at("octo/a", 4, ["bug"]), at("octo/b", 5)] },
  ];
  const kept = (gs: StatusGroup[]) => gs.map((g) => g.issues.map((i) => i.number));

  it("keeps issues with any selected label", () => {
    expect(kept(filterGroups(labelled, [], ["bug"]))).toEqual([[1, 2], [4]]);
    expect(kept(filterGroups(labelled, [], ["bug", "docs"]))).toEqual([[1, 2, 3], [4]]);
  });

  it("combines with the repository filter: both must match", () => {
    expect(kept(filterGroups(labelled, ["octo/a"], ["bug"]))).toEqual([[1], [4]]);
    expect(kept(filterGroups(labelled, ["octo/b"], ["docs"]))).toEqual([[2], []]);
  });

  it("lists every label with its colour and open count, plus selected names without issues", () => {
    expect(labelOptions(labelled, ["zeta"])).toEqual([
      { name: "bug", color: "d73a4a", count: 3, selected: false },
      { name: "docs", color: "0e8a16", count: 2, selected: false },
      { name: "zeta", color: null, count: 0, selected: true },
    ]);
  });
});

describe("filtering before the layout", () => {
  // #1 blocks #2 and #3; #3 blocks #4. #1 sits in octo/a, the rest in octo/b.
  const chain: StatusGroup[] = [
    {
      key: "todo",
      name: "Todo",
      issues: [
        at("octo/a", 1),
        { ...at("octo/b", 2, ["bug"]), blocked: true, blockedByCount: 1, blockedBy: [{ repo: "octo/a", number: 1, title: "" }] },
        { ...at("octo/b", 3), blocked: true, blockedByCount: 1, blockedBy: [{ repo: "octo/a", number: 1, title: "" }] },
        { ...at("octo/b", 4, ["bug"]), blocked: true, blockedByCount: 1, blockedBy: [{ repo: "octo/b", number: 3, title: "" }] },
      ],
    },
  ];
  const rows = (gs: StatusGroup[]) =>
    repoSections(gs).flatMap((s) => s.rows.map((r) => ({ n: r.issue.number, unblocks: r.unblocks, start: r.start, other: r.otherBlockers })));

  it("counts unblocks, the start mark and +N over the filtered issues only", () => {
    expect(rows(chain)).toEqual([
      { n: 1, unblocks: 3, start: true, other: 0 },
      { n: 3, unblocks: 1, start: false, other: 1 },
      { n: 4, unblocks: 0, start: false, other: 0 },
      { n: 2, unblocks: 0, start: false, other: 1 },
    ]);
    // Without octo/a, #1 is off the list: #3 becomes the start, its blocker a "+1".
    expect(rows(filterGroups(chain, ["octo/b"], []))).toEqual([
      { n: 3, unblocks: 1, start: false, other: 1 },
      { n: 4, unblocks: 0, start: false, other: 0 },
      { n: 2, unblocks: 0, start: false, other: 1 },
    ]);
    expect(rows(filterGroups(chain, [], ["bug"]))).toEqual([
      { n: 4, unblocks: 0, start: false, other: 1 },
      { n: 2, unblocks: 0, start: false, other: 1 },
    ]);
  });
});
