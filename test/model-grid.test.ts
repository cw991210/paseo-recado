import { expect, test } from "vitest";
import { modelColumns } from "../shared/model-grid";

test("one column below 480 px, two below 760 px, else three", () => {
  expect(modelColumns(0)).toBe(1); // before the first layout
  expect(modelColumns(347)).toBe(1); // 390 px phone
  expect(modelColumns(479)).toBe(1);
  expect(modelColumns(480)).toBe(2);
  expect(modelColumns(576)).toBe(2); // 1000 px window, Paseo sidebar closed
  expect(modelColumns(759)).toBe(2);
  expect(modelColumns(760)).toBe(3);
  expect(modelColumns(796)).toBe(3); // 1540 px window, Paseo sidebar open
  expect(modelColumns(1116)).toBe(3); // 1540 px window, Paseo sidebar closed
});
