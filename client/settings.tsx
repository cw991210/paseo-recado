import { type PluginSurfaceProps, useSettings } from "@getpaseo/plugin/client";
import { Icon, SettingsCard, SettingsSection, TextInput } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { recadoSettings } from "../shared/settings";
import { DEFAULT_WAITING_LABEL } from "../shared/waiting";
import { addSkill } from "../shared/start-form";
import { palette, type Palette } from "./palette";

/** Paseo Settings → Recado: the skills the start form offers, in this order. */
export function RecadoSettings({ theme }: PluginSurfaceProps) {
  const p = palette(theme);
  const settings = useSettings(recadoSettings);
  const [draft, setDraft] = useState("");
  const [problem, setProblem] = useState<string | null>(null);

  if (settings.status !== "ready") {
    return (
      <View style={{ padding: 16 }}>
        <Text style={{ color: p.muted, fontSize: p.fontSize.base }}>
          {settings.status === "loading" ? "Loading…" : "Could not read Recado's settings."}
        </Text>
      </View>
    );
  }
  const skills = settings.values.skills;
  const save = async (next: string[]) => {
    const ok = await settings.save({ ...settings.values, skills: next }, settings.revision);
    setProblem(ok ? null : "Could not save. Another device may have changed these settings; try again.");
    return ok;
  };
  const add = async () => {
    const result = addSkill(skills, draft);
    if (!result.ok) {
      setProblem(result.reason === "duplicate" ? "That skill is already in the list." : "Use one name without spaces, like rigor-dev or plugin:skill.");
      return;
    }
    setProblem(null);
    if (await save(result.skills)) setDraft("");
  };
  const move = (i: number, by: -1 | 1) => {
    const next = [...skills];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    void save(next);
  };

  return (
    <View>
      <SettingsSection title="Skills" info={<Text style={{ color: p.muted, fontSize: p.fontSize.sm }}>The start form offers these, in this order. The agent gets them as /name before the issue link.</Text>}>
        <SettingsCard>
          {skills.length === 0 ? (
            <Text style={{ color: p.muted, fontSize: p.fontSize.base, padding: 14 }}>No skills yet.</Text>
          ) : (
            skills.map((s, i) => (
              <View key={s} style={{ flexDirection: "row", alignItems: "center", gap: 4, paddingLeft: 14, minHeight: 48, borderTopWidth: i === 0 ? 0 : 1, borderTopColor: p.border }}>
                <Text style={{ color: p.fg, fontSize: p.fontSize.base, flex: 1 }}>/{s}</Text>
                <IconButton icon="ChevronUp" label={`Move ${s} up`} disabled={i === 0 || settings.saving} onPress={() => move(i, -1)} p={p} />
                <IconButton icon="ChevronDown" label={`Move ${s} down`} disabled={i === skills.length - 1 || settings.saving} onPress={() => move(i, 1)} p={p} />
                <IconButton icon="Trash2" label={`Remove ${s}`} disabled={settings.saving} onPress={() => void save(skills.filter((x) => x !== s))} p={p} />
              </View>
            ))
          )}
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, padding: 10, borderTopWidth: 1, borderTopColor: p.border }}>
            <TextInput
              value={draft}
              onChangeText={(t: string) => {
                setDraft(t);
                setProblem(null);
              }}
              onSubmitEditing={() => void add()}
              placeholder="Skill name, e.g. rigor-dev"
              placeholderTextColor={p.muted}
              autoCapitalize="none"
              autoCorrect={false}
              accessibilityLabel="New skill name"
              style={{ flex: 1, minHeight: 40, paddingHorizontal: 10, borderWidth: 1, borderColor: p.border, borderRadius: 8, color: p.fg, fontSize: p.fontSize.base }}
            />
            <Pressable
              accessibilityRole="button"
              disabled={settings.saving || draft.trim() === ""}
              onPress={() => void add()}
              style={{ minHeight: 40, paddingHorizontal: 14, borderRadius: 8, backgroundColor: p.accent, justifyContent: "center", opacity: settings.saving || draft.trim() === "" ? 0.5 : 1 }}
            >
              <Text style={{ color: p.accentFg, fontSize: p.fontSize.base, fontWeight: "600" }}>Add</Text>
            </Pressable>
          </View>
          {problem ? <Text accessibilityRole="alert" style={{ color: p.warning, fontSize: p.fontSize.sm, paddingHorizontal: 14, paddingBottom: 10 }}>{problem}</Text> : null}
        </SettingsCard>
      </SettingsSection>
      <WaitingLabel
        saved={settings.values.waitingLabel}
        saving={settings.saving}
        p={p}
        save={(label) => settings.save({ ...settings.values, waitingLabel: label }, settings.revision)}
      />
    </View>
  );
}

/** The label that puts an open issue in Waiting on you. Saving it blank restores the default. */
function WaitingLabel({ saved, saving, p, save }: { saved: string; saving: boolean; p: Palette; save(label: string): Promise<boolean> }) {
  const [draft, setDraft] = useState(saved);
  const [note, setNote] = useState<{ text: string; warn: boolean } | null>(null);
  const next = draft.trim() || DEFAULT_WAITING_LABEL;
  const unchanged = next === saved;
  const submit = async () => {
    // The field is locked while saving, so the draft cannot change under the save.
    if (unchanged || saving) return;
    const ok = await save(next);
    if (ok) setDraft(next);
    setNote(ok ? { text: "Saved.", warn: false } : { text: "Could not save. Another device may have changed these settings; try again.", warn: true });
  };
  return (
    <SettingsSection title="Waiting on you" info={<Text style={{ color: p.muted, fontSize: p.fontSize.sm }}>Open issues with this label show in Waiting on you, as well as agents stopped on a question or permission. Upper and lower case do not matter. Leave it blank for {DEFAULT_WAITING_LABEL}.</Text>}>
      <SettingsCard>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, padding: 10 }}>
          <TextInput
            value={draft}
            onChangeText={(t: string) => {
              setDraft(t);
              setNote(null);
            }}
            onSubmitEditing={() => void submit()}
            placeholder={DEFAULT_WAITING_LABEL}
            placeholderTextColor={p.muted}
            autoCapitalize="none"
            autoCorrect={false}
            accessibilityLabel="Waiting label"
            editable={!saving}
            style={{ flex: 1, minHeight: 40, paddingHorizontal: 10, borderWidth: 1, borderColor: p.border, borderRadius: 8, color: p.fg, fontSize: p.fontSize.base }}
          />
          <Pressable
            accessibilityRole="button"
            disabled={saving || unchanged}
            onPress={() => void submit()}
            style={{ minHeight: 40, paddingHorizontal: 14, borderRadius: 8, backgroundColor: p.accent, justifyContent: "center", opacity: saving || unchanged ? 0.5 : 1 }}
          >
            <Text style={{ color: p.accentFg, fontSize: p.fontSize.base, fontWeight: "600" }}>Save</Text>
          </Pressable>
        </View>
        {note ? <Text accessibilityRole={note.warn ? "alert" : undefined} style={{ color: note.warn ? p.warning : p.muted, fontSize: p.fontSize.sm, paddingHorizontal: 14, paddingBottom: 10 }}>{note.text}</Text> : null}
      </SettingsCard>
    </SettingsSection>
  );
}

function IconButton({ icon, label, disabled, onPress, p }: { icon: string; label: string; disabled: boolean; onPress(): void; p: Palette }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={{ minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center", opacity: disabled ? 0.35 : 1 }}
    >
      <Icon name={icon} size={16} color={p.muted} />
    </Pressable>
  );
}
