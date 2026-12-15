import { defineRpc, defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

/** One skill or slash command an agent reported, stored without the leading "/". */
export const SkillEntrySchema = z.object({ name: z.string(), description: z.string() });
export type SkillEntry = z.infer<typeof SkillEntrySchema>;

// Descriptions are kept this long: a suggestion shows one line, and the full text of several hundred
// skills from each provider made the saved list about 450 KB.
export const MAX_DESCRIPTION = 120;

/**
 * The skill names each provider's agents last reported, keyed by provider ("claude", "codex", ...),
 * and one description per name. Written by the start screen (plugin servers cannot write settings).
 * A provider whose agent does not answer keeps its last list, so its chips do not turn ⚠.
 */
export const knownSkillsSettings = defineSettings({
  id: "known-skills",
  scope: "host",
  version: 1,
  schema: z.object({
    providers: z.record(z.string(), z.object({ names: z.array(z.string()), readAt: z.string() })).default({}),
    descriptions: z.record(z.string(), z.string()).default({}),
  }),
});
export type KnownSkillsCache = { providers: Record<string, { names: string[]; readAt: string }>; descriptions: Record<string, string> };

/** Every provider's list joined, in provider order, each exact name once; null when none was read. */
export function mergeKnown(cache: KnownSkillsCache): SkillEntry[] | null {
  const ids = Object.keys(cache.providers).sort();
  if (ids.length === 0) return null;
  const seen = new Set<string>();
  const merged: SkillEntry[] = [];
  for (const id of ids) {
    for (const name of cache.providers[id].names) {
      if (seen.has(name)) continue;
      seen.add(name);
      merged.push({ name, description: cache.descriptions[name] ?? "" });
    }
  }
  return merged;
}

/**
 * The cache with each answering provider's list replaced, descriptions from the newest answers, and
 * descriptions no provider lists any more dropped; null when no provider answered.
 */
export function applyAnswers(cache: KnownSkillsCache, answers: Record<string, SkillEntry[]>, readAt: string): KnownSkillsCache | null {
  const ids = Object.keys(answers);
  if (ids.length === 0) return null;
  const providers = { ...cache.providers };
  for (const id of ids) providers[id] = { names: answers[id].map((s) => s.name), readAt };
  const fresh = new Map<string, string>();
  for (const id of ids) for (const s of answers[id]) if (!fresh.has(s.name)) fresh.set(s.name, s.description);
  const descriptions: Record<string, string> = {};
  for (const { names } of Object.values(providers)) {
    for (const name of names) descriptions[name] = fresh.get(name) ?? cache.descriptions[name] ?? "";
  }
  return { providers, descriptions };
}

/** What each provider's newest agent reports now; providers that did not answer are left out. */
export const knownSkillsRpc = defineRpc({
  name: "recado.known-skills",
  input: z.object({}),
  output: z.object({ providers: z.record(z.string(), z.array(SkillEntrySchema)) }),
});
