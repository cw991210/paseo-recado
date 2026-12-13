import type { PluginServerContext } from "@getpaseo/plugin/server";
import { agentListOptions, readAgents } from "./server/agents";
import { readBoard } from "./server/board";
import { realExec } from "./server/exec";
import { searchAssignedIssues } from "./server/github";
import { readIssueText } from "./server/issue-text";
import { projectRepos } from "./server/repos";
import { boardRpc } from "./shared/board";
import { issueTextRpc } from "./shared/issue-text";

export default function contribute(server: PluginServerContext) {
  server.handle(boardRpc, async (_input, { paseo }) =>
    readBoard({
      search: () => searchAssignedIssues(realExec),
      listAgents: () => readAgents((cursor) => paseo.agents.list(agentListOptions(cursor))),
      listProjects: async () => {
        const { projects } = await paseo.projects.list();
        // Only git projects can have an origin; a custom name is what the Paseo sidebar shows.
        const refs = projects
          .filter((p) => p.projectKind === "git")
          .map((p) => ({ id: p.projectId, name: p.projectCustomName || p.projectDisplayName, dir: p.projectRootPath }));
        return projectRepos(refs, realExec);
      },
      now: () => new Date(),
    }),
  );
  server.handle(issueTextRpc, async ({ url }) => readIssueText(realExec, url));
  return () => {};
}
