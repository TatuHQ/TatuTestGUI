# Scripted Persona Walkthroughs — Issue #231

**Method statement (read this first):** This is a _scripted walkthrough_, not live usability testing. No real participants were recruited. Five fictional personas were written, and each was walked through the five task scripts in `task-scripts.md` step by step against the actual component behavior in the codebase (`CaseList.tsx`, `CaseForm.tsx`, `StepsEditor.tsx`, `CaseDetail.tsx`, `GlobalSearch.tsx`, `RunDetail.tsx`, `MilestoneDetail.tsx`, `SuiteDetail.tsx`, etc.). Rational and emotional states are inferred from what the UI actually offers; times are simulated estimates grounded in the number of interactions each path requires. Quotes are simulated verbatims written to reflect the persona's voice, not recordings.

All fixture data referenced is from `e2e/fixtures.json`. Personas are fictional; no participant data, credentials, or customer content appear.

---

## Personas

| #   | Name              | Role                   | One-line motivation                                                                       |
| --- | ----------------- | ---------------------- | ----------------------------------------------------------------------------------------- |
| P1  | **Dana Reyes**    | QA engineer, mid-level | Wants to add catalog-search coverage fast and hand it to a colleague for review.          |
| P2  | **Priya Nair**    | Test lead              | Needs to pull every auth-related case before a release gate and trusts tags for that.     |
| P3  | **Marcus Webb**   | Nightly-run operator   | Records results during a smoke-run window without breaking anyone's data.                 |
| P4  | **Sofia Almeida** | PM / stakeholder       | Only wants the headline progress number for milestone v1.0 to paste into a status update. |
| P5  | **Tomasz Kowal**  | Integration engineer   | Wants to hand `smoke.checkout.json` to another project team as a portable file.           |

---

## P1 — Dana Reyes (QA engineer)

**Motivation:** add catalog-search coverage fast and hand it to a colleague for review.

### Task 1 — Create a test case with steps

**Steps & state:**

1. Dana opens the app; shell lands on Cases, centre pane shows CaseList with existing cases (`TC-CART-1`, `TC-CATALOG-1`, …). _Rational: orient on the list. Emotional: neutral, mildly busy — she's in a hurry._
2. She scans the centre pane for a create control and finds `+ New Case`. _Rational: this is the obvious entry point. Emotional: relief._
3. CaseForm dialog opens (ID/title/expected/description/preconditions/priority/severity/tags). She fills ID `TC-SEARCH-2`, title "Catalog search returns matching products", expected result, tags `smoke, catalog`. _Rational: form fields map to what she expects. Emotional: fine._
4. She submits. The case appears in the list. _Rational: created. Emotional: satisfied — but she now realizes the form had **no steps field**. "Wait, where do the steps go?"_
5. She clicks the new case in the centre list; right-pane detail opens on the Details tab (Details/Steps/Attachments/History). She clicks the **Steps** tab. _Rational: steps must live here. Emotional: mild uncertainty — she had to discover this herself; no prompt or hint points her there after creation._
6. In StepsEditor she clicks "add step", fills action + expected result, saves. The editor PUTs the whole array; a confirmation/refresh cycle runs. She repeats for a second step. _Rational: workable but tedious — one dialog per step, whole-array saves. Emotional: friction rising; "this should be one form, not two dialogs per step."_
7. She verifies: case in list, Steps tab shows 2 steps. _Rational: success condition met. Emotional: done, but annoyed at the two-pane travel (create in centre → verify/steps in right)._

**Simulated time-on-task:** ~4–5 min (creation ~1.5 min; step discovery ~1 min; two step dialogs ~2 min).
**Error points:** (a) looks for a steps field inside CaseForm — finds none; (b) after creating, no guidance that steps must be added in the right pane; (c) per-step whole-array saves feel fragile ("what if I close mid-way?").
**Verbatim:** "Why am I creating the case first and _then_ adding steps in a different pane? I wanted one form." / "Two dialogs for two steps — that's four clicks of save."

### Task 2 — Find cases by tag

Dana is not the primary actor for this task but observes Priya's struggle (see P2). She notes the centre search box accepts only ID/title and decides not to rely on it for tags. _Emotional: resigned — "the search doesn't do tags, fine, I'll open cases."_

### Task 3 — Record a run result

Dana opens `wip.json` from RunList, finds `TC-ORDERS-1` pending, uses the inline status select to mark Passed, then notices the "Record result" dialog also exists and wonders which is canonical. _Rational: both paths work; slight doubt about which the team "should" use. Emotional: minor confusion, no blocker._ **Time:** ~2 min. **Verbatim:** "Inline dropdown and a dialog — which one is the real way?"

### Task 4 — Read milestone progress

Dana glances at MilestoneList rows: each has a ProgressBar but the list view shows limited count context; she opens `v1.0.json` detail to read "Progress (5 cases)" with the 20% figure. _Rational: fine once she knows where to look. Emotional: neutral._ **Time:** ~1.5 min. **Verbatim:** "The bar tells me 'about a fifth' but I needed the number — the detail page had it."

### Task 5 — Export a suite

Dana tries SuiteDetail for `smoke.checkout.json` expecting an export control; finds none. She goes back to CaseList, filters to the suite, and presses Export, downloading `checkout-cases.json`. _Rational: "this is cases, not the suite document — close enough for review?" Emotional: mild mismatch, unresolved._ **Time:** ~3 min including the dead end. **Verbatim:** "I wanted the suite file; I got a dump of the cases I could see. Different thing."

---

## P2 — Priya Nair (Test lead)

**Motivation:** pull every auth-related case before a release gate; trusts tags.

### Task 2 — Find a test case by its tag (primary)

**Steps & state:**

1. Priya opens Cases, project `checkout.json`. She types `auth` into the centre search box. _Rational: search should match tags — that's the standard mental model. Emotional: confident._
2. Search returns nothing for `auth` (CaseList filters on testCaseId + title only). _Rational: surprise; she tries `TC-LOGIN` guessing the tag maps to login cases — finds `TC-LOGIN-1`, `TC-LOGIN-2` by luck of ID naming, not by tag._ Emotional: "this is a guess, not a tag search."
3. She tries GlobalSearch with `auth`. _Rational: global search might cover tags — it doesn't (name/id only)._ Emotional: frustration building.
4. She tries the SuiteTree filter with `auth`. _Rational: tree filter might match tags — it matches suite names only._ Emotional: "nothing in this shell filters by tag."
5. She opens `TC-LOGIN-1` and `TC-LOGIN-2` one by one, reading the tags field in CaseDetail → Details to confirm the `auth` tag. _Rational: manual verification is the only working route. Emotional: tedious; she can't be sure she hasn't missed a case elsewhere._
6. She reports: found 2 cases, but only by opening candidates; no reliable "all cases with tag=auth" query exists. _Success condition technically met (correct IDs), but the route was discovery-by-luck + manual inspection._ Emotional: distrust — "I can't prove this list is complete."

**Simulated time-on-task:** ~6–7 min, with a dead-end phase (~3 min) before settling on manual inspection.
**Error points:** (a) centre search silently ignores tags; (b) GlobalSearch ignores tags; (c) tree filter ignores tags; (d) completeness cannot be verified — she may have missed a tagged case under another suite or project.
**Verbatim:** "I typed 'auth' three different places and nothing matched it. I ended up opening every login-looking case by hand." / "How do I _know_ there isn't an auth case hiding in another suite?"

### Task 1 — Create a test case with steps

Priya creates `TC-AUTH-3` with tags `auth, smoke`. Same as Dana: no steps in the creation form, steps discovered in the right pane. She notes the tags field _is_ in the creation form (good), which raises her expectation that tags are first-class — reinforcing the Task-2 gap. _Time:_ ~4 min. _Verbatim:_ "It lets me tag a case at creation but never lets me search by that tag."

### Task 3 — Record a run result

Priya records Passed for `TC-ORDERS-1` in `wip.json` via the inline select. _Time:_ ~2 min. _Emotional:_ fine. _Verbatim:_ "The inline dropdown worked; I didn't even need the dialog."

### Task 4 — Read milestone progress

She reads `v1.0.json`: opens detail, sees "Progress (5 cases)" and 20%. She also notices linked suites/runs shown as raw keys (`nightly.json`, `smoke.checkout.json`) and wonders if those are file names or IDs. _Rational: minor interpretive doubt. Emotional: neutral-to-slightly-annoyed._ **Time:** ~2 min. _Verbatim:_ "'nightly.json' — is that a file? A run name? I don't know what I'm looking at."*

### Task 5 — Export a suite

Priya (as the person who'd hand suites to other teams) hunts SuiteDetail for export; none. Falls back to CaseList Export → `checkout-cases.json`. _Emotional:_ unhappy — "a cases dump is not a suite." **Time:** ~3 min. _Verbatim:_ "Export gave me rows of cases, not the suite. If I hand this to another team they'll ask what the structure is."

---

## P3 — Marcus Webb (Nightly-run operator)

**Motivation:** record results during the smoke-run window without breaking anyone's data.

### Task 3 — Record a run result (primary)

**Steps & state:**

1. Marcus opens Runs; RunList shows `nightly.json` and `wip.json`. He needs the in-progress run — he infers `wip.json` is the working run from the name. _Rational: name-based guess. Emotional: cautious — he doesn't want to touch `nightly.json`._
2. Opens `wip.json`; Cases tab shows results table with `TC-ORDERS-1` pending. _Rational: right run, right case. Emotional: relieved._
3. He sees both an inline status `NativeSelect` per row and a "Record result" dialog. He hesitates: which one is authoritative? He uses the inline select (faster). _Rational: both plausible; he picks the quicker. Emotional: mild uncertainty about data integrity — "does the inline one save the same way as the dialog?"_
4. After saving, the row shows Passed and the run advances to the next pending case (advance-to-next-pending behavior). _Rational: unexpected auto-advance — he didn't ask for it. Emotional: slight alarm; "did it just move me somewhere I didn't choose?"_
5. He checks defect-link behavior isn't triggered (no defects on this case). _Emotional: fine._

**Simulated time-on-task:** ~3 min (including the hesitate-and-verify phase).
**Error points:** (a) two competing result-entry affordances (inline select vs dialog) create doubt about which is canonical; (b) advance-to-next-pending can feel like the UI moved without consent; (c) he can't easily tell which run is "in progress" vs completed — no status label forces the name guess.
**Verbatim:** "There's a dropdown AND a dialog for the same thing. I picked the dropdown, but I'm not sure that's the official way." / "It jumped to the next pending case — I didn't ask it to."

### Task 1 — Create a test case with steps

Marcus creates `TC-ORDERS-2` for order-edge coverage. Same steps friction as Dana/Priya. _Time:_ ~4 min. _Verbatim:_ "I'll add the case now and the steps later — but 'later' means a different pane I have to find."

### Task 2 — Find cases by tag

Marcus doesn't need tags for his task; he notes the centre search ignores tags but doesn't care. _Emotional:_ neutral.

### Task 4 — Read milestone progress

He reads `v1.0.json` progress (20%, 5 cases) from the detail pane. _Time:_ ~1.5 min. _Verbatim:_ "Fine — 20 percent of five cases. The raw 'nightly.json' link under it confused me a little."

### Task 5 — Export a suite

Marcus is not the export actor but witnesses Tomaszy's mismatch. _Emotional:_ neutral.

---

## P4 — Sofia Almeida (PM / stakeholder)

**Motivation:** get the headline progress number for milestone v1.0 for a status update.

### Task 4 — Read a milestone's progress (primary)

**Steps & state:**

1. Sofia opens Milestones; MilestoneList shows `v1.0.json` and `v2.0.json` rows, each with a ProgressBar. _Rational: the bar is the progress signal. Emotional: optimistic._
2. She reads the bar on the `v1.0.json` row but the list row doesn't clearly state the percentage or case count — she can only estimate "about a fifth." _Rational: bar alone is insufficient for a precise number. Emotional: slight friction — "I need the number, not a picture."_
3. She opens `v1.0.json` detail; right pane shows the Progress field with `ProgressBar progress withCounts` and label "Progress (5 cases)" at 20%. _Rational: here's the number and the denominator. Emotional: satisfied._
4. She reports: 20%, 5 cases, 1 passed / 1 failed / 1 blocked / 1 retest / 1 untested. _Success condition met._ Emotional: done.

**Simulated time-on-task:** ~2 min (list-bar estimate ~1 min, then detail read ~1 min).
**Error points:** (a) MilestoneList row bar lacks an explicit percentage/count, forcing a detour to the detail pane; (b) the "Progress (N cases)" label's semantics (is N total or remaining?) require a beat of interpretation; (c) linked suites/runs as raw storage keys add noise she doesn't need.
**Verbatim:** "The little bar said 'some' — I had to open the milestone to get the actual number. Why can't the list just say 20%?"

### Task 1 — Create a test case with steps

Sofia doesn't create cases; she observes and notes the two-pane travel and step-dialog friction as a reviewer. _Emotional:_ neutral.

### Task 2 / 3 / 5

Sofia is not the primary actor; she watches Priya's tag struggle and Tomaszy's export mismatch and flags both as things she'd hit as a stakeholder who reuses artifacts. _Emotional:_ concerned about completeness (Task 2) and portability (Task 5).

---

## P5 — Tomasz Kowal (Integration engineer)

**Motivation:** hand `smoke.checkout.json` to another project team as a portable file.

### Task 5 — Export a suite (primary)

**Steps & state:**

1. Tomasz selects `smoke.checkout.json` in SuiteTree; SuiteDetail opens in the right pane. _Rational: suite detail is where suite-level actions should live. Emotional: expecting an export/share control._
2. He scans SuiteDetail for export/import/share — **none exists**. _Rational: dead end. Emotional: "the suite page has no way to get the suite out."_
3. He tries GlobalSearch for "export" — no suite export surfaced. _Rational: probing. Emotional: confirming the dead end._
4. He falls back to CaseList: filters to the suite's cases, presses Export, downloads `checkout-cases.json`. _Rational: "this is the closest thing to an export." Emotional: mismatch — the file is a dump of visible case rows named after the **project**, not the suite._
5. He inspects the downloaded file: it contains case rows, not the suite document/structure. _Rational: "this is not what I asked for; it loses suite identity, ordering, and any suite-level metadata." Emotional: unresolved — he can't hand this to the other team as "the suite."_

**Simulated time-on-task:** ~4 min (dead-end hunt ~2.5 min, fallback export ~1.5 min).
**Error points:** (a) no export affordance anywhere in SuiteDetail; (b) the only Export is CaseList's, which exports _visible filtered case rows_ to `${projectId}-cases.json` — scope and naming mismatch (cases ≠ suite; project-named ≠ suite-named); (c) the export silently depends on whatever filter is currently applied, so the same button can produce different content — a data-trust risk; (d) `portable.checkout.json` (the fixture literally named "portable") 409s when fetched by id, so even the "portable" suite can't be reliably opened in SuiteDetail.
**Verbatim:** "I clicked export expecting the suite. I got a pile of cases named after the project. That's not the suite — the other team needs the structure." / "The button exports whatever rows are visible right now? That's dangerous — I could export half a suite by accident."

### Task 1 — Create a test case with steps

Tomasz creates `TC-PORT-1` and notes the step-dialog friction. _Time:_ ~4 min. _Verbatim:_ "Same as before — case first, steps in another pane."

### Task 2 / 3 / 4

Tomasz is not primary; he notes the tag-search gap and the run-result dual affordance as secondary observations. _Emotional:_ neutral.

---

## Cross-persona synthesis (feeds `findings.md`)

- **Tag discovery has no first-class path** (P2 primary; observed by P1/P4/P5): centre search, GlobalSearch, and tree filter all ignore tags; only WorkflowList searches tags (workflows, not cases). Completeness cannot be verified.
- **Steps are severed from case creation** (P1/P2/P3/P5): creation form has no steps; steps require right-pane discovery and one-dialog-per-step whole-array saves.
- **Suite export does not exist; the only Export is a scoped case dump** (P5 primary; P1/P2 observe): SuiteDetail has no export; CaseList Export dumps visible rows to a project-named file — scope/naming/filter-dependence mismatch.
- **Milestone progress is split across panes and lacks an explicit number in the list** (P4 primary): list bar without percentage forces a detour; detail label semantics need interpretation; raw storage keys add noise.
- **Run result has two competing affordances + unexpected auto-advance** (P3 primary): inline select vs dialog canonicality doubt; advance-to-next-pending feels unconsented; no run-status label forces name-based run identification.
