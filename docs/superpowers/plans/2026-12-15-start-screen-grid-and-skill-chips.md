# Start screen: model grid and skill chips Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The start screen lays the model list out as a 1/2/3-column grid by width, and skills are added, marked and removed as chips on the start screen with autocomplete from the skills a live agent reports.

**Architecture:** Pure helpers in `shared/` (column count, suggestion filter, known-name check) carry the logic and the tests. A new server RPC reads the skill list from the newest live Claude agent through `paseo.agents.ref(id).commands()` and caches it in a host setting, returning the cache when no agent can answer. `client/start.tsx` uses both; the skills editor leaves `client/settings.tsx`.

**Tech Stack:** TypeScript, React Native (react-native-web in Paseo), `@getpaseo/plugin` 0.21.1, zod 4, vitest.

**Spec:** `docs/superpowers/specs/2026-12-15-start-screen-grid-and-skill-chips-design.md` (issue cw991210/issue-board#79)

## Global Constraints

- Column count: 1 on a phone (390 px), 2 at 1000 px, 3 at 1540 px; the longest shown model name never truncates.
- Skill names still pass `SKILL_NAME` (`shared/start.ts:9`) and are stored without the leading `/`; at most `MAX_SKILLS` (50) chosen.
- With no cached list: no suggestions, no warning, typed names accepted as today.
- Warning copy: `Not in the skills Claude reported.` with an `Add anyway` button; a chip of a missing name shows `⚠` before `/name`.
- Saved skills stay in the existing `recadoSettings.skills` (no migration).
- Settings IDs match `^[a-z][a-z0-9_-]*$`; RPC names match `^[a-z][a-z0-9._-]*$`; a `scope: "host"` setting must also be passed to `server.registerSettings`.
- `npm run typecheck`, `npm test`, `npm run audit:client` pass after every task.

## Review Focus

1. A name typed with a leading `/`, spaces or different case (`/Rigor-Dev `) — expect it trimmed and de-slashed like `addSkill` does, and matched to the known list case-insensitively. Test in Task 3.
2. `commands()` returns `{ error: "…" }` or throws, or the newest Claude agent is closed — expect the previous cache, never an empty list that turns every chip ⚠. Test in Task 2.
3. A list of several hundred entries (plugins included) — expect at most 8 suggestions and name matches before description matches. Test in Task 3.
4. A namespaced name (`superpowers:brainstorming`) typed as its short part (`brainstorming`) — expect the namespaced entry suggested, and the short name, if added anyway, marked ⚠. Test in Task 3.
5. Removing (✕) a chip that is currently chosen, including one restored by "Same as last time" — expect it dropped from the choice and the prompt preview at once. Test in Task 4 (`removeSkill`).

---

### Task 1: Model list as a responsive grid

**Files:**
- Create: `shared/model-grid.ts`
- Modify: `client/start.tsx:513-537` (the Model section of `FullForm`)
- Test: `test/model-grid.test.ts`

**Interfaces:**
- Produces: `modelColumns(width: number): 1 | 2 | 3`

- [ ] **Step 1: Write the failing test**

```ts
import { modelColumns } from "../shared/model-grid";
test("columns by the form's width", () => {
  expect(modelColumns(358)).toBe(1); // 390 px phone minus padding
  expect(modelColumns(0)).toBe(1); // before the first layout
  expect(modelColumns(968)).toBe(2); // 1000 px window
  expect(modelColumns(1508)).toBe(3); // 1540 px window
});
```

- [ ] **Step 2: Run** `npx vitest run test/model-grid.test.ts` — Expected: FAIL (module not found).
- [ ] **Step 3: Implement `modelColumns`** in `shared/model-grid.ts`: below 640 → 1, below 1200 → 2, else 3 (each column then stays ≥ 320 px, wider than "Orchestrator (Carbon)").
- [ ] **Step 4: Use it in `FullForm`**: measure the Model box with `onLayout` (state `width`, initial 0); inside each provider group wrap the `Radio`s in a `flexDirection: "row", flexWrap: "wrap"` view and give each a wrapper of width `${100 / modelColumns(width)}%`. Headings, borders and "More models" unchanged.
- [ ] **Step 5: Run** `npm run typecheck && npm test` — Expected: PASS.
- [ ] **Step 6: Render check** (dev loop: `paseo plugin install --id recado-79 ~/Desktop/projects/paseo-recado-79`, Aside at `/plugin/recado-79/surface/main`): full form at 1540, 1000 and 390 wide; 3/2/1 columns; at 1540 Effort and Permission mode visible without scrolling. Save before shots (from `main`) and after shots outside the repo.
- [ ] **Step 7: Commit** `git commit -m "Model list as a grid by width (cw991210/issue-board#79)"`

### Task 2: Read and cache the skills a live agent reports

**Files:**
- Create: `server/known-skills.ts`, `shared/known-skills.ts`
- Modify: `server/agents.ts` (carry `provider`), `shared/settings.ts`, `index.server.ts`
- Test: `test/known-skills.test.ts`, `test/server-wiring.test.ts`

**Interfaces:**
- Produces (shared): `SkillEntry = { name: string; description: string }`; `knownSkillsRpc` named `recado.known-skills`, input `{}`, output `{ skills: SkillEntry[] | null; readAt: string | null }`; `knownSkillsSettings` (`id: "known-skills"`, `scope: "host"`, schema `{ skills: SkillEntry[] | null (default null), readAt: string | null (default null) }`).
- Produces (server): `readKnownSkills(deps: { agents(): Promise<AgentInfo[]>; commands(agentId: string): Promise<{ commands: { name: string; description: string; kind?: string }[]; error: string | null }>; cache(): Promise<{ skills: SkillEntry[] | null; readAt: string | null }>; save(v: { skills: SkillEntry[]; readAt: string }): Promise<void>; now(): Date }): Promise<{ skills: SkillEntry[] | null; readAt: string | null }>`
- `AgentInfo` gains `provider: string | null` (from the list entry's `agent.provider`; check the field name in a live `paseo.agents.list` before relying on it).

- [ ] **Step 1: Write the failing tests** in `test/known-skills.test.ts`:
  - `reads the newest unarchived claude agent and saves its skills`: agents `[codex newer, claude older, claude archived newest]` → `commands` called with the older claude id; result names have no leading `/`, entries keep `kind: "skill"` and `kind: "command"` and `kind` undefined; `save` called with `readAt` = `now().toISOString()`.
  - `keeps the cache when commands reports an error`: `commands` → `{ commands: [], error: "x" }` → returns the cache, `save` not called.
  - `keeps the cache when commands throws or no claude agent exists`: same expectation.
  - `drops entries whose name fails SKILL_NAME and repeats`.
- [ ] **Step 2: Run** `npx vitest run test/known-skills.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** `readKnownSkills`, the shared schema/RPC/setting, and `provider` in `readAgents`.
- [ ] **Step 4: Wire** in `index.server.ts`: `server.registerSettings(knownSkillsSettings)`; `server.handle(knownSkillsRpc, …)` with `commands: (id) => paseo.agents.ref(id).commands()`. Add the RPC and setting to `test/server-wiring.test.ts` the way the others are listed.
- [ ] **Step 5: Run** `npm run typecheck && npm test` — Expected: PASS.
- [ ] **Step 6: Live probe**: call the RPC through the dev plugin with a Claude agent running; confirm the list contains `superpowers:brainstorming` and `rigor-dev` (record which `kind` each has in the commit message).
- [ ] **Step 7: Commit** `git commit -m "Read the skills a live Claude agent reports, cached on the host (cw991210/issue-board#79)"`

### Task 3: Suggestion filter and known-name check

**Files:**
- Modify: `shared/start-form.ts`
- Test: `test/start-form.test.ts`

**Interfaces:**
- Consumes: `SkillEntry` (Task 2), `addSkill` (existing, `shared/start-form.ts:59`).
- Produces: `suggestSkills(known: SkillEntry[] | null, query: string, saved: string[]): SkillEntry[]`; `isKnown(known: SkillEntry[] | null, name: string): boolean | null`.

- [ ] **Step 1: Write the failing tests**

```ts
const known = [
  { name: "superpowers:brainstorming", description: "Use before any creative work" },
  { name: "rigor-dev", description: "Dev router" },
  { name: "product-management:brainstorm", description: "Brainstorm a product idea" },
];
test("suggestSkills", () => {
  expect(suggestSkills(null, "brain", [])).toEqual([]);
  expect(suggestSkills(known, "", [])).toEqual([]);
  expect(suggestSkills(known, " /Brainstorming ", []).map((s) => s.name)).toEqual(["superpowers:brainstorming"]);
  expect(suggestSkills(known, "brain", ["superpowers:brainstorming"]).map((s) => s.name)).toEqual(["product-management:brainstorm"]);
  expect(suggestSkills(known, "creative", []).map((s) => s.name)).toEqual(["superpowers:brainstorming"]); // description match
  const many = Array.from({ length: 300 }, (_, i) => ({ name: `s${i}`, description: i === 0 ? "x" : "s" }));
  expect(suggestSkills(many, "s", [])).toHaveLength(8);
});
test("isKnown", () => {
  expect(isKnown(null, "anything")).toBeNull();
  expect(isKnown(known, "Rigor-Dev")).toBe(true);
  expect(isKnown(known, "brainstorming")).toBe(false);
});
```

- [ ] **Step 2: Run** `npx vitest run test/start-form.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** both: query trimmed, leading `/` dropped, lower-cased; name matches (substring) before description matches; saved names left out; at most 8.
- [ ] **Step 4: Run** `npm test` — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Suggest skills and tell a known name (cw991210/issue-board#79)"`

### Task 4: Add, mark and remove skill chips on the start screen

**Files:**
- Create: `client/add-skill.tsx`
- Modify: `client/start.tsx` (skills section `:496-510`, `StartScreen` data loading `:49-63`, `skills_invalid` copy `:29`), `shared/start-form.ts`
- Test: `test/start-form.test.ts`

**Interfaces:**
- Consumes: `knownSkillsRpc` (Task 2), `suggestSkills`, `isKnown` (Task 3), `addSkill`, `recadoSettings`.
- Produces: `removeSkill(choice: Choice, saved: string[], name: string): { choice: Choice; saved: string[] }`; `AddSkill({ known, saved, disabled, onAdd(name: string): Promise<boolean>, p })`.

- [ ] **Step 1: Write the failing test** `removeSkill drops the name from the saved list and from the choice`: `removeSkill({ ...c, skills: ["a", "b"] }, ["a", "b", "c"], "a")` → `{ choice: { ...c, skills: ["b"] }, saved: ["b", "c"] }`.
- [ ] **Step 2: Run** — Expected: FAIL. **Step 3:** implement `removeSkill`. **Step 4:** run — PASS.
- [ ] **Step 5: Build `AddSkill`**: a dashed `+ Add skill` chip; tapping shows a `TextInput` with up to 8 suggestion rows (name bold, description muted, one line); tapping a row or Enter on an exact match calls `onAdd`. Enter on a name `isKnown` returns `false` for shows `Not in the skills Claude reported.` and `Add anyway`; `null` adds directly. Invalid or duplicate names show `addSkill`'s reason. Escape or an empty field closes it. Disabled (and closed) while starting, like the chips (#60).
- [ ] **Step 6: Wire in `FullForm`**: load the known list with `useQuery` on `knownSkillsRpc` once per screen; empty-state text becomes the `AddSkill` chip alone; each chip gets an `✕` button (`accessibilityLabel="Remove /<name>"`) that saves `removeSkill(...).saved` with `settings.save(values, revision)` and applies the new choice; chips where `isKnown` is `false` show `⚠ /name` in the warning colour used by `Warning`. Change the `skills_invalid` message to `A chosen skill is no longer in your skill list. Check the skills and try again.`
- [ ] **Step 7: Run** `npm run typecheck && npm test && npm run audit:client` — Expected: PASS.
- [ ] **Step 8: Render check** at 1540 and 390: add `superpowers:brainstorming` from a suggestion; type `brainstorming` → warning → Add anyway → ⚠ chip; ✕ removes a chosen chip and the prompt preview updates; reload → added chips still there; keyboard: Tab to `+ Add skill`, type, Enter.
- [ ] **Step 9: Commit** `git commit -m "Add, mark and remove skills on the start screen (cw991210/issue-board#79)"`

### Task 5: Settings screen without the skills editor

**Files:**
- Modify: `client/settings.tsx:10-60`, `OVERVIEW.md` (if it describes the skills setting)

- [ ] **Step 1:** Remove the skills list, reorder, remove and add controls; keep the Waiting on you label. Update the file's doc comment. Leave `addSkill` (used by Task 4).
- [ ] **Step 2: Run** `npm run typecheck && npm test && npm run audit:client` — Expected: PASS.
- [ ] **Step 3: Render check**: Paseo Settings → Recado shows only Waiting on you; the six skills saved before still show as chips on the start screen.
- [ ] **Step 4: Commit** `git commit -m "Skills leave the settings screen (cw991210/issue-board#79)"`
- [ ] **Step 5:** `paseo plugin remove recado-79`; open the PR against `main` with before/after image paths.
