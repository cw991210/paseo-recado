import { MAX_DESCRIPTION, type SkillEntry } from "../shared/known-skills";
import { SKILL_NAME } from "../shared/start";
import { skillName } from "../shared/start-form";
import type { AgentInfo } from "./agents";

export type KnownSkillsDeps = {
  agents(): Promise<AgentInfo[]>;
  // Paseo's agent.commands(): it reports a provider that cannot answer in `error` instead of throwing.
  commands(agentId: string): Promise<{ commands: { name: string; description: string; kind?: string }[]; error: string | null }>;
  // Each agent's answer is awaited at most this long: Paseo's plugin RPCs time out at 60 s.
  timeoutMs: number;
};

const TIMED_OUT = Symbol("timed out");

/**
 * Asks the newest unarchived agent of each provider for the skills and commands it loaded. Returns
 * only the providers that answered with at least one valid name; one that reports an error, throws,
 * times out, or lists nothing usable is left out, so the client keeps its saved list.
 */
export async function readSkillAnswers(deps: KnownSkillsDeps): Promise<Record<string, SkillEntry[]>> {
  const newest = new Map<string, AgentInfo>();
  const agents = await deps.agents().catch(() => [] as AgentInfo[]);
  for (const agent of agents) {
    if (agent.archivedAt || !agent.provider) continue;
    const cur = newest.get(agent.provider);
    if (!cur || (agent.updatedAt ?? "") > (cur.updatedAt ?? "")) newest.set(agent.provider, agent);
  }
  const answers = await Promise.all([...newest].map(async ([provider, agent]) => [provider, await askAgent(deps, agent.id)] as const));
  const result: Record<string, SkillEntry[]> = {};
  for (const [provider, skills] of answers) if (skills !== null) result[provider] = skills;
  return result;
}

async function askAgent(deps: KnownSkillsDeps, agentId: string): Promise<SkillEntry[] | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const answer = await Promise.race([
      deps.commands(agentId),
      new Promise<typeof TIMED_OUT>((resolve) => (timer = setTimeout(() => resolve(TIMED_OUT), deps.timeoutMs))),
    ]);
    if (answer === TIMED_OUT || answer.error !== null) return null;
    const seen = new Set<string>();
    const skills: SkillEntry[] = [];
    for (const command of answer.commands) {
      const name = skillName(command.name);
      if (!SKILL_NAME.test(name) || seen.has(name)) continue;
      seen.add(name);
      skills.push({ name, description: command.description.slice(0, MAX_DESCRIPTION) });
    }
    // An empty answer counts as no answer: saving it would mark every chip ⚠.
    return skills.length > 0 ? skills : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
