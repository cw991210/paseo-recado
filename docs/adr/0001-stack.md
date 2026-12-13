# 1. Stack: what Paseo fixes and what Recado chose

Date: 2026-12-13. Status: accepted. Replaces the stack decision of the old issue-board web app (Python 3.13 + FastAPI backend, Angular frontend).

## Context

Recado is a Paseo plugin, so most of the stack follows from the plugin platform. This record keeps apart the parts the platform fixes and the parts that were a real choice, so the choices are not lost the way the web app's stack decision was when the project moved to Paseo.

## Fixed by Paseo

- **Screens (`client/`): React 19 and React Native primitives, in TypeScript.** One client bundle runs in the Paseo app on desktop, in the browser, and on iOS and Android. Client code may import only `@getpaseo/plugin` (and its `/client` and `/client/ui` entries), `react`, `react-native`, `@tanstack/react-query` and `zod`. No DOM, HTML, CSS or other UI libraries; browser-only code may live only in `client/web.ts`, with a native fallback.
- **Server entry (`index.server.ts`): a Node subprocess of the Paseo daemon.** Paseo compiles the entry itself.
- **Contracts (`shared/`): Zod schemas and plain values,** used by `defineRpc` on both sides.

## Chosen

- **Server logic in TypeScript.** All GitHub, project-matching and agent rules live in `server/` as TypeScript.
  - Rejected: keeping the rules in Python and calling them from the Node server. Every user would have to install Python and uv next to Paseo, the project would have two languages and a JSON boundary between them, and Paseo calls would still go through the TypeScript package `@getpaseo/plugin`.
- **GitHub through the `gh` CLI** signed in on the daemon machine, run from server code. Recado stores no token; the daemon already gives its agents the same `gh`.
- **Tests: Vitest in Node,** against fakes of the `gh`/`git` runner and the Paseo SDK. No daemon in tests.

## Revisit when

- Paseo allows other client libraries or frameworks.
- Server logic needs a library that exists only outside the Node ecosystem.
