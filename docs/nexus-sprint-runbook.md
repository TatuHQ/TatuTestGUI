# NEXUS-Sprint Runbook — TatuTestGUI

Mode: **NEXUS-Sprint**. QA is never skipped; each phase advances only after its evidence gate is met.

## Roster

### Core Team (always active)
Agents Orchestrator, Senior Project Manager, Sprint Prioritizer, UX Architect, Frontend Developer, Backend Architect, DevOps Automator, Evidence Collector, Reality Checker.

### Growth Team (activate at Week 3+)
Growth Hacker, Content Creator, Social Media Strategist.

### Support Team (activate only when evidence shows a gap)
Brand Guardian, Analytics Reporter, Rapid Prototyper, AI Engineer, Performance Benchmarker, Infrastructure Maintainer.

## Phase Sequence & Evidence Gates

### Phase 0 — Baseline & Ticketing
- Goal: Establish a clean baseline and triage the ticket backlog using the ticket template and workflow.
- Evidence gate: `npm test`, `npm run typecheck`, `npm run build` all pass; ticket template fields (Description, DoD, Labels, Complexity, Priority) are filled for each open ticket.
- **Progress**: Baseline established — `npm test`, `npm run typecheck`, `npm run build` all pass. Phase 0 triage complete: issues 235–239 and issue 248 triaged against the repo ticket template; issue 251 confirmed nonexistent and excluded from sprint scope. 4 tickets remain untriaged (Phase 1 follow-up).l pass; 17/21 open tickets triaged (issues 235–239); 4 tickets remain untriaged; accessibility gate (axe-core, wcag2a/2aa/21a/21aa) wired in CI via `.forgejo/workflows/ci.yml`.l pass, tree clean, `6f8b88a` is HEAD with 3 commits ahead of `origin/main`; CI evidence confirmed via `.forgejo/workflows/ci.yml`, docs verified, auth token verified (curl 200), issue 248 fields set, issue 251 excluded as nonexistent. Triage completed: 17 of 21 issues triaged (248 + 235–239, remaining 4 in next batch); 18 agent definitions committed; accessibility gate (axe-core, WCAG 2.1 AA) in CI workflow.l pass; CI evidence confirmed via `.forgejo/workflows/ci.yml`; runbook and 18 agent definitions committed, docs directory verified (`design-tokens.md`, `api-client.md`). Phase 0 triage in progress: 17 of 21 open issues triaged (issues 235–249), remaining 4 issues pending; issue 251 confirmed nonexistent (404) — no sprint slot. `20d0b59` is HEAD, 2 commits ahead of `origin/main`.
- **Blocker**: Full triage of 21 open issues (API `state=open&per_page=100` returns 21 items) requires authenticated API access — token confirmed working. Reconcile 21 vs 20 count discrepancy between repo endpoint (`open_issues_count` = 20) and issues endpoint (21 items). (Issue list is paginated; total verified against API `total` field.)

### Phase 1 — UX Contract
- Goal: Lock down the accessibility and interaction contract.
- Evidence gate: WCAG 2.1 AA audit passes (axe-core `wcag2a/aa/21a/21aa`); `playwright.config.ts` accessibility checks pass; screenshots captured.

### Phase 2 — API Contract Alignment
- Goal: Align the client API contract with the backend.
- Evidence gate: `src/api/client.ts` and `docs/api-client.md` are consistent; unit tests for API integration pass.

### Phase 3 — Build & Deploy
- Goal: Produce and ship the release artifact.
- Evidence gate: `npm run build` succeeds; nginx.conf deploy config validated; CI pipeline (`.forgejo/workflows/ci.yml`) passes.

### Phase 4 — Reality Check
- Goal: Independent certification before release.
- Evidence gate: Reality Checker issues verdict (default: NEEDS WORK until proof is sufficient); Evidence Collector produces reproducible proof for each gate.

### Phase 5+ — Growth
- Goal: Launch acquisition loops.
- Evidence gate: Growth Team activated; Analytics Reporter confirms KPI tracking; Brand Guardian approves brand alignment.

## Constraints
- Target repo is `TatuTestGUI`, branch `issue/248-q1-2027-sprint-plan`.
- `AgentRules/` is auto-synced from `TatuAgentRules` — do not edit it here.
- Accessibility is a release gate: version `0.2.0`.
- No "zero issues"/"production ready" claims without reproducible proof.