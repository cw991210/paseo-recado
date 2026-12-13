import { Icon } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { WaitingItem } from "../shared/waiting";
import type { Palette } from "./palette";

const KIND: Record<WaitingItem["kind"], { icon: string; label: string }> = {
  question: { icon: "MessageCircleQuestion", label: "Question" },
  permission: { icon: "ShieldAlert", label: "Permission" },
  label: { icon: "Tag", label: "Labelled" },
};

type Props = {
  // Already without agent items when the host cannot open agents.
  items: WaitingItem[];
  p: Palette;
  openAgent(agentId: string): void;
  openIssue(url: string): void;
};

/** "N waiting on you", folded to one row; tapping unfolds the items. Nothing when none wait. */
export function WaitingBanner({ items, p, openAgent, openIssue }: Props) {
  const [open, setOpen] = useState(false);
  if (items.length === 0) return null;
  const summary = `${items.length} waiting on you`;
  return (
    <View style={{ borderRadius: 12, borderWidth: 1, borderColor: p.warning, backgroundColor: p.raised, overflow: "hidden" }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={summary}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(!open)}
        style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, minHeight: 48, backgroundColor: pressed ? p.border : undefined })}
      >
        <Icon name="Hand" size={18} color={p.warning} />
        <Text style={{ color: p.fg, fontSize: p.fontSize.base, fontWeight: "600", flex: 1 }}>{summary}</Text>
        <Text style={{ color: p.muted, fontSize: p.fontSize.sm }}>{open ? "Hide" : "Show"}</Text>
        <Icon name={open ? "ChevronUp" : "ChevronDown"} size={16} color={p.muted} />
      </Pressable>
      {open ? items.map((item) => <Item key={item.id} item={item} p={p} onPress={() => (item.agentId ? openAgent(item.agentId) : openIssue(item.issueUrl))} />) : null}
    </View>
  );
}

function Item({ item, p, onPress }: { item: WaitingItem; p: Palette; onPress(): void }) {
  const kind = KIND[item.kind];
  const repoName = item.repo.split("/")[1] ?? item.repo;
  const requestSummary = item.detail ? `${kind.label}: ${item.detail}` : kind.label;
  const title = item.title || `${repoName} #${item.number}`;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${requestSummary}, ${title}, ${repoName} number ${item.number}, ${item.agentId ? "opens the agent in Paseo" : "opens the issue"}`}
      onPress={onPress}
      style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingVertical: 10, borderTopWidth: 1, borderTopColor: p.border, backgroundColor: pressed ? p.border : undefined })}
    >
      <Icon name={kind.icon} size={16} color={p.warning} />
      <View style={{ flex: 1, gap: 2 }}>
        {/* The issue stays readable however long the question is: repo and number sit on the first line. */}
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Text numberOfLines={1} style={{ color: p.fg, fontSize: p.fontSize.base, flex: 1 }}>{title}</Text>
          <Text numberOfLines={1} style={{ color: p.muted, fontSize: p.fontSize.sm, fontVariant: ["tabular-nums"], maxWidth: 120 }}>
            {repoName} #{item.number}
          </Text>
        </View>
        <Text numberOfLines={1} style={{ color: p.muted, fontSize: p.fontSize.sm }}>{requestSummary}</Text>
      </View>
      <Icon name="ChevronRight" size={16} color={p.muted} />
    </Pressable>
  );
}
