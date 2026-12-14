// The list's layout, ported from the issue-board web app (dependency-layout.ts, list-view.ts,
// card-order.ts) so the same issues land in the same order and tree as in its list view.
import { DONE_KEY, type Issue, type IssueRef, type StatusGroup } from "./issues";

/** How far a row can be indented under its blockers. */
export const MAX_DEPTH = 6;

/** "owner/name#number", the same for an issue and for a reference to it. */
export function issueKey(ref: { repo: string; number: number }): string {
  return `${ref.repo}#${ref.number}`;
}

/**
 * Newest created first, like GitHub. Equal times (GitHub keeps whole seconds) go by repository,
 * then the higher number, so the order never depends on the server's.
 */
export function newestFirst(a: Issue, b: Issue): number {
  return Date.parse(b.createdAt) - Date.parse(a.createdAt) || a.repo.localeCompare(b.repo) || b.number - a.number;
}

/** An issue placed in a dependency tree. */
export type Placed = {
  issue: Issue;
  key: string;
  /** Indent level in the tree, capped at MAX_DEPTH. */
  depth: number;
  /** The blocker this issue hangs from, with a line drawn into it; null when there is none. */
  parent: string | null;
  /** Every open blocker of this issue among the laid-out issues, the parent included. */
  blockers: string[];
  /** Open blockers not drawn as a line: not the parent, elsewhere, or off the list. */
  otherBlockers: number;
  /** First issue of a dependency group, or the first unlinked issue right after one. */
  groupStart: boolean;
};

/**
 * One run of issues laid out as a dependency tree, newest created first. Only blockers among
 * `issues` move an issue; any other open blocker is left to the lock (`otherBlockers`).
 */
export function layoutLane(issues: Issue[]): Placed[] {
  const keys = issues.map(issueKey);
  const index = new Map(keys.map((key, i) => [key, i]));
  const blockersOf = new Map(
    issues.map((issue, i) => [
      keys[i],
      issue.blocked ? [...new Set(issue.blockedBy.map(issueKey))].filter((key) => index.has(key) && key !== keys[i]) : [],
    ]),
  );

  // Longest chain of blockers above each issue; a blocking cycle in GitHub's data stops the count.
  const depth = new Map<string, number>();
  const depthOf = (key: string, path = new Set<string>()): number => {
    if (depth.has(key)) return depth.get(key)!;
    if (path.has(key)) return 0;
    path.add(key);
    const blockers = blockersOf.get(key)!;
    const d = blockers.length ? 1 + Math.max(...blockers.map((b) => depthOf(b, path))) : 0;
    path.delete(key);
    depth.set(key, d);
    return d;
  };
  keys.forEach((key) => depthOf(key));

  const issueOf = (key: string) => issues[index.get(key)!];
  const newest = (a: string, b: string) => newestFirst(issueOf(a), issueOf(b));

  // Each issue hangs from its deepest blocker (the newest one on a tie).
  const parent = new Map<string, string | null>();
  const children = new Map<string, string[]>();
  for (const key of keys) {
    const blockers = [...blockersOf.get(key)!].sort((a, b) => depth.get(b)! - depth.get(a)! || newest(a, b));
    const p = blockers.find((b) => depth.get(b)! < depth.get(key)!) ?? null;
    parent.set(key, p);
    if (p) children.set(p, [...(children.get(p) ?? []), key]);
  }

  // Shown depth follows the tree: a parent's depth plus one, a root at 0. Without cycles this is
  // the longest chain; with one, an issue cut loose from it still starts at the left edge.
  const level = new Map<string, number>();
  const levelOf = (key: string): number => {
    if (!level.has(key)) {
      const p = parent.get(key);
      level.set(key, p ? levelOf(p) + 1 : 0);
    }
    return level.get(key)!;
  };

  // Groups are the connected parts, counting every blocking link.
  const root = new Map(keys.map((key) => [key, key]));
  const find = (key: string): string => {
    const up = root.get(key)!;
    return up === key ? key : find(up);
  };
  for (const [key, blockers] of blockersOf) for (const b of blockers) root.set(find(b), find(key));
  const groups = new Map<string, string[]>();
  for (const key of keys) groups.set(find(key), [...(groups.get(find(key)) ?? []), key]);

  // Each group becomes one run, depth-first from its roots, so everything under an issue sits
  // right below it. An issue with no links is a run of one.
  const runs = [...groups.values()].map((group) => {
    if (group.length === 1) return group;
    const run: string[] = [];
    const seen = new Set<string>();
    const visit = (key: string) => {
      if (seen.has(key)) return;
      seen.add(key);
      run.push(key);
      [...(children.get(key) ?? [])].sort(newest).forEach(visit);
    };
    group.filter((key) => !parent.get(key)).sort(newest).forEach(visit);
    // Left over only by a cycle.
    group.filter((key) => !seen.has(key)).sort(newest).forEach(visit);
    return run;
  });
  // A group goes where its top issue's creation time puts it among the unlinked issues.
  runs.sort((a, b) => newest(a[0], b[0]));

  const placed: Placed[] = [];
  runs.forEach((run, r) => {
    run.forEach((key, i) => {
      const issue = issueOf(key);
      const p = parent.get(key)!;
      placed.push({
        issue,
        key,
        depth: Math.min(levelOf(key), MAX_DEPTH),
        parent: p,
        blockers: blockersOf.get(key)!,
        otherBlockers: Math.max(0, issue.blockedByCount - (p ? 1 : 0)),
        groupStart: i === 0 && (run.length > 1 || (runs[r - 1]?.length ?? 0) > 1),
      });
    });
  });

  // Past the indent cap an issue is no further right than its parent, so its line could only run
  // straight down. That is drawn only when nothing sits between them; otherwise the lock counts it.
  placed.forEach((item, i) => {
    if (item.parent && levelOf(item.key) > MAX_DEPTH && placed[i - 1]?.key !== item.parent) {
      item.parent = null;
      item.otherBlockers += 1;
    }
  });
  return placed;
}

/**
 * How many of `issues` wait on each one, directly or down a chain, and the one unblocked issue
 * that unblocks the most (the newest on a tie): where to start. As on the web board.
 */
export function unblockCounts(issues: Issue[]): { unblocks: Map<string, number>; start: string | null } {
  const byKey = new Map(issues.map((issue) => [issueKey(issue), issue]));
  // Edges only between listed issues: blocker key -> keys of the issues it blocks.
  const blocks = new Map<string, string[]>();
  for (const [key, issue] of byKey) {
    // An issue counts as blocked only when GitHub's summary says so, as the lock does.
    if (!issue.blocked) continue;
    for (const blocker of new Set(issue.blockedBy.map(issueKey))) {
      if (blocker !== key && byKey.has(blocker)) blocks.set(blocker, [...(blocks.get(blocker) ?? []), key]);
    }
  }
  const unblocks = new Map<string, number>();
  for (const key of byKey.keys()) unblocks.set(key, reachable(key, blocks).size);

  let start: string | null = null;
  let best = 0;
  for (const [key, issue] of byKey) {
    const count = issue.blocked ? 0 : unblocks.get(key)!;
    const newer = start !== null && newestFirst(issue, byKey.get(start)!) < 0;
    if (count > best || (count > 0 && count === best && newer)) [start, best] = [key, count];
  }
  return { unblocks, start };
}

function reachable(key: string, blocks: Map<string, string[]>): Set<string> {
  const seen = new Set<string>();
  const stack = [...(blocks.get(key) ?? [])];
  while (stack.length) {
    const next = stack.pop()!;
    if (next === key || seen.has(next)) continue;
    seen.add(next);
    stack.push(...(blocks.get(next) ?? []));
  }
  return seen;
}

/** One line of the list: an issue, its status, and its place in the repository's tree. */
export type ListRow = Placed & {
  statusKey: string;
  statusName: string;
  /** How many listed issues finishing this one unblocks, directly or down a chain. */
  unblocks: number;
  /** The unblocked issue that unblocks the most: where to start. */
  start: boolean;
};

/** How many of a repository's issues have one status. */
export type StatusCount = { key: string; name: string; count: number };

/** A section's rows that share a parent issue, under one heading. */
export type ParentGroup = {
  /** The parent issue; null for the rows without one. */
  parent: IssueRef | null;
  /**
   * Whether the group shows its heading: always for a parent, and for the "No parent" group only
   * when the section also has parent groups.
   */
  heading: boolean;
  /** The group's rows as one dependency tree across statuses, newest created first. */
  rows: ListRow[];
};

/** One repository of the list. */
export type RepoSection = {
  /** "owner/name". */
  repo: string;
  /** The name without its owner, or "owner/name" when another section has the same name. */
  name: string;
  /** The rows by parent issue: groups by their newest row, "No parent" last. */
  groups: ParentGroup[];
  /** Every row of `groups`, in the order shown. */
  rows: ListRow[];
  open: number;
  /** Done issues, newest closed first, flat and apart from the tree: behind one folded line. */
  done: Issue[];
  /** Issues per status, in the groups' order, Done last; statuses without issues are left out. */
  mix: StatusCount[];
};

const shortName = (repo: string) => repo.slice(repo.indexOf("/") + 1);
const owner = (repo: string) => repo.slice(0, repo.indexOf("/"));

/**
 * The issues as one section per repository, by name. A section's open rows, whatever their status,
 * are grouped by parent issue, and each group forms one dependency tree. A blocker in another
 * group, another repository, in Done or off the list leaves the row in its place, counted by the
 * lock. Unblock counts and the start mark cover every open issue given. Done issues keep their
 * order (newest closed first) apart from the tree; a repository with only Done issues still has a
 * section, as in the web list.
 */
export function repoSections(allGroups: StatusGroup[]): RepoSection[] {
  const groups = allGroups.filter((g) => g.key !== DONE_KEY);
  const doneGroup = allGroups.find((g) => g.key === DONE_KEY);
  const done = doneGroup?.issues ?? [];
  const status = new Map<Issue, StatusGroup>();
  for (const group of groups) for (const issue of group.issues) status.set(issue, group);
  const all = groups.flatMap((g) => g.issues);
  const counts = unblockCounts(all);
  const toRows = (issues: Issue[]): ListRow[] =>
    layoutLane(issues).map((item) => ({
      ...item,
      statusKey: status.get(item.issue)!.key,
      statusName: status.get(item.issue)!.name,
      unblocks: counts.unblocks.get(item.key) ?? 0,
      start: item.key === counts.start,
    }));

  // Newest created first before the tree is built, as the web list does: inside a blocking cycle
  // the input order decides, and it must not be the status groups' order.
  const byRepo = new Map<string, Issue[]>();
  for (const issue of [...all].sort(newestFirst)) byRepo.set(issue.repo, [...(byRepo.get(issue.repo) ?? []), issue]);
  for (const issue of done) if (!byRepo.has(issue.repo)) byRepo.set(issue.repo, []);
  const names = new Map<string, number>();
  for (const repo of byRepo.keys()) names.set(shortName(repo), (names.get(shortName(repo)) ?? 0) + 1);

  return [...byRepo]
    .sort(([a], [b]) => shortName(a).localeCompare(shortName(b)) || a.localeCompare(b))
    .map(([repo, issues]) => {
      const parents = issues.length ? parentGroups(issues, toRows) : [];
      const doneHere = done.filter((i) => i.repo === repo);
      return {
        repo,
        name: names.get(shortName(repo))! > 1 ? repo : shortName(repo),
        groups: parents,
        rows: parents.flatMap((g) => g.rows),
        open: issues.length,
        done: doneHere,
        mix: [
          ...groups.map((g) => ({ key: g.key, name: g.name, count: issues.filter((i) => status.get(i) === g).length })),
          { key: DONE_KEY, name: doneGroup?.name ?? "Done", count: doneHere.length },
        ].filter((s) => s.count > 0),
      };
    });
}

/**
 * Issues (newest created first) by parent issue. Groups go by their newest issue, the issues
 * without a parent last; that group has a heading only when there are parent groups to tell it from.
 */
function parentGroups(issues: Issue[], toRows: (issues: Issue[]) => ListRow[]): ParentGroup[] {
  const byParent = new Map<string, Issue[]>();
  for (const issue of issues) {
    const key = issue.parent ? issueKey(issue.parent) : "";
    byParent.set(key, [...(byParent.get(key) ?? []), issue]);
  }
  const out = [...byParent]
    .sort(([a, ia], [b, ib]) => Number(a === "") - Number(b === "") || newestFirst(ia[0], ib[0]))
    .map(([, list]) => ({ parent: list[0].parent, heading: true, rows: toRows(list) }));
  if (out.length === 1 && !out[0].parent) out[0].heading = false;
  return out;
}

/** "#3"; "app #3" in another repository; "acme/app #3" under another owner. As the web app. */
export function refNumber(ref: { repo: string; number: number }, repo: string): string {
  if (ref.repo === repo) return `#${ref.number}`;
  const name = owner(ref.repo) === owner(repo) ? shortName(ref.repo) : ref.repo;
  return `${name} #${ref.number}`;
}

/** "2 of 4 sub-issues done": the progress for screen readers, as the web app reads it. */
export function subIssueText(sub: { completed: number; total: number }): string {
  return `${sub.completed} of ${sub.total} sub-issues done`;
}

/**
 * One piece of a tree line inside a row. `column` is the depth whose lock slot the line runs down
 * from. "down" leaves from under the row's own lock; "through" crosses the whole row; "into" comes
 * down and turns right into the row's lock at depth `to`.
 */
export type TreeLine = { column: number; kind: "down" | "through" } | { column: number; kind: "into"; to: number };

/** The tree line pieces of each row, from every row with a parent among the rows into that row. */
export function treeLines(rows: { key: string; depth: number; parent: string | null }[]): TreeLine[][] {
  const out: TreeLine[][] = rows.map(() => []);
  const index = new Map(rows.map((row, i) => [row.key, i]));
  const add = (i: number, line: TreeLine) => {
    if (!out[i].some((l) => l.column === line.column && l.kind === line.kind)) out[i].push(line);
  };
  rows.forEach((row, c) => {
    const p = row.parent === null ? undefined : index.get(row.parent);
    if (p === undefined || p >= c) return;
    const column = rows[p].depth;
    add(p, { column, kind: "down" });
    for (let i = p + 1; i < c; i++) add(i, { column, kind: "through" });
    add(c, { column, kind: "into", to: row.depth });
  });
  return out;
}

/** The list's default width on wide screens, and the least the list and the issue page keep. */
export const DEFAULT_LIST_WIDTH = 380;
export const MIN_LIST_WIDTH = 320;
export const MIN_DETAIL_WIDTH = 420;
/** What the bar between them takes from the row (its grab area overlaps both sides). */
export const DIVIDER_WIDTH = 1;

/** A dragged or remembered list width that fits a window `total` wide, in whole points. */
export function clampListWidth(width: number, total: number): number {
  // The most the list may take, rounded down, so the issue page never ends up below its minimum.
  const most = Math.floor(total - DIVIDER_WIDTH - MIN_DETAIL_WIDTH);
  return Math.max(MIN_LIST_WIDTH, Math.min(Math.round(width), most));
}
