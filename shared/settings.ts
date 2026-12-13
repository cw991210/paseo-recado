import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

/** The user's own skill list, in the order the start form offers it. Empty until they add one. */
export const recadoSettings = defineSettings({
  id: "settings",
  scope: "host",
  version: 1,
  schema: z.object({ skills: z.array(z.string()).default([]) }),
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
