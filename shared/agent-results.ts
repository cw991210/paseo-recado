import { z } from "zod";

/** One entry of the Agent results lane: an agent started on an issue that finished its turn. */
export const AgentResultSchema = z.object({
  agentId: z.string(),
  repo: z.string(),
  number: z.number().int(),
  title: z.string(),
  issueUrl: z.string(),
  // The issue's label names, so the lane follows the label filter.
  labels: z.array(z.string()),
  // Paseo's last update of the agent; for an idle agent, when it finished. null when Paseo gave none.
  finishedAt: z.string().nullable(),
});
export type AgentResult = z.infer<typeof AgentResultSchema>;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad = (n: number) => String(n).padStart(2, "0");

/**
 * When the agent finished, in the device's local time, as the web app's lane says it: "14:32"
 * today, "10 Dec, 23:08" on an earlier day. Month names are spelled here, not by Intl, so the
 * phone's JavaScript engine prints the same. null when the time is missing or unreadable.
 */
export function finishedTime(iso: string | null, now: Date): string | null {
  if (iso === null) return null;
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return null;
  const clock = `${pad(at.getHours())}:${pad(at.getMinutes())}`;
  const sameDay = at.getFullYear() === now.getFullYear() && at.getMonth() === now.getMonth() && at.getDate() === now.getDate();
  return sameDay ? clock : `${at.getDate()} ${MONTHS[at.getMonth()]}, ${clock}`;
}
