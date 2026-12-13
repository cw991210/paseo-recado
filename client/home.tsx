import { type PluginScreenProps, useRpc } from "@getpaseo/plugin/client";
import { Icon, ScrollView } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Pressable, RefreshControl, Text, View } from "react-native";
import { type AgentRow, type Board, type BoardFailure, boardRpc, type ProjectRow } from "../shared/board";
import type { Issue, StatusGroup } from "../shared/issues";
import { LabelDot, StatusGlyph } from "./glyphs";
import { IssuePage } from "./issue-page";
import { AddScreen } from "./add";
import { StartScreen } from "./start";
import { type Palette, palette } from "./palette";
import { relative } from "./time";
import { WaitingBanner } from "./waiting-banner";

// As the web app: the list refreshes every minute.
export const REFRESH_MS = 60_000;

const MAX_LABEL_DOTS = 3;

// Width of the list on wide screens, next to the selected issue.
const LIST_WIDTH = 380;

export function Home({ theme, layout, host, navigation }: PluginScreenProps) {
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
  // The issue last opened. When a refresh drops it from the list, the page keeps what was last seen.
  const [opened, setOpenedState] = useState<Issue | null>(null);
  // The start screen of the opened issue is showing, in place of its page.
  const [starting, setStarting] = useState(false);
  const [adding, setAdding] = useState(false);
  // Each start screen opened gets its own number, so a start that finishes late closes only the
  // screen it came from.
  const startScreen = useRef(0);
  const setOpened = (issue: Issue | null) => {
    setOpenedState(issue);
    setAdding(false);
    setStarting(false);
    startScreen.current++;
  };
  const board = query.data?.ok ? query.data : null;
  const current = opened && board ? findIssue(board, opened.url) : null;
  const seen = useRef<{ url: string; issue: Issue; agents: AgentRow[] | null; projects: ProjectRow[] | null } | null>(null);
  if (opened && (seen.current === null || seen.current.url !== opened.url)) {
    seen.current = { url: opened.url, issue: opened, agents: null, projects: null };
  }
  if (opened && board && current && seen.current) {
    seen.current = {
      url: opened.url,
      issue: current,
      agents: board.agents === null ? null : (board.agents[opened.url.toLowerCase()] ?? []),
      projects: board.projects?.[current.repo.toLowerCase()] ?? null,
    };
  }

  // Agent items need the host's agent navigation; without it they are left out.
  const waiting = query.data ? query.data.waiting.filter((w) => navigation || w.agentId === null) : [];
  const banner = waiting.length === 0 ? null : (
    <WaitingBanner
      items={waiting}
      p={p}
      openAgent={(agentId) => navigation?.openAgent({ agentId, serverId: host.id })}
      openIssue={(url) => {
        const issue = board ? findIssue(board, url) : null;
        if (issue) setOpened(issue);
      }}
    />
  );

  let body;
  if (query.data) body = <BoardView board={query.data} stale={query.isRefetchError} banner={banner} p={p} selected={opened?.url ?? null} onOpen={setOpened} />;
  else if (query.isError) body = <Notice p={p} icon="Unplug" title="Recado is not answering" body="The Recado plugin on the computer running Paseo did not answer. Pull to try again." />;
  else body = <Notice p={p} icon="Loader" title="Loading your issues" body="" />;

  const list = (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, paddingBottom: 48 }} refreshControl={refresh}>
      {body}
    </ScrollView>
  );
  const page = opened && adding ? (
    <AddScreen
      key={`add:${opened.url}`}
      issue={seen.current?.issue ?? opened}
      p={p}
      onBack={() => setAdding(false)}
      onAdded={() => {
        setAdding(false);
        void query.refetch();
      }}
    />
  ) : opened && starting ? (
    <StartScreen
      key={`start:${opened.url}`}
      issue={seen.current?.issue ?? opened}
      projects={seen.current?.projects ?? null}
      agents={seen.current?.agents?.length ?? null}
      p={p}
      onBack={() => setStarting(false)}
      onStarted={((screen) => () => {
        if (startScreen.current === screen) setStarting(false);
        void query.refetch();
      })(startScreen.current)}
    />
  ) : opened ? (
    <IssuePage
      key={opened.url}
      issue={seen.current?.issue ?? opened}
      agents={seen.current?.agents ?? null}
      projects={seen.current?.projects ?? null}
      dropped={board !== null && current === null}
      p={p}
      onBack={layout.compact ? () => setOpened(null) : undefined}
      openAgent={navigation ? (agentId) => navigation.openAgent({ agentId, serverId: host.id }) : undefined}
      onRefresh={() => query.refetch()}
      onStart={() => {
        startScreen.current++;
        setStarting(true);
      }}
      onAdd={() => setAdding(true)}
    />
  ) : null;

  if (layout.compact) {
    return (
      <View style={{ flex: 1, backgroundColor: p.bg }}>
        {/* The list stays mounted under the page so going back keeps its scroll position. */}
        <View style={{ flex: 1, display: page ? "none" : "flex" }}>{list}</View>
        {page}
      </View>
    );
  }
  return (
    <View style={{ flex: 1, flexDirection: "row", backgroundColor: p.bg }}>
      <View style={{ width: LIST_WIDTH, borderRightWidth: 1, borderRightColor: p.border }}>{list}</View>
      <View style={{ flex: 1 }}>
        {page ?? (
          <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 10, padding: 32 }}>
            <Icon name="PanelRight" size={28} color={p.muted} />
            <Text style={{ color: p.muted, fontSize: p.fontSize.base }}>Select an issue</Text>
          </View>
        )}
      </View>
    </View>
  );
}

function findIssue(board: Extract<Board, { ok: true }>, url: string): Issue | null {
  const key = url.toLowerCase();
  for (const group of board.groups) {
    const found = group.issues.find((i) => i.url.toLowerCase() === key);
    if (found) return found;
  }
  return null;
}

type Select = { selected: string | null; onOpen(issue: Issue): void };

function BoardView({ board, stale, banner, p, selected, onOpen }: { board: Board; stale: boolean; banner: ReactNode; p: Palette } & Select) {
  const staleNote = stale ? (
    <Text style={{ color: p.warning, fontSize: p.fontSize.sm, paddingHorizontal: 16, paddingTop: 10 }}>
      Could not refresh. This list may be out of date; pull to try again.
    </Text>
  ) : null;
  const top = banner ? <View style={{ paddingHorizontal: 16, paddingTop: 10 }}>{banner}</View> : null;
  if (!board.ok) {
    return (
      <View style={{ flex: 1 }}>
        {top}
        <FailureNotice failure={board.failure} p={p} />
      </View>
    );
  }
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
        {top}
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
        {banner}
        {board.groups.map((group) => (
          <Group key={group.key} group={group} agents={board.agents} p={p} selected={selected} onOpen={onOpen} />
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


function Group({ group, agents, p, selected, onOpen }: { group: StatusGroup; agents: Record<string, AgentRow[]> | null; p: Palette } & Select) {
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
            <Row key={issue.url} issue={issue} agents={agents?.[issue.url.toLowerCase()]?.length ?? 0} first={i === 0} p={p} selected={selected === issue.url} onOpen={onOpen} />
          ))}
        </View>
      ) : (
        <Text style={{ color: p.muted, fontSize: p.fontSize.sm, paddingLeft: 24 }}>None</Text>
      )}
    </View>
  );
}

function Row({ issue, agents, first, p, selected, onOpen }: { issue: Issue; agents: number; first: boolean; p: Palette; selected: boolean; onOpen(issue: Issue): void }) {
  const repoName = issue.repo.split("/")[1] ?? issue.repo;
  const labels = issue.labels.slice(0, MAX_LABEL_DOTS);
  const a11y = [
    issue.title,
    `${repoName} number ${issue.number}`,
    issue.labels.length ? `labels ${issue.labels.map((l) => l.name).join(", ")}` : null,
    agents ? `${agents} agent${agents > 1 ? "s" : ""}` : null,
  ].filter(Boolean).join(", ");
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={a11y}
      accessibilityState={{ selected }}
      onPress={() => onOpen(issue)}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        paddingHorizontal: 14,
        minHeight: 44,
        borderTopWidth: first ? 0 : 1,
        borderTopColor: p.border,
        backgroundColor: selected || pressed ? p.border : undefined,
      })}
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
    </Pressable>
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
