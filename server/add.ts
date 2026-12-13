import { constants } from "node:fs";
import { access, lstat, mkdir, mkdtemp, readdir, rename, rm, rmdir, stat } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, resolve, sep } from "node:path";
import type { AddFailure, AddInput, AddResult, Folder, FinderInput, FinderResult } from "../shared/add";
import type { Exec } from "./exec";
import { originRepo } from "./repos";
import type { StartIssue } from "./start";

export type AddDeps = {
  exec: Exec;
  // The daemon user's home folder, shown as "~".
  home: string;
  platform: NodeJS.Platform;
  // The issue when it is open and assigned to the user (see readStartIssue).
  issue: (url: string) => Promise<{ ok: true; issue: StartIssue } | { ok: false; failure: string }>;
  // Root folders of every Paseo project.
  projectRoots: () => Promise<string[]>;
  // Opens a folder in Paseo, which registers it as a project.
  open: (dir: string) => Promise<void>;
  // The folder the user last cloned into, from settings.
  lastParent: () => Promise<string | null>;
  // How long one call waits for a clone or Finder before answering "running".
  waitMs?: number;
  // How long the search for clones may take.
  scanBudgetMs?: number;
};

// Paseo gives a plugin RPC 60 seconds; a call answers well before that and the page asks again.
const WAIT_MS = 40_000;
// A retry on a poor connection can come minutes later.
const REQUEST_TTL_MS = 10 * 60_000;
const CLONE_TIMEOUT_MS = 15 * 60_000;
// Q3 (owner, 2026-12-13): the Finder window closes by itself after two minutes.
const FINDER_TIMEOUT_MS = 2 * 60_000;
// The search for clones stops starting new git lookups after this, so the call ends well inside
// Paseo's 60 seconds (one lookup takes at most 5 s), and says the search was incomplete.
const SCAN_BUDGET_MS = 25_000;
const LOOKUPS_AT_ONCE = 16;
// "owner/name" as GitHub allows them; "." and ".." are not repository names.
const REPO = /^[A-Za-z0-9-]+\/(?!\.\.?$)[A-Za-z0-9._-]+$/;

export function display(dir: string, home: string): string {
  if (dir === home) return "~";
  return dir.startsWith(home + sep) ? `~${dir.slice(home.length)}` : dir;
}

const folder = (dir: string, home: string): Folder => ({ dir, display: display(dir, home) });

async function isDir(dir: string): Promise<boolean> {
  try {
    return (await stat(dir)).isDirectory();
  } catch {
    return false;
  }
}

async function exists(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return true;
  } catch {
    return false;
  }
}

/** An absolute path from the page, normalized; null for anything else. */
function absolute(path: string): string | null {
  if (!isAbsolute(path) || path.includes("\0")) return null;
  return resolve(path);
}

type Repo = { ok: true; repo: string; name: string } | { ok: false; failure: AddFailure };

async function issueRepo(url: string, deps: AddDeps): Promise<Repo> {
  const found = await deps.issue(url);
  if (!found.ok) {
    const f = found.failure;
    if (f === "not_found") return { ok: false, failure: "issue_not_found" };
    if (f === "gh_missing" || f === "gh_signed_out" || f === "rate_limited") return { ok: false, failure: f };
    return { ok: false, failure: "github_error" };
  }
  const repo = found.issue.repo;
  if (!REPO.test(repo)) return { ok: false, failure: "github_error" };
  return { ok: true, repo, name: repo.split("/")[1] };
}

async function isClone(dir: string, repo: string, exec: Exec): Promise<boolean> {
  return (await cloneOf(dir, repo, exec)) === true;
}

// true / false, or "failed" when git could not tell.
async function cloneOf(dir: string, repo: string, exec: Exec): Promise<boolean | "failed"> {
  const origin = await originRepo(dir, exec);
  return origin === "failed" ? "failed" : origin.repo === repo.toLowerCase();
}

// Whether `dir` has its own .git folder; "failed" when that could not be read.
async function hasGitFolder(dir: string): Promise<boolean | "failed"> {
  try {
    return (await stat(join(dir, ".git"))).isDirectory();
  } catch (error) {
    return (error as { code?: unknown }).code === "ENOENT" ? false : "failed";
  }
}

async function readable(dir: string): Promise<boolean> {
  try {
    await access(dir, constants.R_OK | constants.X_OK);
    return await isDir(dir);
  } catch {
    return false;
  }
}

// Q1 (owner, 2026-12-13): clones are looked for one level under the folders that hold Paseo projects.
// Hidden folders are skipped, as in the folder list. `complete` is false when some folder could
// not be checked, so "none found" is not claimed.
async function findClones(repo: string, roots: string[], deps: AddDeps): Promise<{ found: Folder[]; complete: boolean }> {
  const deadline = Date.now() + (deps.scanBudgetMs ?? SCAN_BUDGET_MS);
  let complete = true;
  const parents = [...new Set(roots.map((r) => dirname(r)))].filter((d) => d !== dirname(d)).sort();
  const candidates: string[] = [];
  for (const parent of parents) {
    if (Date.now() >= deadline) {
      complete = false;
      break;
    }
    let entries;
    try {
      entries = await readdir(parent, { withFileTypes: true });
    } catch {
      complete = false;
      continue;
    }
    for (const e of entries) {
      if (e.name.startsWith(".")) continue;
      const dir = join(parent, e.name);
      // A symlink counts when it leads to a folder.
      if (!e.isDirectory() && !(e.isSymbolicLink() && (await isDir(dir)))) continue;
      // A clone has its own .git folder; a linked worktree has a .git file and is not offered.
      const git = await hasGitFolder(dir);
      if (git === "failed") complete = false;
      else if (git) candidates.push(dir);
    }
  }
  const found: Folder[] = [];
  for (let i = 0; i < candidates.length; i += LOOKUPS_AT_ONCE) {
    if (Date.now() >= deadline) {
      complete = false;
      break;
    }
    const batch = candidates.slice(i, i + LOOKUPS_AT_ONCE);
    const hits = await Promise.all(batch.map((d) => cloneOf(d, repo, deps.exec)));
    batch.forEach((d, j) => {
      if (hits[j] === "failed") complete = false;
      else if (hits[j]) found.push(folder(d, deps.home));
    });
  }
  return { found, complete };
}

// Q4 (owner, 2026-12-13): the last folder chosen, else the folder holding most Paseo projects.
async function startFolder(roots: string[], deps: AddDeps): Promise<string> {
  const last = await deps.lastParent().catch(() => null);
  const lastDir = last ? absolute(last) : null;
  if (lastDir && (await readable(lastDir))) return lastDir;
  const counts = new Map<string, number>();
  for (const r of roots) {
    const parent = dirname(r);
    if (parent !== dirname(parent)) counts.set(parent, (counts.get(parent) ?? 0) + 1);
  }
  const ranked = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  for (const [dir] of ranked) if (await readable(dir)) return dir;
  return deps.home;
}

export async function addOptions(url: string, deps: AddDeps) {
  const repo = await issueRepo(url, deps);
  if (!repo.ok) return { ok: false as const, failure: repo.failure };
  const roots = await deps.projectRoots().catch(() => null);
  const [search, start] = await Promise.all([findClones(repo.repo, roots ?? [], deps), startFolder(roots ?? [], deps)]);
  return {
    ok: true as const,
    repo: repo.repo,
    found: search.found,
    complete: search.complete && roots !== null,
    start: folder(start, deps.home),
    home: deps.home,
    finder: deps.platform === "darwin",
  };
}

export async function listFolders(dir: string, home: string) {
  const path = absolute(dir);
  if (!path || !(await isDir(path))) return { ok: false as const, failure: "folder_missing" as const };
  let entries;
  try {
    entries = await readdir(path, { withFileTypes: true });
  } catch {
    return { ok: false as const, failure: "not_readable" as const };
  }
  const folders = entries
    .filter((e) => e.isDirectory() && !e.name.startsWith("."))
    .map((e) => e.name)
    .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
  return { ok: true as const, dir: path, display: display(path, home), parent: path === dirname(path) ? null : dirname(path), folders };
}

/** Runs each request ID's work once; a call waits up to `waitMs`, then answers `running`. */
function requests<T>() {
  // Work on its way has no `at` yet: it never expires while it runs.
  const seen = new Map<string, { at: number | null; result: Promise<T> }>();
  return async (id: string, run: () => Promise<T>, waitMs: number, running: T): Promise<T> => {
    const now = Date.now();
    for (const [key, entry] of seen) if (entry.at !== null && now - entry.at > REQUEST_TTL_MS) seen.delete(key);
    let entry = seen.get(id);
    if (!entry) {
      const created: { at: number | null; result: Promise<T> } = { at: null, result: run() };
      void created.result.finally(() => (created.at = Date.now()));
      seen.set(id, created);
      entry = created;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const wait = new Promise<T>((r) => (timer = setTimeout(() => r(running), waitMs)));
    try {
      return await Promise.race([entry.result, wait]);
    } finally {
      clearTimeout(timer);
    }
  };
}

const failed = (failure: AddFailure, existing?: Folder): AddResult => (existing ? { status: "failed", failure, existing } : { status: "failed", failure });

async function opened(dir: string, deps: AddDeps): Promise<boolean> {
  try {
    await deps.open(dir);
    return true;
  } catch (error) {
    console.error(`[recado] Paseo could not open a folder (${error instanceof Error ? error.name : typeof error})`);
    return false;
  }
}

/** Adds an issue's repository to Paseo, from a clone on the computer or a new one. */
export function createAdder(): (input: AddInput, deps: AddDeps) => Promise<AddResult> {
  const run = requests<AddResult>();
  // Clones on their way, by target folder, so two requests never clone into one folder.
  const cloning = new Map<string, { repo: string; result: Promise<AddResult> }>();

  async function addExisting(dir: string, repo: string, deps: AddDeps): Promise<AddResult> {
    const path = absolute(dir);
    if (!path || !(await isDir(path))) return failed("folder_missing");
    if (!(await isClone(path, repo, deps.exec))) return failed("origin_mismatch");
    if (!(await opened(path, deps))) return failed("paseo_error");
    return { status: "done", name: basename(path), parent: null };
  }

  async function cloneInto(parent: string, target: string, repo: string, name: string, deps: AddDeps): Promise<AddResult> {
    // Never overwrite: a folder of that name stops the clone, and is offered when it is this repository.
    if (await exists(target)) return (await isClone(target, repo, deps.exec)) ? failed("name_taken", folder(target, deps.home)) : failed("name_taken");
    try {
      await access(parent, constants.W_OK);
    } catch {
      return failed("not_writable");
    }
    // Clone into a hidden folder of our own next to the target and move it into place only when
    // the clone succeeded, so a failed or killed clone never looks like a finished checkout.
    let temp: string;
    try {
      temp = await mkdtemp(join(parent, `.${name}.`));
    } catch {
      return failed("not_writable");
    }
    const failedClone = async (failure: AddFailure) => {
      // Only the folder this call made.
      await rm(temp, { recursive: true, force: true }).catch(() => {});
      return failed(failure);
    };
    // gh clones into a new folder: hand it a path inside ours that does not exist yet.
    const into = join(temp, name);
    let result;
    try {
      result = await deps.exec("gh", ["repo", "clone", repo, into], {
        timeoutMs: CLONE_TIMEOUT_MS,
        // Nobody can answer a prompt on the daemon: fail instead of hanging.
        env: { GIT_TERMINAL_PROMPT: "0", GH_PROMPT_DISABLED: "1" },
      });
    } catch (error) {
      if ((error as { code?: unknown }).code === "ENOENT") return failedClone("gh_missing");
      console.error(`[recado] gh repo clone did not finish (${error instanceof Error ? error.name : typeof error})`);
      return failedClone("clone_failed");
    }
    // The exit code decides; the output only says why a failure happened.
    if (result.code !== 0) {
      if (result.code === 4 || result.stderr.includes("gh auth login")) return failedClone("gh_signed_out");
      if (/rate limit/i.test(result.stderr)) return failedClone("rate_limited");
      console.error(`[recado] gh repo clone failed (exit ${result.code})`);
      return failedClone("clone_failed");
    }
    // Claim the target by making it: mkdir fails when anything of that name exists, so a folder
    // made meanwhile is never replaced. Then the clone moves onto our own empty folder.
    try {
      await mkdir(target);
    } catch (error) {
      const code = (error as { code?: unknown }).code;
      return failedClone(code === "EEXIST" ? "name_taken" : code === "EACCES" || code === "EPERM" ? "not_writable" : "clone_failed");
    }
    try {
      await rename(into, target);
    } catch (error) {
      // Something was put into our folder meanwhile: leave it, and drop our clone.
      const code = (error as { code?: unknown }).code;
      if (code !== "ENOTEMPTY" && code !== "EEXIST") await rmdir(target).catch(() => {});
      return failedClone(code === "ENOTEMPTY" || code === "EEXIST" ? "name_taken" : "clone_failed");
    }
    await rm(temp, { recursive: true, force: true }).catch(() => {});
    if (!(await opened(target, deps))) return failed("paseo_error");
    return { status: "done", name, parent };
  }

  async function add(input: AddInput, deps: AddDeps): Promise<AddResult> {
    const repo = await issueRepo(input.url, deps);
    if (!repo.ok) return failed(repo.failure);
    const target = input.target;
    if (target.kind === "existing") return addExisting(target.dir, repo.repo, deps);
    const parent = absolute(target.parent);
    if (!parent || !(await isDir(parent))) return failed("folder_missing");
    const into = join(parent, repo.name);
    const ongoing = cloning.get(into);
    // The same repository on its way into that folder: follow it. Another one: the name is taken.
    if (ongoing) return ongoing.repo === repo.repo.toLowerCase() ? ongoing.result : failed("name_taken");
    const clone = cloneInto(parent, into, repo.repo, repo.name, deps).finally(() => cloning.delete(into));
    cloning.set(into, { repo: repo.repo.toLowerCase(), result: clone });
    return clone;
  }

  return (input, deps) =>
    run(
      input.requestId,
      () =>
        add(input, deps).catch((error: unknown) => {
          console.error(`[recado] Adding to Paseo failed (${error instanceof Error ? error.name : typeof error})`);
          return failed("paseo_error");
        }),
      deps.waitMs ?? WAIT_MS,
      { status: "running" },
    );
}

// The start folder comes in as an argument, never inside the script text.
const FINDER_SCRIPT = [
  "on run argv",
  "activate",
  'return POSIX path of (choose folder with prompt "Choose the folder to put the repository in" default location (POSIX file (item 1 of argv)))',
  "end run",
];

/** Opens a Finder folder chooser on the Mac running Paseo. */
export function createFinder(): (input: FinderInput, deps: AddDeps) => Promise<FinderResult> {
  const run = requests<FinderResult>();

  async function choose(start: string, deps: AddDeps): Promise<FinderResult> {
    if (deps.platform !== "darwin") return { status: "failed", failure: "finder_unavailable" };
    const from = absolute(start) ?? deps.home;
    let result;
    try {
      result = await deps.exec("/usr/bin/osascript", [...FINDER_SCRIPT.flatMap((line) => ["-e", line]), from], { timeoutMs: FINDER_TIMEOUT_MS });
    } catch (error) {
      if ((error as { code?: unknown }).code === "ENOENT") return { status: "failed", failure: "finder_unavailable" };
      // Killed after two minutes: the window closed without a choice.
      return { status: "cancelled" };
    }
    if (result.code !== 0) return { status: "cancelled" };
    const picked = absolute(result.stdout.trim());
    if (!picked) return { status: "cancelled" };
    return { status: "picked", ...folder(picked, deps.home) };
  }

  return (input, deps) => run(input.requestId, () => choose(input.start, deps), deps.waitMs ?? WAIT_MS, { status: "running" });
}
