import { execCommand } from "@getpaseo/plugin/server";

export type ExecResult = { code: number; stdout: string; stderr: string };

/**
 * Runs a command and resolves with its exit code and output, also for a non-zero exit.
 * Rejects with an `Error & { code: "ENOENT" }` when the program is not installed, and with
 * other errors (timeout, too much output) as they come.
 */
export type Exec = (cmd: string, args: string[], opts?: { timeoutMs?: number; env?: Record<string, string | undefined> }) => Promise<ExecResult>;

export const realExec: Exec = async (cmd, args, opts) => {
  try {
    const { stdout, stderr } = await execCommand(cmd, args, {
      timeout: opts?.timeoutMs,
      // Extra variables add to the daemon's environment; they never replace it.
      env: opts?.env ? { ...process.env, ...opts.env } : undefined,
      maxBuffer: 32 * 1024 * 1024,
    });
    return { code: 0, stdout, stderr };
  } catch (error) {
    const e = error as { code?: unknown; stdout?: unknown; stderr?: unknown; killed?: boolean };
    // execFile reports a non-zero exit as an error whose `code` is the exit code.
    if (typeof e.code === "number" && !e.killed) {
      return { code: e.code, stdout: String(e.stdout ?? ""), stderr: String(e.stderr ?? "") };
    }
    throw error;
  }
};
