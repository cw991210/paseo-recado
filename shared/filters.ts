// The list's repository and label filters, ported from the issue-board web app (repo-filter.ts).
// Recado searches all of GitHub, so a repository is kept as its full "owner/name".
import type { AgentResult } from "./agent-results";
import { DONE_KEY, type StatusGroup } from "./issues";

/** One repository chip. */
export type RepoOption = {
  /** "owner/name", as GitHub spells it on the issues (or as saved, for a name without issues). */
  repo: string;
  /** The chip's text: the name without its owner, or "owner/name" when another chip shares it. */
  name: string;
  /** Open issues of the repository on the list (Done not counted), counted before filtering. */
  count: number;
  selected: boolean;
};

/** One label chip. */
export type LabelOption = {
  name: string;
  /** The label's GitHub colour (six hex digits); null for a selected name with no issues. */
  color: string | null;
  /** Open issues with the label on the list (Done not counted), counted before filtering. */
  count: number;
  selected: boolean;
};

const shortName = (repo: string) => repo.slice(repo.indexOf("/") + 1);
// GitHub treats owner and repository names case-insensitively.
const fold = (repo: string) => repo.toLowerCase();

/**
 * Every repository with an issue on the list, plus every selected one even without issues, so a
 * filter never changes silently. By name, then owner, so a refresh never moves a chip.
 */
export function repoOptions(groups: StatusGroup[], selected: string[]): RepoOption[] {
  const found = new Map<string, { repo: string; count: number }>();
  for (const group of groups) {
    for (const issue of group.issues) {
      const entry = found.get(fold(issue.repo)) ?? { repo: issue.repo, count: 0 };
      if (group.key !== DONE_KEY) entry.count += 1;
      found.set(fold(issue.repo), entry);
    }
  }
  for (const repo of selected) if (!found.has(fold(repo))) found.set(fold(repo), { repo, count: 0 });
  const chosen = new Set(selected.map(fold));
  const names = new Map<string, number>();
  for (const { repo } of found.values()) names.set(fold(shortName(repo)), (names.get(fold(shortName(repo))) ?? 0) + 1);
  return [...found.values()]
    .sort((a, b) => shortName(a.repo).localeCompare(shortName(b.repo)) || a.repo.localeCompare(b.repo))
    .map(({ repo, count }) => ({
      repo,
      name: names.get(fold(shortName(repo)))! > 1 ? repo : shortName(repo),
      count,
      selected: chosen.has(fold(repo)),
    }));
}

/**
 * Every label on an issue of the list, with its GitHub colour, plus every selected name even
 * without issues (no colour then). By name so a refresh never moves a chip.
 */
export function labelOptions(groups: StatusGroup[], selected: string[]): LabelOption[] {
  const found = new Map<string, { color: string | null; count: number }>();
  for (const group of groups) {
    for (const issue of group.issues) {
      for (const label of issue.labels) {
        const entry = found.get(label.name) ?? { color: label.color, count: 0 };
        if (group.key !== DONE_KEY) entry.count += 1;
        found.set(label.name, entry);
      }
    }
  }
  for (const name of selected) if (!found.has(name)) found.set(name, { color: null, count: 0 });
  return [...found]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, { color, count }]) => ({ name, color, count, selected: selected.includes(name) }));
}

/**
 * Each group with only the issues of the selected repositories that carry any selected label; an
 * empty selection does not narrow. The groups untouched when nothing is selected.
 */
export function filterGroups(groups: StatusGroup[], repos: string[], labels: string[]): StatusGroup[] {
  if (!repos.length && !labels.length) return groups;
  const shown = matcher(repos, labels);
  return groups.map((group) => ({
    ...group,
    issues: group.issues.filter((issue) => shown(issue.repo, issue.labels.map((l) => l.name))),
  }));
}

/** The Agent results whose issue the filters show, as in the web app; all when nothing is selected. */
export function filterResults(results: AgentResult[], repos: string[], labels: string[]): AgentResult[] {
  if (!repos.length && !labels.length) return results;
  const shown = matcher(repos, labels);
  return results.filter((r) => shown(r.repo, r.labels));
}

// Any selected repository AND any selected label; an empty side does not narrow.
function matcher(repos: string[], labels: string[]) {
  const shownRepos = new Set(repos.map(fold));
  const shownLabels = new Set(labels);
  return (repo: string, names: string[]) =>
    (!repos.length || shownRepos.has(fold(repo))) && (!labels.length || names.some((name) => shownLabels.has(name)));
}

/** The names with `name` added, or removed when it is already there. */
export function toggled(names: string[], name: string): string[] {
  return names.includes(name) ? names.filter((n) => n !== name) : [...names, name];
}

/** The repositories with `repo` added, or removed when it is there in any case. */
export function toggledRepo(repos: string[], repo: string): string[] {
  return repos.some((r) => fold(r) === fold(repo)) ? repos.filter((r) => fold(r) !== fold(repo)) : [...repos, repo];
}
