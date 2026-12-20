import { homedir } from "node:os";
import type { PluginHandlerContext, PluginServerContext } from "@getpaseo/plugin/server";
import { type AddDeps, addOptions, createAdder, createFinder, listFolders } from "./server/add";
import { agentListOptions, readAgents } from "./server/agents";
import { readBoard } from "./server/board";
import { readCatalog, type Snapshot } from "./server/catalog";
import { realExec } from "./server/exec";
import { searchAssignedIssues, searchClosedIssues } from "./server/github";
import { readIssueText } from "./server/issue-text";
import { readSkillAnswers } from "./server/known-skills";
import { projectRepos } from "./server/repos";
import { createStarter, type StartDeps } from "./server/start";
import { readStartIssue } from "./server/start-issue";
import { addOptionsRpc, addRpc, finderRpc, foldersRpc } from "./shared/add";
import { boardRpc } from "./shared/board";
import { catalogRpc } from "./shared/catalog";
import { issueTextRpc } from "./shared/issue-text";
import { knownSkillsRpc, knownSkillsSettings } from "./shared/known-skills";
import { addFolderSettings, filterSettings, lastStartSettings, recadoSettings } from "./shared/settings";
import { startRpc } from "./shared/start";
import { DEFAULT_WAITING_LABEL } from "./shared/waiting";

// A Git install has no node_modules, so take the API type from @getpaseo/plugin, which Paseo provides.
type PaseoApi = PluginHandlerContext["paseo"];

function listProjects(paseo: PaseoApi) {
  return async () => {
    const { projects } = await paseo.projects.list();
    // Only git projects can have an origin; a custom name is what the Paseo sidebar shows.
    const refs = projects
      .filter((p) => p.projectKind === "git")
      .map((p) => ({ id: p.projectId, name: p.projectCustomName || p.projectDisplayName, dir: p.projectRootPath }));
    return projectRepos(refs, realExec);
  };
}

export default function contribute(server: PluginServerContext) {
  const settings = server.registerSettings(recadoSettings);
  // Only the client reads and writes it, but Paseo serves a settings document only once the
  // server registers it.
  server.registerSettings(lastStartSettings);
  server.registerSettings(filterSettings);
  const addFolder = server.registerSettings(addFolderSettings);
  // Written by the start screen; registered so Paseo serves it.
  server.registerSettings(knownSkillsSettings);
  // One starter for the plugin's life, so it remembers request IDs across calls.
  const start = createStarter();
  const startDeps = (paseo: PaseoApi): StartDeps => ({
    issue: (url) => readStartIssue(realExec, url),
    projects: listProjects(paseo),
    catalog: () => readCatalog(() => paseo.providers.snapshot() as Promise<Snapshot>),
    skills: async () => {
      const state = await settings.read();
      // Unreadable settings allow no skill rather than any.
      return state.status === "ready" ? state.values.skills : [];
    },
    agents: () => readAgents((cursor) => paseo.agents.list(agentListOptions(cursor))),
    createWorkspace: async (o) => {
      const workspace = await paseo.workspaces.create({
        source: { kind: "directory", path: o.cwd, projectId: o.projectId },
        title: o.workspaceTitle,
        idempotencyKey: o.idempotencyKey,
        agent: { cwd: o.cwd, title: o.agent.title, prompt: o.agent.prompt, labels: o.agent.labels, config: o.agent.config },
      });
      return { workspaceId: workspace.id };
    },
    now: () => Date.now(),
  });

  server.handle(boardRpc, async (_input, { paseo }) =>
    readBoard({
      search: () => searchAssignedIssues(realExec),
      searchClosed: () => searchClosedIssues(realExec),
      listAgents: () => readAgents((cursor) => paseo.agents.list(agentListOptions(cursor))),
      listProjects: listProjects(paseo),
      waitingLabel: async () => {
        const state = await settings.read();
        // A blank label would match nothing useful; fall back to the default.
        const label = state.status === "ready" ? state.values.waitingLabel.trim() : "";
        return label || DEFAULT_WAITING_LABEL;
      },
      now: () => new Date(),
    }),
  );
  server.handle(issueTextRpc, async ({ url }) => readIssueText(realExec, url));
  server.handle(catalogRpc, async (_input, { paseo }) => {
    try {
      return { ok: true as const, catalog: await readCatalog(() => paseo.providers.snapshot() as Promise<Snapshot>) };
    } catch (error) {
      console.error(`[recado] Could not read Paseo's providers (${error instanceof Error ? error.name : typeof error})`);
      return { ok: false as const };
    }
  });
  server.handle(startRpc, async (input, { paseo }) => start(input, startDeps(paseo)));

  server.handle(knownSkillsRpc, async (_input, { paseo }) => ({
    providers: await readSkillAnswers({
      agents: () => readAgents((cursor) => paseo.agents.list(agentListOptions(cursor))),
      commands: (id) => paseo.agents.ref(id).commands(),
      // Within Paseo's 60 s RPC limit, leaving room for the agent list.
      timeoutMs: 20_000,
    }),
  }));

  // One adder and one Finder for the plugin's life, so a repeated request ID follows the same work.
  const add = createAdder();
  const finder = createFinder();
  const addDeps = (paseo: PaseoApi): AddDeps => ({
    exec: realExec,
    home: homedir(),
    platform: process.platform,
    issue: (url) => readStartIssue(realExec, url),
    projectRoots: async () => (await paseo.projects.list()).projects.map((p) => p.projectRootPath),
    open: async (dir) => {
      await paseo.workspaces.open({ cwd: dir });
    },
    lastParent: async () => {
      const state = await addFolder.read();
      return state.status === "ready" ? state.values.lastParent : null;
    },
  });
  server.handle(addOptionsRpc, async ({ url }, { paseo }) => addOptions(url, addDeps(paseo)));
  server.handle(foldersRpc, async ({ dir }) => listFolders(dir, homedir()));
  server.handle(addRpc, async (input, { paseo }) => add(input, addDeps(paseo)));
  server.handle(finderRpc, async (input, { paseo }) => finder(input, addDeps(paseo)));
  return () => {};
}
