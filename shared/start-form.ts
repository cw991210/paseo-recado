import { type Catalog, findChoice, providerOf } from "./catalog";
import { SKILL_NAME } from "./start";

/** What the start form sends, apart from the extra text and the project. */
export type Choice = { skills: string[]; model: string; effort: string | null; mode: string | null };

/** The first model of the first provider, with its own defaults. Null when Paseo offers none. */
export function firstChoice(catalog: Catalog): Choice | null {
  const provider = catalog.providers.find((p) => p.models.length > 0);
  if (!provider) return null;
  const model = provider.models.find((m) => m.id === provider.defaultModel) ?? provider.models.find((m) => !m.folded) ?? provider.models[0];
  return { skills: [], model: model.id, effort: model.defaultEffort ?? model.efforts[0]?.id ?? null, mode: provider.defaultMode };
}

/** Switches the model, keeping the effort and mode when the new model offers them. */
export function pickModel(catalog: Catalog, choice: Choice, modelId: string): Choice {
  const provider = catalog.providers.find((p) => p.id === providerOf(modelId));
  const model = provider?.models.find((m) => m.id === modelId);
  if (!provider || !model) return choice;
  const effort = model.efforts.some((e) => e.id === choice.effort) ? choice.effort : (model.defaultEffort ?? model.efforts[0]?.id ?? null);
  const sameProvider = providerOf(choice.model) === provider.id;
  const mode = sameProvider && provider.modes.some((m) => m.id === choice.mode) ? choice.mode : provider.defaultMode;
  return { ...choice, model: model.id, effort, mode };
}

/**
 * How the start screen opens: on "Same as last time" when everything remembered is still
 * offered, otherwise on the full form with what still fits.
 */
export function openOn(catalog: Catalog, last: Choice | null, skills: string[]): { summary: boolean; choice: Choice } | null {
  const first = firstChoice(catalog);
  if (first === null) return null;
  if (last === null) return { summary: false, choice: first };
  const keptSkills = last.skills.filter((s) => skills.includes(s));
  if (keptSkills.length === last.skills.length && findChoice(catalog, last)) return { summary: true, choice: last };
  const base = { ...first, skills: keptSkills };
  const known = catalog.providers.some((p) => p.models.some((m) => m.id === last.model));
  const moved = known ? pickModel(catalog, { ...base, model: "", mode: last.mode, effort: last.effort }, last.model) : base;
  // A remembered mode counts only on the same provider: another provider's mode of the same
  // name may mean something else (a full-access mode must never carry over).
  const provider = catalog.providers.find((p) => p.id === providerOf(moved.model));
  const same = providerOf(last.model) === provider?.id;
  const mode = same && provider?.modes.some((m) => m.id === last.mode) ? last.mode : moved.mode;
  return { summary: false, choice: { ...moved, mode } };
}

/**
 * Whether the start screen may open now. It opens at once when every provider is read, or when the
 * remembered choice is already offered; otherwise after a short wait (`waited`) with the providers
 * read so far. The choice it opens on is the one on screen; a later, complete list does not swap it.
 */
export function canOpen(catalog: Catalog, last: Choice | null, skills: string[], waited: boolean): boolean {
  if (catalog.ready) return true;
  if (catalog.providers.every((p) => p.models.length === 0)) return false;
  return waited || openOn(catalog, last, skills)?.summary === true;
}

/** Adds a skill to the settings list: trimmed, without a leading slash, once. */
export function addSkill(skills: string[], raw: string): { ok: true; skills: string[] } | { ok: false; reason: "invalid" | "duplicate" } {
  const name = raw.trim().replace(/^\//, "");
  if (!SKILL_NAME.test(name)) return { ok: false, reason: "invalid" };
  if (skills.includes(name)) return { ok: false, reason: "duplicate" };
  return { ok: true, skills: [...skills, name] };
}
