import { expect, test } from "vitest";
import { dropIndex, moveSkill, stepSuggestion } from "../shared/skill-order";
import { buildPrompt } from "../shared/start";

test("moving the replacement to first preserves the other choices and the input", () => {
  const skills = ["interview-me", "grill-me", "rigor-design"];
  const next = moveSkill(skills, 2, 0);
  expect(buildPrompt(next, "url", "")).toBe("/rigor-design /interview-me /grill-me url");
  expect(skills).toEqual(["interview-me", "grill-me", "rigor-design"]);
  expect(moveSkill(next, 0, 2)).toEqual(skills);
});

test("cancelled, missing and stationary drops do not trigger a save", () => {
  const skills = ["a", "b"];
  for (const [from, to] of [[0, -1], [1, 1], [-1, 1], [1, 2]]) {
    expect(moveSkill(skills, from, to)).toBe(skills);
  }
});

test("drops follow wrapped chips, including the gap, and cancel outside the group", () => {
  const boxes = [
    { x: 0, y: 0, width: 120, height: 44 },
    { x: 128, y: 0, width: 60, height: 44 },
    { x: 0, y: 52, width: 75, height: 44 },
  ];
  expect(dropIndex(boxes, 15, 70)).toBe(2);
  expect(dropIndex(boxes, 126, 4)).toBe(1);
  expect(dropIndex(boxes, 70, 21)).toBe(0);
  expect(dropIndex(boxes, 155, 120)).toBe(-1);
});

test("up clears the first suggestion, down restores it and stops at the last", () => {
  expect(stepSuggestion(0, "ArrowUp", 2)).toBe(-1);
  expect(stepSuggestion(-1, "ArrowDown", 2)).toBe(0);
  expect(stepSuggestion(0, "ArrowDown", 2)).toBe(1);
  expect(stepSuggestion(1, "ArrowDown", 2)).toBe(1);
  expect(stepSuggestion(0, "ArrowDown", 0)).toBe(-1);
});
