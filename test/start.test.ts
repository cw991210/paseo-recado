import { beforeEach, describe, expect, test, vi } from "vitest";
import { type StartDeps, type StartIssue, createStarter } from "../server/start";
import { buildPrompt, type StartInput } from "../shared/start";
import type { Catalog } from "../shared/catalog";
import type { AgentInfo } from "../server/agents";

// One starter (one request-ID memory) per test, with fixed dependencies.
function starter(d: StartDeps) {
  const start = createStarter();
  return (i: StartInput) => start(i, d);
}

const URL = "https://github.com/octo-org/widgets/issues/7";
const ISSUE: StartIssue = { url: URL, repo: "octo-org/widgets", number: 7, title: "Fix the thing" };
const CATALOG: Catalog = {
  ready: true,
  providers: [
    {
      id: "claude",
      label: "Claude",
      models: [
        { id: "claude/opus", label: "Opus", efforts: [{ id: "high", label: "High" }], defaultEffort: "high", folded: false },
        { id: "claude/plain", label: "Plain", efforts: [], defaultEffort: null, folded: false },
      ],
      modes: [
        { id: "default", label: "Default", fullAccess: false },
        { id: "bypassPermissions", label: "Bypass", fullAccess: true },
      ],
      defaultMode: "default",
      defaultModel: null,
    },
  ],
};

function input(over: Partial<StartInput> = {}): StartInput {
  return {
    requestId: "req-00000001",
    url: URL,
    projectId: null,
    shownProject: "prj_1",
    skills: ["rigor-dev"],
    model: "claude/opus",
    effort: "high",
    mode: "default",
    extra: "",
    confirmAnother: false,
    ...over,
  };
}

function agent(over: Partial<AgentInfo> = {}): AgentInfo {
  return { id: "a1", title: null, archivedAt: null, labels: { issue: URL }, status: "idle", updatedAt: null, provider: null, pending: [], ...over };
}

let create: ReturnType<typeof vi.fn>;
function deps(over: Partial<StartDeps> = {}): StartDeps {
  return {
    issue: async () => ({ ok: true, issue: ISSUE }),
    projects: async () => ({ byRepo: new Map([["octo-org/widgets", [{ id: "prj_1", name: "widgets", dir: "/work/widgets" }]]]), incomplete: false }),
    catalog: async () => CATALOG,
    skills: async () => ["rigor-dev", "grilling"],
    agents: async () => [],
    createWorkspace: create,
    now: () => 0,
    ...over,
  };
}

beforeEach(() => {
  create = vi.fn(async () => ({ workspaceId: "wks_1" }));
});

describe("buildPrompt", () => {
  test("skills in order, then the issue url, then the extra text", () => {
    expect(buildPrompt(["a", "b"], URL, "go")).toBe(`/a /b ${URL} go`);
  });
  test("blank extra and no skills leave only the url", () => {
    expect(buildPrompt([], URL, "  \n ")).toBe(URL);
  });
  test("extra is trimmed", () => {
    expect(buildPrompt(["a"], URL, "  hi \n")).toBe(`/a ${URL} hi`);
  });
});

describe("start", () => {
  test("creates one workspace with the agent: exact arguments", async () => {
    const start = starter(deps());
    const got = await start(input({ skills: ["grilling", "rigor-dev"], extra: " be brief " }));
    expect(got).toEqual({ ok: true, workspaceId: "wks_1" });
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0][0]).toEqual({
      cwd: "/work/widgets",
      projectId: "prj_1",
      workspaceTitle: "#7 Fix the thing",
      idempotencyKey: "req-00000001",
      agent: {
        title: "widgets #7 Fix the thing",
        prompt: `/grilling /rigor-dev ${URL} be brief`,
        labels: { issue: URL },
        config: { provider: "claude/opus", thinkingOptionId: "high", modeId: "default" },
      },
    });
  });

  test("a model without efforts and a null effort is allowed and sends no effort", async () => {
    const got = await starter(deps())(input({ model: "claude/plain", effort: null }));
    expect(got.ok).toBe(true);
    expect(create.mock.calls[0][0].agent.config).toEqual({ provider: "claude/plain", modeId: "default" });
  });

  test("an issue that is not open and assigned is refused", async () => {
    const got = await starter(deps({ issue: async () => ({ ok: false, failure: "not_found" }) }))(input());
    expect(got).toEqual({ ok: false, error: "issue_not_found" });
    expect(create).not.toHaveBeenCalled();
  });

  test("a GitHub failure is reported as such", async () => {
    const got = await starter(deps({ issue: async () => ({ ok: false, failure: "rate_limited" }) }))(input());
    expect(got).toEqual({ ok: false, error: "github_error" });
  });

  test("no matching project: not registered", async () => {
    const got = await starter(deps({ projects: async () => ({ byRepo: new Map(), incomplete: false }) }))(input());
    expect(got).toEqual({ ok: false, error: "not_registered" });
  });

  test("two matching projects and none chosen: choose project", async () => {
    const two = new Map([["octo-org/widgets", [{ id: "prj_1", name: "a", dir: "/a" }, { id: "prj_2", name: "b", dir: "/b" }]]]);
    const start = starter(deps({ projects: async () => ({ byRepo: two, incomplete: false }) }));
    expect(await start(input())).toEqual({ ok: false, error: "choose_project" });
    expect(await start(input({ requestId: "req-00000002", projectId: "prj_2" }))).toEqual({ ok: true, workspaceId: "wks_1" });
    expect(create.mock.calls[0][0]).toMatchObject({ cwd: "/b", projectId: "prj_2" });
  });

  test("when some project folder could not be checked, none is picked for the user", async () => {
    const partial = { byRepo: new Map([["octo-org/widgets", [{ id: "prj_1", name: "widgets", dir: "/work/widgets" }]]]), incomplete: true };
    const start = starter(deps({ projects: async () => partial }));
    expect(await start(input())).toEqual({ ok: false, error: "choose_project" });
    expect(await start(input({ requestId: "req-00000002", projectId: "prj_1" }))).toMatchObject({ ok: true });
  });

  test("a skill name with spaces, a line break, a slash or a control character is refused even if listed", async () => {
    const odd = ["two words", "a\nb", "/lead", "x\u0007"];
    const start = starter(deps({ skills: async () => odd }));
    for (const [i, s] of odd.entries()) {
      expect(await start(input({ requestId: `req-odd-${i}0000`, skills: [s] }))).toEqual({ ok: false, error: "skills_invalid" });
    }
    expect(create).not.toHaveBeenCalled();
  });

  test("a project that does not match the repository is refused", async () => {
    const got = await starter(deps())(input({ projectId: "prj_other" }));
    expect(got).toEqual({ ok: false, error: "not_registered" });
    expect(create).not.toHaveBeenCalled();
  });

  test("extra over 4000 characters or with NUL is refused", async () => {
    const start = starter(deps());
    expect(await start(input({ extra: "x".repeat(4001) }))).toEqual({ ok: false, error: "extra_invalid" });
    expect(await start(input({ requestId: "req-00000002", extra: "a\u0000b" }))).toEqual({ ok: false, error: "extra_invalid" });
    expect(await start(input({ requestId: "req-00000003", extra: "x".repeat(4000) }))).toMatchObject({ ok: true });
  });

  test("unknown or repeated skill is refused", async () => {
    const start = starter(deps());
    expect(await start(input({ skills: ["evil"] }))).toEqual({ ok: false, error: "skills_invalid" });
    expect(await start(input({ requestId: "req-00000002", skills: ["grilling", "grilling"] }))).toEqual({ ok: false, error: "skills_invalid" });
    expect(create).not.toHaveBeenCalled();
  });

  test("a skill the settings list does not hold is refused even if it looks harmless", async () => {
    const got = await starter(deps({ skills: async () => [] }))(input());
    expect(got).toEqual({ ok: false, error: "skills_invalid" });
  });

  test("no skills is allowed", async () => {
    const got = await starter(deps())(input({ skills: [] }));
    expect(got.ok).toBe(true);
    expect(create.mock.calls[0][0].agent.prompt).toBe(URL);
  });

  test("model, effort or mode Paseo does not offer for that provider is refused", async () => {
    const start = starter(deps());
    const bad = [
      { model: "claude/nope" },
      { effort: "max" },
      { mode: "yolo" },
      { model: "codex/opus" },
      { model: "claude/plain", effort: "high" },
      { mode: null },
    ];
    for (const [i, over] of bad.entries()) {
      expect(await start(input({ requestId: `req-bad-${i}0000`, ...over }))).toEqual({ ok: false, error: "option_invalid" });
    }
    expect(create).not.toHaveBeenCalled();
  });

  test("an issue with an unarchived agent needs confirmation", async () => {
    const start = starter(deps({ agents: async () => [agent()] }));
    expect(await start(input())).toEqual({ ok: false, error: "agent_exists" });
    expect(create).not.toHaveBeenCalled();
    expect(await start(input({ requestId: "req-00000002", confirmAnother: true }))).toMatchObject({ ok: true });
  });

  test("archived agents and agents on other issues do not count; the label match ignores case", async () => {
    const others = [agent({ archivedAt: "2026-01-01T00:00:00Z" }), agent({ labels: { issue: "https://github.com/octo-org/widgets/issues/8" } })];
    expect(await starter(deps({ agents: async () => others }))(input())).toMatchObject({ ok: true });
    const upper = [agent({ labels: { issue: URL.toUpperCase().replace("HTTPS://GITHUB.COM", "https://GitHub.com") } })];
    expect(await starter(deps({ agents: async () => upper }))(input({ requestId: "req-00000002" }))).toEqual({ ok: false, error: "agent_exists" });
  });

  test("Paseo unreadable before creating: nothing started", async () => {
    const fail = async () => {
      throw new Error("down");
    };
    expect(await starter(deps({ agents: fail }))(input())).toEqual({ ok: false, error: "paseo_unavailable" });
    expect(await starter(deps({ catalog: fail }))(input())).toEqual({ ok: false, error: "paseo_unavailable" });
    expect(await starter(deps({ projects: fail }))(input())).toEqual({ ok: false, error: "paseo_unavailable" });
    expect(create).not.toHaveBeenCalled();
  });

  test("Paseo create throws: paseo_error", async () => {
    create.mockRejectedValueOnce(new Error("boom"));
    expect(await starter(deps())(input())).toEqual({ ok: false, error: "paseo_error" });
  });

  test("same request ID starts once (two concurrent calls, one create)", async () => {
    let release!: () => void;
    create.mockImplementationOnce(() => new Promise((r) => (release = () => r({ workspaceId: "wks_1" }))));
    const start = starter(deps());
    const a = start(input());
    const b = start(input());
    await vi.waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    release();
    expect(await a).toEqual({ ok: true, workspaceId: "wks_1" });
    expect(await b).toEqual({ ok: true, workspaceId: "wks_1" });
    expect(create).toHaveBeenCalledTimes(1);
  });

  test("a repeated request ID returns the first answer, also later", async () => {
    const start = starter(deps());
    await start(input());
    expect(await start(input({ skills: ["grilling"] }))).toEqual({ ok: true, workspaceId: "wks_1" });
    expect(create).toHaveBeenCalledTimes(1);
  });

  test("request IDs are forgotten after 10 minutes", async () => {
    let t = 0;
    const start = starter(deps({ now: () => t }));
    await start(input());
    t = 10 * 60_000 + 1;
    await start(input());
    expect(create).toHaveBeenCalledTimes(2);
  });

  test("two concurrent starts on one issue with different IDs: the second is told an agent is starting", async () => {
    let release!: () => void;
    create.mockImplementationOnce(() => new Promise((r) => (release = () => r({ workspaceId: "wks_1" }))));
    const start = starter(deps());
    const a = start(input());
    await vi.waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    expect(await start(input({ requestId: "req-00000002" }))).toEqual({ ok: false, error: "agent_exists" });
    release();
    await a;
  });
});

describe("start retries", () => {
  test("after a Paseo failure the same request ID tries again (Paseo's idempotency key dedupes)", async () => {
    create.mockRejectedValueOnce(new Error("relay dropped"));
    const start = starter(deps());
    expect(await start(input())).toEqual({ ok: false, error: "paseo_error" });
    expect(await start(input())).toEqual({ ok: true, workspaceId: "wks_1" });
    expect(create).toHaveBeenCalledTimes(2);
    expect(create.mock.calls[1][0].idempotencyKey).toBe(create.mock.calls[0][0].idempotencyKey);
  });
});

describe("start review fixes", () => {
  test("a start on its way locks the issue before reading agents: a slow agent read cannot miss it", async () => {
    let releaseRead!: () => void;
    let reads = 0;
    const agentsList: AgentInfo[] = [];
    const d = deps({
      agents: async () => {
        reads++;
        if (reads === 1) await new Promise<void>((r) => (releaseRead = r));
        return [...agentsList];
      },
    });
    create.mockImplementation(async () => {
      agentsList.push(agent({ id: "made" }));
      return { workspaceId: "wks_1" };
    });
    const start = starter(d);
    const a = start(input());
    await vi.waitFor(() => expect(reads).toBe(1));
    // B arrives while A's agent read is slow; A has not created yet.
    expect(await start(input({ requestId: "req-00000002" }))).toEqual({ ok: false, error: "agent_exists" });
    releaseRead();
    expect(await a).toMatchObject({ ok: true });
    expect(create).toHaveBeenCalledTimes(1);
  });

  test("the prompt carries the URL the form previewed; the label carries GitHub's own", async () => {
    const canonical = "https://github.com/Octo-Org/Widgets/issues/7";
    const d = deps({ issue: async () => ({ ok: true, issue: { ...ISSUE, url: canonical, repo: "Octo-Org/Widgets" } }) });
    await starter(d)(input({ skills: [] }));
    expect(create.mock.calls[0][0].agent.prompt).toBe(URL);
    expect(create.mock.calls[0][0].agent.labels).toEqual({ issue: canonical });
  });

  test("an automatic project pick must be the one the form showed", async () => {
    const one = (id: string) => ({ byRepo: new Map([["octo-org/widgets", [{ id, name: id, dir: `/${id}` }]]]), incomplete: false });
    expect(await starter(deps({ projects: async () => one("prj_1") }))(input({ projectId: null, shownProject: "prj_1" }))).toMatchObject({ ok: true });
    expect(await starter(deps({ projects: async () => one("prj_9") }))(input({ projectId: null, shownProject: "prj_1" }))).toEqual({ ok: false, error: "choose_project" });
  });
});

describe("re-review fixes", () => {
  test("an automatic pick needs the project the form showed", async () => {
    expect(await starter(deps())(input({ projectId: null, shownProject: null }))).toEqual({ ok: false, error: "choose_project" });
  });

  test("a refusal is not remembered: the same ID can be sent again once the cause is gone", async () => {
    let github = false;
    const d = deps({ issue: async () => (github ? { ok: true, issue: ISSUE } : { ok: false, failure: "gh_failed" }) });
    const start = starter(d);
    expect(await start(input())).toEqual({ ok: false, error: "github_error" });
    github = true;
    expect(await start(input())).toMatchObject({ ok: true });
  });
});

describe("re-review round 3", () => {
  test("a start still running after 10 minutes keeps its request ID", async () => {
    let finish!: (v: { workspaceId: string }) => void;
    create.mockImplementation(() => new Promise((r) => (finish = r)));
    let now = 0;
    const start = starter(deps({ now: () => now }));
    const first = start(input());
    await vi.waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    now = 11 * 60_000;
    const again = start(input());
    finish({ workspaceId: "wks_1" });
    expect(await again).toEqual(await first);
    expect(create).toHaveBeenCalledTimes(1);
  });
});
