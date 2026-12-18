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
- **Progress**: Baseline established — `npm test`, `npm run typecheck`, `npm run build` all pass (the build emits a >500 kB chunk-size warning, deferred to a follow-up ticket). Phase 0 triage complete: all 21 open issues carry the ticket-template fields (Description, DoD, Labels, Complexity, Priority). Issues 231–248 were triaged in earlier passes; 101, 222 and 229 completed the final pass. Issue 251 was confirmed nonexistent (404) and excluded from sprint scope. The accessibility gate (axe-core, `wcag2a/aa/21a/21aa`) is wired in CI via `.forgejo/workflows/ci.yml`.
- **Cost baseline**: before Phase 1, record the per-phase agent/LLM spend ceiling and the `model:*` tier chosen for each ticket; see _Cost Review_ below.
- **Blocker**: None. The open-issue count is 21 via the paginated issues endpoint; the 21-vs-20 discrepancy is explained by the repo endpoint's cached `open_issues_count`.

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

## Cost Review — Agent & LLM Spend

Agent and model spend is a governed sprint cost, reviewed at every phase gate. The `model:*`
labels (`model:flash` < `model:mid` < `model:high`) already tier each ticket by capability; this
review makes the spend behind those tiers visible and accountable.

- **Model routing**: **qwen4 (local, free)** for small, self-contained leaf tasks (utility tests, render tests, one-off docs) — it runs during peak hours, so prioritise and pre-load its queue before each peak. qwen4 is weak at reasoning: **pre-answer every design and test-case decision yourself** (exact cases, expected values, imports, assertion style) and hand it only fully-specified mechanical transcriptions. **deepseek-flash** for mechanical, context-heavy work (module migration, styling, tests); **deepseek-v4-pro** for architecture/design-system decisions, hard debugging and final review — both DeepSeek models run **off-peak only**. The `model:*` labels map to: `model:flash` = Flash, `model:mid` = Flash thinking, `model:high` = Pro.
- **Off-peak scheduling**: **DeepSeek API work runs off-peak only** — outside DeepSeek peak hours (01:00–04:00 and 06:00–10:00 UTC, Mon–Fri; note 04:00–06:00 UTC is a 2-hour off-peak gap). In local time (**America/Fortaleza, UTC-3, no DST**) peak is **22:00–01:00** and **03:00–07:00** on weekdays; off-peak is **01:00–03:00** and **07:00–22:00**, plus weekends (the UTC weekday governs, so late Sunday evening rolls into Monday-UTC peak). **qwen4 (local, free) runs any time**, including peak. Peak is 2× the off-peak token price, so DeepSeek work scheduled into peak costs double.
- **Baseline**: before work starts, the Sprint Prioritizer sets a per-phase token/spend ceiling and
  the Senior Project Manager records the `model:*` tier chosen for each ticket. Raising a ticket's
  tier requires a comment explaining why the cheaper model was insufficient.
- **Tracking**: the Senior Project Manager records actual tokens and model mix per phase; the
  Analytics Reporter turns that into spend-versus-budget for the phase evidence.
- **Gate check**: before a phase advances, spend against the ceiling is reviewed. The Reality
  Checker blocks the gate on an unreviewed overrun; the overrun is either re-budgeted or the work
  is descoped, and the decision is recorded in the phase evidence.
- **No silent overrun**: an unexplained overrun blocks a gate exactly like a failing test.

## Constraints

- Target repo is `TatuTestGUI`, branch `issue/248-q1-2027-sprint-plan`.
- `AgentRules/` is auto-synced from `TatuAgentRules` — do not edit it here.
- Accessibility is a release gate: version `0.2.0`.
- No "zero issues"/"production ready" claims without reproducible proof.
- Ticket prioritisation — including dependency upgrades such as #220, #221 and #224 — belongs to the
  Sprint Prioritizer and Senior Project Manager. This runbook records gates and sequencing rules; it
  does not pre-assign an order the team has not agreed.
