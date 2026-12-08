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
- **Progress**: Baseline established — `b021120` is HEAD of `issue/248-q1-2027-sprint-plan`, 1 commit ahead of `origin/main`, tree clean. CI evidence confirmed via `.forgejo/workflows/ci.yml` (build, checks jobs). Runbook and 18 agent definitions committed; docs directory verified (`design-tokens.md`, `api-client.md`).
- **Blocker**: Full triage of 248 open issues requires authenticated API access. Resolve via authenticated access before Phase 0 can advance. (Issue list is paginated; total verified against API `total` field.)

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