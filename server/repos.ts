import { dirname } from "node:path";
import type { Exec } from "./exec";

// The whole URL, so only github.com itself counts: https://[user@]github.com/o/n,
// ssh://[user@]github.com[:port]/o/n and [user@]github.com:o/n, with or without ".git" and a
// trailing "/". Ported from the web app's _GITHUB_REMOTE (backend/src/issue_board/local_repo.py).
// The user part may not hold "?", "#" or "\\": "https://evil.example?@github.com/o/n" names the
// host evil.example, not github.com.
const GITHUB_REMOTE =
  /^(?:https:\/\/(?:[^@/?#\\\s]+@)?github\.com\/|ssh:\/\/(?:[^@/?#\\\s]+@)?github\.com(?::\d+)?\/|(?:[^@/:?#\\\s]+@)?github\.com:)([^/?#\s]+)\/([^/?#\s]+?)(?:\.git)?\/?$/i;

/** "owner/name" (lower case) of a GitHub remote URL, or null for any other remote. */
export function githubRepo(remote: string): string | null {
  const match = GITHUB_REMOTE.exec(remote.trim());
  return match ? `${match[1]}/${match[2]}`.toLowerCase() : null;
}

export type ProjectRef = { id: string; name: string; dir: string };

const GIT_TIMEOUT_MS = 5_000;
// An absolute path, so a daemon started with a short PATH still finds git (macOS and Linux).
const GIT = "/usr/bin/git";

// What a lookup found: a repository, no GitHub origin, or nothing because git could not run.
export type Origin = { repo: string | null } | "failed";

/** The folder's own git origin on GitHub as "owner/name", null without one, or "failed". */
export async function originRepo(dir: string, exec: Exec): Promise<Origin> {
  try {
    const result = await exec(GIT, ["-C", dir, "remote", "get-url", "origin"], {
      timeoutMs: GIT_TIMEOUT_MS,
      // Only the folder's own checkout counts: git never climbs into a checkout around it.
      env: { GIT_CEILING_DIRECTORIES: dirname(dir) },
    });
    if (result.code === 0) return { repo: githubRepo(result.stdout) };
    // No origin, not a checkout, or the folder is gone: an answer, not a failure.
    if (result.code === 2 || /not a git repository|cannot change to/i.test(result.stderr)) return { repo: null };
    // Any other git error (permissions, a damaged checkout): this folder's repository is unknown.
    return "failed";
  } catch {
    // git missing, timed out or killed: this folder's repository is unknown.
    return "failed";
  }
}

export type ProjectRepos = {
  // Projects keyed by lower-case "owner/name" of their GitHub origin.
  byRepo: Map<string, ProjectRef[]>;
  // Some folder could not be checked, so a repository without a match may still have a project.
  incomplete: boolean;
};

/** Paseo projects grouped by the GitHub repository of their origin. */
export async function projectRepos(projects: ProjectRef[], exec: Exec): Promise<ProjectRepos> {
  const origins = await Promise.all(projects.map((p) => originRepo(p.dir, exec)));
  const byRepo = new Map<string, ProjectRef[]>();
  let incomplete = false;
  projects.forEach((project, i) => {
    const origin = origins[i];
    if (origin === "failed") {
      incomplete = true;
      return;
    }
    const repo = origin.repo;
    if (repo === null) return;
    const list = byRepo.get(repo) ?? [];
    list.push(project);
    byRepo.set(repo, list);
  });
  return { byRepo, incomplete };
}
