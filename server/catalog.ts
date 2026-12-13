import type { Catalog, Mode, Model, Provider } from "../shared/catalog";

// The parts of Paseo's provider snapshot (`providers.snapshot()`) Recado reads. Shapes follow
// ProviderSnapshotEntry in @getpaseo/protocol agent-types; the fixtures in test/fixtures were
// recorded from a real daemon.
export type SnapshotEntry = {
  provider: string;
  status: string;
  enabled?: boolean;
  label?: string;
  models?: {
    provider: string;
    id: string;
    label: string;
    isSelectable?: boolean;
    isDefault?: boolean;
    legacy?: boolean;
    thinkingOptions?: { id: string; label: string }[];
    defaultThinkingOptionId?: string;
  }[];
  modes?: { id: string; label: string; colorTier?: string; isUnattended?: boolean }[];
  defaultModeId?: string | null;
  // Model ids the user picked in Paseo, in display order; Paseo folds the rest.
  shownModels?: string[];
};
export type Snapshot = { entries: SnapshotEntry[] };

// Mode ids that let an agent act without asking, for providers that do not flag them.
const FULL_ACCESS_IDS = new Set(["bypasspermissions", "full-access", "yolo"]);

function isFullAccess(mode: NonNullable<SnapshotEntry["modes"]>[number]): boolean {
  return mode.isUnattended === true || mode.colorTier === "dangerous" || FULL_ACCESS_IDS.has(mode.id.toLowerCase());
}

function silentFullAccess(entry: SnapshotEntry): boolean {
  return (entry.modes ?? []).length === 0 && FULL_ACCESS_IDS.has((entry.defaultModeId ?? "").toLowerCase());
}

function mapModel(providerId: string, raw: NonNullable<SnapshotEntry["models"]>[number], folded: boolean): Model {
  const efforts = (raw.thinkingOptions ?? []).map((o) => ({ id: o.id, label: o.label }));
  const defaultEffort = efforts.some((e) => e.id === raw.defaultThinkingOptionId) ? raw.defaultThinkingOptionId! : null;
  return { id: `${providerId}/${raw.id}`, label: raw.label, efforts, defaultEffort, folded };
}

// As Paseo's picker: the user's shown models first, in their order; without that list, every
// current model. The rest (and previous releases) go behind "More models".
function orderModels(entry: SnapshotEntry): Model[] {
  const raw = (entry.models ?? []).filter((m) => m.isSelectable !== false);
  const shown = entry.shownModels?.filter((id) => raw.some((m) => m.id === id));
  if (shown && shown.length > 0) {
    const top = shown.map((id) => raw.find((m) => m.id === id)!);
    return [...top.map((m) => mapModel(entry.provider, m, false)), ...raw.filter((m) => !shown.includes(m.id)).map((m) => mapModel(entry.provider, m, true))];
  }
  return [...raw.filter((m) => !m.legacy), ...raw.filter((m) => m.legacy)].map((m) => mapModel(entry.provider, m, m.legacy === true));
}

function mapProvider(entry: SnapshotEntry): Provider {
  const modes: Mode[] = (entry.modes ?? []).map((m) => ({ id: m.id, label: m.label, fullAccess: isFullAccess(m) }));
  const own = modes.find((m) => m.id === entry.defaultModeId);
  // Never preselect a mode that skips permission prompts: a first start must ask.
  const defaultMode = own === undefined ? null : own.fullAccess ? (modes.find((m) => !m.fullAccess)?.id ?? null) : own.id;
  return {
    id: entry.provider,
    label: entry.label ?? entry.provider,
    models: orderModels(entry),
    defaultModel: (() => {
      const own = (entry.models ?? []).find((m) => m.isDefault && m.isSelectable !== false);
      return own ? `${entry.provider}/${own.id}` : null;
    })(),
    modes,
    defaultMode,
  };
}

/** Every model, effort and mode the user's Paseo offers right now. */
export async function readCatalog(snapshot: () => Promise<Snapshot>): Promise<Catalog> {
  const { entries } = await snapshot();
  const enabled = entries.filter((e) => e.enabled !== false);
  return {
    // Without modes Recado sends none and the provider's default applies; when that default skips
    // permission prompts, the provider is left out rather than started in it unasked.
    providers: enabled.filter((e) => e.status === "ready" && !silentFullAccess(e)).map(mapProvider),
    ready: !enabled.some((e) => e.status === "loading"),
  };
}
