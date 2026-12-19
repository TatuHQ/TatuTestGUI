# Task Scripts — Task-Based Usability Review (Issue #231)

Scope: the three-pane shell (top bar + icon nav rail; suite tree left / list centre / detail right).
Method: scripted walkthroughs by fictional personas (see `walkthroughs.md`); no live participants.
Data: fixture data only (`e2e/fixtures.json`) — projects `checkout.json` / `payments.json`, cases `TC-*`, runs `nightly.json` / `wip.json`, milestones `v1.0.json` / `v2.0.json`. No participant data, credentials, or customer content.

Grounded in actual components: `ShellV3.tsx`, `CaseList.tsx`, `CaseForm.tsx`, `CaseDetail.tsx`, `StepsEditor.tsx`, `GlobalSearch.tsx`, `RunDetail.tsx`, `RunList.tsx`, `MilestoneList.tsx`, `MilestoneDetail.tsx`, `SuiteTree.tsx`, `SuiteDetail.tsx`, `WorkflowList.tsx`, `ProgressBar.tsx`.

Each task below: a start point that is never the answer, an observable success condition, and preconditions.

---

## Task 1 — Create a test case with steps

**Start point:** Shell opened on the Cases module (centre pane CaseList), project `checkout.json` selected, suite `smoke.checkout.json` visible in the left tree. The participant has NOT yet navigated anywhere — they must find the create entry point themselves.

**Task brief (as given to the persona):** "You need to add a new test case for the catalog search feature, with at least one step (an action and an expected result)."

**Observable success condition:** A new case appears in the centre CaseList with the participant's chosen ID/title, AND the right-pane detail shows at least one step with a non-empty action and expected result (Steps tab). The case is also visible as a leaf under a suite in the left tree or under the pinned project node.

**Preconditions:**

- Project `checkout.json` loaded; suites `smoke.checkout.json`, `regression.checkout.json`, `portable.checkout.json` present in tree.
- Case IDs in use: `TC-CART-1`, `TC-CATALOG-1`, `TC-LOGIN-1`, `TC-LOGIN-2`, `TC-SEARCH-1`, `TC-ORDERS-1`, `TC-PROJECT-1`, `TC-MOVE-1`. Participant must pick a fresh ID (e.g. `TC-SEARCH-2`).
- No pre-existing case with that ID (avoid duplicate-ID error path).

**Grounding notes (not shown to participant):** Creation happens via `+ New Case` in CaseList opening CaseForm (ID/title/expected/description/preconditions/priority/severity/tags). **Steps are NOT part of the creation form** — after creation, steps are added one-at-a-time in the right-pane Steps tab via `StepsEditor.tsx`, each save PUTting the whole array (multiple dialogs). This is deliberately discoverable friction; the script does not lead the participant to it.

---

## Task 2 — Find a test case by its tag

**Start point:** Shell on the Cases module, project `checkout.json`. Participant has not been told where tags live or which UI supports tag queries.

**Task brief:** "Find all test cases tagged `auth` in project `checkout.json`."

**Observable success condition:** Participant identifies `TC-LOGIN-1` and `TC-LOGIN-2` (the only cases with the `auth` tag in fixtures) via any in-app mechanism, and states which cases they found. Success = correct identification, regardless of route taken.

**Preconditions:**

- Fixtures loaded: `TC-LOGIN-1` and `TC-LOGIN-2` carry tag `auth` (per `e2e/fixtures.json`).
- Other tags present in fixtures (e.g. `smoke` on some cases) so `auth` is a discriminating query.

**Grounding notes:** Known gap to probe, not to hint at: CaseList search filters on `testCaseId` + `title` only; `GlobalSearch` matches name/id only; `SuiteTree` filter matches suite names only. Tag-based case discovery has no first-class path in the fixtures-verified UI; WorkflowList does search tags but only for workflows, not cases. The script lets the participant try every plausible route (centre search, global search, tree filter, opening cases and reading the tag field) and records where they get stuck.

---

## Task 3 — Record a run result

**Start point:** Shell on the Runs module (centre RunList), project `checkout.json`. Participant does not know which run to open.

**Task brief:** "Record a Passed result for case `TC-ORDERS-1` in the in-progress run."

**Observable success condition:** The run detail shows `TC-ORDERS-1` with status Passed after saving, and the run's summary/counters reflect the recorded result. (Per fixtures, `wip.json` is the run with empty results and `TC-ORDERS-1` pending; `nightly.json` is the "real" run with existing results.)

**Preconditions:**

- Runs `nightly.json` (has results for TC-LOGIN-1 Passed, TC-LOGIN-2 Failed + 3 defect links, TC-PROJECT-1 Blocked, TC-CART-1 Retest) and `wip.json` (empty results, TC-ORDERS-1 pending) exist.
- Participant must locate `wip.json` themselves from the RunList.

**Grounding notes:** Path: RunList → open run → Cases tab → result row → inline status `NativeSelect` or "Record result"/"Edit result" dialog. `RunDetail.tsx` fetches defect links from `/test_runs/{runId}/results/{caseId}/defects` and has advance-to-next-pending behavior after recording. Script probes: can they identify the right run, find the right case row, and know whether inline select or dialog is the "real" path.

---

## Task 4 — Read a milestone's progress

**Start point:** Shell on the Milestones module (centre MilestoneList), project `checkout.json`. Participant is not told which milestone to open or where progress lives.

**Task brief:** "Report how far along milestone v1.0 is — what fraction of its cases have passed, and roughly how many cases it covers."

**Observable success condition:** Participant correctly states the progress figure for `v1.0.json` — fixture value is 20% with counts (5 total cases, 1 passed, 1 failed, 1 blocked, 1 retest, 1 untested) — read from either the MilestoneList row ProgressBar or the MilestoneDetail Progress field (`ProgressBar progress withCounts`, label "Progress (N cases)").

**Preconditions:**

- Milestones `v1.0.json` (20%, 5 cases) and `v2.0.json` (40%) present.
- Both projects' milestones visible per fixture setup.

**Grounding notes:** Two possible read paths (list row bar vs detail field). MilestoneDetail shows linked suites/runs as raw storage keys (e.g. `nightly.json`) — probe whether the participant can interpret that. MilestoneList search covers id/name only. Script records which path they take, whether the count semantics ("Progress (N cases)") confuse them, and whether raw keys cause doubt.

---

## Task 5 — Export a suite

**Start point:** Shell on the Cases module, project `checkout.json`, with suite `smoke.checkout.json` selected/visible in the tree. Participant is not told where export lives.

**Task brief:** "Export the `smoke.checkout.json` suite so it can be shared with another project."

**Observable success condition:** Participant obtains a file intended to represent the suite (or states clearly what they got and what they intended). For scoring purposes: success = a downloaded file whose content matches the participant's expectation of "the suite"; partial = they export something adjacent (e.g. visible case rows) and can explain the mismatch.

**Preconditions:**

- Suites `smoke.checkout.json`, `smoke.payments.json`, `regression.checkout.json`, `portable.checkout.json` in fixtures.
- Note: `portable.checkout.json` returns a 409 conflict when fetched directly by id in fixtures (used by two projects); `SuiteDetail.tsx` fetches via `/test_suites/{id}`. Avoid steering the participant into the portable suite; use `smoke.checkout.json`.

**Grounding notes:** Known gap to probe: there is **no export feature in `SuiteDetail.tsx`**. Export exists only in `CaseList.tsx` — the Export button dumps the currently _visible_ (filtered) case rows to `${projectId}-cases.json` via Blob download. This is a scope mismatch (cases, not the suite document). The script deliberately does not say "use the Export button" — it lets the participant hunt for a suite export and record what they find and what they download.

---

## Cross-cutting script rules

1. Start point is always a neutral pane; never pre-select the answer.
2. The facilitator gives the brief verbatim and then stays silent except for clarifying the _task_, never the _UI_.
3. Any route the participant takes is recorded, including dead ends (e.g. searching tags in the centre search box, clicking Export hoping for a suite document).
4. Time is measured from brief-delivery to stated success condition (or to abandonment after 5 minutes, recorded as failure-to-complete with the point of abandonment).
5. No leading questions. If a participant asks "is there a tag filter?", the answer is "the task says find cases by tag — do whatever you think works."
