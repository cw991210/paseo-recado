import type { PluginServerContext } from "@getpaseo/plugin/server";
import { agentListOptions, readAgents } from "./server/agents";
import { readBoard } from "./server/board";
import { realExec } from "./server/exec";
import { searchAssignedIssues } from "./server/github";
import { boardRpc } from "./shared/board";

export default function contribute(server: PluginServerContext) {
  server.handle(boardRpc, async (_input, { paseo }) =>
    readBoard({
      search: () => searchAssignedIssues(realExec),
      listAgents: () => readAgents((cursor) => paseo.agents.list(agentListOptions(cursor))),
      now: () => new Date(),
    }),
  );
  return () => {};
}
