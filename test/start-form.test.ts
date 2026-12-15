import { describe, expect, test } from "vitest";
import type { Catalog } from "../shared/catalog";
import { addSkill, canOpen, firstChoice, isKnown, openOn, pickModel, removeSkill, suggestSkills } from "../shared/start-form";

const CATALOG: Catalog = {
  ready: true,
  providers: [
    {
      id: "claude",
      label: "Claude",
      models: [
        { id: "claude/opus", label: "Opus", efforts: [{ id: "low", label: "Low" }, { id: "high", label: "High" }], defaultEffort: "high", folded: false },
        { id: "claude/haiku", label: "Haiku", efforts: [{ id: "low", label: "Low" }], defaultEffort: "low", folded: false },
      ],
      modes: [
        { id: "bypassPermissions", label: "Bypass", fullAccess: true },
        { id: "default", label: "Default", fullAccess: false },
      ],
      defaultMode: "default",
      defaultModel: null,
    },
    {
      id: "codex",
      label: "Codex",
      models: [{ id: "codex/astra", label: "Astra", efforts: [], defaultEffort: null, folded: false }],
      modes: [{ id: "auto", label: "Auto", fullAccess: false }],
      defaultMode: "auto",
      defaultModel: null,
    },
  ],
};

describe("openOn", () => {
  test("a remembered choice Paseo still offers opens on the summary", () => {
    const last = { skills: ["a"], model: "claude/opus", effort: "low", mode: "bypassPermissions" };
    expect(openOn(CATALOG, last, ["a", "b"])).toEqual({ summary: true, choice: last });
  });
  test("nothing remembered opens the full form with defaults, never a full-access mode", () => {
    expect(openOn(CATALOG, null, ["a"])).toEqual({ summary: false, choice: { skills: [], model: "claude/opus", effort: "high", mode: "default" } });
  });
  test("a remembered model, effort, mode or skill that is gone opens the full form, keeping what still fits", () => {
    expect(openOn(CATALOG, { skills: ["a"], model: "claude/gone", effort: "low", mode: "default" }, ["a"])).toEqual({
      summary: false,
      choice: { skills: ["a"], model: "claude/opus", effort: "high", mode: "default" },
    });
    expect(openOn(CATALOG, { skills: ["a", "removed"], model: "claude/haiku", effort: "low", mode: "default" }, ["a"])).toEqual({
      summary: false,
      choice: { skills: ["a"], model: "claude/haiku", effort: "low", mode: "default" },
    });
    expect(openOn(CATALOG, { skills: [], model: "claude/haiku", effort: "max", mode: "default" }, [])).toEqual({
      summary: false,
      choice: { skills: [], model: "claude/haiku", effort: "low", mode: "default" },
    });
  });
  test("an empty catalog gives no choice", () => {
    expect(openOn({ ready: true, providers: [] }, null, [])).toBeNull();
  });
});

describe("pickModel", () => {
  test("keeps an effort the new model offers, else takes its default; keeps the mode within one provider", () => {
    const c = { skills: [], model: "claude/opus", effort: "low", mode: "bypassPermissions" };
    expect(pickModel(CATALOG, c, "claude/haiku")).toEqual({ ...c, model: "claude/haiku", effort: "low" });
    expect(pickModel(CATALOG, { ...c, effort: "high" }, "claude/haiku")).toEqual({ ...c, model: "claude/haiku", effort: "low" });
  });
  test("another provider gets its own default mode and no effort when the model has none", () => {
    const c = { skills: ["a"], model: "claude/opus", effort: "high", mode: "bypassPermissions" };
    expect(pickModel(CATALOG, c, "codex/astra")).toEqual({ skills: ["a"], model: "codex/astra", effort: null, mode: "auto" });
  });
});

describe("firstChoice", () => {
  test("the first model of the first provider with its defaults", () => {
    expect(firstChoice(CATALOG)).toEqual({ skills: [], model: "claude/opus", effort: "high", mode: "default" });
  });
});

describe("addSkill", () => {
  test("adds a valid new name, trimmed, and drops a leading slash", () => {
    expect(addSkill(["a"], " /rigor-dev ")).toEqual({ ok: true, skills: ["a", "rigor-dev"] });
    expect(addSkill([], "pstack:poteto-mode")).toEqual({ ok: true, skills: ["pstack:poteto-mode"] });
  });
  test("refuses duplicates, blanks, spaces and odd characters", () => {
    expect(addSkill(["a"], "a")).toEqual({ ok: false, reason: "duplicate" });
    expect(addSkill([], "  ")).toEqual({ ok: false, reason: "invalid" });
    expect(addSkill([], "two words")).toEqual({ ok: false, reason: "invalid" });
    expect(addSkill([], "a\nb")).toEqual({ ok: false, reason: "invalid" });
  });
});

describe("openOn review fixes", () => {
  test("a remembered mode is never carried to another provider", () => {
    const only = { ready: true, providers: [{ ...CATALOG.providers[1], modes: [{ id: "auto", label: "Auto", fullAccess: false }, { id: "full-access", label: "Full", fullAccess: true }], defaultMode: "auto" }] };
    const got = openOn(only, { skills: [], model: "gone/x", effort: null, mode: "full-access" }, []);
    expect(got?.choice.mode).toBe("auto");
  });
});

describe("canOpen", () => {
  const partial = { ...CATALOG, ready: false };
  const last = { skills: [], model: "claude/opus", effort: "high", mode: "default" };
  test("opens at once when every provider is read", () => {
    expect(canOpen(CATALOG, null, [], false)).toBe(true);
  });
  test("opens at once on a half-read list when the remembered choice is already offered", () => {
    expect(canOpen(partial, last, [], false)).toBe(true);
    expect(canOpen(partial, { ...last, model: "gone/x" }, [], false)).toBe(false);
  });
  test("otherwise waits briefly, then opens with what was read", () => {
    expect(canOpen(partial, null, [], false)).toBe(false);
    expect(canOpen(partial, null, [], true)).toBe(true);
  });
  test("a half-read list with nothing in it keeps waiting", () => {
    expect(canOpen({ ready: false, providers: [] }, null, [], true)).toBe(false);
  });
});

const KNOWN = [
  { name: "superpowers:brainstorming", description: "Use before any creative work" },
  { name: "rigor-dev", description: "Dev router" },
  { name: "product-management:brainstorm", description: "Brainstorm a product idea" },
];

describe("suggestSkills", () => {
  test("no list or an empty query suggests nothing", () => {
    expect(suggestSkills(null, "brain", [])).toEqual([]);
    expect(suggestSkills(KNOWN, "", [])).toEqual([]);
    expect(suggestSkills(KNOWN, " / ", [])).toEqual([]);
  });
  test("the query is trimmed, loses a leading slash, and ignores case", () => {
    expect(suggestSkills(KNOWN, " /Brainstorming ", []).map((s) => s.name)).toEqual(["superpowers:brainstorming"]);
  });
  test("a namespaced skill is found by its short name", () => {
    expect(suggestSkills(KNOWN, "brainstorm", []).map((s) => s.name)).toEqual(["superpowers:brainstorming", "product-management:brainstorm"]);
  });
  test("saved names are left out", () => {
    expect(suggestSkills(KNOWN, "brain", ["superpowers:brainstorming"]).map((s) => s.name)).toEqual(["product-management:brainstorm"]);
  });
  test("name matches come before description matches", () => {
    expect(suggestSkills(KNOWN, "creative", []).map((s) => s.name)).toEqual(["superpowers:brainstorming"]);
    const list = [
      { name: "aaa", description: "mentions dev" },
      { name: "dev-tool", description: "" },
    ];
    expect(suggestSkills(list, "dev", []).map((s) => s.name)).toEqual(["dev-tool", "aaa"]);
  });
  test("at most 8", () => {
    const many = Array.from({ length: 300 }, (_, i) => ({ name: `s${i}`, description: "s" }));
    expect(suggestSkills(many, "s", [])).toHaveLength(8);
  });
});

describe("isKnown", () => {
  test("null without a list; otherwise an exact name, ignoring case", () => {
    expect(isKnown(null, "anything")).toBeNull();
    expect(isKnown(KNOWN, "Rigor-Dev")).toBe(true);
    expect(isKnown(KNOWN, "brainstorming")).toBe(false);
    expect(isKnown([], "rigor")).toBe(false);
  });
});

describe("removeSkill", () => {
  const c = { skills: ["a", "b"], model: "claude/opus", effort: "high", mode: "default" };
  test("drops the name from the saved list and from the choice, keeping the order", () => {
    expect(removeSkill(c, ["a", "b", "c"], "a")).toEqual({ choice: { ...c, skills: ["b"] }, saved: ["b", "c"] });
  });
  test("a name chosen but not saved (remembered from last time) leaves the saved list as it is", () => {
    expect(removeSkill(c, ["c"], "b")).toEqual({ choice: { ...c, skills: ["a"] }, saved: ["c"] });
  });
});
