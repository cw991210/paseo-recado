import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

export const OptionSchema = z.object({ id: z.string(), label: z.string() });

export const ModelSchema = z.object({
  // "provider/model", the form agents.create takes.
  id: z.string(),
  label: z.string(),
  // The model's effort levels (Paseo calls them thinking options); empty when it has none.
  efforts: z.array(OptionSchema),
  defaultEffort: z.string().nullable(),
  // Shown behind "More models", as Paseo's own picker folds it (not picked by the user, or legacy).
  folded: z.boolean(),
});
export type Model = z.infer<typeof ModelSchema>;

export const ModeSchema = OptionSchema.extend({
  // The mode lets the agent act without asking (bypassPermissions, full access): the form warns.
  fullAccess: z.boolean(),
});
export type Mode = z.infer<typeof ModeSchema>;

export const ProviderSchema = z.object({
  id: z.string(),
  label: z.string(),
  // Unfolded models first, in the order Paseo's picker shows them.
  models: z.array(ModelSchema),
  // The provider's own default model, if it names one.
  defaultModel: z.string().nullable(),
  modes: z.array(ModeSchema),
  // The mode a first start preselects: the provider's own default, never a full-access one.
  defaultMode: z.string().nullable(),
});
export type Provider = z.infer<typeof ProviderSchema>;

export const CatalogSchema = z.object({
  providers: z.array(ProviderSchema),
  // false while Paseo is still discovering a provider: the form shows "Loading models…".
  ready: z.boolean(),
});
export type Catalog = z.infer<typeof CatalogSchema>;

export const CatalogResultSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), catalog: CatalogSchema }),
  z.object({ ok: z.literal(false) }),
]);
export type CatalogResult = z.infer<typeof CatalogResultSchema>;

export const catalogRpc = defineRpc({
  name: "recado.catalog",
  input: z.object({}),
  output: CatalogResultSchema,
});

/** The provider part of a "provider/model" id. */
export function providerOf(modelId: string): string {
  const slash = modelId.indexOf("/");
  return slash === -1 ? modelId : modelId.slice(0, slash);
}

/** Where a choice points in the catalog, or null when the catalog no longer offers it. */
export function findChoice(
  catalog: Catalog,
  choice: { model: string; effort: string | null; mode: string | null },
): { provider: Provider; model: Model } | null {
  const provider = catalog.providers.find((p) => p.id === providerOf(choice.model));
  const model = provider?.models.find((m) => m.id === choice.model);
  if (!provider || !model) return null;
  const effortOk = model.efforts.length === 0 ? choice.effort === null : model.efforts.some((e) => e.id === choice.effort);
  const modeOk = provider.modes.length === 0 ? choice.mode === null : provider.modes.some((m) => m.id === choice.mode);
  return effortOk && modeOk ? { provider, model } : null;
}
