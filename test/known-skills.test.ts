import { describe, expect, test } from "vitest";
import type { AgentInfo } from "../server/agents";
import { type KnownSkillsDeps, readSkillAnswers } from "../server/known-skills";
import { applyAnswers, MAX_DESCRIPTION, mergeKnown } from "../shared/known-skills";

function agent(over: Partial<AgentInfo> & { id: string }): AgentInfo {
  return { title: null, archivedAt: null, labels: {}, status: "idle", updatedAt: "2026-01-01T00:00:00Z", pending: [], provider: "claude", ...over };
}
const entry = (name: string, kind?: "skill" | "command") => ({ name, description: `about ${name}`, argumentHint: "", kind });

function deps(over: Partial<KnownSkillsDeps> = {}): KnownSkillsDeps {
  return { agents: async () => [], commands: async () => ({ commands: [], error: null }), timeoutMs: 1_000, ...over };
}

describe("readSkillAnswers", () => {
  test("asks the newest unarchived agent of each provider; names lose a leading slash", async () => {
    const asked: string[] = [];
    const answers = await readSkillAnswers(
      deps({
        agents: async () => [
          agent({ id: "claude-old", updatedAt: "2026-12-01T00:00:00Z" }),
          agent({ id: "claude-new", updatedAt: "2026-12-10T00:00:00Z" }),
          agent({ id: "claude-archived", updatedAt: "2026-12-14T00:00:00Z", archivedAt: "2026-12-14T01:00:00Z" }),
          agent({ id: "codex-1", provider: "codex", updatedAt: "2026-12-02T00:00:00Z" }),
          agent({ id: "unknown", provider: null, updatedAt: "2026-12-14T00:00:00Z" }),
        ],
        commands: async (id) => {
          asked.push(id);
          if (id === "claude-new") return { commands: [entry("/superpowers:brainstorming", "skill"), entry("/review", "command"), entry("rigor-dev")], error: null };
          return { commands: [entry("$plan", "skill"), entry("astra-skill", "skill")], error: null };
        },
      }),
    );
    expect(asked.sort()).toEqual(["claude-new", "codex-1"]);
    expect(answers).toEqual({
      claude: [
        { name: "superpowers:brainstorming", description: "about /superpowers:brainstorming" },
        { name: "review", description: "about /review" },
        { name: "rigor-dev", description: "about rigor-dev" },
      ],
      // "$plan" fails the skill-name rule and is left out.
      codex: [{ name: "astra-skill", description: "about astra-skill" }],
    });
  });

  test("a provider that reports an error, throws, times out, or lists nothing usable is left out", async () => {
    const cases: KnownSkillsDeps["commands"][] = [
      async () => ({ commands: [], error: "not supported" }),
      async () => {
        throw new Error("closed");
      },
      () => new Promise(() => {}),
      async () => ({ commands: [], error: null }),
      async () => ({ commands: [entry("two words")], error: null }),
    ];
    for (const commands of cases) {
      expect(await readSkillAnswers(deps({ agents: async () => [agent({ id: "c" })], commands, timeoutMs: 20 }))).toEqual({});
    }
  });

  test("one provider failing does not drop another's answer", async () => {
    const answers = await readSkillAnswers(
      deps({
        agents: async () => [agent({ id: "c" }), agent({ id: "x", provider: "codex" })],
        commands: async (id) => (id === "c" ? { commands: [], error: "down" } : { commands: [entry("a")], error: null }),
      }),
    );
    expect(answers).toEqual({ codex: [{ name: "a", description: "about a" }] });
  });

  test("no agents, or no readable agent list, gives no answers", async () => {
    expect(await readSkillAnswers(deps())).toEqual({});
    expect(await readSkillAnswers(deps({ agents: () => Promise.reject(new Error("down")) }))).toEqual({});
  });

  test("descriptions are cut to one line's worth", async () => {
    const long = "d".repeat(500);
    const answers = await readSkillAnswers(deps({ agents: async () => [agent({ id: "c" })], commands: async () => ({ commands: [{ name: "a", description: long, argumentHint: "" }], error: null }) }));
    expect(answers.claude[0].description).toBe("d".repeat(MAX_DESCRIPTION));
  });

  test("repeated names are kept once, in the order reported", async () => {
    const answers = await readSkillAnswers(deps({ agents: async () => [agent({ id: "c" })], commands: async () => ({ commands: [entry("a"), entry("/a"), entry("b")], error: null }) }));
    expect(answers.claude.map((s) => s.name)).toEqual(["a", "b"]);
  });
});

describe("applyAnswers", () => {
  const old = {
    providers: { claude: { readAt: "old", names: ["gone", "both"] }, codex: { readAt: "old", names: ["kept", "both"] } },
    descriptions: { gone: "g", both: "old both", kept: "k" },
  };
  test("replaces only the providers that answered, takes the new descriptions, and drops unlisted ones", () => {
    expect(applyAnswers(old, { claude: [{ name: "fresh", description: "f" }, { name: "both", description: "new both" }] }, "now")).toEqual({
      providers: { claude: { readAt: "now", names: ["fresh", "both"] }, codex: old.providers.codex },
      descriptions: { fresh: "f", both: "new both", kept: "k" },
    });
  });
  test("no answers: nothing to save", () => {
    expect(applyAnswers(old, {}, "now")).toBeNull();
  });
});

describe("mergeKnown", () => {
  test("joins the providers' lists in provider order, each exact name once, null when none was read", () => {
    expect(mergeKnown({ providers: {}, descriptions: {} })).toBeNull();
    expect(
      mergeKnown({
        providers: { codex: { readAt: "", names: ["Shared", "x"] }, claude: { readAt: "", names: ["shared", "x"] } },
        descriptions: { shared: "s", x: "x d", Shared: "S" },
      }),
    ).toEqual([
      { name: "shared", description: "s" },
      { name: "x", description: "x d" },
      { name: "Shared", description: "S" },
    ]);
  });
});
