// How many columns the start form's model list uses, so a wide window shows Effort and
// Permission mode without scrolling while a phone keeps one name per row.
//
// The width is the form's own, which sits beside Paseo's sidebar and Recado's issue list:
// a 1000 px window leaves it about 580 px (two columns), a 1540 px window about 800 px
// (three), a 390 px phone about 350 px (one). Three columns stay at least about 250 px each,
// wider than the longest shown name ("Orchestrator (Carbon)").

/** Columns for a model list `width` px wide: below 480 one, below 760 two, else three. */
export function modelColumns(width: number): 1 | 2 | 3 {
  if (width < 480) return 1;
  if (width < 760) return 2;
  return 3;
}
