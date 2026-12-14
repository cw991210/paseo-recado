import { Icon } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { type AgentResult, finishedTime } from "../shared/agent-results";
import type { Palette } from "./palette";

type Props = {
  // Already narrowed by the filters. null when Paseo could not be read: the box stays with a warning.
  results: AgentResult[] | null;
  now: Date;
  p: Palette;
  openAgent(agentId: string): void;
};

const WARNING = "Couldn't read Paseo, so finished agents may be missing. Recado tries again every minute.";
const repoName = (repo: string) => repo.split("/")[1] ?? repo;

/**
 * Agent results: a folding box under the filters, the Waiting on you banner's match (owner picked
 * B, 2026-12-14). Open at first. Nothing when there are none and Paseo answered.
 */
export function AgentResults({ results, now, p, openAgent }: Props) {
  const [open, setOpen] = useState(true);
  if (results !== null && results.length === 0) return null;
  const summary = results === null ? "Agent results" : `${results.length} agent result${results.length === 1 ? "" : "s"}`;
  return (
    <View style={{ borderRadius: 12, borderWidth: 1, borderColor: p.border, backgroundColor: p.raised, overflow: "hidden" }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={summary}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(!open)}
        style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, minHeight: 48, backgroundColor: pressed ? p.border : undefined })}
      >
        <Icon name="Bot" size={18} color={p.accent} />
        <Text style={{ color: p.fg, fontSize: p.fontSize.base, fontWeight: "600", flex: 1 }}>{summary}</Text>
        <Text style={{ color: p.muted, fontSize: p.fontSize.sm }}>{open ? "Hide" : "Show"}</Text>
        <Icon name={open ? "ChevronUp" : "ChevronDown"} size={16} color={p.muted} />
      </Pressable>
      {!open ? null : results === null ? (
        <View accessibilityLiveRegion="polite" style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, paddingVertical: 10, borderTopWidth: 1, borderTopColor: p.border }}>
          <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: p.warning }} />
          <Text style={{ flex: 1, color: p.muted, fontSize: p.fontSize.sm }}>{WARNING}</Text>
        </View>
      ) : (
        results.map((r) => <Row key={r.agentId} result={r} now={now} p={p} onPress={() => openAgent(r.agentId)} />)
      )}
    </View>
  );
}

function Row({ result: r, now, p, onPress }: { result: AgentResult; now: Date; p: Palette; onPress(): void }) {
  const time = finishedTime(r.finishedAt, now);
  const finished = time ? `Finished ${time}` : "Finished";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${r.title}, ${repoName(r.repo)} number ${r.number}: agent ${finished.toLowerCase()}, opens the agent in Paseo`}
      onPress={onPress}
      style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingVertical: 10, borderTopWidth: 1, borderTopColor: p.border, backgroundColor: pressed ? p.border : undefined })}
    >
      <Icon name="CircleCheck" size={16} color={p.success} />
      <View style={{ flex: 1, gap: 2 }}>
        {/* The issue stays readable however long the title is: repo and number sit on the first line. */}
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Text numberOfLines={1} style={{ color: p.fg, fontSize: p.fontSize.base, flex: 1 }}>{r.title}</Text>
          <Text numberOfLines={1} style={{ color: p.muted, fontSize: p.fontSize.sm, fontVariant: ["tabular-nums"], maxWidth: 120 }}>
            {repoName(r.repo)} #{r.number}
          </Text>
        </View>
        <Text style={{ color: p.muted, fontSize: p.fontSize.sm, fontVariant: ["tabular-nums"] }}>{finished}</Text>
      </View>
      <Icon name="ChevronRight" size={16} color={p.muted} />
    </Pressable>
  );
}
