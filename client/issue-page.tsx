import { useRpc } from "@getpaseo/plugin/client";
import { Icon, Markdown, ScrollView } from "@getpaseo/plugin/client/ui";
import { type UseQueryResult, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, RefreshControl, Text, View } from "react-native";
import type { AgentRow, ProjectRow } from "../shared/board";
import { type IssueText, type IssueTextFailure, issueTextRpc } from "../shared/issue-text";
import { DONE_KEY, type Issue, NO_STATUS_KEY, isDone } from "../shared/issues";
import { refNumber, subIssueText } from "../shared/layout";
import { LabelDot, StatusGlyph } from "./glyphs";
import type { Palette } from "./palette";
import { relative } from "./time";
import { openExternal } from "./web";

export type IssuePageProps = {
  issue: Issue;
  // null = Paseo's agents could not be read.
  agents: AgentRow[] | null;
  // The Paseo projects of the issue's repository; [] = none; null = could not tell.
  projects: ProjectRow[] | null;
  // The issue is no longer in the open list (closed, unassigned or Done since it was opened).
  dropped: boolean;
  p: Palette;
  // Phone only: back to the list.
  onBack?: () => void;
  // Opens an agent in Paseo; undefined on hosts without navigation.
  openAgent?: (agentId: string) => void;
  onRefresh: () => Promise<unknown>;
  // Opens the start screen.
  onStart(): void;
  // Opens the page that adds the issue's repository to Paseo.
  onAdd(): void;
  // Opens a blocker by its GitHub URL: its page here when it is on the list, else GitHub.
  openBlocker(url: string): void;
};

export function IssuePage({ issue, agents, projects, dropped, p, onBack, openAgent, onRefresh, onStart, onAdd, openBlocker }: IssuePageProps) {
  const readText = useRpc(issueTextRpc);
  const text = useQuery({
    queryKey: ["recado", "issue-text", issue.url],
    queryFn: () => readText({ url: issue.url }),
    // Fetched each time the page opens, so new comments show.
    refetchOnMount: "always",
  });
  const [pulling, setPulling] = useState(false);
  const refresh = () => {
    setPulling(true);
    void Promise.all([text.refetch(), onRefresh()]).finally(() => setPulling(false));
  };
  return (
    <View style={{ flex: 1, backgroundColor: p.bg }}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ padding: 16, paddingBottom: 32, gap: 20 }}
        refreshControl={<RefreshControl refreshing={pulling} onRefresh={refresh} tintColor={p.muted} colors={[p.accent]} />}
      >
        {onBack ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Back to issues" onPress={onBack} style={{ flexDirection: "row", alignItems: "center", gap: 4, minHeight: 44, alignSelf: "flex-start" }}>
            <Icon name="ChevronLeft" size={18} color={p.accent} />
            <Text style={{ color: p.accent, fontSize: p.fontSize.base }}>Issues</Text>
          </Pressable>
        ) : null}
        {dropped ? (
          <View accessibilityRole="alert" style={{ flexDirection: "row", gap: 8, alignItems: "center", padding: 12, borderRadius: 10, borderWidth: 1, borderColor: p.warning }}>
            <Icon name="CircleAlert" size={16} color={p.warning} />
            <Text style={{ color: p.fg, fontSize: p.fontSize.sm, flex: 1 }}>{isDone(issue) ? "This issue is no longer on your list." : "This issue is no longer in your open list."}</Text>
          </View>
        ) : null}
        <Header issue={issue} projects={projects} p={p} />
        <Relations issue={issue} p={p} open={openBlocker} />
        <Blockers issue={issue} p={p} open={openBlocker} />
        <Agents agents={agents} p={p} openAgent={openAgent} />
        <Conversation state={text} p={p} onRetry={() => void text.refetch()} />
      </ScrollView>
      <StartBar issue={issue} agents={agents?.length ?? 0} projects={projects} dropped={dropped} p={p} onStart={onStart} onAdd={onAdd} />
    </View>
  );
}

function Header({ issue, projects, p }: { issue: Issue; projects: ProjectRow[] | null; p: Palette }) {
  const repoName = issue.repo.split("/")[1] ?? issue.repo;
  const statusKey = issue.closedAt !== null ? DONE_KEY : issue.status === null ? NO_STATUS_KEY : issue.status.toLowerCase();
  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <StatusGlyph statusKey={statusKey} p={p} size={14} />
        <Text style={{ color: p.muted, fontSize: p.fontSize.sm }}>
          {issue.closedAt !== null ? "Closed" : (issue.status ?? "No status")} · {repoName} #{issue.number}
        </Text>
      </View>
      <Text accessibilityRole="header" selectable style={{ color: p.fg, fontSize: 20, fontWeight: "600", lineHeight: 26 }}>
        {issue.title}
      </Text>
      {issue.labels.length ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
          {issue.labels.map((l) => (
            <View key={l.name} style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
              <LabelDot color={l.color} p={p} />
              <Text style={{ color: p.muted, fontSize: p.fontSize.sm }}>{l.name}</Text>
            </View>
          ))}
        </View>
      ) : null}
      <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", columnGap: 16 }}>
        <Pressable
          accessibilityRole="link"
          accessibilityLabel="Open on GitHub"
          onPress={() => void openExternal(issue.url)}
          style={{ flexDirection: "row", alignItems: "center", gap: 6, minHeight: 44 }}
        >
          <Icon name="ExternalLink" size={14} color={p.muted} />
          <Text style={{ color: p.muted, fontSize: p.fontSize.sm }}>Open on GitHub</Text>
        </Pressable>
        {projects && projects.length > 0 ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, minHeight: 44 }}>
            <Icon name="Folder" size={14} color={p.muted} />
            <Text style={{ color: p.muted, fontSize: p.fontSize.sm }}>
              {projects.length === 1 ? `Paseo project: ${projects[0].name}` : `${projects.length} Paseo projects`}
            </Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

/** Sub-issue progress as a bar, with the count read out. */
function SubBar({ sub, p }: { sub: { completed: number; total: number }; p: Palette }) {
  const share = sub.total ? sub.completed / sub.total : 0;
  return (
    <View accessibilityLabel={subIssueText(sub)} style={{ gap: 4 }}>
      <View style={{ height: 6, borderRadius: 3, backgroundColor: p.border, overflow: "hidden" }}>
        <View style={{ width: `${share * 100}%`, height: 6, backgroundColor: p.success }} />
      </View>
      <Text style={{ color: p.muted, fontSize: p.fontSize.sm, fontVariant: ["tabular-nums"] }}>{sub.completed} of {sub.total} sub-issues done</Text>
    </View>
  );
}

/** The parent issue, opening its page, and the sub-issue progress (owner picked B, 2026-12-14). */
function Relations({ issue, p, open }: { issue: Issue; p: Palette; open(url: string): void }) {
  if (!issue.parent && !issue.subIssues) return null;
  const parent = issue.parent;
  return (
    <View style={{ gap: 20 }}>
      {parent ? (
        <View>
          <SectionTitle p={p}>Parent</SectionTitle>
          <Pressable accessibilityRole="button" accessibilityLabel={`Parent: ${refNumber(parent, issue.repo)} ${parent.title}`} onPress={() => open(`https://github.com/${parent.repo}/issues/${parent.number}`)} style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, minHeight: 48, borderRadius: 12, borderWidth: 1, borderColor: p.border, backgroundColor: pressed ? p.border : p.raised })}>
            <Icon name="Layers" size={14} color={p.muted} />
            <Text numberOfLines={1} style={{ color: p.fg, fontSize: p.fontSize.base, flex: 1 }}>{parent.title}</Text>
            <Text style={{ color: p.muted, fontSize: p.fontSize.sm, fontVariant: ["tabular-nums"] }}>{refNumber(parent, issue.repo)}</Text>
            <Icon name="ChevronRight" size={16} color={p.muted} />
          </Pressable>
        </View>
      ) : null}
      {issue.subIssues ? (
        <View>
          <SectionTitle p={p}>{`Sub-issues · ${issue.subIssues.completed}/${issue.subIssues.total}`}</SectionTitle>
          <SubBar sub={issue.subIssues} p={p} />
        </View>
      ) : null}
    </View>
  );
}

function SectionTitle({ children, p }: { children: string; p: Palette }) {
  return (
    <Text accessibilityRole="header" style={{ color: p.muted, fontSize: p.fontSize.sm, fontWeight: "600", marginBottom: 8, textTransform: "uppercase", letterSpacing: 0.5 }}>
      {children}
    </Text>
  );
}

/** The open issues blocking this one, each opening its issue. GitHub lists at most 20. */
function Blockers({ issue, p, open }: { issue: Issue; p: Palette; open(url: string): void }) {
  if (!issue.blocked) return null;
  const unlisted = issue.blockedByCount - issue.blockedBy.length;
  return (
    <View>
      <SectionTitle p={p}>{`Blocked by · ${issue.blockedByCount}`}</SectionTitle>
      {issue.blockedBy.length > 0 ? (
        <View style={{ borderRadius: 12, borderWidth: 1, borderColor: p.border, backgroundColor: p.raised, overflow: "hidden" }}>
          {issue.blockedBy.map((b, i) => {
            const where = b.repo === issue.repo ? `#${b.number}` : `${b.repo.split("/")[1] ?? b.repo} #${b.number}`;
            return (
              <Pressable
                key={`${b.repo}#${b.number}`}
                accessibilityRole="button"
                accessibilityLabel={`${b.title}, ${where}`}
                onPress={() => open(`https://github.com/${b.repo}/issues/${b.number}`)}
                style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, minHeight: 48, borderTopWidth: i === 0 ? 0 : 1, borderTopColor: p.border, backgroundColor: pressed ? p.border : undefined })}
              >
                <Icon name="Lock" size={14} color={p.danger} />
                <Text numberOfLines={1} style={{ color: p.fg, fontSize: p.fontSize.base, flex: 1 }}>{b.title}</Text>
                <Text numberOfLines={1} style={{ color: p.muted, fontSize: p.fontSize.sm, fontVariant: ["tabular-nums"], maxWidth: 140 }}>{where}</Text>
                <Icon name="ChevronRight" size={16} color={p.muted} />
              </Pressable>
            );
          })}
        </View>
      ) : null}
      {unlisted > 0 ? (
        <Text style={{ color: p.muted, fontSize: p.fontSize.sm, marginTop: 6 }}>
          {issue.blockedBy.length > 0 ? `${unlisted} more not listed here. Open on GitHub to see them.` : "Open on GitHub to see them."}
        </Text>
      ) : null}
    </View>
  );
}

function statusColor(status: string, p: Palette): string {
  if (status === "running" || status === "initializing") return p.success;
  if (status === "waiting" || status === "error") return p.warning;
  return p.muted;
}

function Agents({ agents, p, openAgent }: { agents: AgentRow[] | null; p: Palette; openAgent?: (id: string) => void }) {
  const now = Date.now();
  if (agents === null) {
    return (
      <View>
        <SectionTitle p={p}>Agents</SectionTitle>
        <Text style={{ color: p.muted, fontSize: p.fontSize.base }}>Could not read the agents from Paseo. Pull to try again.</Text>
      </View>
    );
  }
  return (
    <View>
      <SectionTitle p={p}>{agents.length ? `Agents · ${agents.length}` : "Agents"}</SectionTitle>
      {agents.length === 0 ? (
        <Text style={{ color: p.muted, fontSize: p.fontSize.base }}>No agent has worked on this issue yet.</Text>
      ) : (
        <View style={{ borderRadius: 12, borderWidth: 1, borderColor: p.border, backgroundColor: p.raised, overflow: "hidden" }}>
          {agents.map((a, i) => {
            const title = a.title ?? "Untitled agent";
            const when = a.updatedAt ? relative(Date.parse(a.updatedAt), now) : null;
            return (
              <Pressable
                key={a.id}
                disabled={!openAgent}
                accessibilityRole={openAgent ? "button" : undefined}
                accessibilityLabel={`${title}, ${a.status}${when ? `, ${when}` : ""}${openAgent ? ", opens in Paseo" : ""}`}
                onPress={openAgent ? () => openAgent(a.id) : undefined}
                style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, minHeight: 48, borderTopWidth: i === 0 ? 0 : 1, borderTopColor: p.border }}
              >
                <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: statusColor(a.status, p) }} />
                <Text numberOfLines={1} style={{ color: p.fg, fontSize: p.fontSize.base, flex: 1 }}>{title}</Text>
                <Text numberOfLines={1} style={{ color: p.muted, fontSize: p.fontSize.sm }}>
                  {a.status}
                  {when ? ` · ${when}` : ""}
                </Text>
                {openAgent ? <Icon name="ChevronRight" size={16} color={p.muted} /> : null}
              </Pressable>
            );
          })}
        </View>
      )}
    </View>
  );
}

const TEXT_FAILURES: Record<IssueTextFailure, string> = {
  gh_missing: "Install the GitHub CLI (gh) on the computer running Paseo to read this issue here.",
  gh_signed_out: "Run gh auth login on the computer running Paseo to read this issue here.",
  rate_limited: "GitHub is turning requests away for now. Try again in a minute.",
  github_error: "Could not read this issue from GitHub.",
  not_found: "GitHub could not find this issue. It may have been deleted or moved.",
};

type TextState = UseQueryResult<IssueText>;

function Conversation({ state, p, onRetry }: { state: TextState; p: Palette; onRetry(): void }) {
  if (state.data?.ok) {
    const { body, comments } = state.data;
    const now = Date.now();
    // A failed refresh keeps the text last read; say so.
    const stale = state.isRefetchError;
    return (
      <View style={{ gap: 20 }}>
        {stale ? <Text style={{ color: p.warning, fontSize: p.fontSize.sm }}>Could not refresh. This text may be out of date; pull to try again.</Text> : null}
        <View>
          <SectionTitle p={p}>Description</SectionTitle>
          {body.trim() ? <Markdown>{body}</Markdown> : <Text style={{ color: p.muted, fontSize: p.fontSize.base }}>No description.</Text>}
        </View>
        <View style={{ gap: 12 }}>
          <SectionTitle p={p}>{comments.length ? `Comments · ${comments.length}` : "Comments"}</SectionTitle>
          {comments.length === 0 ? <Text style={{ color: p.muted, fontSize: p.fontSize.base }}>No comments.</Text> : null}
          {comments.map((c, i) => (
            <View key={i} style={{ borderRadius: 12, borderWidth: 1, borderColor: p.border, padding: 12, gap: 6 }}>
              <Text style={{ color: p.muted, fontSize: p.fontSize.sm }}>
                <Text style={{ color: p.fg, fontWeight: "600" }}>{c.author ?? "Deleted user"}</Text> · {relative(Date.parse(c.createdAt), now)}
              </Text>
              <Markdown>{c.body}</Markdown>
            </View>
          ))}
        </View>
      </View>
    );
  }
  const failure = state.data && !state.data.ok ? TEXT_FAILURES[state.data.failure] : state.isError ? "Recado did not answer. Try again." : null;
  if (failure) {
    return (
      <View style={{ gap: 8, paddingVertical: 12 }}>
        <Text style={{ color: p.fg, fontSize: p.fontSize.base }}>{failure}</Text>
        <Pressable accessibilityRole="button" onPress={onRetry} style={{ alignSelf: "flex-start", minHeight: 44, justifyContent: "center" }}>
          <Text style={{ color: p.accent, fontSize: p.fontSize.base }}>Try again</Text>
        </Pressable>
      </View>
    );
  }
  return (
    <View accessibilityLiveRegion="polite" style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 24 }}>
      <Icon name="Loader" size={16} color={p.muted} />
      <Text style={{ color: p.muted, fontSize: p.fontSize.sm }}>Loading the issue text…</Text>
    </View>
  );
}

function StartBar({ issue, agents, projects, dropped, p, onStart, onAdd }: { issue: Issue; agents: number; projects: ProjectRow[] | null; dropped: boolean; p: Palette; onStart(): void; onAdd(): void }) {
  // Not a Paseo project yet: offer to add it instead of a start button that cannot work. Not for
  // Done work, which offers no start at all.
  if (!dropped && !isDone(issue) && projects !== null && projects.length === 0) {
    const name = issue.repo.split("/")[1] ?? issue.repo;
    return (
      <View style={{ paddingHorizontal: 16, paddingTop: 10, paddingBottom: 16, gap: 8, backgroundColor: p.bg, borderTopWidth: 1, borderTopColor: p.border }}>
        <Text style={{ color: p.muted, fontSize: p.fontSize.sm, textAlign: "center" }}>{name} is not a project in Paseo yet.</Text>
        <Pressable
          onPress={onAdd}
          accessibilityRole="button"
          accessibilityLabel={`Add ${name} to Paseo`}
          style={({ pressed }) => ({ backgroundColor: p.accent, opacity: pressed ? 0.85 : 1, borderRadius: 12, minHeight: 48, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 8 })}
        >
          <Icon name="FolderPlus" size={16} color={p.accentFg} />
          <Text style={{ color: p.accentFg, fontSize: p.fontSize.lg, fontWeight: "600" }}>Add to Paseo</Text>
        </Pressable>
      </View>
    );
  }
  // As in the web list, which offers no start on Done rows: an agent never starts on finished work.
  const doneNote = isDone(issue) ? (issue.closedAt !== null ? "This issue is closed." : "This issue's status is Done.") : null;
  // As in the web app (#41): an agent never starts on an issue that has to wait.
  const first = issue.blockedBy[0];
  const blockedNote = `Blocked by ${first ? `#${first.number}` : "an open issue"}${issue.blockedByCount > 1 ? ` and ${issue.blockedByCount - 1} more` : ""}. Finish ${issue.blockedByCount > 1 ? "them" : "it"} first.`;
  const note = doneNote
    ? doneNote
    : dropped
    ? "This issue is no longer in your open list."
    : issue.blocked
      ? blockedNote
    : projects === null
      ? "Could not tell which Paseo project holds this repository. Pull to try again."
      : null;
  const disabled = note !== null;
  const label = agents ? "Start another agent" : "Start agent";
  return (
    // In the column under the scroll view, not floating over it, so large text never hides the last comment.
    <View style={{ paddingHorizontal: 16, paddingTop: 10, paddingBottom: 16, gap: 8, backgroundColor: p.bg, borderTopWidth: 1, borderTopColor: p.border }}>
      {note ? <Text style={{ color: p.muted, fontSize: p.fontSize.sm, textAlign: "center" }}>{note}</Text> : null}
      <Pressable
        disabled={disabled}
        onPress={onStart}
        accessibilityRole="button"
        accessibilityState={{ disabled }}
        accessibilityLabel={disabled ? `${label}, unavailable. ${note}` : label}
        style={({ pressed }) => ({
          backgroundColor: disabled ? p.raised : p.accent,
          borderWidth: disabled ? 1 : 0,
          borderColor: p.border,
          opacity: pressed ? 0.85 : 1,
          borderRadius: 12,
          minHeight: 48,
          alignItems: "center",
          justifyContent: "center",
          flexDirection: "row",
          gap: 8,
        })}
      >
        <Icon name="Play" size={16} color={disabled ? p.muted : p.accentFg} />
        <Text style={{ color: disabled ? p.muted : p.accentFg, fontSize: p.fontSize.lg, fontWeight: "600" }}>{label}</Text>
      </Pressable>
    </View>
  );
}
