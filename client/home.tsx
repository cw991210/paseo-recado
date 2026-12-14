import { type PluginScreenProps, useRpc, useSettings } from "@getpaseo/plugin/client";
import { Icon, ScrollView } from "@getpaseo/plugin/client/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Pressable, RefreshControl, Text, View } from "react-native";
import { type AgentRow, type Board, type BoardFailure, boardRpc, type ProjectRow } from "../shared/board";
import { DONE_KEY, type Issue } from "../shared/issues";
import { nextShown, type ShownBoard } from "../shared/last-good";
import { clampListWidth, DEFAULT_LIST_WIDTH } from "../shared/layout";
import { listWidthSettings } from "../shared/settings";
import { filterGroups, filterResults, labelOptions, repoOptions, toggled, toggledRepo } from "../shared/filters";
import { AgentResults } from "./agent-results";
import { Divider } from "./divider";
import { FilterBar, type Filters, useFilters } from "./filter-bar";
import { IssueList } from "./issue-list";
import { IssuePage } from "./issue-page";
import { AddScreen } from "./add";
import { StartScreen } from "./start";
import { type Palette, palette } from "./palette";
import { relative } from "./time";
import { openExternal } from "./web";
import { WaitingBanner } from "./waiting-banner";

// As the web app: the list refreshes every minute.
export const REFRESH_MS = 60_000;

const BOARD_KEY = ["recado", "board"];

// From this list width rows show label names, as the web list does.
const WIDE_LIST = 640;

export function Home({ theme, layout, host, navigation }: PluginScreenProps) {
  const p = palette(theme);
  const listWidth = useListWidth();
  // The list's own width decides, as the web list's container query does (a wide phone too).
  const [listBox, setListBox] = useState(0);
  const wide = listBox >= WIDE_LIST;
  const readBoard = useRpc(boardRpc);
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: BOARD_KEY,
    // A refresh GitHub failed keeps the last good list on screen, as the web app does.
    queryFn: async () => nextShown(await readBoard({}), queryClient.getQueryData<ShownBoard>(BOARD_KEY)),
    refetchInterval: REFRESH_MS,
  });
  const filters = useFilters();
  // Another device's choice shows up with each refresh, timed or pulled.
  useEffect(() => {
    if (query.dataUpdatedAt) filters.reload();
  }, [query.dataUpdatedAt]);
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
  const board = query.data?.board.ok ? query.data.board : null;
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
  const waiting = query.data ? query.data.board.waiting.filter((w) => navigation || w.agentId === null) : [];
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

  // Agent results need the host's agent navigation, as the banner's agent items do.
  const openAgent = navigation ? (agentId: string) => navigation.openAgent({ agentId, serverId: host.id }) : null;
  let body;
  if (query.data) body = <BoardView board={query.data.board} failure={query.data.failure} filters={filters.value} setFilters={filters.set} stale={query.isRefetchError} banner={banner} p={p} wide={wide} selected={opened?.url ?? null} onOpen={setOpened} openAgent={openAgent} />;
  else if (query.isError) body = <Notice p={p} icon="Unplug" title="Recado is not answering" body="The Recado plugin on the computer running Paseo did not answer. Pull to try again." />;
  else body = <Notice p={p} icon="Loader" title="Loading your issues" body="" />;

  const list = (
    <ScrollView style={{ flex: 1 }} onLayout={(event) => setListBox(event.nativeEvent.layout.width)} contentContainerStyle={{ flexGrow: 1, paddingBottom: 48 }} refreshControl={refresh}>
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
      openBlocker={(url) => {
        // A blocker on the list opens its page here; any other opens on GitHub.
        const found = board ? findIssue(board, url) : null;
        if (found) setOpened(found);
        else void openExternal(url);
      }}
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
    <View style={{ flex: 1, flexDirection: "row", backgroundColor: p.bg }} onLayout={(event) => listWidth.setTotal(event.nativeEvent.layout.width)}>
      <View style={{ width: listWidth.width }}>{list}</View>
      <Divider width={listWidth.width} p={p} onMove={listWidth.drag} onEnd={listWidth.drop} />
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

/**
 * The list's width on wide screens: the width last dragged on this device, kept inside the window
 * as it resizes (the list and the issue page each keep a minimum).
 */
function useListWidth() {
  const saved = useSettings(listWidthSettings);
  // Dragged this session; it wins over the saved value, so a failed save never moves the bar back.
  const [dragged, setDragged] = useState<number | null>(null);
  // Dropped and not yet saved. Saves run one at a time, each on the revision the last one left,
  // so a quick second drop is never lost to a revision conflict.
  const [unsaved, setUnsaved] = useState<number | null>(null);
  // State, not a ref: the end of a save must render again, so a drop made meanwhile gets saved.
  const [inFlight, setInFlight] = useState(false);
  const [total, setTotal] = useState(0);
  const ready = saved.status === "ready";
  const revision = ready ? saved.revision : null;
  useEffect(() => {
    if (unsaved === null || !ready || revision === null || inFlight || saved.saving) return;
    setInFlight(true);
    void saved.save({ width: unsaved }, revision).then(() => {
      // A failed save is not retried; the next drop tries again.
      setUnsaved((now) => (now === unsaved ? null : now));
      setInFlight(false);
    });
  }, [unsaved, ready, revision, saved, inFlight]);
  const remembered = ready ? saved.values.width : null;
  const wanted = dragged ?? remembered ?? DEFAULT_LIST_WIDTH;
  const fit = (w: number) => (total > 0 ? clampListWidth(w, total) : w);
  return {
    width: fit(wanted),
    setTotal,
    drag: (w: number) => setDragged(fit(w)),
    drop: (w: number) => {
      setDragged(fit(w));
      setUnsaved(fit(w));
    },
  };
}

type FilterProps = { filters: Filters; setFilters(next: Filters): void };

function BoardView({ board, failure, filters, setFilters, stale, banner, p, wide, selected, onOpen, openAgent }: { board: Board; failure: BoardFailure | null; stale: boolean; banner: ReactNode; p: Palette; wide: boolean; openAgent: ((agentId: string) => void) | null } & Select & FilterProps) {
  const staleNote = stale ? (
    <Text style={{ color: p.warning, fontSize: p.fontSize.sm, paddingHorizontal: 16, paddingTop: 10 }}>
      Could not refresh. This list may be out of date; pull to try again.
    </Text>
  ) : null;
  // GitHub failed since this list was read: say so, how old it is, and the fix.
  const outdated = failure && board.ok ? <OutdatedNotice failure={failure} iso={board.fetchedAt} p={p} /> : null;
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
  // Agent results follow the filters, as in the web app.
  const results = board.agentResults === null ? null : filterResults(board.agentResults, filters.repos, filters.labels);
  // Done issues alone still make a list, as in the web app: their sections show 0 open.
  if (board.groups.every((g) => g.issues.length === 0)) {
    return (
      <View style={{ flex: 1 }}>
        {staleNote}
        {outdated ? <View style={{ paddingHorizontal: 16, paddingTop: 10 }}>{outdated}</View> : null}
        {top}
        {/* Agents on open issues with status Done are still results, as in the web app. */}
        {openAgent && results?.length !== 0 ? (
          <View style={{ paddingHorizontal: 16, paddingTop: 10 }}>
            <AgentResults results={results} now={new Date(board.fetchedAt)} p={p} openAgent={openAgent} />
          </View>
        ) : null}
        <Notice p={p} icon="Inbox" title="No open issues assigned to you" body="Issues assigned to you on GitHub show up here, grouped by repository." />
        {cappedNote ? <View style={{ paddingHorizontal: 16, alignItems: "center" }}>{cappedNote}</View> : null}
      </View>
    );
  }
  // The filters narrow the list before it is laid out, so the tree, +N, unblock counts and the
  // start mark follow them. The chips count the whole list; the banner ignores the filters.
  const groups = filterGroups(board.groups, filters.repos, filters.labels);
  // "Open" counts leave Done out; the list shows whenever any issue, Done included, is left.
  const listed = groups.filter((g) => g.key !== DONE_KEY).reduce((n, g) => n + g.issues.length, 0);
  const anyLeft = groups.some((g) => g.issues.length > 0);
  const filtering = filters.repos.length > 0 || filters.labels.length > 0;
  return (
    <View style={{ gap: 16 }}>
      {staleNote}
      <View style={{ paddingHorizontal: 16, gap: 16 }}>
        {outdated ? <View style={{ paddingTop: stale ? 0 : 10 }}>{outdated}</View> : null}
        <View style={{ gap: 6, paddingTop: stale || outdated ? 0 : 10 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            {/* An ochre dot ties the list's time to the notice, as in the web app. */}
            {outdated ? <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: p.warning }} /> : null}
            <Text style={{ color: p.muted, fontSize: p.fontSize.sm }}>
              {filtering ? `${listed} of ${board.shown}` : board.shown} open · <UpdatedAt iso={board.fetchedAt} />
            </Text>
          </View>
          {cappedNote}
        </View>
        {banner}
        <FilterBar
          repos={repoOptions(board.groups, filters.repos)}
          labels={labelOptions(board.groups, filters.labels)}
          p={p}
          toggleRepo={(repo) => setFilters({ ...filters, repos: toggledRepo(filters.repos, repo) })}
          toggleLabel={(name) => setFilters({ ...filters, labels: toggled(filters.labels, name) })}
          clearRepos={() => setFilters({ ...filters, repos: [] })}
        />
        {openAgent ? <AgentResults results={results} now={new Date(board.fetchedAt)} p={p} openAgent={openAgent} /> : null}
      </View>
      {!anyLeft ? (
        <Text style={{ color: p.muted, fontSize: p.fontSize.base, paddingHorizontal: 16 }}>No issues</Text>
      ) : (
        <IssueList groups={groups} agents={board.agents} p={p} wide={wide} selected={selected} onOpen={onOpen} />
      )}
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

/** The list on screen is the last good one: what failed, how old the list is, and the fix. */
function OutdatedNotice({ failure, iso, p }: { failure: BoardFailure; iso: string; p: Palette }) {
  const f = FAILURES[failure];
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);
  return (
    <View accessibilityRole="alert" style={{ borderRadius: 12, borderWidth: 1, borderColor: p.warning, backgroundColor: p.raised, padding: 14, gap: 6 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <Icon name={f.icon} size={18} color={p.warning} />
        <Text accessibilityRole="header" style={{ color: p.fg, fontSize: p.fontSize.base, fontWeight: "600", flex: 1 }}>{f.title}</Text>
      </View>
      <Text style={{ color: p.muted, fontSize: p.fontSize.sm, lineHeight: 18 }}>
        Showing the list from {relative(Date.parse(iso), now)}; it may be out of date. {f.body}
      </Text>
    </View>
  );
}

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
