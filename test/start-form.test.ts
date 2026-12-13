import { describe, expect, test } from "vitest";
import type { Catalog } from "../shared/catalog";
import { addSkill, canOpen, firstChoice, openOn, pickModel } from "../shared/start-form";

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
