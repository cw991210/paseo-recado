import { chmod, mkdir, mkdtemp, readdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type AddDeps, addOptions, createAdder, createFinder, listFolders } from "../server/add";
import type { Exec, ExecResult } from "../server/exec";

const URL = "https://github.com/octo-org/widgets/issues/7";
let root: string;

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), "recado-add-")));
});
afterEach(async () => {
  await chmod(root, 0o755).catch(() => {});
  await rm(root, { recursive: true, force: true });
});

async function dir(...parts: string[]): Promise<string> {
  const d = join(root, ...parts);
  await mkdir(d, { recursive: true });
  return d;
}

// A git checkout: a folder with a .git entry, its origin served by the fake exec.
async function checkout(origins: Map<string, string>, origin: string, ...parts: string[]): Promise<string> {
  const d = await dir(...parts);
  await mkdir(join(d, ".git"), { recursive: true });
  origins.set(d, origin);
  return d;
}

type Call = { cmd: string; args: string[]; env?: Record<string, string | undefined> };

function fakeExec(origins: Map<string, string>, gh?: (args: string[]) => Promise<ExecResult>): Exec & { calls: Call[] } {
  const calls: Call[] = [];
  const exec = (async (cmd, args, opts) => {
    calls.push({ cmd, args, env: opts?.env });
    if (cmd === "/usr/bin/git") {
      const origin = origins.get(args[1]);
      return origin ? { code: 0, stdout: `${origin}\n`, stderr: "" } : { code: 2, stdout: "", stderr: "error: No such remote 'origin'" };
    }
    if (cmd === "gh" && gh) return gh(args);
    throw Object.assign(new Error("unexpected command"), { code: "ENOENT" });
  }) as Exec & { calls: Call[] };
  exec.calls = calls;
  return exec;
}

function deps(over: Partial<AddDeps> & { exec: Exec }): AddDeps {
  return {
    home: root,
    platform: "darwin",
    issue: async (url) => (url === URL ? { ok: true, issue: { url, repo: "octo-org/widgets", number: 7, title: "Seven" } } : { ok: false, failure: "not_found" }),
    projectRoots: async () => [],
    open: async () => {},
    lastParent: async () => null,
    waitMs: 1_000,
    ...over,
  };
}

describe("addOptions", () => {
  it("offers a clone of the issue's repository one level under a folder that holds Paseo projects", async () => {
    const origins = new Map<string, string>();
    const known = await checkout(origins, "https://github.com/octo-org/other.git", "projects", "other");
    const clone = await checkout(origins, "git@github.com:Octo-Org/Widgets.git", "projects", "widgets-copy");
    // Same name under another owner, a hidden checkout and a plain folder: never offered.
    await checkout(origins, "https://github.com/someone-else/widgets", "projects", "widgets");
    await checkout(origins, "https://github.com/octo-org/widgets", "projects", ".hidden");
    await dir("projects", "notes");
    const result = await addOptions(URL, deps({ exec: fakeExec(origins), projectRoots: async () => [known] }));
    expect(result).toMatchObject({ ok: true, repo: "octo-org/widgets", found: [{ dir: clone }] });
  });

  it("skips linked worktrees: only a folder with its own .git folder is a clone", async () => {
    const origins = new Map<string, string>();
    const known = await checkout(origins, "https://github.com/octo-org/other", "projects", "other");
    const worktree = await dir("projects", "widgets-feature");
    await writeFile(join(worktree, ".git"), "gitdir: /elsewhere/.git/worktrees/widgets-feature\n");
    origins.set(worktree, "https://github.com/octo-org/widgets");
    const result = await addOptions(URL, deps({ exec: fakeExec(origins), projectRoots: async () => [known] }));
    expect(result).toMatchObject({ ok: true, found: [] });
  });

  it("follows a symlinked folder to a clone", async () => {
    const origins = new Map<string, string>();
    const known = await checkout(origins, "https://github.com/octo-org/other", "projects", "other");
    const real = await checkout(origins, "https://github.com/octo-org/widgets", "elsewhere", "widgets");
    await symlink(real, join(root, "projects", "widgets-link"));
    origins.set(join(root, "projects", "widgets-link"), "https://github.com/octo-org/widgets");
    const result = await addOptions(URL, deps({ exec: fakeExec(origins), projectRoots: async () => [known] }));
    expect(result).toMatchObject({ ok: true, found: [{ dir: join(root, "projects", "widgets-link") }], complete: true });
  });

  it("says so when it could not check every folder", async () => {
    const origins = new Map<string, string>();
    const known = await checkout(origins, "https://github.com/octo-org/other", "projects", "other");
    await checkout(origins, "https://github.com/octo-org/widgets", "projects", "widgets");
    const outOfTime = await addOptions(URL, deps({ exec: fakeExec(origins), projectRoots: async () => [known], scanBudgetMs: 0 }));
    expect(outOfTime).toMatchObject({ ok: true, found: [], complete: false });
    const noProjects = await addOptions(URL, deps({ exec: fakeExec(origins), projectRoots: async () => Promise.reject(new Error("down")) }));
    expect(noProjects).toMatchObject({ ok: true, complete: false });
  });

  it("counts a checkout it cannot look into as not checked", async () => {
    if (process.getuid?.() === 0) return;
    const origins = new Map<string, string>();
    const known = await checkout(origins, "https://github.com/octo-org/other", "projects", "other");
    const closed = await checkout(origins, "https://github.com/octo-org/widgets", "projects", "widgets");
    await chmod(closed, 0o000);
    const result = await addOptions(URL, deps({ exec: fakeExec(origins), projectRoots: async () => [known] }));
    await chmod(closed, 0o755);
    expect(result).toMatchObject({ ok: true, found: [], complete: false });
  });

  it("does not look two levels down", async () => {
    const origins = new Map<string, string>();
    const known = await checkout(origins, "https://github.com/octo-org/other", "projects", "other");
    await checkout(origins, "https://github.com/octo-org/widgets", "projects", "deep", "widgets");
    const result = await addOptions(URL, deps({ exec: fakeExec(origins), projectRoots: async () => [known] }));
    expect(result).toMatchObject({ ok: true, found: [] });
  });

  it("starts the folder list at the last folder chosen", async () => {
    const last = await dir("work");
    const result = await addOptions(URL, deps({ exec: fakeExec(new Map()), lastParent: async () => last }));
    expect(result).toMatchObject({ ok: true, start: { dir: last, display: "~/work" } });
  });

  it("else at the folder holding most Paseo projects", async () => {
    const a = await dir("a", "one");
    const b1 = await dir("b", "one");
    const b2 = await dir("b", "two");
    const gone = join(root, "gone");
    const result = await addOptions(URL, deps({ exec: fakeExec(new Map()), projectRoots: async () => [a, b1, b2], lastParent: async () => gone }));
    expect(result).toMatchObject({ ok: true, start: { dir: join(root, "b"), display: "~/b" } });
  });

  it("skips a remembered folder it cannot read", async () => {
    if (process.getuid?.() === 0) return;
    const last = await dir("closed");
    await chmod(last, 0o000);
    const result = await addOptions(URL, deps({ exec: fakeExec(new Map()), lastParent: async () => last }));
    await chmod(last, 0o755);
    expect(result).toMatchObject({ ok: true, start: { dir: root } });
  });

  it("else at home", async () => {
    const result = await addOptions(URL, deps({ exec: fakeExec(new Map()) }));
    expect(result).toMatchObject({ ok: true, start: { dir: root, display: "~" } });
  });

  it("offers Finder only on a Mac", async () => {
    expect(await addOptions(URL, deps({ exec: fakeExec(new Map()) }))).toMatchObject({ finder: true });
    expect(await addOptions(URL, deps({ exec: fakeExec(new Map()), platform: "linux" }))).toMatchObject({ finder: false });
  });

  it("refuses an issue that is not open and assigned", async () => {
    const result = await addOptions("https://github.com/octo-org/widgets/issues/8", deps({ exec: fakeExec(new Map()) }));
    expect(result).toEqual({ ok: false, failure: "issue_not_found" });
  });
});

describe("listFolders", () => {
  it("lists visible folders only, sorted, with the parent", async () => {
    const base = await dir("projects");
    await dir("projects", "zeta");
    await dir("projects", "Alpha");
    await dir("projects", ".cache");
    await writeFile(join(base, "readme.txt"), "x");
    const result = await listFolders(base, root);
    expect(result).toEqual({ ok: true, dir: base, display: "~/projects", parent: root, folders: ["Alpha", "zeta"] });
  });

  it("has no parent at the top of the disk", async () => {
    const result = await listFolders("/", root);
    expect(result).toMatchObject({ ok: true, dir: "/", parent: null });
  });

  it("refuses relative, missing and file paths", async () => {
    await writeFile(join(root, "file.txt"), "x");
    expect(await listFolders("projects", root)).toEqual({ ok: false, failure: "folder_missing" });
    expect(await listFolders(join(root, "nope"), root)).toEqual({ ok: false, failure: "folder_missing" });
    expect(await listFolders(join(root, "file.txt"), root)).toEqual({ ok: false, failure: "folder_missing" });
  });
});

describe("add an existing clone", () => {
  it("opens the folder in Paseo when its origin is the issue's repository", async () => {
    const origins = new Map<string, string>();
    const clone = await checkout(origins, "https://github.com/octo-org/widgets", "widgets");
    const opened: string[] = [];
    const add = createAdder();
    const result = await add({ requestId: "request-1", url: URL, target: { kind: "existing", dir: clone } }, deps({ exec: fakeExec(origins), open: async (d) => void opened.push(d) }));
    expect(result).toEqual({ status: "done", name: "widgets", parent: null });
    expect(opened).toEqual([clone]);
  });

  it("refuses a folder whose origin is another repository", async () => {
    const origins = new Map<string, string>();
    const other = await checkout(origins, "https://github.com/octo-org/other", "other");
    const opened: string[] = [];
    const result = await createAdder()({ requestId: "request-1", url: URL, target: { kind: "existing", dir: other } }, deps({ exec: fakeExec(origins), open: async (d) => void opened.push(d) }));
    expect(result).toEqual({ status: "failed", failure: "origin_mismatch" });
    expect(opened).toEqual([]);
  });
});

describe("clone and add", () => {
  // gh clones by making the folder and setting its origin.
  function cloningGh(origins: Map<string, string>) {
    return async (args: string[]): Promise<ExecResult> => {
      const target = args[3];
      await mkdir(join(target, ".git"), { recursive: true });
      origins.set(target, "https://github.com/octo-org/widgets.git");
      return { code: 0, stdout: "", stderr: "" };
    };
  }

  it("clones the repository into the chosen folder without prompts, then opens it", async () => {
    const origins = new Map<string, string>();
    const parent = await dir("projects");
    const exec = fakeExec(origins, cloningGh(origins));
    const opened: string[] = [];
    const result = await createAdder()({ requestId: "request-1", url: URL, target: { kind: "clone", parent } }, deps({ exec, open: async (d) => void opened.push(d) }));
    const target = join(parent, "widgets");
    expect(result).toEqual({ status: "done", name: "widgets", parent });
    const clone = exec.calls.find((c) => c.cmd === "gh");
    // Into a hidden folder next to the target, moved into place only once the clone succeeded.
    expect(clone?.args.slice(0, 3)).toEqual(["repo", "clone", "octo-org/widgets"]);
    expect(clone?.args[3].startsWith(join(parent, ".widgets."))).toBe(true);
    expect(clone?.env).toMatchObject({ GIT_TERMINAL_PROMPT: "0", GH_PROMPT_DISABLED: "1" });
    expect(opened).toEqual([target]);
    expect(await readdir(parent)).toEqual(["widgets"]);
  });

  it("never overwrites a folder of the same name, and offers it when it is this repository", async () => {
    const origins = new Map<string, string>();
    const parent = await dir("projects");
    const existing = await checkout(origins, "https://github.com/octo-org/widgets", "projects", "widgets");
    const exec = fakeExec(origins, cloningGh(origins));
    const result = await createAdder()({ requestId: "request-1", url: URL, target: { kind: "clone", parent } }, deps({ exec }));
    expect(result).toEqual({ status: "failed", failure: "name_taken", existing: { dir: existing, display: "~/projects/widgets" } });
    expect(exec.calls.some((c) => c.cmd === "gh")).toBe(false);
  });

  it("stops when a folder of the same name holds something else", async () => {
    const parent = await dir("projects");
    await dir("projects", "widgets");
    const exec = fakeExec(new Map(), async () => ({ code: 0, stdout: "", stderr: "" }));
    const result = await createAdder()({ requestId: "request-1", url: URL, target: { kind: "clone", parent } }, deps({ exec }));
    expect(result).toEqual({ status: "failed", failure: "name_taken" });
    expect(exec.calls.some((c) => c.cmd === "gh")).toBe(false);
  });

  it("stops when the chosen folder cannot be written", async () => {
    if (process.getuid?.() === 0) return; // root writes anywhere
    const parent = await dir("locked");
    await chmod(parent, 0o555);
    const exec = fakeExec(new Map(), async () => ({ code: 0, stdout: "", stderr: "" }));
    const result = await createAdder()({ requestId: "request-1", url: URL, target: { kind: "clone", parent } }, deps({ exec }));
    await chmod(parent, 0o755);
    expect(result).toEqual({ status: "failed", failure: "not_writable" });
  });

  it("stops when the chosen folder is gone", async () => {
    const exec = fakeExec(new Map());
    const result = await createAdder()({ requestId: "request-1", url: URL, target: { kind: "clone", parent: join(root, "gone") } }, deps({ exec }));
    expect(result).toEqual({ status: "failed", failure: "folder_missing" });
  });

  it("names a signed-out gh and a missing gh", async () => {
    const parent = await dir("projects");
    const signedOut = fakeExec(new Map(), async () => ({ code: 4, stdout: "", stderr: "To get started with GitHub CLI, please run:  gh auth login" }));
    expect(await createAdder()({ requestId: "request-1", url: URL, target: { kind: "clone", parent } }, deps({ exec: signedOut }))).toEqual({ status: "failed", failure: "gh_signed_out" });
    const missing = fakeExec(new Map());
    expect(await createAdder()({ requestId: "request-2", url: URL, target: { kind: "clone", parent } }, deps({ exec: missing }))).toEqual({ status: "failed", failure: "gh_missing" });
  });

  it("reports any other clone failure as one", async () => {
    const parent = await dir("projects");
    const exec = fakeExec(new Map(), async () => ({ code: 1, stdout: "", stderr: "fatal: could not read from remote" }));
    expect(await createAdder()({ requestId: "request-1", url: URL, target: { kind: "clone", parent } }, deps({ exec }))).toEqual({ status: "failed", failure: "clone_failed" });
  });

  it("leaves nothing behind when a clone fails halfway", async () => {
    const origins = new Map<string, string>();
    const parent = await dir("projects");
    const exec = fakeExec(origins, async (args) => {
      await mkdir(join(args[3], ".git"), { recursive: true });
      origins.set(args[3], "https://github.com/octo-org/widgets.git");
      return { code: 128, stdout: "", stderr: "fatal: early EOF" };
    });
    const opened: string[] = [];
    expect(await createAdder()({ requestId: "request-1", url: URL, target: { kind: "clone", parent } }, deps({ exec, open: async (d) => void opened.push(d) }))).toEqual({ status: "failed", failure: "clone_failed" });
    expect(await readdir(parent)).toEqual([]);
    expect(opened).toEqual([]);
  });

  it("names a rate-limited clone", async () => {
    const parent = await dir("projects");
    const exec = fakeExec(new Map(), async () => ({ code: 1, stdout: "", stderr: "API rate limit exceeded for user" }));
    expect(await createAdder()({ requestId: "request-1", url: URL, target: { kind: "clone", parent } }, deps({ exec }))).toEqual({ status: "failed", failure: "rate_limited" });
  });

  it("offers this repository's folder even when the folder around it is read-only", async () => {
    if (process.getuid?.() === 0) return;
    const origins = new Map<string, string>();
    const parent = await dir("locked");
    const existing = await checkout(origins, "https://github.com/octo-org/widgets", "locked", "widgets");
    await chmod(parent, 0o555);
    const result = await createAdder()({ requestId: "request-1", url: URL, target: { kind: "clone", parent } }, deps({ exec: fakeExec(origins) }));
    await chmod(parent, 0o755);
    expect(result).toEqual({ status: "failed", failure: "name_taken", existing: { dir: existing, display: "~/locked/widgets" } });
  });

  it("never reports another repository's clone as this one's", async () => {
    const origins = new Map<string, string>();
    const parent = await dir("projects");
    const other = "https://github.com/someone-else/widgets/issues/1";
    let finish!: () => void;
    const slow = new Promise<void>((r) => (finish = r));
    const exec = fakeExec(origins, async (args) => {
      await slow;
      await mkdir(join(args[3], ".git"), { recursive: true });
      origins.set(args[3], `https://github.com/${args[2]}.git`);
      return { code: 0, stdout: "", stderr: "" };
    });
    const d = deps({
      exec,
      issue: async (url) => ({ ok: true, issue: { url, repo: url === other ? "someone-else/widgets" : "octo-org/widgets", number: 1, title: "x" } }),
    });
    const add = createAdder();
    const first = add({ requestId: "request-1", url: URL, target: { kind: "clone", parent } }, d);
    const second = add({ requestId: "request-2", url: other, target: { kind: "clone", parent } }, d);
    await new Promise((r) => setTimeout(r, 20));
    finish();
    const results = await Promise.all([first, second]);
    expect(results.filter((r) => r.status === "done")).toHaveLength(1);
    expect(results.find((r) => r.status !== "done")).toMatchObject({ status: "failed", failure: "name_taken" });
  });

  it("never replaces a folder of that name made while the clone ran", async () => {
    const origins = new Map<string, string>();
    const parent = await dir("projects");
    const target = join(parent, "widgets");
    const exec = fakeExec(origins, async (args) => {
      await mkdir(join(args[3], ".git"), { recursive: true });
      await mkdir(target); // someone else's, empty
      return { code: 0, stdout: "", stderr: "" };
    });
    const opened: string[] = [];
    const result = await createAdder()({ requestId: "request-1", url: URL, target: { kind: "clone", parent } }, deps({ exec, open: async (d) => void opened.push(d) }));
    expect(result).toEqual({ status: "failed", failure: "name_taken" });
    expect(await readdir(parent)).toEqual(["widgets"]);
    expect(await readdir(target)).toEqual([]);
    expect(opened).toEqual([]);
  });

  it("trusts the exit code, not words in the output", async () => {
    const origins = new Map<string, string>();
    const parent = await dir("projects");
    const exec = fakeExec(origins, async (args) => {
      await mkdir(join(args[3], ".git"), { recursive: true });
      return { code: 0, stdout: "", stderr: "Cloning into 'rate limit notes'... (hint: gh auth login)" };
    });
    expect(await createAdder()({ requestId: "request-1", url: URL, target: { kind: "clone", parent } }, deps({ exec }))).toEqual({ status: "done", name: "widgets", parent });
  });

  it("reports Paseo failing to open the clone", async () => {
    const origins = new Map<string, string>();
    const parent = await dir("projects");
    const exec = fakeExec(origins, cloningGh(origins));
    const open = async () => {
      throw new Error("daemon down");
    };
    expect(await createAdder()({ requestId: "request-1", url: URL, target: { kind: "clone", parent } }, deps({ exec, open }))).toEqual({ status: "failed", failure: "paseo_error" });
  });

  it("refuses an issue that is not open and assigned, before touching the disk", async () => {
    const parent = await dir("projects");
    const exec = fakeExec(new Map(), async () => ({ code: 0, stdout: "", stderr: "" }));
    const result = await createAdder()({ requestId: "request-1", url: "https://github.com/octo-org/widgets/issues/8", target: { kind: "clone", parent } }, deps({ exec }));
    expect(result).toEqual({ status: "failed", failure: "issue_not_found" });
    expect(exec.calls.some((c) => c.cmd === "gh")).toBe(false);
  });

  it("answers 'running' while a slow clone goes on, and the result when asked again", async () => {
    const origins = new Map<string, string>();
    const parent = await dir("projects");
    let finish!: () => void;
    const slow = new Promise<void>((r) => (finish = r));
    const exec = fakeExec(origins, async (args) => {
      await slow;
      return cloningGh(origins)(args);
    });
    const add = createAdder();
    const d = deps({ exec, waitMs: 20 });
    const input = { requestId: "request-1", url: URL, target: { kind: "clone" as const, parent } };
    expect(await add(input, d)).toEqual({ status: "running" });
    finish();
    await new Promise((r) => setTimeout(r, 50));
    expect(await add(input, d)).toEqual({ status: "done", name: "widgets", parent });
    expect(exec.calls.filter((c) => c.cmd === "gh")).toHaveLength(1);
  });

  it("clones once when two requests aim at the same folder", async () => {
    const origins = new Map<string, string>();
    const parent = await dir("projects");
    const exec = fakeExec(origins, cloningGh(origins));
    const add = createAdder();
    const d = deps({ exec });
    const [a, b] = await Promise.all([
      add({ requestId: "request-1", url: URL, target: { kind: "clone", parent } }, d),
      add({ requestId: "request-2", url: URL, target: { kind: "clone", parent } }, d),
    ]);
    expect(a).toEqual({ status: "done", name: "widgets", parent });
    expect(b).toEqual(a);
    expect(exec.calls.filter((c) => c.cmd === "gh")).toHaveLength(1);
  });
});

describe("Finder", () => {
  function osascript(result: ExecResult | Error): Exec & { calls: Call[] } {
    const calls: Call[] = [];
    const exec = (async (cmd, args, opts) => {
      calls.push({ cmd, args, env: opts?.env });
      if (result instanceof Error) throw result;
      return result;
    }) as Exec & { calls: Call[] };
    exec.calls = calls;
    return exec;
  }

  it("returns the folder picked, passing the start folder as an argument, not inside the script", async () => {
    const start = await dir("we'ird \"name\"");
    const exec = osascript({ code: 0, stdout: `${start}/\n`, stderr: "" });
    const result = await createFinder()({ requestId: "request-1", start }, deps({ exec }));
    expect(result).toEqual({ status: "picked", dir: start, display: "~/we'ird \"name\"" });
    expect(exec.calls[0].cmd).toBe("/usr/bin/osascript");
    expect(exec.calls[0].args.at(-1)).toBe(start);
    expect(exec.calls[0].args.slice(0, -1).join(" ")).not.toContain(start);
  });

  it("treats cancel and the 2-minute close as no choice", async () => {
    const start = await dir("projects");
    const cancel = osascript({ code: 1, stdout: "", stderr: "execution error: User canceled. (-128)" });
    expect(await createFinder()({ requestId: "request-1", start }, deps({ exec: cancel }))).toEqual({ status: "cancelled" });
    const timedOut = osascript(Object.assign(new Error("timed out"), { killed: true }));
    expect(await createFinder()({ requestId: "request-1", start }, deps({ exec: timedOut }))).toEqual({ status: "cancelled" });
  });

  it("is not offered off a Mac", async () => {
    const exec = osascript({ code: 0, stdout: "/x\n", stderr: "" });
    expect(await createFinder()({ requestId: "request-1", start: root }, deps({ exec, platform: "linux" }))).toEqual({ status: "failed", failure: "finder_unavailable" });
    expect(exec.calls).toHaveLength(0);
  });
});
