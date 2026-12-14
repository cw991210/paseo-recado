import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";
import { DEFAULT_WAITING_LABEL } from "./waiting";

/**
 * The user's own skill list, in the order the start form offers it (empty until they add one),
 * and the label that puts an issue in Waiting on you.
 */
export const recadoSettings = defineSettings({
  id: "settings",
  scope: "host",
  version: 1,
  schema: z.object({
    skills: z.array(z.string()).default([]),
    waitingLabel: z.string().default(DEFAULT_WAITING_LABEL),
  }),
});

export const LastStartSchema = z.object({
  skills: z.array(z.string()),
  model: z.string(),
  effort: z.string().nullable(),
  mode: z.string().nullable(),
});
export type LastStart = z.infer<typeof LastStartSchema>;

/** The last start's choices, the next start's "Same as last time". One per host. */
export const lastStartSettings = defineSettings({
  id: "last-start",
  scope: "host",
  version: 1,
  schema: z.object({ last: LastStartSchema.nullable().default(null) }),
});

/** The folder the user last cloned a repository into, where the folder list starts next time. */
export const addFolderSettings = defineSettings({
  id: "add-folder",
  scope: "host",
  version: 1,
  schema: z.object({ lastParent: z.string().nullable().default(null) }),
});

/**
 * The list's width on wide screens, dragged by the owner; null until first dragged. Per device,
 * as it fits that device's screen.
 */
export const listWidthSettings = defineSettings({
  id: "list-width",
  scope: "device",
  version: 1,
  schema: z.object({ width: z.number().nullable().default(null) }),
});

/**
 * The list's filters: repositories as full "owner/name", labels by name; empty shows everything.
 * Kept on the host, so the phone and the Mac share one choice.
 */
export const filterSettings = defineSettings({
  id: "filters",
  scope: "host",
  version: 1,
  schema: z.object({
    repos: z.array(z.string()).default([]),
    labels: z.array(z.string()).default([]),
  }),
});
