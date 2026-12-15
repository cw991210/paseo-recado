import { useActionHandler, useActionScope, useRpc, useSettings } from "@getpaseo/plugin/client";
import { Icon, ScrollView, Shortcut, TextInput, useToast } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { ProjectRow } from "../shared/board";
import { type Catalog, catalogRpc, findChoice, providerOf } from "../shared/catalog";
import { type Issue, isDone } from "../shared/issues";
import { applyAnswers, knownSkillsRpc, knownSkillsSettings, mergeKnown, type SkillEntry } from "../shared/known-skills";
import { modelColumns } from "../shared/model-grid";
import { lastStartSettings, recadoSettings } from "../shared/settings";
import { type Choice, canOpen, isKnown, openOn, pickModel, removeSkill } from "../shared/start-form";
import { buildPrompt, MAX_EXTRA, MAX_SKILLS, type StartError, type StartInput, startRpc } from "../shared/start";
import { AddSkill, UNKNOWN_SKILL } from "./add-skill";
import type { Palette } from "./palette";
import { newRequestId } from "./request-id";

// The keyboard action and the scope it applies in: ⌘Enter / Ctrl+Enter while this screen is open.
export const START_ACTION = "start";
export const START_SCOPE = "recado.start";

// While Paseo is still discovering providers, ask again this often.
const CATALOG_RETRY_MS = 500;
// How long the screen waits for the remaining providers before opening with those read so far.
const OPEN_WAIT_MS = 1_000;

const ERRORS: Record<StartError, string> = {
  issue_not_found: "This issue is no longer open and assigned to you on GitHub.",
  github_error: "Could not check the issue on GitHub. Try again.",
  not_registered: "This repository is not a project in Paseo, or the chosen project no longer matches it.",
  choose_project: "Choose the Paseo project to start in.",
  skills_invalid: "A chosen skill is no longer in your skill list. Check the skills and try again.",
  extra_invalid: `Extra instructions must be at most ${MAX_EXTRA.toLocaleString("en-US")} characters.`,
  option_invalid: "Paseo no longer offers this model, effort or mode. Pick again.",
  agent_exists: "This issue already has an agent. Start another?",
  paseo_unavailable: "Could not reach Paseo on your computer. Nothing was started. Try again.",
  paseo_error: "Paseo failed while starting. The agent may have started; check the issue's agents before trying again.",
};

export type StartScreenProps = {
  issue: Issue;
  // The issue's Paseo projects; [] = none; null = could not tell.
  projects: ProjectRow[] | null;
  // Unarchived agents already on the issue; null = unknown.
  agents: number | null;
  p: Palette;
  onBack(): void;
  // The agent started: back to the issue page, list refreshed.
  onStarted(): void;
};

export function StartScreen({ issue, projects, agents, p, onBack, onStarted }: StartScreenProps) {
  const readCatalog = useRpc(catalogRpc);
  const catalogQuery = useQuery({
    queryKey: ["recado", "catalog"],
    queryFn: () => readCatalog({}),
    refetchOnMount: "always",
    refetchInterval: (q) => (q.state.data?.ok && !q.state.data.catalog.ready ? CATALOG_RETRY_MS : false),
  });
  const settings = useSettings(recadoSettings);
  const last = useSettings(lastStartSettings);
  // A failed refresh keeps the last catalog read, so an open form never loses what was typed.
  const good = useRef<Catalog | null>(null);
  if (catalogQuery.data?.ok) good.current = catalogQuery.data.catalog;
  const catalog = good.current;
  const skillList = settings.status === "ready" ? settings.values.skills : null;
  const known = useKnownSkills();
  const remembered = last.status === "ready" ? last.values.last : last.status === "loading" ? undefined : null;

  // The form opens once, as soon as it can (see canOpen). A later, complete list never swaps the
  // choice on screen: a swap could land during the tap on Start and start something unseen.
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setWaited(true), OPEN_WAIT_MS);
    return () => clearTimeout(timer);
  }, []);
  const [form, setForm] = useState<{ summary: boolean; choice: Choice } | null | undefined>(undefined);
  useEffect(() => {
    if (form !== undefined || catalog === null || skillList === null || remembered === undefined) return;
    if (canOpen(catalog, remembered, skillList, waited)) setForm(openOn(catalog, remembered, skillList));
  }, [form, catalog, skillList, remembered, waited]);

  const header = (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, minHeight: 48, borderBottomWidth: 1, borderBottomColor: p.border }}>
      <Pressable accessibilityRole="button" accessibilityLabel="Back to the issue" onPress={onBack} style={{ minHeight: 44, minWidth: 44, alignItems: "center", justifyContent: "center" }}>
        <Icon name="ChevronLeft" size={18} color={p.accent} />
      </Pressable>
      <Text accessibilityRole="header" numberOfLines={1} style={{ color: p.fg, fontSize: p.fontSize.base, fontWeight: "600", flex: 1 }}>
        Start on {issue.repo.split("/")[1] ?? issue.repo} #{issue.number}
      </Text>
    </View>
  );

  let notice: { icon: string; text: string; retry?: boolean } | null = null;
  if (form == null && (catalogQuery.isError || catalogQuery.data?.ok === false)) notice = { icon: "Unplug", text: "Could not read the models from Paseo.", retry: true };
  else if (settings.status === "error" || settings.status === "invalid") notice = { icon: "CircleAlert", text: "Could not read your Recado settings.", retry: true };
  else if (catalog === null || form === undefined) notice = { icon: "Loader", text: catalog && !catalog.ready ? "Loading models…" : "Loading…" };
  else if (form === null) notice = { icon: "Bot", text: "Paseo offers no models right now. Set up a provider in Paseo first." };

  if (notice || form == null || catalog === null || skillList === null) {
    return (
      <View style={{ flex: 1, backgroundColor: p.bg }}>
        {header}
        <View accessibilityLiveRegion="polite" style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 10, padding: 32 }}>
          <Icon name={notice?.icon ?? "Loader"} size={24} color={p.muted} />
          <Text style={{ color: p.muted, fontSize: p.fontSize.base, textAlign: "center" }}>{notice?.text ?? "Loading…"}</Text>
          {notice?.retry ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                void catalogQuery.refetch();
                void settings.reload();
              }}
              style={{ minHeight: 44, justifyContent: "center" }}
            >
              <Text style={{ color: p.accent, fontSize: p.fontSize.base }}>Try again</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    );
  }
  return (
    <StartForm
      key={issue.url}
      header={header}
      issue={issue}
      projects={projects}
      agents={agents}
      p={p}
      catalog={catalog}
      skillList={skillList}
      known={known}
      saveSkills={(next) => (settings.status === "ready" ? settings.save({ ...settings.values, skills: next }, settings.revision) : Promise.resolve(false))}
      savingSkills={settings.status === "ready" && settings.saving}
      initial={form}
      saveLast={(choice) => (last.status === "ready" ? last.save({ last: choice }, last.revision) : Promise.resolve(false))}
      onStarted={onStarted}
    />
  );
}

type FormProps = {
  header: React.ReactNode;
  issue: Issue;
  projects: ProjectRow[] | null;
  agents: number | null;
  p: Palette;
  catalog: Catalog;
  skillList: string[];
  known: SkillEntry[] | null;
  saveSkills(next: string[]): Promise<boolean>;
  savingSkills: boolean;
  initial: { summary: boolean; choice: Choice };
  saveLast(choice: Choice): Promise<boolean>;
  onStarted(): void;
};

function StartForm({ header, issue, projects, agents, p, catalog, skillList, known, saveSkills, savingSkills, initial, saveLast, onStarted }: FormProps) {
  const start = useRpc(startRpc);
  const toast = useToast();
  const [choice, setChoice] = useState(initial.choice);
  const [expanded, setExpanded] = useState(!initial.summary);
  const [extra, setExtra] = useState("");
  // The project, and whether the form picked it (the only one) or the user did.
  const [picked, setPicked] = useState<{ id: string; auto: boolean } | null>(projects?.length === 1 ? { id: projects[0].id, auto: true } : null);
  // A refreshed list re-checks the pick: an automatic pick holds only while it is the only project,
  // and a pick no longer listed is dropped.
  // Once a pick was lost, the user picks again: a refresh never swaps in another project by itself.
  const lost = useRef(false);
  useEffect(() => {
    setPicked((cur) => {
      const only = projects?.length === 1 ? { id: projects[0].id, auto: true } : null;
      if (cur === null) return lost.current ? null : only;
      const keep = cur.auto ? only?.id === cur.id : projects?.some((pr) => pr.id === cur.id) === true;
      if (keep) return cur;
      lost.current = true;
      return null;
    });
  }, [projects]);
  const projectId = picked?.id ?? null;
  const setProjectId = (id: string | null) => setPicked(id === null ? null : { id, auto: false });
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Set before any await, so a second tap in the same frame never sends a second start.
  const busy = useRef(false);
  // Set before a skill add or remove awaits its save, so Start and the skill controls refuse in the
  // same frame, before `savingSkills` re-renders.
  const skillsBusy = useRef(false);
  // The last attempt whose outcome is unknown (no answer, or Paseo failed mid-create): a retry of
  // the same request reuses its ID, so Paseo starts at most one agent for it.
  // Keyed by the request (without the confirmation), so trying something else in between does not
  // forget an attempt that may have started an agent.
  const unsure = useRef(new Map<string, { requestId: string; body: Omit<StartInput, "requestId"> }>());

  const found = findChoice(catalog, choice);
  const project = projects?.find((pr) => pr.id === projectId) ?? null;
  const prompt = buildPrompt(choice.skills, issue.url, extra);
  const extraTooLong = extra.length > MAX_EXTRA || extra.includes("\u0000");
  // The issue page offers no start on a blocked or Done issue; a refresh may change that while
  // this is open. (The server refuses closed issues itself.)
  const done = isDone(issue);
  const canSubmit = found !== null && project !== null && !extraTooLong && !issue.blocked && !done;
  const fullAccess = found?.provider.modes.find((m) => m.id === choice.mode)?.fullAccess ?? false;
  const effortLabel = found?.model.efforts.find((e) => e.id === choice.effort)?.label ?? null;
  const modelLabel = found?.model.label ?? choice.model;
  const modeLabel = found?.provider.modes.find((m) => m.id === choice.mode)?.label ?? choice.mode;
  const startLabel = confirming ? "Start another agent" : ["Start", modelLabel, effortLabel].filter(Boolean).join(" · ");

  // Takes a function too, so a change made after a save (adding or removing a skill) applies to the
  // choice as it is then, not as it was when the save began.
  const update = (next: Choice | ((cur: Choice) => Choice)) => {
    setChoice(next);
    setConfirming(false);
    setError(null);
  };

  const submit = async () => {
    if (busy.current || skillsBusy.current || !canSubmit || savingSkills || project === null) return;
    // An automatic pick (one project) is sent as "the one shown", so the server starts only when its
    // own complete lookup finds exactly that project.
    const auto = picked?.auto === true;
    const fresh: Omit<StartInput, "requestId"> = {
      url: issue.url,
      projectId: auto ? null : project.id,
      shownProject: auto ? project.id : null,
      ...choice,
      extra,
      confirmAnother: confirming,
    };
    // The same request as an attempt with an unknown outcome is that attempt again, with its own
    // ID, even when the refreshed page now counts its agent and would ask to confirm.
    const key = JSON.stringify({ ...fresh, confirmAnother: undefined });
    const retry = unsure.current.get(key) ?? null;
    // Agents counted on the issue page ask first; the server asks too when the page was stale.
    if (retry === null && agents !== null && agents > 0 && !confirming) {
      setConfirming(true);
      setError(null);
      return;
    }
    busy.current = true;
    setPending(true);
    setError(null);
    // A confirmation given since still counts; Paseo's idempotency key keeps the retry to one agent.
    const body = retry ? { ...retry.body, confirmAnother: retry.body.confirmAnother || confirming } : fresh;
    const requestId = retry?.requestId ?? newRequestId();
    try {
      const result = await start({ requestId, ...body });
      // An unsure attempt stays unsure until a retry of it succeeds: a later refusal (GitHub down,
      // Paseo unreachable) says nothing about whether the first try made an agent.
      if (result.ok) unsure.current.delete(key);
      else if (result.error === "paseo_error" || retry) unsure.current.set(key, { requestId, body });
      if (result.ok) {
        const saved = await saveLast(choice);
        if (saved) toast.show("Agent started", { variant: "success" });
        else toast.show("Agent started, but Recado could not remember this choice for next time.", { variant: "warning" });
        onStarted();
        return;
      }
      if (result.error === "agent_exists") setConfirming(true);
      setError(ERRORS[result.error]);
    } catch {
      unsure.current.set(key, { requestId, body });
      setError("Recado did not answer. The agent may have started; try again to check without starting a second one.");
    } finally {
      busy.current = false;
      setPending(false);
    }
  };

  const scope = useActionScope(START_SCOPE);
  useActionHandler(START_ACTION, () => void submit(), { scope });

  // A skill being added or removed is not in the choice yet: wait for its save before starting.
  const disabled = pending || !canSubmit || savingSkills;
  // Read in full when Start gets focus, on the phone and on the web (react-native-web drops
  // accessibilityHint), so the final prompt and project can be confirmed without the form.
  const a11yLabel = `${pending ? "Starting" : startLabel}. Runs ${prompt}${project ? ` in project ${project.name}` : ""}.${fullAccess ? ` ${WARNING}` : ""}`;

  return (
    <View style={{ flex: 1, backgroundColor: p.bg }}>
      {header}
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16, paddingBottom: 32, gap: 20 }} keyboardShouldPersistTaps="handled">
        <Text numberOfLines={3} style={{ color: p.fg, fontSize: p.fontSize.lg, fontWeight: "600", lineHeight: 23 }}>{issue.title}</Text>
        {done ? (
          <Text accessibilityRole="alert" style={{ color: p.warning, fontSize: p.fontSize.sm }}>
            {issue.closedAt !== null ? "This issue is now closed." : "This issue's status is now Done."} No agent can start on it.
          </Text>
        ) : issue.blocked ? (
          <Text accessibilityRole="alert" style={{ color: p.warning, fontSize: p.fontSize.sm }}>
            This issue is now blocked by an open issue. Go back to see what blocks it.
          </Text>
        ) : null}
        {projects && (projects.length > 1 || (projects.length === 1 && picked === null)) ? <ProjectPicker projects={projects} value={projectId} onChange={setProjectId} disabled={pending} p={p} /> : null}
        {expanded ? (
          <FullForm
            catalog={catalog}
            skillList={skillList}
            known={known}
            saveSkills={saveSkills}
            savingSkills={savingSkills}
            skillsBusy={skillsBusy}
            choice={choice}
            onChange={update}
            extra={extra}
            onExtra={(t) => {
              setExtra(t);
              setConfirming(false);
            }}
            extraTooLong={extraTooLong}
            fullAccess={fullAccess}
            prompt={prompt}
            disabled={pending}
            p={p}
          />
        ) : (
          <Summary
            rows={[
              ["Model", [modelLabel, effortLabel].filter(Boolean).join(" · ")],
              ["Mode", modeLabel ?? "Provider default"],
              ["Skills", choice.skills.map((s) => `/${s}`).join(" ") || "None"],
            ]}
            fullAccess={fullAccess}
            prompt={prompt}
            disabled={pending}
            onChange={() => setExpanded(true)}
            p={p}
          />
        )}
      </ScrollView>
      <View style={{ paddingHorizontal: 16, paddingTop: 10, paddingBottom: 16, gap: 8, backgroundColor: p.bg, borderTopWidth: 1, borderTopColor: p.border }}>
        {error ? (
          <Text accessibilityRole="alert" accessibilityLiveRegion="assertive" style={{ color: confirming ? p.warning : p.fg, fontSize: p.fontSize.sm, textAlign: "center" }}>
            {error}
          </Text>
        ) : confirming ? (
          <Text accessibilityRole="alert" accessibilityLiveRegion="assertive" style={{ color: p.warning, fontSize: p.fontSize.sm, textAlign: "center" }}>
            {ERRORS.agent_exists}
          </Text>
        ) : project === null && projects && projects.length > 1 ? (
          <Text style={{ color: p.muted, fontSize: p.fontSize.sm, textAlign: "center" }}>{ERRORS.choose_project}</Text>
        ) : null}
        <Pressable
          disabled={disabled}
          onPress={() => void submit()}
          accessibilityRole="button"
          accessibilityLabel={a11yLabel}
          accessibilityState={{ disabled, busy: pending }}
          style={({ pressed }) => ({
            backgroundColor: p.accent,
            opacity: disabled ? 0.5 : pressed ? 0.85 : 1,
            borderRadius: 12,
            minHeight: 50,
            alignItems: "center",
            justifyContent: "center",
            flexDirection: "row",
            gap: 8,
            paddingHorizontal: 12,
          })}
        >
          <Icon name={pending ? "Loader" : "Play"} size={16} color={p.accentFg} />
          <Text numberOfLines={1} style={{ color: p.accentFg, fontSize: p.fontSize.lg, fontWeight: "600", flexShrink: 1 }}>
            {pending ? "Starting…" : startLabel}
          </Text>
          <Shortcut action={START_ACTION} />
        </Pressable>
      </View>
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

const WARNING = "Full access: runs commands and edits files without asking.";

function Warning({ p }: { p: Palette }) {
  return (
    <View style={{ flexDirection: "row", gap: 6, alignItems: "center", marginTop: 8 }}>
      <Icon name="ShieldAlert" size={14} color={p.warning} />
      <Text style={{ color: p.warning, fontSize: p.fontSize.sm, flex: 1 }}>{WARNING}</Text>
    </View>
  );
}

function PromptPreview({ prompt, p }: { prompt: string; p: Palette }) {
  return (
    <View>
      <SectionTitle p={p}>Prompt</SectionTitle>
      <Text selectable style={{ color: p.fg, fontSize: p.fontSize.sm, fontFamily: "Menlo", backgroundColor: p.raised, borderWidth: 1, borderColor: p.border, padding: 12, borderRadius: 10 }}>
        {prompt}
      </Text>
    </View>
  );
}

function Summary({ rows, fullAccess, prompt, disabled, onChange, p }: { rows: [string, string][]; fullAccess: boolean; prompt: string; disabled: boolean; onChange(): void; p: Palette }) {
  return (
    <View style={{ gap: 20 }}>
      <View style={{ borderRadius: 12, borderWidth: 1, borderColor: p.border, backgroundColor: p.raised, padding: 16, gap: 10 }}>
        <Text style={{ color: p.muted, fontSize: p.fontSize.sm, fontWeight: "600" }}>Same as last time</Text>
        {rows.map(([k, v]) => (
          <View key={k} style={{ flexDirection: "row", gap: 12 }}>
            <Text style={{ color: p.muted, fontSize: p.fontSize.sm, width: 56, paddingTop: 1 }}>{k}</Text>
            <Text style={{ color: p.fg, fontSize: p.fontSize.base, flex: 1 }}>{v}</Text>
          </View>
        ))}
        {fullAccess ? <Warning p={p} /> : null}
        <Pressable
          disabled={disabled}
          accessibilityRole="button"
          accessibilityLabel="Change skills, model, effort or mode"
          onPress={onChange}
          style={{ minHeight: 44, justifyContent: "center", alignSelf: "flex-start", opacity: disabled ? 0.5 : 1 }}
        >
          <Text style={{ color: p.accent, fontSize: p.fontSize.base }}>Change</Text>
        </Pressable>
      </View>
      <PromptPreview prompt={prompt} p={p} />
    </View>
  );
}

function Chip({ label, selected, disabled, onPress, p, role = "checkbox" }: { label: string; selected: boolean; disabled: boolean; onPress(): void; p: Palette; role?: "checkbox" | "radio" }) {
  const a11yState = role === "radio" ? { checked: selected, disabled } : { checked: selected, disabled };
  return (
    <Pressable
      disabled={disabled}
      accessibilityRole={role}
      accessibilityState={a11yState}
      accessibilityLabel={label}
      onPress={onPress}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        // 44 pt: the smallest comfortable touch target on a phone.
        minHeight: 44,
        paddingHorizontal: 12,
        borderRadius: 22,
        borderWidth: 1,
        borderColor: selected ? p.accent : p.border,
        backgroundColor: selected ? p.raised : "transparent",
        opacity: disabled ? 0.5 : 1,
      }}
    >
      <Text style={{ color: selected ? p.fg : p.muted, fontSize: p.fontSize.base }}>{label}</Text>
    </Pressable>
  );
}

/** A saved skill: tap to choose it (numbered in tap order), ✕ to remove it; ⚠ when no agent reported it. */
function SkillChip({ name, unknown, order, disabled, removeDisabled, onPress, onRemove, p }: { name: string; unknown: boolean; order?: number; disabled: boolean; removeDisabled: boolean; onPress(): void; onRemove(): void; p: Palette }) {
  const selected = order !== undefined;
  const label = `/${name}`;
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        minHeight: 44,
        borderRadius: 22,
        borderWidth: 1,
        borderColor: unknown ? p.warning : selected ? p.accent : p.border,
        backgroundColor: selected ? p.raised : "transparent",
      }}
    >
      <Pressable
        disabled={disabled}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: selected, disabled }}
        accessibilityLabel={`${label}${order ? `, number ${order}` : ""}${unknown ? `. ${UNKNOWN_SKILL}` : ""}`}
        onPress={onPress}
        style={{ flexDirection: "row", alignItems: "center", gap: 6, minHeight: 44, paddingLeft: 12, paddingRight: 2, opacity: disabled ? 0.5 : 1 }}
      >
        {order ? (
          <View style={{ minWidth: 18, height: 18, borderRadius: 9, backgroundColor: p.accent, alignItems: "center", justifyContent: "center", paddingHorizontal: 4 }}>
            <Text style={{ color: p.accentFg, fontSize: 11, fontWeight: "700", fontVariant: ["tabular-nums"] }}>{order}</Text>
          </View>
        ) : null}
        <Text style={{ color: unknown ? p.warning : selected ? p.fg : p.muted, fontSize: p.fontSize.base }}>{unknown ? `⚠ ${label}` : label}</Text>
      </Pressable>
      <Pressable
        disabled={removeDisabled}
        accessibilityRole="button"
        accessibilityLabel={`Remove ${label}`}
        accessibilityState={{ disabled: removeDisabled }}
        onPress={onRemove}
        style={{ minHeight: 44, minWidth: 44, paddingRight: 4, alignItems: "center", justifyContent: "center", opacity: removeDisabled ? 0.5 : 1 }}
      >
        <Icon name="X" size={14} color={p.muted} />
      </Pressable>
    </View>
  );
}

function Radio({ label, on, disabled, onPress, p }: { label: string; on: boolean; disabled: boolean; onPress(): void; p: Palette }) {
  return (
    <Pressable
      disabled={disabled}
      accessibilityRole="radio"
      accessibilityState={{ checked: on, disabled }}
      accessibilityLabel={label}
      onPress={onPress}
      style={{ flexDirection: "row", alignItems: "center", minHeight: 44, paddingHorizontal: 12, gap: 10, backgroundColor: on ? p.raised : "transparent", opacity: disabled ? 0.5 : 1 }}
    >
      <View style={{ width: 18, height: 18, borderRadius: 9, borderWidth: on ? 6 : 1.5, borderColor: on ? p.accent : p.muted }} />
      <Text style={{ color: p.fg, fontSize: p.fontSize.base, flex: 1 }}>{label}</Text>
    </Pressable>
  );
}

function ProjectPicker({ projects, value, onChange, disabled, p }: { projects: ProjectRow[]; value: string | null; onChange(id: string): void; disabled: boolean; p: Palette }) {
  return (
    <View accessibilityRole="radiogroup">
      <SectionTitle p={p}>Paseo project</SectionTitle>
      <View style={{ borderWidth: 1, borderColor: p.border, borderRadius: 10, overflow: "hidden" }}>
        {projects.map((pr) => (
          <Radio key={pr.id} label={pr.name} on={pr.id === value} disabled={disabled} onPress={() => onChange(pr.id)} p={p} />
        ))}
      </View>
    </View>
  );
}

type FullFormProps = {
  catalog: Catalog;
  skillList: string[];
  known: SkillEntry[] | null;
  saveSkills(next: string[]): Promise<boolean>;
  savingSkills: boolean;
  skillsBusy: React.MutableRefObject<boolean>;
  choice: Choice;
  onChange(c: Choice | ((cur: Choice) => Choice)): void;
  extra: string;
  onExtra(t: string): void;
  extraTooLong: boolean;
  fullAccess: boolean;
  prompt: string;
  disabled: boolean;
  p: Palette;
};

function FullForm({ catalog, skillList, known, saveSkills, savingSkills, skillsBusy, choice, onChange, extra, onExtra, extraTooLong, fullAccess, prompt, disabled, p }: FullFormProps) {
  const provider = catalog.providers.find((pr) => pr.id === providerOf(choice.model));
  const model = provider?.models.find((m) => m.id === choice.model);
  // A remembered skill no longer in the list still shows, so it can be removed.
  const shownSkills = [...skillList, ...choice.skills.filter((s) => !skillList.includes(s))];
  // Paseo's picker folds models the user did not pick and previous releases; so does this one.
  const [allModels, setAllModels] = useState(false);
  // The model list fills the form's width in 1, 2 or 3 columns; 0 until the first layout.
  const [modelWidth, setModelWidth] = useState(0);
  const columnWidth = `${100 / modelColumns(modelWidth)}%` as const;
  const foldedCount = catalog.providers.reduce((n, pr) => n + pr.models.filter((m) => m.folded && m.id !== choice.model).length, 0);
  const toggle = (s: string) => skillsBusy.current || onChange({ ...choice, skills: choice.skills.includes(s) ? choice.skills.filter((x) => x !== s) : [...choice.skills, s] });
  const [skillProblem, setSkillProblem] = useState<string | null>(null);
  const NOT_SAVED = "Could not save your skills. Another device may have changed them; try again.";
  // Added skills are kept for next time and chosen for this start, after the ones already chosen.
  const addChip = async (name: string) => {
    if (skillsBusy.current || savingSkills) return "Wait until your last change is saved.";
    if (choice.skills.length >= MAX_SKILLS) return `At most ${MAX_SKILLS} skills per start. Unchoose one first.`;
    skillsBusy.current = true;
    try {
      if (!(await saveSkills([...skillList, name]))) return NOT_SAVED;
      setSkillProblem(null);
      onChange((cur) => (cur.skills.includes(name) || cur.skills.length >= MAX_SKILLS ? cur : { ...cur, skills: [...cur.skills, name] }));
      return null;
    } finally {
      skillsBusy.current = false;
    }
  };
  // ✕ drops the skill from this start at once, and from the saved list.
  const removeChip = async (name: string) => {
    if (skillsBusy.current) return;
    onChange((cur) => removeSkill(cur, skillList, name).choice);
    if (!skillList.includes(name)) return;
    skillsBusy.current = true;
    try {
      setSkillProblem((await saveSkills(removeSkill(choice, skillList, name).saved)) ? null : NOT_SAVED);
    } finally {
      skillsBusy.current = false;
    }
  };
  return (
    <View style={{ gap: 22 }}>
      <View>
        <SectionTitle p={p}>Skills · in the order you tap</SectionTitle>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {shownSkills.map((s) => {
            const i = choice.skills.indexOf(s);
            const full = i < 0 && choice.skills.length >= MAX_SKILLS;
            return (
              <SkillChip
                key={s}
                name={s}
                unknown={isKnown(known, s) === false}
                order={i >= 0 ? i + 1 : undefined}
                // Locked while a skill saves, so a tap cannot bring back a skill being removed.
                disabled={disabled || full || savingSkills}
                removeDisabled={disabled || savingSkills}
                onPress={() => toggle(s)}
                onRemove={() => void removeChip(s)}
                p={p}
              />
            );
          })}
          <AddSkill known={known} saved={skillList} disabled={disabled} onAdd={addChip} p={p} />
        </View>
        {shownSkills.some((s) => isKnown(known, s) === false) ? (
          <Text style={{ color: p.muted, fontSize: p.fontSize.sm, marginTop: 6 }}>⚠ {UNKNOWN_SKILL} Check the name, or remove it with ✕.</Text>
        ) : null}
        {skillProblem ? (
          <Text accessibilityRole="alert" style={{ color: p.warning, fontSize: p.fontSize.sm, marginTop: 6 }}>
            {skillProblem}
          </Text>
        ) : null}
      </View>

      <View accessibilityRole="radiogroup" onLayout={(e) => setModelWidth(e.nativeEvent.layout.width)}>
        <SectionTitle p={p}>Model</SectionTitle>
        <View style={{ borderWidth: 1, borderColor: p.border, borderRadius: 10, overflow: "hidden" }}>
          {catalog.providers
            .filter((pr) => pr.models.length > 0)
            .map((pr, i) => (
              <View key={pr.id} style={{ borderTopWidth: i === 0 ? 0 : 1, borderTopColor: p.border }}>
                <Text style={{ color: p.muted, fontSize: p.fontSize.sm, paddingHorizontal: 12, paddingTop: 10, paddingBottom: 4 }}>{pr.label}</Text>
                <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
                  {pr.models
                    .filter((m) => allModels || !m.folded || m.id === choice.model)
                    .map((m) => (
                      <View key={m.id} style={{ width: columnWidth }}>
                        <Radio label={m.label} on={m.id === choice.model} disabled={disabled} onPress={() => onChange(pickModel(catalog, choice, m.id))} p={p} />
                      </View>
                    ))}
                </View>
              </View>
            ))}
        </View>
        {foldedCount > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: allModels }}
            onPress={() => setAllModels(!allModels)}
            style={{ minHeight: 44, justifyContent: "center", alignSelf: "flex-start" }}
          >
            <Text style={{ color: p.accent, fontSize: p.fontSize.base }}>{allModels ? "Fewer models" : `More models (${foldedCount})`}</Text>
          </Pressable>
        ) : null}
      </View>

      {model && model.efforts.length > 0 ? (
        <View accessibilityRole="radiogroup">
          <SectionTitle p={p}>Effort</SectionTitle>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {model.efforts.map((e) => (
              <Chip key={e.id} role="radio" label={e.label} selected={choice.effort === e.id} disabled={disabled} onPress={() => onChange({ ...choice, effort: e.id })} p={p} />
            ))}
          </View>
        </View>
      ) : null}

      {provider && provider.modes.length > 0 ? (
        <View accessibilityRole="radiogroup">
          <SectionTitle p={p}>Permission mode</SectionTitle>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {provider.modes.map((m) => (
              <Chip key={m.id} role="radio" label={m.label} selected={choice.mode === m.id} disabled={disabled} onPress={() => onChange({ ...choice, mode: m.id })} p={p} />
            ))}
          </View>
          {fullAccess ? <Warning p={p} /> : null}
        </View>
      ) : null}

      <View>
        <SectionTitle p={p}>Extra instructions</SectionTitle>
        <TextInput
          value={extra}
          onChangeText={onExtra}
          editable={!disabled}
          placeholder="Optional"
          placeholderTextColor={p.muted}
          multiline
          accessibilityLabel="Extra instructions, optional"
          style={{ minHeight: 64, borderWidth: 1, borderColor: extraTooLong ? p.warning : p.border, borderRadius: 10, padding: 12, color: p.fg, fontSize: p.fontSize.base, backgroundColor: p.raised, opacity: disabled ? 0.5 : 1 }}
        />
        {extraTooLong ? (
          <Text style={{ color: p.warning, fontSize: p.fontSize.sm, marginTop: 6 }}>
            {extra.length.toLocaleString("en-US")} / {MAX_EXTRA.toLocaleString("en-US")} characters
          </Text>
        ) : null}
      </View>

      <PromptPreview prompt={prompt} p={p} />
    </View>
  );
}

/**
 * The skills the user's agents reported: the saved list at once, then each provider's newest agent
 * is asked again and the answers are saved for next time. Null until any agent has answered.
 */
const EMPTY_KNOWN = { providers: {}, descriptions: {} };

function useKnownSkills(): SkillEntry[] | null {
  const cache = useSettings(knownSkillsSettings);
  const read = useRpc(knownSkillsRpc);
  // One query per visit (gcTime 0 drops it after): an answer from an earlier visit is never shown or
  // saved, so it cannot overwrite a newer list another device saved since.
  const [visit] = useState(() => `${Date.now()}-${Math.random()}`);
  const answers = useQuery({ queryKey: ["recado", "known-skills", visit], queryFn: () => read({}), gcTime: 0 });
  const values = cache.status === "ready" ? cache.values : null;
  // Shown even when the saved list cannot be read; saved only when it can.
  const fresh = answers.data ? applyAnswers(values ?? EMPTY_KNOWN, answers.data.providers, new Date().toISOString()) : null;
  // Each answer is saved once; a failed save (another device saved first) waits for the next open.
  const savedFor = useRef<unknown>(null);
  useEffect(() => {
    if (cache.status !== "ready" || !answers.data || savedFor.current === answers.data) return;
    savedFor.current = answers.data;
    const next = applyAnswers(cache.values, answers.data.providers, new Date().toISOString());
    if (next) void cache.save(next, cache.revision);
  }, [cache, answers.data]);
  return mergeKnown(fresh ?? values ?? EMPTY_KNOWN);
}
