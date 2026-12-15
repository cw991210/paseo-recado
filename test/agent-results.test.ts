// Ported from the issue-board web app's backend/tests/test_agent_results_api.py (#43).
import { describe, expect, test } from "vitest";
import type { AgentInfo } from "../server/agents";
import { agentResults } from "../server/agent-results";
import { filterResults } from "../shared/filters";
import { type AgentResult, finishedTime } from "../shared/agent-results";
import { issue } from "./helpers";

const URL41 = "https://github.com/octo-org/widgets/issues/41";
const URL42 = "https://github.com/octo-org/widgets/issues/42";
const FINISHED = "2026-12-11T12:40:05.000Z";

function finished(over: Partial<AgentInfo> & { id?: string } = {}): AgentInfo {
  return { id: "a41", title: "agent title", archivedAt: null, labels: { issue: URL41 }, status: "idle", updatedAt: FINISHED, provider: null, pending: [], ...over };
}

const ISSUES = [issue({ number: 41, title: "Start an agent from a card", labels: [{ name: "ui", color: "0e8a16" }] }), issue({ number: 42, title: "Waiting on me strip" })];

const RESULT_41: AgentResult = {
  agentId: "a41",
  repo: "octo-org/widgets",
  number: 41,
  title: "Start an agent from a card",
  issueUrl: URL41,
  labels: ["ui"],
  finishedAt: FINISHED,
};

describe("agentResults", () => {
  test("an idle agent on an open issue is a result", () => {
    expect(agentResults([finished()], ISSUES)).toEqual([RESULT_41]);
  });

  test.each(["running", "initializing", "error", "closed", "unknown"])("an agent that is %s is not a result", (status) => {
    expect(agentResults([finished({ status })], ISSUES)).toEqual([]);
  });

  test("an archived agent is not a result", () => {
    expect(agentResults([finished({ archivedAt: "2026-12-11T13:00:00.000Z" })], ISSUES)).toEqual([]);
  });

  test("an agent without an issue link label is not a result", () => {
    expect(agentResults([finished({ labels: {} }), finished({ id: "other", labels: { issue: "not a link" } })], ISSUES)).toEqual([]);
  });

  test("an agent whose issue closed (no longer in the open search) is not a result", () => {
    expect(agentResults([finished()], [issue({ number: 42 })])).toEqual([]);
  });

  test("an agent on an issue off the list is not a result", () => {
    expect(agentResults([finished({ labels: { issue: "https://github.com/octo-org/hq/issues/99" } })], ISSUES)).toEqual([]);
  });

  test("an agent waiting on a request is in the banner, not the lane", () => {
    const ask = { id: "r", name: "AskUserQuestion", kind: "question", title: null, question: "Keep it?" };
    expect(agentResults([finished({ pending: [ask] })], ISSUES)).toEqual([]);
  });

  test("a request of another agent keeps this one a result", () => {
    const bash = { id: "r", name: "Bash", kind: "tool", title: "Run npm test", question: null };
    const other = finished({ id: "a42", labels: { issue: URL42 }, status: "running", pending: [bash] });
    expect(agentResults([finished(), other], ISSUES)).toEqual([RESULT_41]);
  });

  test("results are newest finished first", () => {
    const later = finished({ id: "a42", labels: { issue: URL42 }, updatedAt: "2026-12-11T13:10:00.000Z" });
    expect(agentResults([finished(), later], ISSUES)!.map((r) => [r.number, r.finishedAt])).toEqual([
      [42, "2026-12-11T13:10:00.000Z"],
      [41, FINISHED],
    ]);
  });

  test("order is by the instant, whatever the time zone offset", () => {
    const utcNoon = finished({ id: "noon", updatedAt: "2026-12-11T12:00:00Z" });
    const elevenUtc = finished({ id: "eleven", updatedAt: "2026-12-11T13:00:00+02:00" });
    expect(agentResults([elevenUtc, utcNoon], ISSUES)!.map((r) => r.agentId)).toEqual(["noon", "eleven"]);
  });

  test("an agent with no finish time comes last", () => {
    const unknown = finished({ id: "a42", labels: { issue: URL42 }, updatedAt: null });
    expect(agentResults([unknown, finished()], ISSUES)!.map((r) => r.agentId)).toEqual(["a41", "a42"]);
  });

  test("every idle agent of an issue is its own result", () => {
    const older = finished({ id: "older", updatedAt: "2026-12-11T11:00:00.000Z" });
    expect(agentResults([older, finished()], ISSUES)!.map((r) => r.agentId)).toEqual(["a41", "older"]);
  });

  test("an open issue with status Done still has its result", () => {
    expect(agentResults([finished()], [issue({ number: 41, status: "Done" })])!.map((r) => r.number)).toEqual([41]);
  });

  test("an agent label in other letter case still finds its issue", () => {
    const shouted = finished({ labels: { issue: URL41.replace("octo-org/widgets", "Octo-Org/Widgets") } });
    expect(agentResults([shouted], ISSUES)).toEqual([RESULT_41]);
  });

  test("Paseo unreadable: null, so the lane can say results may be missing", () => {
    expect(agentResults(null, ISSUES)).toBeNull();
  });
});

describe("filterResults", () => {
  const results: AgentResult[] = [
    RESULT_41,
    { ...RESULT_41, agentId: "b", repo: "octo-org/gadgets", number: 7, issueUrl: "https://github.com/octo-org/gadgets/issues/7", labels: [] },
  ];

  test("no filter keeps every result", () => {
    expect(filterResults(results, [], [])).toBe(results);
  });

  test("follows the repository filter, in any letter case", () => {
    expect(filterResults(results, ["Octo-Org/Gadgets"], []).map((r) => r.agentId)).toEqual(["b"]);
  });

  test("follows the label filter", () => {
    expect(filterResults(results, [], ["ui"]).map((r) => r.agentId)).toEqual(["a41"]);
  });

  test("repository AND label, as the list's filters combine", () => {
    expect(filterResults(results, ["octo-org/gadgets"], ["ui"])).toEqual([]);
  });
});

describe("finishedTime", () => {
  // Local dates, so the test reads the same in any time zone.
  const now = new Date(2026, 11, 14, 15, 0);

  test("today: the clock time", () => {
    expect(finishedTime(new Date(2026, 11, 14, 9, 5).toISOString(), now)).toBe("09:05");
  });

  test("an earlier day: the day and month too", () => {
    expect(finishedTime(new Date(2026, 11, 10, 23, 8).toISOString(), now)).toBe("10 Dec, 23:08");
  });

  test("the same day of another month is not today", () => {
    expect(finishedTime(new Date(2026, 10, 14, 9, 5).toISOString(), now)).toBe("14 Nov, 09:05");
  });

  test("missing or unreadable: null", () => {
    expect(finishedTime(null, now)).toBeNull();
    expect(finishedTime("not a time", now)).toBeNull();
  });
});
