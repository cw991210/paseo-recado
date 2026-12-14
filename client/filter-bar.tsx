import { useSettings } from "@getpaseo/plugin/client";
import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { LabelOption, RepoOption } from "../shared/filters";
import { filterSettings } from "../shared/settings";
import { LabelDot } from "./glyphs";
import type { Palette } from "./palette";

export type Filters = { repos: string[]; labels: string[] };
const NONE: Filters = { repos: [], labels: [] };

/**
 * The filters as saved on the host, with this device's last tap winning until it is saved. Saves
 * run one at a time on the revision the last one left; a save refused because another device
 * saved first reloads and tries once more, so the latest tap still wins.
 */
export function useFilters() {
  const saved = useSettings(filterSettings);
  const [unsaved, setUnsaved] = useState<Filters | null>(null);
  const [inFlight, setInFlight] = useState(false);
  const [retried, setRetried] = useState(false);
  const ready = saved.status === "ready";
  const revision = ready ? saved.revision : null;
  useEffect(() => {
    if (unsaved === null || !ready || revision === null || inFlight || saved.saving) return;
    setInFlight(true);
    void saved.save(unsaved, revision).then(async (ok) => {
      if (!ok && !retried) {
        setRetried(true);
        await saved.reload();
      } else {
        setRetried(false);
        setUnsaved((now) => (now === unsaved ? null : now));
      }
      setInFlight(false);
    });
  }, [unsaved, ready, revision, saved, inFlight, retried]);
  const value: Filters = unsaved ?? (ready ? saved.values : NONE);
  return {
    value,
    set: (next: Filters) => setUnsaved(next),
    reload: () => void saved.reload(),
  };
}

type BarProps = {
  repos: RepoOption[];
  labels: LabelOption[];
  p: Palette;
  toggleRepo(repo: string): void;
  toggleLabel(name: string): void;
  clearRepos(): void;
};

/**
 * Repository and label chips above the list, every one shown and wrapping onto more lines, as the
 * web app's top bar (the owner picked this over scrolling lines and a folded row, 2026-12-14).
 * `All` clears the repositories only, as in the web app.
 */
export function FilterBar({ repos, labels, p, toggleRepo, toggleLabel, clearRepos }: BarProps) {
  return (
    <View style={{ gap: 8 }}>
      <View accessibilityRole="toolbar" accessibilityLabel="Repositories" style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
        <Chip text="All" pressed={!repos.some((r) => r.selected)} onPress={clearRepos} p={p} />
        {repos.map((r) => <Chip key={r.repo} text={r.name} count={r.count} pressed={r.selected} onPress={() => toggleRepo(r.repo)} p={p} />)}
      </View>
      {labels.length ? (
        <View accessibilityRole="toolbar" accessibilityLabel="Labels" style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
          {labels.map((l) => <Chip key={l.name} text={l.name} count={l.count} color={l.color} pressed={l.selected} onPress={() => toggleLabel(l.name)} p={p} />)}
        </View>
      ) : null}
    </View>
  );
}

function Chip({ text, count, color, pressed, onPress, p }: { text: string; count?: number; color?: string | null; pressed: boolean; onPress(): void; p: Palette }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={count === undefined ? text : `${text}, ${count}`}
      accessibilityState={{ selected: pressed }}
      onPress={onPress}
      hitSlop={{ top: 6, bottom: 6 }}
      style={({ pressed: down }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 5,
        height: 30,
        paddingHorizontal: 11,
        borderRadius: 15,
        borderWidth: 1,
        // Selected is neutral, as in the web app: the accent stays for the start mark and agents.
        borderColor: pressed ? p.muted : p.border,
        backgroundColor: pressed || down ? p.border : undefined,
      })}
    >
      {color ? <LabelDot color={color} p={p} /> : null}
      <Text numberOfLines={1} style={{ color: pressed ? p.fg : p.muted, fontSize: p.fontSize.sm, fontWeight: pressed ? "600" : "400", maxWidth: 200 }}>{text}</Text>
      {count !== undefined ? <Text style={{ color: p.muted, fontSize: p.fontSize.sm, fontVariant: ["tabular-nums"], opacity: 0.8 }}>{count}</Text> : null}
    </Pressable>
  );
}
