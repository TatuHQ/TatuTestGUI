# Findings — Task-Based Usability Review (Issue #231)

Source: scripted persona walkthroughs (`walkthroughs.md`) against task scripts (`task-scripts.md`), grounded in actual component behavior. Fixture data only. This is a **review, not a redesign** — recommendations describe direction, not final UI.

Severity scale (by **user impact**, not ease of fix):

- **P1** — blocks the task, loses data, or causes severe confidence loss.
- **P2** — real friction: task completes but slowly, with doubt, or via a workaround.
- **P3** — polish / minor annoyance.

Every P1 and P2 below carries a disposition: **follow-up ticket** (to be filed by the orchestrator) or **written dismissal** (with rationale). P3 items are listed for the backlog; no disposition required.

---

## P1 findings

### F-01 — No way to find test cases by tag (Task 2)

- **Severity:** P1 (blocks the task; severe confidence loss).
- **Tasks affected:** Task 2 (primary); observed in Tasks 1/4/5 as a trust issue.
- **Concrete pain:** The task "find all cases tagged `auth`" has no first-class path. CaseList search filters on `testCaseId` + `title` only (`CaseList.tsx`); `GlobalSearch.tsx` matches name/id only; `SuiteTree.tsx` filter matches suite names only. The only tag search in the app is `WorkflowList.tsx` (line ~156), which searches **workflows**, not cases. Priya had to guess from ID naming (`TC-LOGIN-*`) and then open cases one by one to read the tags field — she cannot verify completeness ("how do I know there isn't an auth case hiding in another suite?").
- **Evidence:** P2 walkthrough steps 1–5 (typed `auth` in centre search, GlobalSearch, tree filter — all dead ends; manual inspection as fallback). Verbatim: "I typed 'auth' three different places and nothing matched it… How do I _know_ there isn't an auth case hiding in another suite?" Grounded in: `CaseList.tsx` search predicate (ID+title only), `GlobalSearch.tsx` (name/id only), `SuiteTree.tsx` (suite-name filter), `WorkflowList.tsx:156` (tag search exists only for workflows).
- **Recommendation:** Add tag-aware filtering to case discovery — either extend CaseList search to match tags, add a tag filter chip/facet in the centre pane, or surface tags in GlobalSearch results for cases. Ensure the result set is provably complete for a given tag.
- **Disposition:** **Follow-up ticket** — "Add tag-based filtering for test cases (CaseList / GlobalSearch)."

### F-02 — Suite export does not exist; the only Export is a scoped case dump (Task 5)

- **Severity:** P1 (blocks the task; data-trust risk).
- **Tasks affected:** Task 5 (primary); observed by P1/P2/P4.
- **Concrete pain:** There is **no export feature in `SuiteDetail.tsx`**. The only Export lives in `CaseList.tsx` and dumps the _currently visible_ (filtered) case rows to `${projectId}-cases.json` via Blob download. Tomasz wanted the suite document to hand to another team; he got a project-named dump of whatever rows were visible. Two compounding problems: (a) scope mismatch — cases ≠ suite (loses suite identity, ordering, suite-level metadata); (b) filter dependence — the same button exports different content depending on the active filter, so a user can accidentally export half a suite and not know it. Additionally, the fixture literally named `portable.checkout.json` 409s when fetched by id (`SuiteDetail.tsx` uses `/test_suites/{id}`), so even the "portable" suite can't be reliably opened.
- **Evidence:** P5 walkthrough steps 1–5 (scanned SuiteDetail for export — none; GlobalSearch "export" — nothing; fell back to CaseList Export; inspected file and found case rows, not the suite). Verbatim: "I clicked export expecting the suite. I got a pile of cases named after the project… The button exports whatever rows are visible right now? That's dangerous." Grounded in: `SuiteDetail.tsx` (no export control), `CaseList.tsx` Export (visible rows → `${projectId}-cases.json`), fixtures (`portable.checkout.json` 409 on direct id fetch).
- **Recommendation:** Provide a true suite export (suite document with structure/metadata) reachable from SuiteDetail, and make any case-level export explicit about scope (which rows, which filter) rather than silently exporting "whatever is visible."
- **Disposition:** **Follow-up ticket** — "Add real suite export from SuiteDetail; clarify scope of case-row export."

---

## P2 findings

### F-03 — Steps are severed from case creation (Task 1)

- **Severity:** P2 (real friction; task completes but via discovery and tedium).
- **Tasks affected:** Task 1 (primary); noted by P1/P2/P3/P5.
- **Concrete pain:** `CaseForm.tsx` (the `+ New Case` dialog) has **no steps field** — fields are ID/title/expected/description/preconditions/priority/severity/tags. Steps must be added _after_ creation, discovered in the right-pane Steps tab via `StepsEditor.tsx`, one dialog per step, each save PUTting the whole array. Dana: "Why am I creating the case first and _then_ adding steps in a different pane?" Priya: "It lets me tag a case at creation but never lets me search by that tag" (tags are first-class at creation, steps are not). Marcus and Tomasz hit the same friction. The cross-pane travel (create in centre → verify/add steps in right) plus per-step whole-array saves feel fragile ("what if I close mid-way?").
- **Evidence:** P1 walkthrough steps 3–6 (no steps field in CaseForm; discovered Steps tab post-creation; two dialogs for two steps). Verbatim: "Why am I creating the case first and _then_ adding steps in a different pane? I wanted one form." / "Two dialogs for two steps — that's four clicks of save." Grounded in: `CaseForm.tsx` (no steps field), `StepsEditor.tsx` (one-at-a-time, whole-array PUT), `CaseDetail.tsx` (Steps tab).
- **Recommendation:** Allow steps during creation (either inline in the create flow or an immediately-following guided step-entry), and reduce the per-step save ceremony (batch the array, or save-on-close). Keep the right-pane Steps tab as the edit surface.
- **Disposition:** **Follow-up ticket** — "Let users add steps at case creation; reduce per-step save friction."

### F-04 — Milestone progress lacks an explicit number in the list; interpretation costs a detour (Task 4)

- **Severity:** P2 (real friction; task completes but requires a pane detour and label interpretation).
- **Tasks affected:** Task 4 (primary); observed by P1/P3.
- **Concrete pain:** `MilestoneList.tsx` rows show a `ProgressBar` per row but no explicit percentage or case count, so Sofia could only estimate "about a fifth" and had to open `MilestoneDetail.tsx` to read the real figure ("Progress (5 cases)" at 20% via `ProgressBar progress withCounts`). The label's semantics (is N total or remaining?) needs a beat of interpretation. Linked suites/runs render as raw storage keys (`nightly.json`, `smoke.checkout.json`), which readers can't tell are file names, run names, or IDs.
- **Evidence:** P4 walkthrough steps 1–4 (list bar insufficient → detour to detail). Verbatim: "The little bar said 'some' — I had to open the milestone to get the actual number. Why can't the list just say 20%?" P3 (Marcus): "The raw 'nightly.json' link under it confused me a little." Grounded in: `MilestoneList.tsx` (row ProgressBar, no explicit %/count), `MilestoneDetail.tsx` (Progress field + raw storage keys for linked suites/runs), `ProgressBar.tsx`.
- **Recommendation:** Show an explicit percentage (and ideally case counts) on the MilestoneList row so the headline number is readable without opening the detail; clarify the "Progress (N cases)" label; render linked suites/runs with human-readable names instead of raw storage keys.
- **Disposition:** **Follow-up ticket** — "Surface explicit progress %/counts on MilestoneList; humanize linked suite/run labels."

### F-05 — Run result entry has two competing affordances and unconsented auto-advance (Task 3)

- **Severity:** P2 (real friction; doubt about canonical path and unexpected UI movement).
- **Tasks affected:** Task 3 (primary); observed by P1.
- **Concrete pain:** `RunDetail.tsx` offers both an inline status `NativeSelect` per row _and_ a "Record result"/"Edit result" dialog for the same action. Marcus couldn't tell which is authoritative ("does the inline one save the same way as the dialog?"). After recording, the run advances to the next pending case (advance-to-next-pending behavior) without the user asking — felt like the UI moved without consent ("did it just move me somewhere I didn't choose?"). Also, no run-status label forces name-based identification of which run is "in progress" vs completed (`wip.json` inferred from its name).
- **Evidence:** P3 walkthrough steps 3–4 (hesitated between inline select and dialog; surprise at auto-advance). Verbatim: "There's a dropdown AND a dialog for the same thing. I picked the dropdown, but I'm not sure that's the official way." / "It jumped to the next pending case — I didn't ask it to." Grounded in: `RunDetail.tsx` (inline NativeSelect + Record/Edit dialog; advance-to-next-pending in `recordResult`; defect-link fetch from `/test_runs/{runId}/results/{caseId}/defects`), `RunList.tsx` (no explicit run-status column forcing name guesses).
- **Recommendation:** Pick one canonical result-entry path (or make the two explicitly equivalent and label them), make the auto-advance behavior opt-in or clearly announced, and add a run-status indicator so operators don't have to infer "in progress" from the run name.
- **Disposition:** **Follow-up ticket** — "Unify run-result entry affordance; announce/gate auto-advance; add run-status label."

---

## P3 findings (polish / backlog; no disposition required)

### F-06 — Cross-pane travel is the default for most create-verify-edit loops

- **Severity:** P3 (structural polish).
- **Tasks affected:** Tasks 1, 3, 4 (all).
- **Concrete pain:** The shell puts creation in the centre pane and detail/verification in the right pane (420px), so nearly every task requires centre→right travel (create case → verify in detail → add steps in right). Dana and Priya both noted the travel as effort, though not blocking.
- **Evidence:** P1/P2 walkthroughs (repeated centre→right moves). Grounded in: `ShellV3.tsx` layout (suite tree left / list centre / detail right).
- **Recommendation:** Consider bringing post-create confirmation (and step entry) closer to the create action, or a "continue in detail" affordance after creation. Review-level note only.

### F-07 — Raw storage keys shown as user-facing labels

- **Severity:** P3 (polish).
- **Tasks affected:** Task 4 (and any detail view linking entities).
- **Concrete pain:** Linked suites/runs render as storage keys (`nightly.json`, `smoke.checkout.json`) rather than human names; readers can't tell if these are files, names, or IDs.
- **Evidence:** P3/P4 verbatims ("is that a file? A run name?"). Grounded in: `MilestoneDetail.tsx` (raw keys for linked suites/runs).
- **Recommendation:** Resolve storage keys to display names where possible. (Overlaps F-04; keep as polish if F-04's ticket covers it.)

### F-08 — Accessibility not a release gate (context note)

- **Severity:** P3 (product decision, recorded for transparency).
- **Tasks affected:** All (if a11y issues surface).
- **Concrete pain:** Per README/AGENTS.md, accessibility is **not** a release gate in this project. Any a11y barriers found in the shell (focus order across the three panes, dialog focus trapping, screen-reader labels for the inline status select) are treated as P3 unless they block task completion.
- **Evidence:** Project decision (README/AGENTS.md), not a walkthrough observation.
- **Recommendation:** If follow-up work touches the shell, re-check focus management across panes and dialog affordances; do not escalate a11y to P1/P2 given the stated product decision.

---

## Summary table

| ID   | Severity | Task(s) | Title                                              | Disposition             |
| ---- | -------- | ------- | -------------------------------------------------- | ----------------------- |
| F-01 | P1       | 2       | No tag-based case discovery                        | Follow-up ticket        |
| F-02 | P1       | 5       | No suite export; only a scoped case dump           | Follow-up ticket        |
| F-03 | P2       | 1       | Steps severed from case creation                   | Follow-up ticket        |
| F-04 | P2       | 4       | Milestone progress lacks explicit number in list   | Follow-up ticket        |
| F-05 | P2       | 3       | Dual result affordances + unconsented auto-advance | Follow-up ticket        |
| F-06 | P3       | 1,3,4   | Cross-pane travel is the default                   | Backlog                 |
| F-07 | P3       | 4       | Raw storage keys as labels                         | Backlog (overlaps F-04) |
| F-08 | P3       | all     | Accessibility not a release gate (context)         | Noted                   |

No P1/P2 finding is dismissed; all five carry follow-up tickets. Ranked by user impact, not ease of fix.

Follow-up tickets filed: F-01 → #272 · F-02 → #273 · F-03 → #274 · F-04 → #275 · F-05 → #276.
