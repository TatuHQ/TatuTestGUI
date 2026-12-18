---
name: Agent task
about: A ticket scoped for autonomous implementation by an agent
title: "[Agent]: "
labels: agent-ready, team:dev
assignees: ""
---

<!--
Use this template for tickets an agent is expected to pick up end-to-end.
Structure mirrors AgentRules/project-management/ticket-template.md; the agent
brief is mandatory and must name one owning specialist and at least one
verification command from AGENTS.md.
Labels (team:, complexity:, priority:) are applied by a maintainer at triage;
pick exactly one value for each category.
-->

## Description

<!--
Explain what and why, not how. Link to design files, API tickets, or user reports.
-->

## Definition of Done

<!-- Every criterion must be provable by the verification commands above. -->

- [ ] Criterion 1
- [ ] Criterion 2
- [ ] Tests pass
- [ ] Documentation updated
- [ ] PR reviewed and merged

## Agent brief

**Owning specialist:** <!-- e.g. Frontend Developer, Accessibility Auditor, Git Workflow Master -->

**Constraints:** <!-- e.g. "do not touch src/api/generated/", "no new dependencies" -->

**Verification command(s):** <!-- e.g. `npm test`, `npm run typecheck`, `npm run build` -->

## Labels

- Team: `team:dev` / `team:qa` / `team:ux` / `team:pm` (pick one)
- Complexity: `complexity:S` / `complexity:M` / `complexity:L` (pick one)
- Priority: `priority:P1` / `priority:P2` / `priority:P3` (pick one)
