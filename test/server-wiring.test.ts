import { describe, expect, test } from "vitest";
import contribute from "../index.server";
import * as knownSkills from "../shared/known-skills";
import * as settings from "../shared/settings";

describe("server wiring", () => {
  // Paseo serves a host settings document only once the server registers it, and refuses to load
  // a plugin whose server registers a device one ("Device settings belong to the client").
  test("every host settings document is registered on the server, and no device one", () => {
    const registered: string[] = [];
    const handled: string[] = [];
    const server = {
      registerSettings: (d: { id: string }) => {
        registered.push(d.id);
        return { read: async () => ({ status: "invalid", revision: "", error: "" }), subscribe: () => () => {} };
      },
      handle: (contract: { name: string }) => handled.push(contract.name),
    };
    contribute(server as never);
    const defined = ([...Object.values(settings), ...Object.values(knownSkills)] as unknown[])
      .filter((v): v is { id: string; scope: string } => typeof v === "object" && v !== null && "scope" in v && "id" in v);
    const host = defined.filter((d) => d.scope === "host").map((d) => d.id);
    expect(host.length).toBeGreaterThan(0);
    expect(defined.some((d) => d.scope === "device")).toBe(true);
    expect(registered.sort()).toEqual(host.sort());
    expect(handled).toEqual(expect.arrayContaining(["recado.board", "recado.issue-text", "recado.catalog", "recado.start", "recado.known-skills"]));
  });
});
