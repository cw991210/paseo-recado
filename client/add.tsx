import { useRpc, useSettings } from "@getpaseo/plugin/client";
import { Icon, ScrollView, useToast } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { type ComponentProps, type ReactNode, useEffect, useRef, useState } from "react";
import { Platform, Pressable, Text, View } from "react-native";
import { type AddFailure, type AddResult, addOptionsRpc, addRpc, type Folder, finderRpc, foldersRpc } from "../shared/add";
import type { Issue } from "../shared/issues";
import { addFolderSettings } from "../shared/settings";
import type { Palette } from "./palette";
import { newRequestId } from "./request-id";

type IconName = Extract<ComponentProps<typeof Icon>, { name: string }>["name"];

// How often the page asks again about a clone or a Finder window still going on.
const FOLLOW_MS = 1_000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function failureText(failure: AddFailure, name: string, where: string): string {
  switch (failure) {
    case "issue_not_found":
      return "This issue is no longer open and assigned to you on GitHub.";
    case "gh_missing":
      return "Install the GitHub CLI (gh) on the computer running Paseo, then try again.";
    case "gh_signed_out":
      return "Run gh auth login on the computer running Paseo, then try again.";
    case "rate_limited":
      return "GitHub is turning requests away for now, so try again in a minute.";
    case "github_error":
      return "Could not reach GitHub, so try again.";
    case "folder_missing":
      return "That folder is no longer there, so choose another one.";
    case "not_writable":
      return "Recado cannot write in that folder, so choose another one.";
    case "name_taken":
      return `${where} already has a folder named ${name}, so choose another folder.`;
    case "origin_mismatch":
      return "That folder no longer holds this repository.";
    case "clone_failed":
      return "The download failed, so check the network and your access to the repository, then try again.";
    case "paseo_error":
      return "Paseo could not add the folder, so try again.";
    case "finder_unavailable":
      return "Finder is not available on the computer running Paseo.";
  }
}

type Message = { text: string; tone: "progress" | "problem"; existing?: Folder };

export type AddScreenProps = {
  issue: Issue;
  p: Palette;
  onBack(): void;
  // The repository is a Paseo project now: back to the issue page, list refreshed.
  onAdded(): void;
};

export function AddScreen({ issue, p, onBack, onAdded }: AddScreenProps) {
  const readOptions = useRpc(addOptionsRpc);
  const readFolders = useRpc(foldersRpc);
  const callAdd = useRpc(addRpc);
  const callFinder = useRpc(finderRpc);
  const remembered = useSettings(addFolderSettings);
  const toast = useToast();
  const name = issue.repo.split("/")[1] ?? issue.repo;

  const options = useQuery({
    queryKey: ["recado", "add-options", issue.url],
    queryFn: () => readOptions({ url: issue.url }),
    // Never shown from cache: clones and the last folder chosen change between visits.
    gcTime: 0,
  });
  const ready = options.data?.ok ? options.data : null;

  // "Download a new copy" from the found-clone page.
  const [browsing, setBrowsing] = useState(false);
  const [dir, setDir] = useState<string | null>(null);
  // The found clone picked, by path, so a refreshed list never swaps the choice.
  const [chosen, setChosen] = useState<string | null>(null);
  const [busy, setBusyState] = useState(false);
  // Set at once, before React re-renders, so two quick taps never send two requests.
  const busyNow = useRef(false);
  const setBusy = (value: boolean) => {
    busyNow.current = value;
    setBusyState(value);
  };
  const [message, setMessage] = useState<Message | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => void (mounted.current = false);
  }, []);
  // A request whose answer never came (connection lost): trying the same thing again follows it.
  const unsure = useRef<{ key: string; requestId: string } | null>(null);

  const here = dir ?? ready?.start.dir ?? null;
  const folders = useQuery({
    queryKey: ["recado", "folders", here],
    queryFn: () => readFolders({ dir: here! }),
    enabled: here !== null,
  });
  const list = folders.data?.ok ? folders.data : null;

  // Asks again while the server answers "running"; stops when the page closes.
  async function follow<T extends { status: string }>(call: () => Promise<T>): Promise<T | null> {
    let result = await call();
    while (result.status === "running") {
      await sleep(FOLLOW_MS);
      if (!mounted.current) return null;
      result = await call();
    }
    return result;
  }

  async function add(target: { kind: "existing"; dir: string } | { kind: "clone"; parent: string }, where: string) {
    if (busyNow.current) return;
    const key = JSON.stringify(target);
    const requestId = unsure.current?.key === key ? unsure.current.requestId : newRequestId();
    setBusy(true);
    setMessage({ text: target.kind === "clone" ? `Downloading ${issue.repo} into ${where}/${name}…` : `Adding ${where} to Paseo…`, tone: "progress" });
    let result: AddResult | null;
    try {
      result = await follow(() => callAdd({ requestId, url: issue.url, target }));
      unsure.current = null;
    } catch {
      unsure.current = { key, requestId };
      if (mounted.current) {
        setBusy(false);
        setMessage({ text: "Recado did not answer, so try again; a download already on its way is not started twice.", tone: "problem" });
      }
      return;
    }
    if (!result || !mounted.current) return;
    setBusy(false);
    if (result.status === "done") {
      const parent = result.parent;
      if (parent && remembered.status === "ready") void remembered.save({ lastParent: parent }, remembered.revision).catch(() => false);
      toast.show(`Added to Paseo: ${result.name}`, { variant: "success" });
      onAdded();
    } else if (result.status === "failed") {
      const existing = result.existing;
      setMessage(
        existing
          ? { text: `${where} already has ${name}, and it is this repository, so Recado can add that folder instead.`, tone: "problem", existing }
          : { text: failureText(result.failure, name, where), tone: "problem" },
      );
    }
  }

  async function openFinder(start: string) {
    if (busyNow.current) return;
    const requestId = newRequestId();
    setBusy(true);
    setMessage({ text: "A Finder window is open on your Mac. Choose a folder there. It closes by itself after 2 minutes.", tone: "progress" });
    try {
      const result = await follow(() => callFinder({ requestId, start }));
      if (!result || !mounted.current) return;
      if (result.status === "picked") {
        setBrowsing(true);
        setDir(result.dir);
        setMessage(null);
      } else if (result.status === "cancelled") setMessage({ text: "The Finder window closed without a choice.", tone: "problem" });
      else if (result.status === "failed") setMessage({ text: failureText(result.failure, name, ""), tone: "problem" });
    } catch {
      if (mounted.current) setMessage({ text: "Recado did not answer, so try again.", tone: "problem" });
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  const back = browsing && ready && ready.found.length > 0 ? { label: "Back", go: () => (setBrowsing(false), setMessage(null)) } : { label: "Issue", go: onBack };
  const header = (
    <>
      <Pressable accessibilityRole="button" accessibilityLabel={back.label === "Issue" ? "Back to the issue" : "Back"} onPress={back.go} style={{ flexDirection: "row", alignItems: "center", gap: 4, minHeight: 44, alignSelf: "flex-start" }}>
        <Icon name="ChevronLeft" size={18} color={p.accent} />
        <Text style={{ color: p.accent, fontSize: p.fontSize.base }}>{back.label}</Text>
      </Pressable>
      <Text accessibilityRole="header" style={{ color: p.fg, fontSize: 20, fontWeight: "600" }}>
        Add {name} to Paseo
      </Text>
    </>
  );

  if (!ready) {
    const failure = options.data && !options.data.ok ? failureText(options.data.failure, name, "") : options.isError ? "Recado did not answer, so try again." : null;
    return (
      <Page p={p} bar={null}>
        {header}
        {failure ? (
          <View style={{ gap: 8 }}>
            <Text style={{ color: p.fg, fontSize: p.fontSize.base }}>{failure}</Text>
            <Pressable accessibilityRole="button" onPress={() => void options.refetch()} style={{ alignSelf: "flex-start", minHeight: 44, justifyContent: "center" }}>
              <Text style={{ color: p.accent, fontSize: p.fontSize.base }}>Try again</Text>
            </Pressable>
          </View>
        ) : (
          <View accessibilityLiveRegion="polite" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Icon name="Loader" size={16} color={p.muted} />
            <Text style={{ color: p.muted, fontSize: p.fontSize.sm }}>Looking for {name} next to your Paseo projects…</Text>
          </View>
        )}
      </Page>
    );
  }

  const status = message ? <Status message={message} p={p} /> : null;
  // The download stopped on a folder that already holds this repository: adding it is the next step.
  const existing = message?.existing ?? null;

  // The repository is already cloned here: one tap adds that folder; nothing is downloaded.
  if (ready.found.length > 0 && !browsing) {
    // With several clones the user picks one; a pick that left the list must be made again.
    const pick = chosen !== null ? (ready.found.find((f) => f.dir === chosen) ?? null) : ready.found.length === 1 ? ready.found[0] : null;
    return (
      <Page
        p={p}
        bar={
          <>
            {status}
            <Primary label="Add this folder to Paseo" icon="Check" p={p} disabled={busy || !pick} onPress={() => pick && void add({ kind: "existing", dir: pick.dir }, pick.display)} />
            <Secondary label="Download a new copy into another folder" icon="Download" p={p} disabled={busy} onPress={() => (setBrowsing(true), setMessage(null))} />
          </>
        }
      >
        {header}
        <Text style={{ color: p.muted, fontSize: p.fontSize.base }}>
          {issue.repo} is already on this computer. Paseo will use {ready.found.length > 1 ? "the folder you choose" : "this folder"}; nothing is downloaded.
        </Text>
        <View accessibilityRole={ready.found.length > 1 ? "radiogroup" : undefined} style={{ gap: 8 }}>
          {ready.found.map((f) => (
            <FolderCard key={f.dir} folder={f} p={p} choice={ready.found.length > 1 || (chosen !== null && !pick)} selected={f.dir === pick?.dir} onPress={() => setChosen(f.dir)} />
          ))}
        </View>
      </Page>
    );
  }

  // Not here (or a new copy asked for): choose a folder; Recado downloads the repository into it.
  const finder = ready.finder && Platform.OS === "web" && here ? (
    <Secondary label="Choose in Finder on your Mac" icon="Monitor" p={p} disabled={busy} onPress={() => void openFinder(here)} />
  ) : null;
  return (
    <Page
      p={p}
      bar={
        <>
          {status}
          {existing ? (
            <Primary label="Add that folder to Paseo" icon="Check" p={p} disabled={busy} onPress={() => void add({ kind: "existing", dir: existing.dir }, existing.display)} />
          ) : (
            <Primary label="Download here and add" icon="Download" p={p} disabled={busy || !list} onPress={() => list && void add({ kind: "clone", parent: list.dir }, list.display)} />
          )}
          {existing || list ? (
            <Text numberOfLines={1} ellipsizeMode="middle" style={{ color: p.muted, fontSize: p.fontSize.sm, textAlign: "center" }}>
              {existing ? existing.display : `into ${list!.display === "/" ? "" : list!.display}/${name}`}
            </Text>
          ) : null}
          {finder}
        </>
      }
    >
      {header}
      <Text style={{ color: p.muted, fontSize: p.fontSize.base }}>
        {browsing
          ? `Choose where to put a new copy of ${issue.repo}.`
          : ready.complete
            ? `Recado did not find ${issue.repo} next to your Paseo projects. Choose a folder; Recado downloads it there from GitHub.`
            : `Recado could not check every folder next to your Paseo projects, so a copy of ${issue.repo} may have been missed. Choose a folder; Recado downloads it there from GitHub.`}
      </Text>
      <Browser
        state={folders.data && !folders.data.ok ? folders.data.failure : folders.isError ? "error" : list ? "ready" : "loading"}
        list={list}
        home={ready.home}
        p={p}
        disabled={busy}
        onOpen={(d) => (setDir(d), setMessage(null))}
        atHome={here === ready.home}
        onRetry={() => (here === ready.home ? void folders.refetch() : setDir(ready.home), setMessage(null))}
      />
    </Page>
  );
}

function Page({ p, children, bar }: { p: Palette; children: ReactNode; bar: ReactNode }) {
  return (
    <View style={{ flex: 1, backgroundColor: p.bg }}>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16, paddingBottom: 32, gap: 16 }}>
        {children}
      </ScrollView>
      {bar ? <View style={{ paddingHorizontal: 16, paddingTop: 10, paddingBottom: 16, gap: 6, backgroundColor: p.bg, borderTopWidth: 1, borderTopColor: p.border }}>{bar}</View> : null}
    </View>
  );
}

function Primary({ label, icon, p, onPress, disabled }: { label: string; icon: IconName; p: Palette; onPress(): void; disabled?: boolean }) {
  return (
    <Pressable
      disabled={disabled}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      style={({ pressed }) => ({
        backgroundColor: disabled ? p.raised : p.accent,
        borderWidth: disabled ? 1 : 0,
        borderColor: p.border,
        opacity: pressed ? 0.85 : 1,
        borderRadius: 12,
        minHeight: 48,
        paddingHorizontal: 14,
        alignItems: "center",
        justifyContent: "center",
        flexDirection: "row",
        gap: 8,
      })}
    >
      <Icon name={icon} size={16} color={disabled ? p.muted : p.accentFg} />
      <Text numberOfLines={1} style={{ color: disabled ? p.muted : p.accentFg, fontSize: p.fontSize.lg, fontWeight: "600", flexShrink: 1 }}>{label}</Text>
    </Pressable>
  );
}

function Secondary({ label, icon, p, onPress, disabled }: { label: string; icon: IconName; p: Palette; onPress(): void; disabled?: boolean }) {
  return (
    <Pressable disabled={disabled} onPress={onPress} accessibilityRole="button" accessibilityState={{ disabled: !!disabled }} style={{ minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, opacity: disabled ? 0.5 : 1 }}>
      <Icon name={icon} size={15} color={p.accent} />
      <Text style={{ color: p.accent, fontSize: p.fontSize.base }}>{label}</Text>
    </Pressable>
  );
}

function Status({ message, p }: { message: Message; p: Palette }) {
  const color = message.tone === "problem" ? p.warning : p.muted;
  return (
    <View accessibilityRole={message.tone === "problem" ? "alert" : undefined} accessibilityLiveRegion="polite" style={{ padding: 12, borderRadius: 10, borderWidth: 1, borderColor: color, marginBottom: 4 }}>
      <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
        <Icon name={message.tone === "problem" ? "CircleAlert" : "Loader"} size={16} color={color} />
        <Text style={{ color: p.fg, fontSize: p.fontSize.sm, flex: 1 }}>{message.text}</Text>
      </View>
    </View>
  );
}

// One found clone is just shown; with several (a choice) each card is a radio, like the project picker.
function FolderCard({ folder, p, choice, selected, onPress }: { folder: Folder; p: Palette; choice: boolean; selected: boolean; onPress(): void }) {
  const leaf = folder.display.split("/").pop() || folder.display;
  const on = choice && selected;
  return (
    <Pressable
      disabled={!choice}
      onPress={onPress}
      accessibilityRole={choice ? "radio" : undefined}
      accessibilityState={choice ? { checked: on } : undefined}
      accessibilityLabel={`${leaf}, ${folder.display}`}
      style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, minHeight: 56, borderRadius: 12, borderWidth: 1, borderColor: on ? p.accent : p.border, backgroundColor: p.raised }}
    >
      {choice ? <View style={{ width: 18, height: 18, borderRadius: 9, borderWidth: on ? 6 : 1.5, borderColor: on ? p.accent : p.muted }} /> : null}
      <Icon name="FolderGit2" size={18} color={p.fg} />
      <View style={{ flex: 1 }}>
        <Text numberOfLines={1} style={{ color: p.fg, fontSize: p.fontSize.base }}>{leaf}</Text>
        <Text numberOfLines={1} ellipsizeMode="middle" style={{ color: p.muted, fontSize: p.fontSize.sm }}>{folder.display}</Text>
      </View>
    </Pressable>
  );
}

type FolderList = { dir: string; display: string; parent: string | null; folders: string[] };

// The path as taps: Home (or the top of the disk) and each folder below it.
function crumbs(list: FolderList, home: string): { label: string; dir: string }[] {
  const inHome = list.dir === home || list.dir.startsWith(`${home}/`);
  const base = inHome ? home : "/";
  const rest = list.dir.slice(base.length).split("/").filter(Boolean);
  const out = [{ label: inHome ? "Home" : "Computer", dir: base }];
  let at = base;
  for (const part of rest) {
    at = at.endsWith("/") ? `${at}${part}` : `${at}/${part}`;
    out.push({ label: part, dir: at });
  }
  return out;
}

function Browser({
  state,
  list,
  home,
  p,
  disabled,
  atHome,
  onOpen,
  onRetry,
}: {
  state: "ready" | "loading" | "error" | "folder_missing" | "not_readable";
  list: FolderList | null;
  home: string;
  p: Palette;
  disabled: boolean;
  atHome: boolean;
  onOpen(dir: string): void;
  onRetry(): void;
}) {
  if (state !== "ready" || !list) {
    const text =
      state === "loading" ? "Reading folders…" : state === "not_readable" ? "Recado cannot read this folder." : state === "folder_missing" ? "This folder is no longer there." : "Recado did not answer.";
    return (
      <View style={{ gap: 8, padding: 14, borderRadius: 12, borderWidth: 1, borderColor: p.border }}>
        <Text style={{ color: p.muted, fontSize: p.fontSize.sm }}>{text}</Text>
        {state === "loading" ? null : (
          <Pressable accessibilityRole="button" onPress={onRetry} style={{ alignSelf: "flex-start", minHeight: 44, justifyContent: "center" }}>
            <Text style={{ color: p.accent, fontSize: p.fontSize.base }}>{atHome ? "Try again" : "Go to the home folder"}</Text>
          </Pressable>
        )}
      </View>
    );
  }
  const path = crumbs(list, home);
  const row = { flexDirection: "row" as const, alignItems: "center" as const, gap: 10, paddingHorizontal: 14, minHeight: 44 };
  return (
    <View style={{ borderRadius: 12, borderWidth: 1, borderColor: p.border, overflow: "hidden" }}>
      <View accessibilityLabel={`Folder ${list.display}`} style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 2, paddingHorizontal: 12, backgroundColor: p.raised, borderBottomWidth: 1, borderBottomColor: p.border }}>
        {path.map((c, i) => {
          const last = i === path.length - 1;
          return (
            <View key={c.dir} style={{ flexDirection: "row", alignItems: "center", gap: 2 }}>
              <Pressable disabled={last || disabled} accessibilityRole={last ? undefined : "button"} onPress={() => onOpen(c.dir)} style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 2 }}>
                <Text style={{ color: last ? p.fg : p.accent, fontSize: p.fontSize.sm, fontWeight: last ? "600" : "400" }}>{c.label}</Text>
              </Pressable>
              {last ? null : <Icon name="ChevronRight" size={12} color={p.muted} />}
            </View>
          );
        })}
      </View>
      {list.parent ? (
        <Pressable disabled={disabled} accessibilityRole="button" accessibilityLabel="Up one folder" onPress={() => onOpen(list.parent!)} style={({ pressed }) => ({ ...row, borderBottomWidth: list.folders.length ? 1 : 0, borderBottomColor: p.border, backgroundColor: pressed ? p.border : "transparent" })}>
          <Icon name="ArrowUp" size={16} color={p.muted} />
          <Text style={{ color: p.muted, fontSize: p.fontSize.base }}>Up</Text>
        </Pressable>
      ) : null}
      {list.folders.length === 0 ? (
        <View style={row}>
          <Text style={{ color: p.muted, fontSize: p.fontSize.sm }}>No folders inside.</Text>
        </View>
      ) : null}
      {list.folders.map((f, i) => (
        <Pressable
          key={f}
          disabled={disabled}
          accessibilityRole="button"
          accessibilityLabel={`Open folder ${f}`}
          onPress={() => onOpen(list.dir === "/" ? `/${f}` : `${list.dir}/${f}`)}
          style={({ pressed }) => ({ ...row, borderTopWidth: i === 0 ? 0 : 1, borderTopColor: p.border, backgroundColor: pressed ? p.border : "transparent" })}
        >
          <Icon name="Folder" size={16} color={p.muted} />
          <Text numberOfLines={1} style={{ color: p.fg, fontSize: p.fontSize.base, flex: 1 }}>{f}</Text>
          <Icon name="ChevronRight" size={16} color={p.muted} />
        </Pressable>
      ))}
    </View>
  );
}
