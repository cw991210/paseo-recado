import { Icon } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { AgentRow } from "../shared/board";
import { DONE_KEY, type Issue, type StatusGroup } from "../shared/issues";
import { type ListRow, type ParentGroup, type RepoSection, type TreeLine, refNumber, repoSections, subIssueText, treeLines } from "../shared/layout";
import { LabelDot, StatusGlyph } from "./glyphs";
import type { Palette } from "./palette";
import { closedText } from "./time";

// Indent per dependency level, as in the web list.
const INDENT = 12;
const PAD = 14;
// Width of the lock column; a line runs down the middle of its blocker's.
const LOCK = 14;
// The title line's middle, where a tree line turns into a row's lock.
const TITLE_LINE = 20;
const PAD_TOP = 9;
const ANCHOR = PAD_TOP + TITLE_LINE / 2;
// A blocked row fades everything but its title (#38 in the web app).
const FADE = 0.55;
const MAX_LABELS = 3;

type Select = { selected: string | null; onOpen(issue: Issue): void };

/**
 * The issues as one section per repository (the owner picked two-line rows on 2026-12-14): each
 * section one dependency tree across statuses, blocked rows under their blocker with a line, then
 * its Done issues folded behind one line (#74). `wide` shows label names instead of dots, as the
 * web list does from 640 points.
 */
export function IssueList({ groups, agents, p, selected, onOpen, wide }: { groups: StatusGroup[]; agents: Record<string, AgentRow[]> | null; p: Palette; wide: boolean } & Select) {
  // Both kept while the screen is open, not across a reload, as in the web list.
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  // Repositories whose Done part is unfolded; all start folded.
  const [doneOpen, setDoneOpen] = useState<ReadonlySet<string>>(new Set());
  const flip = (set: typeof setFolded) => (repo: string) =>
    set((now) => {
      const next = new Set(now);
      if (!next.delete(repo)) next.add(repo);
      return next;
    });
  const toggle = flip(setFolded);
  const toggleDone = flip(setDoneOpen);
  return (
    <View style={{ borderTopWidth: 1, borderTopColor: p.border }}>
      {repoSections(groups).map((section) => (
        <Section key={section.repo} section={section} open={!folded.has(section.repo)} toggle={() => toggle(section.repo)} doneOpen={doneOpen.has(section.repo)} toggleDone={() => toggleDone(section.repo)} agents={agents} p={p} selected={selected} onOpen={onOpen} wide={wide} />
      ))}
    </View>
  );
}

function Section({ section, open, toggle, doneOpen, toggleDone, agents, p, selected, onOpen, wide }: { section: RepoSection; open: boolean; toggle(): void; doneOpen: boolean; toggleDone(): void; agents: Record<string, AgentRow[]> | null; p: Palette; wide: boolean } & Select) {
  const mix = section.mix.map((m) => `${m.count} ${m.name}`).join(", ");
  return (
    <View>
      <Pressable
        onPress={toggle}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`${section.name}, ${section.open} open: ${mix}`}
        style={({ pressed }) => ({ minHeight: 40, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: PAD, borderBottomWidth: 1, borderBottomColor: p.border, backgroundColor: pressed ? p.border : p.bg })}
      >
        <Icon name={open ? "ChevronDown" : "ChevronRight"} size={14} color={p.muted} />
        <Text numberOfLines={1} style={{ color: p.fg, fontSize: p.fontSize.base, fontWeight: "600", flexShrink: 1 }}>{section.name}</Text>
        <Text style={{ color: p.muted, fontSize: p.fontSize.sm, fontVariant: ["tabular-nums"] }}>{section.open} open</Text>
        <View style={{ flex: 1, maxWidth: 120, flexDirection: "row", gap: 2, height: 4, borderRadius: 2, overflow: "hidden", marginLeft: 4 }}>
          {section.mix.map((m) => <View key={m.key} style={{ flexGrow: m.count, backgroundColor: mixColor(m.key, p) }} />)}
        </View>
      </Pressable>
      {open
        ? section.groups.map((group) => {
            const lines = treeLines(group.rows);
            return (
              <View key={group.parent ? `${group.parent.repo}#${group.parent.number}` : ""} accessibilityRole="list" accessibilityLabel={groupLabel(section, group)}>
                {group.heading ? <GroupHeading group={group} repo={section.repo} p={p} /> : null}
                {group.rows.map((row, i) => (
                  <Row key={row.key} row={row} repo={section.name} lines={lines[i]} agents={agents?.[row.issue.url.toLowerCase()]?.length ?? 0} p={p} selected={selected === row.issue.url} onOpen={onOpen} wide={wide} />
                ))}
              </View>
            );
          })
        : null}
      {open && section.done.length > 0 ? <DoneFold section={section} open={doneOpen} toggle={toggleDone} p={p} selected={selected} onOpen={onOpen} /> : null}
    </View>
  );
}

/**
 * A section's Done issues behind one quiet "N done" line in the rows' status column, folded by
 * default (owner picked mockup A, 2026-12-14). Rows are muted and say when the issue closed; the
 * selected one takes the normal title colour, since a muted row's grey fill alone barely shows.
 */
function DoneFold({ section, open, toggle, p, selected, onOpen }: { section: RepoSection; open: boolean; toggle(): void; p: Palette } & Select) {
  const count = section.done.length;
  const now = Date.now();
  return (
    <View>
      <Pressable
        onPress={toggle}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`${section.name}, ${count} done`}
        style={({ pressed }) => ({ minHeight: 44, flexDirection: "row", alignItems: "center", gap: 8, paddingLeft: PAD + LOCK + 6, paddingRight: PAD, borderBottomWidth: 1, borderBottomColor: p.border, backgroundColor: pressed ? p.border : undefined })}
      >
        <StatusGlyph statusKey={DONE_KEY} p={p} size={13} />
        <Text style={{ color: p.muted, fontSize: p.fontSize.sm, fontVariant: ["tabular-nums"] }}>{count} done</Text>
        <Icon name={open ? "ChevronDown" : "ChevronRight"} size={12} color={p.muted} />
      </Pressable>
      {open ? (
        <View accessibilityRole="list" accessibilityLabel={`${section.name} done issues`}>
          {section.done.map((issue) => {
            const when = closedText(issue.closedAt, now);
            return (
              <Pressable
                key={issue.url}
                onPress={() => onOpen(issue)}
                accessibilityRole="button"
                accessibilityLabel={`${issue.title}, Done, ${section.name} number ${issue.number}, ${when}`}
                accessibilityState={{ selected: selected === issue.url }}
                style={({ pressed }) => ({ flexDirection: "row", gap: 6, paddingHorizontal: PAD, paddingTop: PAD_TOP, paddingBottom: 9, minHeight: 58, borderBottomWidth: 1, borderBottomColor: p.border, backgroundColor: selected === issue.url || pressed ? p.border : undefined })}
              >
                <View style={{ width: LOCK }} />
                <View style={{ flex: 1, gap: 3 }}>
                  <Text numberOfLines={1} style={{ color: selected === issue.url ? p.fg : p.muted, fontSize: p.fontSize.base, lineHeight: TITLE_LINE, fontWeight: "500" }}>{issue.title}</Text>
                  {/* Not faded further: the number and the close time tell similar titles apart. */}
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                    <StatusGlyph statusKey={DONE_KEY} p={p} size={13} />
                    <Text style={{ color: p.muted, fontSize: p.fontSize.sm, fontVariant: ["tabular-nums"] }}>#{issue.number}</Text>
                    <Text style={{ color: p.muted, fontSize: p.fontSize.sm }}>{when}</Text>
                  </View>
                </View>
              </Pressable>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

/** The group's name for screen readers: "app issues under #2 Spec", as the web list. */
function groupLabel(section: RepoSection, group: ParentGroup): string {
  if (!group.heading) return `${section.name} issues`;
  return group.parent ? `${section.name} issues under ${refNumber(group.parent, section.repo)} ${group.parent.title}` : `${section.name} issues without a parent`;
}

/** A parent group's heading: a band naming the parent, its number at the end (owner picked B, 2026-12-14). */
function GroupHeading({ group, repo, p }: { group: ParentGroup; repo: string; p: Palette }) {
  const parent = group.parent;
  return (
    <View
      accessibilityRole="header"
      accessibilityLabel={parent ? `Parent: ${refNumber(parent, repo)} ${parent.title}` : "No parent"}
      style={{ minHeight: 32, flexDirection: "row", alignItems: "center", gap: 8, paddingLeft: PAD + 4, paddingRight: PAD, backgroundColor: p.raised, borderBottomWidth: 1, borderBottomColor: p.border }}
    >
      {parent ? (
        <>
          <Icon name="Layers" size={13} color={p.muted} />
          <Text numberOfLines={1} style={{ flexShrink: 1, color: p.fg, fontSize: p.fontSize.sm, fontWeight: "600" }}>
            {parent.title}
          </Text>
          <Text style={{ color: p.muted, fontSize: p.fontSize.sm, fontVariant: ["tabular-nums"] }}>{refNumber(parent, repo)}</Text>
        </>
      ) : (
        <Text style={{ color: p.muted, fontSize: p.fontSize.sm, fontWeight: "600" }}>No parent</Text>
      )}
    </View>
  );
}

/** Sub-issue progress, "2/4" after a checklist glyph. */
function Progress({ sub, p, fade }: { sub: { completed: number; total: number }; p: Palette; fade: number }) {
  return (
    <View accessibilityLabel={subIssueText(sub)} style={{ flexDirection: "row", alignItems: "center", gap: 3, opacity: fade }}>
      <Icon name="ListChecks" size={13} color={p.muted} />
      <Text style={{ color: p.muted, fontSize: p.fontSize.sm, fontVariant: ["tabular-nums"] }}>
        {sub.completed}/{sub.total}
      </Text>
    </View>
  );
}

function mixColor(key: string, p: Palette): string {
  if (key === "in progress") return p.warning;
  if (key === "in review") return p.success;
  if (key === DONE_KEY) return p.accent;
  return p.border;
}

const lockX = (depth: number) => PAD + depth * INDENT;

function Row({ row, repo, lines, agents, p, selected, onOpen, wide }: { row: ListRow; repo: string; lines: TreeLine[]; agents: number; p: Palette; selected: boolean; wide: boolean } & Pick<Select, "onOpen">) {
  const { issue } = row;
  const fade = issue.blocked ? FADE : 1;
  const labels = issue.labels.slice(0, MAX_LABELS);
  const a11y = [
    row.start ? "Start here" : null,
    issue.title,
    `${row.statusName}, ${repo} number ${issue.number}`,
    issue.blocked ? `blocked by ${issue.blockedByCount} open issue${issue.blockedByCount > 1 ? "s" : ""}` : null,
    row.unblocks ? `finishing it unblocks ${row.unblocks}` : null,
    issue.subIssues ? subIssueText(issue.subIssues) : null,
    issue.labels.length ? `labels ${issue.labels.map((l) => l.name).join(", ")}` : null,
    agents ? `${agents} agent${agents > 1 ? "s" : ""}` : null,
  ].filter(Boolean).join(", ");
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={a11y}
      accessibilityState={{ selected }}
      onPress={() => onOpen(issue)}
      style={({ pressed }) => ({ flexDirection: "row", gap: 6, paddingHorizontal: PAD, paddingTop: PAD_TOP, paddingBottom: 9, minHeight: 58, borderBottomWidth: 1, borderBottomColor: p.border, backgroundColor: selected || pressed ? p.border : undefined })}
    >
      <Lines lines={lines} p={p} />
      {row.start ? <View style={{ position: "absolute", left: 0, top: 8, bottom: 8, width: 3, borderRadius: 2, backgroundColor: p.accent }} /> : null}
      <View style={{ marginLeft: row.depth * INDENT, width: LOCK, height: TITLE_LINE, justifyContent: "center", opacity: fade }}>
        {issue.blocked ? <Icon name="Lock" size={13} color={p.danger} /> : null}
      </View>
      <View style={{ flex: 1, gap: 3 }}>
        <Text numberOfLines={1} style={{ color: issue.blocked ? p.muted : p.fg, fontSize: p.fontSize.base, lineHeight: TITLE_LINE, fontWeight: "500" }}>{issue.title}</Text>
        <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", columnGap: 6, rowGap: 2 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, opacity: fade }}>
            <StatusGlyph statusKey={row.statusKey} p={p} size={13} />
            <Text style={{ color: p.muted, fontSize: p.fontSize.sm, fontVariant: ["tabular-nums"] }}>#{issue.number}</Text>
            {issue.blocked ? <Text style={{ color: p.danger, fontSize: p.fontSize.sm }}>blocked{row.otherBlockers > 0 ? ` +${row.otherBlockers}` : ""}</Text> : null}
          </View>
          {issue.subIssues ? <Progress sub={issue.subIssues} p={p} fade={fade} /> : null}
          {row.start ? <Text style={{ color: p.accent, fontSize: p.fontSize.sm, fontWeight: "600" }}>Start here</Text> : null}
          {row.unblocks > 0 ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 3, opacity: fade }}>
              <Icon name="GitFork" size={12} color={row.start ? p.accent : p.muted} />
              <Text style={{ color: row.start ? p.accent : p.muted, fontSize: p.fontSize.sm, fontWeight: "500", fontVariant: ["tabular-nums"] }}>unblocks {row.unblocks}</Text>
            </View>
          ) : null}
          {labels.map((l) =>
            wide ? (
              <View key={l.name} style={{ flexDirection: "row", alignItems: "center", gap: 5, height: 20, paddingHorizontal: 8, borderRadius: 10, borderWidth: 1, borderColor: p.border, opacity: fade, maxWidth: 200 }}>
                <LabelDot color={l.color} p={p} />
                <Text numberOfLines={1} style={{ color: p.muted, fontSize: 12, flexShrink: 1 }}>{l.name}</Text>
              </View>
            ) : (
              <View key={l.name} style={{ opacity: fade }}>
                <LabelDot color={l.color} p={p} />
              </View>
            ),
          )}
          {agents > 0 ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 2 }}>
              <Icon name="Bot" size={14} color={p.accent} />
              <Text style={{ color: p.accent, fontSize: p.fontSize.sm, fontVariant: ["tabular-nums"] }}>{agents}</Text>
            </View>
          ) : null}
        </View>
      </View>
    </Pressable>
  );
}

const LINE = 1.5;
const CORNER = 6;

/** The row's tree line pieces, drawn behind its content; they reach the row's top and bottom edges. */
function Lines({ lines, p }: { lines: TreeLine[]; p: Palette }) {
  const color = p.dark ? "rgba(255,255,255,0.28)" : "rgba(0,0,0,0.22)";
  return (
    <>
      {lines.map((line, i) => {
        const x = lockX(line.column) + LOCK / 2 - LINE / 2;
        if (line.kind === "through") return <View key={i} style={{ position: "absolute", left: x, top: 0, bottom: 0, width: LINE, backgroundColor: color }} />;
        if (line.kind !== "into") return <View key={i} style={{ position: "absolute", left: x, top: ANCHOR + 8, bottom: 0, width: LINE, backgroundColor: color }} />;
        // Into the lock: down, then right, stopping just short of it. Past the indent cap the two
        // locks line up, so the line only comes straight down to the lock.
        const width = Math.max(0, lockX(line.to) - 1 - x);
        return (
          <View
            key={i}
            style={{
              position: "absolute",
              left: x,
              top: 0,
              height: width > 0 ? ANCHOR + LINE / 2 : ANCHOR - 8,
              width,
              borderLeftWidth: LINE,
              borderBottomWidth: width > 0 ? LINE : 0,
              borderColor: color,
              borderBottomLeftRadius: width > 0 ? Math.min(CORNER, width) : 0,
            }}
          />
        );
      })}
    </>
  );
}
