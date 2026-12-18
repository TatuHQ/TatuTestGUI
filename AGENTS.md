# AI Agent Rules — TatuTest GUI

Rules and guidelines for AI agents working on the TatuTest GUI.

## Shared rules

Organisation-wide rules live in [`AgentRules/`](AgentRules/) and apply to every repository.
Read them before making changes for branching, git usage, dependencies, code review, security,
ticket management and test policy. This file records only what is specific to this repository.

**`AgentRules/` is synced automatically from
[TatuAgentRules](http://192.168.2.252:3000/tatuhq/TatuAgentRules), the single source of
truth shared with [TatuTestAPI](http://192.168.2.252:3000/tatuhq/TatuTestAPI). Do not edit
files under `AgentRules/` in this repository — submit changes against TatuAgentRules instead and
they will arrive here as an automated pull request.**

---

## Core Project Philosophy

**The GUI is a presentation layer and nothing more.**

- All data and operations flow through the TatuTestAPI HTTP API.
- The GUI never reads the storage volume and never connects to a database.
- No server-side state: the container serves static assets only, so replicas scale independently
  of the API tier.
- **GUI and API are equal citizens** — every action available here must have an API equivalent,
  and every API error must be renderable here.
- If a view needs data the API cannot yet provide, raise an API ticket rather than adding a
  server-side workaround.

---

## Accessibility

**Accessibility is not a release gate** (product decision). Do not enforce WCAG conformance or
block a build on axe/contrast results. Prefer semantic HTML and basic keyboard operability where it
is cheap, but treat them as quality, not compliance.

## Code Standards

### File structure

- Application shell: `src/App.tsx`
- Entry point: `src/main.tsx`
- API client: `src/api/client.ts`
- Styles: `src/styles.css`
- Tests: alongside the code as `*.test.ts` / `*.test.tsx`

### API access

- All requests go through `createApiClient()` (the generated `TatuApi` wrapper); do not call
  `fetch` directly from components.
- Surface the API error envelope (`error.code`, `error.message`) rather than raw responses.
- Never render internal paths, stack traces or storage details.

### Dependencies

- `typescript` is aliased to `@typescript/typescript6` because typescript-eslint 8.76 requires the
  JS-based TS compiler API with a peer bound of `<6.1.0` and hard-rejects the native TS 7 port, which ships no JS API
  (upstream tracking for TS ≥7.1 support: typescript-eslint#10940).
- `@typescript/native` (typescript@7) stays as the native `tsc` binary that `typecheck` and `build`
  invoke, matching main's toolchain. The TS6 package's own `tsc6` bin is intentionally unused.

---

## Testing

Follow the shared unit, contract and Playwright policies in `AgentRules/test/`.

Repository-specific commands:

```sh
npm test           # unit and accessibility tests
npm run typecheck  # TypeScript only
npm run lint       # ESLint rules
npm run format:check  # Prettier format check
npm run build      # production bundle
```

Unit and integration tests are part of the test suite, not a separate optional step.

---

## Deployment

- Static assets served by unprivileged nginx on port `8080`.
- `/healthz` is the load balancer probe.
- `/api/` is proxied to `TATU_API_URL`; the browser never needs the API host directly.
- The image carries no secrets and no writable application state.

---

## Issue templates and label policy

Issue templates live in `.forgejo/ISSUE_TEMPLATE/` (feature, bug, accessibility,
agent task, plus `config.yml`) and mirror the shared ticket template in
`AgentRules/project-management/ticket-template.md`. Every issue — including agent
tasks — uses that structure so the delivery pipeline can route it.

The shared label vocabulary is defined in
`AgentRules/project-management/workflow.md`; this repository uses a subset of it:

| Dimension  | Labels                                         | Meaning                                                                                               |
| ---------- | ---------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Team       | `team:dev`, `team:qa`, `team:pm`, `team:ux`    | Owning discipline; an issue carries at most one.                                                      |
| Complexity | `complexity:S`, `complexity:M`, `complexity:L` | Effort estimate; `L` issues should be split before being worked.                                      |
| Priority   | `priority:P1`, `priority:P2`, `priority:P3`    | P1 blocks releases; P3 is backlog.                                                                    |
| Status     | `agent-ready`                                  | Scoped and unblocked; safe for an agent to pick up. `in-review` is set automatically when a PR opens. |

Rules:

- Do not invent labels outside this vocabulary; raise a ticket against TatuAgentRules instead.
- An issue is only `agent-ready` when its Definition of Done can be proven with the
  commands in this file and no decision is left to the agent.
- Label changes during implementation are allowed only to correct a mistake, never to
  re-scope work.

## Documentation

- Keep `README.md` current with the architecture, accessibility target, prerequisites and commands.
- Record any accessibility exception, with justification, in both the pull request and the README.

<!-- shared-rules-table:begin -->

| Area                       | Rules                                                                                                  |
| -------------------------- | ------------------------------------------------------------------------------------------------------ |
| API & data contracts       | [`AgentRules/coding/api-and-data-contracts.md`](AgentRules/coding/api-and-data-contracts.md)           |
| Branching & git            | [`AgentRules/coding/branching-and-git.md`](AgentRules/coding/branching-and-git.md)                     |
| Code review                | [`AgentRules/coding/code-review.md`](AgentRules/coding/code-review.md)                                 |
| Dependencies               | [`AgentRules/coding/dependencies.md`](AgentRules/coding/dependencies.md)                               |
| Peak-hour warnings         | [`AgentRules/generic/peak-hours.md`](AgentRules/generic/peak-hours.md)                                 |
| Principles                 | [`AgentRules/generic/principles.md`](AgentRules/generic/principles.md)                                 |
| Ticket template            | [`AgentRules/project-management/ticket-template.md`](AgentRules/project-management/ticket-template.md) |
| Ticket workflow            | [`AgentRules/project-management/workflow.md`](AgentRules/project-management/workflow.md)               |
| Security                   | [`AgentRules/security/security.md`](AgentRules/security/security.md)                                   |
| Contract tests             | [`AgentRules/test/contract.md`](AgentRules/test/contract.md)                                           |
| Performance tests          | [`AgentRules/test/performance.md`](AgentRules/test/performance.md)                                     |
| Browser & end-to-end tests | [`AgentRules/test/ui.md`](AgentRules/test/ui.md)                                                       |
| Unit tests                 | [`AgentRules/test/unit.md`](AgentRules/test/unit.md)                                                   |

<!-- shared-rules-table:end -->
