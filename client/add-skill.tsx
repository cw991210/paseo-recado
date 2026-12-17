import { Icon, TextInput } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { SkillEntry } from "../shared/known-skills";
import { addSkill, findKnown, isKnown, suggestSkills } from "../shared/start-form";
import { stepSuggestion } from "../shared/skill-order";
import type { Palette } from "./palette";
import { revealSuggestion } from "./web";

export const UNKNOWN_SKILL = "Not in the skills your agents reported.";

type Props = {
  // The skills the user's agents reported; null when none was read yet (no suggestions, no warning).
  known: SkillEntry[] | null;
  saved: string[];
  disabled: boolean;
  // Saves the name; resolves to an error to show, or null when it was added.
  onAdd(name: string): Promise<string | null>;
  p: Palette;
};

/**
 * "+ Add skill": a field with suggestions from the reported skills. A name not in that list is
 * added only after "Add anyway".
 */
export function AddSkill({ known, saved, disabled, onAdd, p }: Props) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [cursor, setCursor] = useState(0);
  const suggestions = suggestSkills(known, draft, saved);
  const active = Math.min(cursor, suggestions.length - 1);
  const highlighted = useRef<View>(null);
  useEffect(() => {
    if (active >= 0) revealSuggestion(highlighted.current);
  }, [active, draft]);
  // The typed name waiting for "Add anyway".
  const [unknown, setUnknown] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const close = () => {
    setOpen(false);
    setDraft("");
    setCursor(0);
    setUnknown(null);
    setProblem(null);
  };
  // Starting locks the form (#60): the field closes and the chip is disabled.
  useEffect(() => {
    if (disabled) close();
  }, [disabled]);

  const add = async (name: string) => {
    if (adding) return;
    setAdding(true);
    const error = await onAdd(name);
    setAdding(false);
    if (error === null) close();
    else setProblem(error);
  };

  const submit = () => {
    if (active >= 0) return void add(suggestions[active].name);
    if (draft.trim() === "") return close();
    const result = addSkill(saved, findKnown(known, draft)?.name ?? draft);
    if (!result.ok) {
      setProblem(result.reason === "duplicate" ? "That skill is already in your list." : "Use one name without spaces, like rigor-dev or plugin:skill.");
      return;
    }
    const name = result.skills[result.skills.length - 1];
    if (isKnown(known, name) === false) {
      setUnknown(name);
      return;
    }
    void add(name);
  };

  if (!open) {
    return (
      <Pressable
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel="Add skill"
        accessibilityState={{ disabled }}
        onPress={() => setOpen(true)}
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 4,
          minHeight: 44,
          paddingHorizontal: 12,
          borderRadius: 22,
          borderWidth: 1,
          borderStyle: "dashed",
          borderColor: p.border,
          opacity: disabled ? 0.5 : 1,
        }}
      >
        <Icon name="Plus" size={14} color={p.accent} />
        <Text style={{ color: p.accent, fontSize: p.fontSize.base }}>Add skill</Text>
      </Pressable>
    );
  }

  return (
    <View style={{ width: "100%", gap: 6 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <TextInput
          value={draft}
          autoFocus
          onChangeText={(t: string) => {
            setDraft(t);
            setCursor(0);
            setUnknown(null);
            setProblem(null);
          }}
          onSubmitEditing={submit}
          onKeyPress={(e) => {
            if (adding || ("isComposing" in e.nativeEvent && e.nativeEvent.isComposing)) return;
            const { key } = e.nativeEvent;
            if (key === "Escape") close();
            if ((key === "ArrowDown" || key === "ArrowUp") && suggestions.length) {
              e.preventDefault();
              setCursor(stepSuggestion(active, key, suggestions.length));
              setUnknown(null);
              setProblem(null);
            }
          }}
          blurOnSubmit={false}
          editable={!adding}
          placeholder={known === null ? "Skill name, e.g. rigor-dev" : "Search your agents' skills"}
          placeholderTextColor={p.muted}
          autoCapitalize="none"
          autoCorrect={false}
          accessibilityLabel="Skill name"
          style={{ flex: 1, minHeight: 44, paddingHorizontal: 12, borderWidth: 1, borderColor: p.accent, borderRadius: 10, color: p.fg, fontSize: p.fontSize.base, backgroundColor: p.raised }}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Cancel adding a skill"
          accessibilityState={{ disabled: adding }}
          // Locked while saving, so the save's outcome lands in the field that asked for it.
          disabled={adding}
          onPress={close}
          style={{ minHeight: 44, minWidth: 44, alignItems: "center", justifyContent: "center", opacity: adding ? 0.5 : 1 }}
        >
          <Icon name="X" size={16} color={p.muted} />
        </Pressable>
      </View>
      {suggestions.length > 0 || unknown || problem ? (
        <View style={{ borderWidth: 1, borderColor: p.border, borderRadius: 10, overflow: "hidden", backgroundColor: p.raised }}>
          {suggestions.map((s, i) => (
            <Pressable
              key={s.name}
              ref={i === active ? highlighted : undefined}
              disabled={adding}
              accessibilityRole="button"
              accessibilityState={{ selected: i === active, disabled: adding }}
              accessibilityLabel={`Add /${s.name}${s.description ? `: ${s.description}` : ""}`}
              onPress={() => void add(s.name)}
              style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44, paddingHorizontal: 12, borderTopWidth: i === 0 ? 0 : 1, borderTopColor: p.border, backgroundColor: i === active ? p.accent : pressed ? p.bg : "transparent" })}
            >
              <Text numberOfLines={1} style={{ color: i === active ? p.accentFg : p.fg, fontSize: p.fontSize.base, fontWeight: "600", flexShrink: 0, maxWidth: "60%" }}>
                /{s.name}
              </Text>
              <Text numberOfLines={1} style={{ color: i === active ? p.accentFg : p.muted, fontSize: p.fontSize.sm, flex: 1 }}>
                {s.description}
              </Text>
            </Pressable>
          ))}
          {unknown ? (
            <View accessibilityRole="alert" style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 8, paddingHorizontal: 12, paddingVertical: 6, borderTopWidth: suggestions.length > 0 ? 1 : 0, borderTopColor: p.border }}>
              <Text style={{ color: p.warning, fontSize: p.fontSize.sm, flexShrink: 1 }}>
                ⚠ /{unknown}: {UNKNOWN_SKILL}
              </Text>
              <Pressable accessibilityRole="button" accessibilityLabel={`Add /${unknown} anyway`} disabled={adding} onPress={() => void add(unknown)} style={{ minHeight: 44, justifyContent: "center" }}>
                <Text style={{ color: p.warning, fontSize: p.fontSize.sm, fontWeight: "600", textDecorationLine: "underline" }}>Add anyway</Text>
              </Pressable>
            </View>
          ) : null}
          {problem ? (
            <Text accessibilityRole="alert" style={{ color: p.warning, fontSize: p.fontSize.sm, paddingHorizontal: 12, paddingVertical: 10, borderTopWidth: suggestions.length > 0 || unknown ? 1 : 0, borderTopColor: p.border }}>
              {problem}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
