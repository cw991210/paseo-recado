import { type PluginSurfaceProps, useSettings } from "@getpaseo/plugin/client";
import { SettingsCard, SettingsSection, TextInput } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { recadoSettings } from "../shared/settings";
import { DEFAULT_WAITING_LABEL } from "../shared/waiting";
import { palette, type Palette } from "./palette";

/**
 * Paseo Settings → Recado: the Waiting on you label. Skills are added and removed on the start
 * screen (they stay in this same settings document).
 */
export function RecadoSettings({ theme }: PluginSurfaceProps) {
  const p = palette(theme);
  const settings = useSettings(recadoSettings);

  if (settings.status !== "ready") {
    return (
      <View style={{ padding: 16 }}>
        <Text style={{ color: p.muted, fontSize: p.fontSize.base }}>
          {settings.status === "loading" ? "Loading…" : "Could not read Recado's settings."}
        </Text>
      </View>
    );
  }
  return (
    <View>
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
