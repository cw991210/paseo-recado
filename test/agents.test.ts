import { describe, expect, test } from "vitest";
import { type AgentInfo, agentListOptions, agentsByIssue, readAgents } from "../server/agents";

function agent(over: Partial<AgentInfo> & { id: string }): AgentInfo {
  return { title: null, archivedAt: null, labels: {}, status: "idle", updatedAt: "2026-01-01T00:00:00Z", provider: "claude", pending: [], ...over };
}
const label = (url: string) => ({ issue: url });
const counts = (agents: AgentInfo[]) => Object.fromEntries(Object.entries(agentsByIssue(agents)).map(([k, v]) => [k, v.length]));

describe("agentsByIssue", () => {
  test("counts unarchived agents per issue url", () => {
    const got = counts([
      agent({ id: "a", labels: label("https://github.com/octo-org/widgets/issues/1") }),
      agent({ id: "b", labels: label("https://github.com/octo-org/widgets/issues/1") }),
      agent({ id: "c", labels: label("https://github.com/octo-org/gadgets/issues/2") }),
    ]);
    expect(got).toEqual({
      "https://github.com/octo-org/widgets/issues/1": 2,
      "https://github.com/octo-org/gadgets/issues/2": 1,
    });
  });

  test("archived agents are left out", () => {
    const got = counts([
      agent({ id: "a", archivedAt: "2026-01-01T00:00:00Z", labels: label("https://github.com/octo-org/widgets/issues/1") }),
    ]);
    expect(got).toEqual({});
  });

  test("agents without an issue label are ignored", () => {
    expect(counts([agent({ id: "a" }), agent({ id: "b", labels: { other: "x" } })])).toEqual({});
  });

  test("malformed or foreign issue labels are skipped", () => {
    const bad = [
      "https://github.com/octo-org/widgets/pull/1",
      "https://github.com/octo-org/widgets/issues/1/extra",
      "https://github.com/octo-org/widgets/issues/abc",
      "https://evil.example/github.com/octo-org/widgets/issues/1",
      "http://github.com/octo-org/widgets/issues/1",
      "octo-org/widgets#1",
      "",
    ];
    expect(counts(bad.map((url, i) => agent({ id: String(i), labels: label(url) })))).toEqual({});
  });

  test("url match is case-insensitive", () => {
    const got = counts([
      agent({ id: "a", labels: label("https://GitHub.com/Octo-Org/Widgets/issues/1") }),
      agent({ id: "b", labels: label("https://github.com/octo-org/widgets/issues/1") }),
    ]);
    expect(got).toEqual({ "https://github.com/octo-org/widgets/issues/1": 2 });
  });
});

describe("agentsByIssue rows", () => {
  test("each row carries id, title, status and when, newest first; a pending request reads as waiting", () => {
    const url = "https://github.com/octo-org/widgets/issues/1";
    const rows = agentsByIssue([
      agent({ id: "old", title: "Old", status: "idle", updatedAt: "2026-01-01T00:00:00Z", labels: label(url) }),
      agent({ id: "new", title: null, status: "running", updatedAt: "2026-01-03T00:00:00Z", pending: [{ id: "r", name: "Bash", kind: "tool", title: null, question: null }], labels: label(url) }),
    ]);
    expect(rows[url]).toEqual([
      { id: "new", title: null, status: "waiting", updatedAt: "2026-01-03T00:00:00Z" },
      { id: "old", title: "Old", status: "idle", updatedAt: "2026-01-01T00:00:00Z" },
    ]);
  });
});

describe("readAgents", () => {
  test("follows pages and maps the snapshot fields", async () => {
    const cursors: (string | undefined)[] = [];
    const pages = [
      {
        entries: [{ agent: { id: "a", title: "One", archivedAt: null, labels: { issue: "u1" }, status: "running", updatedAt: "2026-01-02T00:00:00Z", provider: "claude", pendingPermissions: [{ id: "r1", name: "AskUserQuestion", kind: "question", input: { questions: [{ question: "Keep it?" }] } }, { id: "r2", name: "Bash", kind: "tool", title: "Run tests" }, { id: "r3", name: "Edit", input: { questions: "not a list" } }], extra: 1 } }],
        pageInfo: { hasMore: true, nextCursor: "N1" },
      },
      {
        entries: [{ agent: { id: "b", title: null, labels: {} } }],
        pageInfo: { hasMore: false, nextCursor: null },
      },
    ];
    const agents = await readAgents(async (cursor) => {
      cursors.push(cursor);
      return pages.shift()!;
    });
    expect(cursors).toEqual([undefined, "N1"]);
    expect(agents).toEqual([
      { id: "a", title: "One", archivedAt: null, labels: { issue: "u1" }, status: "running", updatedAt: "2026-01-02T00:00:00Z", provider: "claude",
        pending: [
          { id: "r1", name: "AskUserQuestion", kind: "question", title: null, question: "Keep it?" },
          { id: "r2", name: "Bash", kind: "tool", title: "Run tests", question: null },
          { id: "r3", name: "Edit", kind: null, title: null, question: null },
        ],
      },
      { id: "b", title: null, archivedAt: null, labels: {}, status: "unknown", updatedAt: null, provider: null, pending: [] },
    ]);
  });

  test("stops when hasMore is true but no cursor is given", async () => {
    let calls = 0;
    await readAgents(async () => {
      calls += 1;
      return { entries: [], pageInfo: { hasMore: true, nextCursor: null } };
    });
    expect(calls).toBe(1);
  });
});

describe("agentListOptions", () => {
  test("asks for background agents too, one page at a time", () => {
    expect(agentListOptions(undefined)).toEqual({ includeBackground: true, filter: { includeBackground: true }, page: { limit: 200 } });
    expect(agentListOptions("N1")).toEqual({ includeBackground: true, filter: { includeBackground: true }, page: { limit: 200, cursor: "N1" } });
  });
});
