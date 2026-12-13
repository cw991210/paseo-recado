import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

// A folder on the computer running Paseo: its absolute path, and the same with "~" for home.
export const FolderSchema = z.object({ dir: z.string(), display: z.string() });
export type Folder = z.infer<typeof FolderSchema>;

export const AddFailureSchema = z.enum([
  // Not an open issue assigned to the user.
  "issue_not_found",
  "gh_missing",
  "gh_signed_out",
  "rate_limited",
  "github_error",
  // The chosen folder is gone or is not a folder.
  "folder_missing",
  "not_writable",
  // The chosen folder already has a folder named like the repository.
  "name_taken",
  // The folder offered as a clone no longer has the repository as its origin.
  "origin_mismatch",
  "clone_failed",
  // Paseo failed to open the folder as a project.
  "paseo_error",
  "finder_unavailable",
]);
export type AddFailure = z.infer<typeof AddFailureSchema>;

const RequestId = z.string().min(8).max(100);
const Path = z.string().min(1).max(4096);
const Url = z.string().max(300);

/** What the add page needs: clones already on the computer, and where the folder list starts. */
export const addOptionsRpc = defineRpc({
  name: "recado.add-options",
  input: z.object({ url: Url }),
  output: z.discriminatedUnion("ok", [
    z.object({
      ok: z.literal(true),
      // "owner/name" as GitHub writes it.
      repo: z.string(),
      // Folders whose own origin is the repository, one level under a folder that holds Paseo projects.
      found: z.array(FolderSchema),
      // False when some folder could not be checked, so an empty `found` may miss a clone.
      complete: z.boolean(),
      start: FolderSchema,
      home: z.string(),
      // Whether a Finder window can be opened on the computer running Paseo.
      finder: z.boolean(),
    }),
    z.object({ ok: z.literal(false), failure: AddFailureSchema }),
  ]),
});

/** The visible folders inside a folder. */
export const foldersRpc = defineRpc({
  name: "recado.folders",
  input: z.object({ dir: Path }),
  output: z.discriminatedUnion("ok", [
    z.object({ ok: z.literal(true), dir: z.string(), display: z.string(), parent: z.string().nullable(), folders: z.array(z.string()) }),
    z.object({ ok: z.literal(false), failure: z.enum(["folder_missing", "not_readable"]) }),
  ]),
});

export const AddTargetSchema = z.discriminatedUnion("kind", [
  // A clone already on the computer.
  z.object({ kind: z.literal("existing"), dir: Path }),
  // Clone the repository into a new folder inside `parent`.
  z.object({ kind: z.literal("clone"), parent: Path }),
]);

export const AddInputSchema = z.object({ requestId: RequestId, url: Url, target: AddTargetSchema });
export type AddInput = z.infer<typeof AddInputSchema>;

export const AddResultSchema = z.discriminatedUnion("status", [
  // Still cloning: ask again with the same request ID.
  z.object({ status: z.literal("running") }),
  // `parent` is the folder cloned into (null for an existing clone), so the page can remember it.
  z.object({ status: z.literal("done"), name: z.string(), parent: z.string().nullable() }),
  // `existing`: with name_taken, the folder of that name is this repository's clone.
  z.object({ status: z.literal("failed"), failure: AddFailureSchema, existing: FolderSchema.optional() }),
]);
export type AddResult = z.infer<typeof AddResultSchema>;

/** Adds the issue's repository to Paseo. Clones can take long: repeat the call to follow one. */
export const addRpc = defineRpc({ name: "recado.add", input: AddInputSchema, output: AddResultSchema });

export const FinderInputSchema = z.object({ requestId: RequestId, start: Path });
export type FinderInput = z.infer<typeof FinderInputSchema>;

export const FinderResultSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("running") }),
  z.object({ status: z.literal("picked"), dir: z.string(), display: z.string() }),
  // Cancelled, or closed by itself after two minutes.
  z.object({ status: z.literal("cancelled") }),
  z.object({ status: z.literal("failed"), failure: z.literal("finder_unavailable") }),
]);
export type FinderResult = z.infer<typeof FinderResultSchema>;

/** Opens a Finder folder chooser on the computer running Paseo. Repeat the call to follow it. */
export const finderRpc = defineRpc({ name: "recado.finder", input: FinderInputSchema, output: FinderResultSchema });
