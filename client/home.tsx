import { type PluginScreenProps, useRpc } from "@getpaseo/plugin/client";
import { Icon, ScrollView } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { RefreshControl, Text, View } from "react-native";
import { type Board, type BoardFailure, boardRpc } from "../shared/board";
import type { Issue, StatusGroup } from "../shared/issues";
import { LabelDot, StatusGlyph } from "./glyphs";
import { type Palette, palette } from "./palette";

// As the web app: the list refreshes every minute.
export const REFRESH_MS = 60_000;

const MAX_LABEL_DOTS = 3;

export function Home({ theme }: PluginScreenProps) {
  const p = palette(theme);
  const readBoard = useRpc(boardRpc);
  const query = useQuery({
    queryKey: ["recado", "board"],
    queryFn: () => readBoard({}),
    refetchInterval: REFRESH_MS,
  });
  const [pulling, setPulling] = useState(false);
  const onRefresh = () => {
    setPulling(true);
    void query.refetch().finally(() => setPulling(false));
  };
  const refresh = <RefreshControl refreshing={pulling} onRefresh={onRefresh} tintColor={p.muted} colors={[p.accent]} />;

  let body;
  if (query.data) body = <BoardView board={query.data} stale={query.isRefetchError} p={p} />;
  else if (query.isError) body = <Notice p={p} icon="Unplug" title="Recado is not answering" body="The Recado plugin on the computer running Paseo did not answer. Pull to try again." />;
  else body = <Notice p={p} icon="Loader" title="Loading your issues" body="" />;

  return (
    <View style={{ flex: 1, backgroundColor: p.bg }}>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, paddingBottom: 48 }} refreshControl={refresh}>
        {body}
      </ScrollView>
    </View>
  );
}

function BoardView({ board, stale, p }: { board: Board; stale: boolean; p: Palette }) {
  const staleNote = stale ? (
    <Text style={{ color: p.warning, fontSize: p.fontSize.sm, paddingHorizontal: 16, paddingTop: 10 }}>
      Could not refresh. This list may be out of date; pull to try again.
    </Text>
  ) : null;
  if (!board.ok) return <FailureNotice failure={board.failure} p={p} />;
  const cappedNote = board.capped ? (
    <Text style={{ color: p.warning, fontSize: p.fontSize.sm }}>
      Showing the first 1,000 of {board.total.toLocaleString("en-US")} issues. GitHub search returns no more.
    </Text>
  ) : null;
  if (board.shown === 0) {
    // Open issues with status Done are left out, so "none shown" is not always "none assigned".
    const allDone = board.total > 0;
    return (
      <View style={{ flex: 1 }}>
        {staleNote}
        <Notice
          p={p}
          icon="Inbox"
          title={allDone ? "Nothing to show" : "No open issues assigned to you"}
          body={allDone ? "Your open assigned issues all have status Done, which Recado leaves out." : "Issues assigned to you on GitHub show up here, grouped by status."}
        />
        {cappedNote ? <View style={{ paddingHorizontal: 16, alignItems: "center" }}>{cappedNote}</View> : null}
      </View>
    );
  }
  return (
    <View style={{ gap: 20 }}>
      {staleNote}
      <View style={{ paddingHorizontal: 16, gap: 20 }}>
        <View style={{ gap: 6, paddingTop: stale ? 0 : 10 }}>
          <Text style={{ color: p.muted, fontSize: p.fontSize.sm }}>
            {board.shown} open · <UpdatedAt iso={board.fetchedAt} />
          </Text>
          {cappedNote}
        </View>
        {board.groups.map((group) => (
          <Group key={group.key} group={group} counts={board.agentCounts} p={p} />
        ))}
      </View>
    </View>
  );
}

function UpdatedAt({ iso }: { iso: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);
  return <>{`updated ${relative(Date.parse(iso), now)}`}</>;
}

function relative(then: number, now: number): string {
  const minutes = Math.floor((now - then) / 60_000);
  if (!Number.isFinite(minutes) || minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  return `${hours} h ago`;
}

function Group({ group, counts, p }: { group: StatusGroup; counts: Record<string, number>; p: Palette }) {
  return (
    <View accessibilityRole="list" accessibilityLabel={`${group.name}, ${group.issues.length} issues`}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 8 }}>
        <StatusGlyph statusKey={group.key} p={p} />
        <Text style={{ color: p.fg, fontSize: p.fontSize.base, fontWeight: "600" }}>{group.name}</Text>
        <Text style={{ color: p.muted, fontSize: p.fontSize.sm, fontVariant: ["tabular-nums"] }}>{group.issues.length}</Text>
      </View>
      {group.issues.length > 0 ? (
        <View style={{ borderRadius: 12, borderWidth: 1, borderColor: p.border, backgroundColor: p.raised, overflow: "hidden" }}>
          {group.issues.map((issue, i) => (
            <Row key={issue.url} issue={issue} agents={counts[issue.url.toLowerCase()] ?? 0} first={i === 0} p={p} />
          ))}
        </View>
      ) : (
        <Text style={{ color: p.muted, fontSize: p.fontSize.sm, paddingLeft: 24 }}>None</Text>
      )}
    </View>
  );
}

function Row({ issue, agents, first, p }: { issue: Issue; agents: number; first: boolean; p: Palette }) {
  const repoName = issue.repo.split("/")[1] ?? issue.repo;
  const labels = issue.labels.slice(0, MAX_LABEL_DOTS);
  const a11y = [
    issue.title,
    `${repoName} number ${issue.number}`,
    issue.labels.length ? `labels ${issue.labels.map((l) => l.name).join(", ")}` : null,
    agents ? `${agents} agent${agents > 1 ? "s" : ""}` : null,
  ].filter(Boolean).join(", ");
  return (
    <View
      accessible
      accessibilityLabel={a11y}
      style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, minHeight: 44, borderTopWidth: first ? 0 : 1, borderTopColor: p.border }}
    >
      <Text numberOfLines={1} style={{ color: p.fg, fontSize: p.fontSize.base, flex: 1 }}>{issue.title}</Text>
      {labels.map((l) => <LabelDot key={l.name} color={l.color} p={p} />)}
      {agents > 0 ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 2 }}>
          <Icon name="Bot" size={14} color={p.accent} />
          <Text style={{ color: p.accent, fontSize: p.fontSize.sm, fontVariant: ["tabular-nums"] }}>{agents}</Text>
        </View>
      ) : null}
      <Text numberOfLines={1} style={{ color: p.muted, fontSize: p.fontSize.sm, fontVariant: ["tabular-nums"], maxWidth: 120 }}>
        {repoName} #{issue.number}
      </Text>
    </View>
  );
}

const FAILURES: Record<BoardFailure, { icon: string; title: string; body: string }> = {
  gh_missing: {
    icon: "TerminalSquare",
    title: "GitHub CLI is not installed",
    body: "Recado reads your issues through the GitHub CLI (gh) on the computer running Paseo. Install it from cli.github.com, run gh auth login there, then pull to refresh.",
  },
  gh_signed_out: {
    icon: "KeyRound",
    title: "GitHub CLI is not signed in",
    body: "Recado reads your issues through gh on the computer running Paseo. Run gh auth login there, then pull to refresh.",
  },
  rate_limited: {
    icon: "Hourglass",
    title: "GitHub rate limit reached",
    body: "GitHub is turning requests away for now. Recado tries again every minute.",
  },
  github_error: {
    icon: "CloudOff",
    title: "Could not read your issues",
    body: "GitHub or gh failed. Recado tries again every minute; pull to try now.",
  },
};

function FailureNotice({ failure, p }: { failure: BoardFailure; p: Palette }) {
  const f = FAILURES[failure];
  return <Notice p={p} icon={f.icon} title={f.title} body={f.body} />;
}

function Notice({ p, icon, title, body }: { p: Palette; icon: string; title: string; body: string }) {
  return (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 32, gap: 10, minHeight: 320 }}>
      <Icon name={icon} size={28} color={p.muted} />
      <Text accessibilityRole="header" style={{ color: p.fg, fontSize: p.fontSize.lg, fontWeight: "600", textAlign: "center" }}>{title}</Text>
      {body ? <Text style={{ color: p.muted, fontSize: p.fontSize.base, lineHeight: 20, textAlign: "center", maxWidth: 340 }}>{body}</Text> : null}
    </View>
  );
}
