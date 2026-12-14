import type { Board, BoardFailure } from "./board";

/**
 * The board on screen and, when it is an earlier good one kept because GitHub failed since, that
 * failure. As in the web app, a failed refresh keeps the last good list (issues, filters, Agent
 * results and its time) instead of replacing it with a failure notice.
 */
export type ShownBoard = { board: Board; failure: BoardFailure | null };

/** What to show after a refresh answered `latest`, given what was on screen before. */
export function nextShown(latest: Board, previous: ShownBoard | undefined): ShownBoard {
  if (latest.ok) return { board: latest, failure: null };
  // Before any good load the failure notice shows, as before.
  if (!previous?.board.ok) return { board: latest, failure: null };
  // The Waiting on you banner: agent requests from this refresh, which still read the agents, then
  // the labelled issues of the list kept on screen, so tapping one still finds its page.
  const labelled = previous.board.waiting.filter((w) => w.kind === "label");
  const requests = latest.waiting.filter((w) => w.kind !== "label");
  return { board: { ...previous.board, waiting: [...requests, ...labelled] }, failure: latest.failure };
}
