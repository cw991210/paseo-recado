import { describe, expect, test } from "vitest";
import { readCatalog, type Snapshot, type SnapshotEntry } from "../server/catalog";
import { findChoice } from "../shared/catalog";

function entry(over: Partial<SnapshotEntry> & { provider: string }): SnapshotEntry {
  return { status: "ready", enabled: true, models: [], modes: [], ...over };
}
const snap = (...entries: SnapshotEntry[]) => async () => ({ entries });

describe("readCatalog", () => {
  test("maps every ready provider with its models, efforts and modes", async () => {
    const got = await readCatalog(
      snap(
        entry({
          provider: "claude",
          label: "Claude",
          models: [
            {
              provider: "claude",
              id: "opus",
              label: "Opus",
              thinkingOptions: [
                { id: "low", label: "Low" },
                { id: "high", label: "High" },
              ],
              defaultThinkingOptionId: "high",
            },
          ],
          modes: [
            { id: "default", label: "Default" },
            { id: "bypassPermissions", label: "Bypass", isUnattended: true },
          ],
          defaultModeId: "default",
        }),
      ),
    );
    expect(got).toEqual({
      ready: true,
      providers: [
        {
          id: "claude",
          label: "Claude",
          models: [
            {
              id: "claude/opus",
              label: "Opus",
              efforts: [
                { id: "low", label: "Low" },
                { id: "high", label: "High" },
              ],
              defaultEffort: "high",
              folded: false,
            },
          ],
          defaultModel: null,
          modes: [
            { id: "default", label: "Default", fullAccess: false },
            { id: "bypassPermissions", label: "Bypass", fullAccess: true },
          ],
          defaultMode: "default",
        },
      ],
    });
  });

  test("unavailable, failed and disabled providers are left out", async () => {
    const got = await readCatalog(
      snap(
        entry({ provider: "a", status: "unavailable" }),
        entry({ provider: "b", status: "error" }),
        entry({ provider: "c", enabled: false }),
        entry({ provider: "d" }),
      ),
    );
    expect(got.providers.map((p) => p.id)).toEqual(["d"]);
    expect(got.ready).toBe(true);
  });

  test("a provider still loading makes the catalog not ready and is left out", async () => {
    const got = await readCatalog(snap(entry({ provider: "a", status: "loading" }), entry({ provider: "b" })));
    expect(got.ready).toBe(false);
    expect(got.providers.map((p) => p.id)).toEqual(["b"]);
  });

  test("model with no efforts has empty efforts and null default", async () => {
    const got = await readCatalog(snap(entry({ provider: "p", models: [{ provider: "p", id: "m", label: "M" }] })));
    expect(got.providers[0].models[0]).toEqual({ id: "p/m", label: "M", efforts: [], defaultEffort: null, folded: false });
  });

  test("a default effort the model does not list falls back to null", async () => {
    const got = await readCatalog(
      snap(entry({ provider: "p", models: [{ provider: "p", id: "m", label: "M", thinkingOptions: [{ id: "x", label: "X" }], defaultThinkingOptionId: "y" }] })),
    );
    expect(got.providers[0].models[0].defaultEffort).toBeNull();
  });

  test("models Paseo marks unselectable are left out", async () => {
    const got = await readCatalog(
      snap(entry({ provider: "p", models: [{ provider: "p", id: "a", label: "A", isSelectable: false }, { provider: "p", id: "b", label: "B" }] })),
    );
    expect(got.providers[0].models.map((m) => m.id)).toEqual(["p/b"]);
  });

  test("provider with no modes has empty modes and null default", async () => {
    const got = await readCatalog(snap(entry({ provider: "p" })));
    expect(got.providers[0]).toMatchObject({ modes: [], defaultMode: null, defaultModel: null });
  });

  test("default mode is the provider's own", async () => {
    const got = await readCatalog(
      snap(entry({ provider: "p", modes: [{ id: "plan", label: "Plan" }, { id: "auto", label: "Auto" }], defaultModeId: "auto" })),
    );
    expect(got.providers[0].defaultMode).toBe("auto");
  });

  test("a full-access provider default is never preselected", async () => {
    const got = await readCatalog(
      snap(
        entry({
          provider: "p",
          modes: [
            { id: "bypassPermissions", label: "Bypass", isUnattended: true },
            { id: "ask", label: "Ask" },
          ],
          defaultModeId: "bypassPermissions",
        }),
      ),
    );
    expect(got.providers[0].defaultMode).toBe("ask");
  });

  test("bypassPermissions counts as full access even without Paseo's flags", async () => {
    const got = await readCatalog(snap(entry({ provider: "p", modes: [{ id: "bypassPermissions", label: "B" }, { id: "full-access", label: "F" }, { id: "x", label: "X", colorTier: "dangerous" }] })));
    expect(got.providers[0].modes.map((m) => m.fullAccess)).toEqual([true, true, true]);
  });

  test("no default when the provider has none or names a missing mode", async () => {
    const got = await readCatalog(snap(entry({ provider: "p", modes: [{ id: "a", label: "A" }], defaultModeId: "zzz" })));
    expect(got.providers[0].defaultMode).toBeNull();
  });
});

describe("findChoice", () => {
  const catalog = {
    ready: true,
    providers: [
      {
        id: "p",
        label: "P",
        models: [
          { id: "p/m", label: "M", efforts: [{ id: "low", label: "Low" }], defaultEffort: "low", folded: false },
          { id: "p/plain", label: "Plain", efforts: [], defaultEffort: null, folded: false },
        ],
        modes: [{ id: "ask", label: "Ask", fullAccess: false }],
        defaultMode: "ask",
        defaultModel: null,
      },
      { id: "q", label: "Q", models: [{ id: "q/n", label: "N", efforts: [], defaultEffort: null, folded: false }], modes: [], defaultMode: null, defaultModel: null },
    ],
  };
  test("a fully offered choice is found", () => {
    expect(findChoice(catalog, { model: "p/m", effort: "low", mode: "ask" })?.model.id).toBe("p/m");
  });
  test("an unknown model, effort or mode is not", () => {
    expect(findChoice(catalog, { model: "p/zz", effort: "low", mode: "ask" })).toBeNull();
    expect(findChoice(catalog, { model: "p/m", effort: "max", mode: "ask" })).toBeNull();
    expect(findChoice(catalog, { model: "p/m", effort: "low", mode: "yolo" })).toBeNull();
  });
  test("a model without efforts needs a null effort; a provider without modes a null mode", () => {
    expect(findChoice(catalog, { model: "p/plain", effort: null, mode: "ask" })).not.toBeNull();
    expect(findChoice(catalog, { model: "p/plain", effort: "low", mode: "ask" })).toBeNull();
    expect(findChoice(catalog, { model: "q/n", effort: null, mode: null })).not.toBeNull();
    expect(findChoice(catalog, { model: "q/n", effort: null, mode: "ask" })).toBeNull();
  });
  test("a model of another provider does not match by its bare name", () => {
    expect(findChoice(catalog, { model: "q/m", effort: "low", mode: "ask" })).toBeNull();
  });
});

describe("settings ids", () => {
  test("follow Paseo's settings id rule", async () => {
    const { recadoSettings, lastStartSettings } = await import("../shared/settings");
    for (const s of [recadoSettings, lastStartSettings]) expect(s.id).toMatch(/^[a-z][a-z0-9_-]*$/);
  });
});

describe("readCatalog folding and default model", () => {
  test("the user's shown models come first, in their order; the rest are folded", async () => {
    const got = await readCatalog(
      snap(entry({ provider: "p", shownModels: ["c", "a"], models: ["a", "b", "c"].map((id) => ({ provider: "p", id, label: id.toUpperCase() })) })),
    );
    expect(got.providers[0].models.map((m) => [m.id, m.folded])).toEqual([
      ["p/c", false],
      ["p/a", false],
      ["p/b", true],
    ]);
  });
  test("without shown models, previous-release models are folded", async () => {
    const got = await readCatalog(snap(entry({ provider: "p", models: [{ provider: "p", id: "old", label: "Old", legacy: true }, { provider: "p", id: "new", label: "New" }] })));
    expect(got.providers[0].models.map((m) => [m.id, m.folded])).toEqual([
      ["p/new", false],
      ["p/old", true],
    ]);
  });
  test("the provider's default model is named", async () => {
    const got = await readCatalog(snap(entry({ provider: "p", models: [{ provider: "p", id: "a", label: "A" }, { provider: "p", id: "b", label: "B", isDefault: true }] })));
    expect(got.providers[0].defaultModel).toBe("p/b");
  });
});

describe("readCatalog on a snapshot recorded from a real daemon", () => {
  test("ready providers only; full-access modes flagged; no full-access default", async () => {
    const fixture = (await import("./fixtures/providers-snapshot.json")).default as unknown as Snapshot;
    const got = await readCatalog(async () => fixture);
    expect(got.ready).toBe(true);
    expect(got.providers.map((p) => p.id)).toEqual(["claude", "codex", "antigravity"]);
    for (const p of got.providers) {
      expect(p.models.length).toBeGreaterThan(0);
      expect(p.models.some((m) => !m.folded)).toBe(true);
      if (p.defaultMode !== null) expect(p.modes.find((m) => m.id === p.defaultMode)?.fullAccess).toBe(false);
      for (const m of p.modes) if (/bypass|full-access/i.test(m.id)) expect(m.fullAccess).toBe(true);
    }
    const claude = got.providers[0];
    expect(claude.defaultMode).toBe("auto");
    expect(claude.models.find((m) => m.id === "claude/claude-opus-5-5")).toMatchObject({ folded: false, defaultEffort: "medium" });
    // Antigravity's own default is full access, so the first mode that asks is preselected.
    expect(got.providers[2].defaultMode).toBe("default");
  });
});

test("a provider with no modes to pick whose default skips permission prompts is left out", async () => {
  const c = await readCatalog(async () => ({
    entries: [
      entry({ provider: "wild", status: "ready", models: [{ provider: "wild", id: "m", label: "M" }], modes: [], defaultModeId: "yolo" }),
      entry({ provider: "calm", status: "ready", models: [{ provider: "calm", id: "m", label: "M" }], modes: [], defaultModeId: "default" }),
    ],
  }));
  expect(c.providers.map((p) => p.id)).toEqual(["calm"]);
});
