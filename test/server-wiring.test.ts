import { describe, expect, test } from "vitest";
import contribute from "../index.server";
import * as settings from "../shared/settings";

describe("server wiring", () => {
  test("every settings document the client uses is registered on the server (Paseo serves only those)", () => {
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
    const defined = (Object.values(settings) as unknown[])
      .filter((v): v is { id: string; scope: string } => typeof v === "object" && v !== null && "scope" in v && "id" in v)
      .map((d) => d.id);
    expect(defined.length).toBeGreaterThan(0);
    expect(registered.sort()).toEqual(defined.sort());
    expect(handled).toEqual(expect.arrayContaining(["recado.board", "recado.issue-text", "recado.catalog", "recado.start"]));
  });
});
