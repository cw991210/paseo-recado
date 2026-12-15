import { describe, expect, test } from "vitest";
import type { AgentInfo } from "../server/agents";
import { waitingItems } from "../server/waiting";
import { issue } from "./helpers";

const URL1 = "https://github.com/octo-org/widgets/issues/1";

function agent(over: Partial<AgentInfo> & { id: string }): AgentInfo {
  return { title: null, archivedAt: null, labels: {}, status: "running", updatedAt: null, provider: null, pending: [], ...over };
}

const ask = { id: "r-ask", name: "AskUserQuestion", kind: "question", title: null, question: "Keep the old export?" };
const bash = { id: "r-bash", name: "Bash", kind: "tool", title: "Run npm test", question: null };

describe("waitingItems", () => {
  test("AskUserQuestion is a question, any other tool a permission, one item per request in Paseo's order", () => {
    const items = waitingItems([agent({ id: "a", labels: { issue: URL1 }, pending: [ask, bash] })], [issue({ number: 1, title: "Export" })], "waiting-on-user");
    expect(items).toEqual([
      { id: "a:r-ask", kind: "question", repo: "octo-org/widgets", number: 1, title: "Export", detail: "Keep the old export?", agentId: "a", issueUrl: URL1 },
      { id: "a:r-bash", kind: "permission", repo: "octo-org/widgets", number: 1, title: "Export", detail: "Run npm test", agentId: "a", issueUrl: URL1 },
    ]);
  });

  test("any provider's question counts: Paseo's question kind, or Claude's AskUserQuestion by name", () => {
    const items = waitingItems(
      [
        agent({
          id: "a",
          labels: { issue: URL1 },
          pending: [
            { id: "codex", name: "request_user_input", kind: "question", title: "Which branch?", question: null },
            { id: "old", name: "AskUserQuestion", kind: null, title: null, question: "Keep it?" },
          ],
        }),
      ],
      [issue({ number: 1 })],
      "waiting-on-user",
    );
    expect(items.map((i) => [i.kind, i.detail])).toEqual([
      ["question", "Which branch?"],
      ["question", "Keep it?"],
    ]);
  });

  test("a permission without a title names its tool", () => {
    const items = waitingItems([agent({ id: "a", labels: { issue: URL1 }, pending: [{ id: "r", name: "Edit", kind: "tool", title: null, question: null }] })], [], "waiting-on-user");
    expect(items[0]).toMatchObject({ kind: "permission", detail: "Edit" });
  });

  test("agents in list order; agents without pending requests or without an issue label are left out", () => {
    const items = waitingItems(
      [
        agent({ id: "b", labels: { issue: "https://github.com/octo-org/widgets/issues/2" }, pending: [bash] }),
        agent({ id: "idle", labels: { issue: URL1 } }),
        agent({ id: "nolabel", pending: [bash] }),
        agent({ id: "a", labels: { issue: URL1 }, pending: [ask] }),
      ],
      [issue({ number: 1 }), issue({ number: 2 })],
      "waiting-on-user",
    );
    expect(items.map((i) => i.agentId)).toEqual(["b", "a"]);
  });

  test("malformed or foreign issue labels are skipped", () => {
    const bad = [
      "https://github.com/octo-org/widgets/pull/1",
      "https://gitlab.com/octo-org/widgets/issues/1",
      "https://github.com/octo-org/widgets/issues/1/extra",
      "https://github.com/octo-org/widgets/issues/one",
      "https://github.com/octo-org/widgets/issues/0",
      "https://github.com/octo-org/widgets?x/issues/7",
      "https://github.com/octo-org/widgets#x/issues/7",
      "https://github.com/octo-org/../issues/1",
      "https://github.com/octo-org/./issues/1",
      // Past Number.MAX_SAFE_INTEGER: would fail the board's schema and blank the whole list.
      "https://github.com/octo-org/widgets/issues/9007199254740993",
      "",
    ];
    const items = waitingItems(bad.map((url, i) => agent({ id: `a${i}`, labels: { issue: url }, pending: [bash] })), [], "waiting-on-user");
    expect(items).toEqual([]);
  });

  test("valid unusual names are accepted: managed-user owners with _, repositories like .github", () => {
    const urls = ["https://github.com/dev_octo/widgets/issues/1", "https://github.com/octo-org/.github/issues/2", "https://github.com/octo-org/my.repo_x-1/issues/3"];
    const items = waitingItems(urls.map((url, i) => agent({ id: `a${i}`, labels: { issue: url }, pending: [bash] })), [], "waiting-on-user");
    expect(items.map((i) => `${i.repo}#${i.number}`)).toEqual(["dev_octo/widgets#1", "octo-org/.github#2", "octo-org/my.repo_x-1#3"]);
  });

  test("an issue not in the list is named from the URL and the agent title", () => {
    const items = waitingItems(
      [
        agent({ id: "a", title: "widgets #7 Fix login", labels: { issue: "https://github.com/octo-org/widgets/issues/7" }, pending: [bash] }),
        agent({ id: "b", title: null, labels: { issue: "https://github.com/octo-org/widgets/issues/8" }, pending: [bash] }),
      ],
      [issue({ number: 1 })],
      "waiting-on-user",
    );
    expect(items.map((i) => [i.repo, i.number, i.title])).toEqual([
      ["octo-org/widgets", 7, "widgets #7 Fix login"],
      ["octo-org/widgets", 8, ""],
    ]);
  });

  test("the URL match is case-insensitive and the list's own spelling wins", () => {
    const items = waitingItems(
      [agent({ id: "a", labels: { issue: "https://GitHub.com/Octo-Org/WIDGETS/issues/1" }, pending: [bash] })],
      [issue({ number: 1, repo: "octo-org/widgets", title: "From the list" })],
      "waiting-on-user",
    );
    expect(items[0]).toMatchObject({ repo: "octo-org/widgets", title: "From the list", issueUrl: URL1 });
  });

  test("label items come after agent items, newest created first, label matched case-insensitively", () => {
    const old = issue({ number: 1, createdAt: "2026-01-01T00:00:00Z", labels: [{ name: "Waiting-On-User", color: "ededed" }] });
    const recent = issue({ number: 2, createdAt: "2026-03-01T00:00:00Z", labels: [{ name: "waiting-on-user", color: "ededed" }] });
    const other = issue({ number: 3, labels: [{ name: "bug", color: "d73a4a" }] });
    const items = waitingItems([agent({ id: "a", labels: { issue: URL1 }, pending: [bash] })], [old, other, recent], "waiting-on-user");
    expect(items.map((i) => [i.kind, i.number])).toEqual([
      ["permission", 1],
      ["label", 2],
      ["label", 1],
    ]);
    expect(items[1]).toMatchObject({ id: "label:" + recent.url, agentId: null, detail: null, issueUrl: recent.url });
  });

  test("a custom waiting label replaces the default", () => {
    const a = issue({ number: 1, labels: [{ name: "waiting-on-user", color: "ededed" }] });
    const b = issue({ number: 2, labels: [{ name: "Needs Me", color: "ededed" }] });
    expect(waitingItems([], [a, b], "needs me").map((i) => i.number)).toEqual([2]);
  });

  test("without the issue list (GitHub failed) agent items still show, named from the URL", () => {
    const items = waitingItems([agent({ id: "a", title: "widgets #1 Export", labels: { issue: URL1 }, pending: [ask] })], null, "waiting-on-user");
    expect(items).toEqual([expect.objectContaining({ kind: "question", repo: "octo-org/widgets", number: 1, title: "widgets #1 Export" })]);
  });

  test("without agents (Paseo failed) only label items show", () => {
    const a = issue({ number: 1, labels: [{ name: "waiting-on-user", color: "ededed" }] });
    expect(waitingItems(null, [a], "waiting-on-user").map((i) => i.kind)).toEqual(["label"]);
  });
});
