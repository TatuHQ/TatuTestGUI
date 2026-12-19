# Browser & visual test suite (#123, #246)

Two lanes share one harness: the production bundle served by
`scripts/e2e-static.mjs`, in front of the recorded fixture API
(`scripts/e2e-api.mjs` + `e2e/fixtures.json`). Nothing here touches a
database, a network, or a second container.

## The lanes

| Project      | Specs               | What it proves                                                                          |
| ------------ | ------------------- | --------------------------------------------------------------------------------------- |
| `functional` | `journey-*.spec.ts` | The user journeys: create, record, import, filter, export. Mutates the fixture stores.  |
| `visual`     | `visual.spec.ts`    | Every module, tab and dialog in both themes matches the committed baselines. Read-only. |

`visual` depends on `functional`, so the journeys' store mutations always
finish before a screenshot reads the same stores — and every visual test
re-clones the two mutable stores (`project: checkout.json`,
`run: nightly.json`) in `beforeEach`, so the lane reads pristine fixtures
whatever order the projects ran in.

Run one lane:

```sh
npm run test:e2e        # both lanes (build + playwright test)
npm run test:visual     # visual lane only (build + --project=visual)
```

## Visual baselines

Baselines live in `test-baselines/` at the repository root — outside the
source tree, never next to `src/`. One PNG per state, named
`<module>-<state>-<theme>.png` (e.g. `run-import-dark.png`); 18 states per
theme, 36 baselines total.

### Capture matrix (per theme)

| Shot name                          | State captured                                |
| ---------------------------------- | --------------------------------------------- |
| `dashboard-{theme}`                | Dashboard, no project selected                |
| `cases-list-{theme}`               | Test Cases module, list                       |
| `case-detail-{theme}`              | TC-PROJECT-1 detail, Details tab (default)    |
| `case-detail-steps-{theme}`        | TC-PROJECT-1, Steps tab                       |
| `case-detail-attachments-{theme}`  | TC-PROJECT-1, Attachments tab                 |
| `case-detail-history-{theme}`      | TC-PROJECT-1, History tab (2 versions)        |
| `case-edit-dialog-{theme}`         | Edit case dialog (opened, never saved)        |
| `runs-list-{theme}`                | Test Runs module, list                        |
| `run-detail-{theme}`               | nightly detail, Cases tab, "Results (4)"      |
| `run-import-{theme}`               | nightly detail, Import tab                    |
| `run-record-result-dialog-{theme}` | Record result dialog on wip (Untested row)    |
| `milestones-list-{theme}`          | Milestones module, list                       |
| `milestone-detail-{theme}`         | v1.0 detail                                   |
| `workflows-list-{theme}`           | Workflows module, list                        |
| `workflow-detail-{theme}`          | wf-order-flow ("Order flow") detail           |
| `configurations-list-{theme}`      | Configurations module, list                   |
| `configuration-detail-{theme}`     | chrome-linux detail                           |
| `reports-{theme}`                  | Reports module, default "Every project" scope |

### Determinism

A baseline must mean the same pixels on every machine and every run:

- **Context pinned** in `playwright.config.ts` (visual project): locale
  `en-US`, timezone `UTC`, colour scheme `light`, reduced motion.
  `formatTimestamp` uses `toLocaleString(undefined)`, so locale and
  timezone would otherwise drift with the host.
- **Theme keyed off `data-theme`** on `<html>`, which styles.css's dark
  tokens read. ShellV3 mounts no theme toggle today, so the harness writes
  the same attribute `ThemeToggle` writes — before first paint, so there is
  no flash and no transition to race. Light needs no attribute (the tokens'
  default); dark sets it. When the toggle lands in the shell, swapping the
  harness for the real click is a one-line change — helpers' `setTheme`
  already drives it condition-based (no hard sleep).
- **Clock frozen** to `2026-01-02T03:04:05Z` via `page.addInitScript` in
  the spec: `Date.now()` and `new Date()` return the frozen instant;
  parsed dates stay real.
- **Motion off**: transitions and animations disabled by an injected
  stylesheet, so a screenshot never catches a theme fade mid-flight.
- **Fonts awaited** (`document.fonts.ready`) before every shot.
- **Fixture-only data**: every number on screen comes from
  `e2e/fixtures.json`; no seeded live state, no random ids.
- **Lenient diff start**: `maxDiffPixelRatio: 0.02`. Tighten it once the
  suite has proven stable across machines.

### Updating baselines — reviewed, never automatic

Baselines change only through an explicit human step. CI never passes
`--update-snapshots`; in CI a pixel diff is a failure, not an auto-accept.

1. Run the update: `npm run visual:update` (rebuilds, then regenerates every
   baseline in place).
2. Review the change as a diff, state by state: `git diff -- test-baselines`
   (or open the PNGs; a state whose diff is an intended redesign will show
   the old and new side by side in the PR).
3. Commit the reviewed baselines explicitly — the commit message should say
   which states changed and why (e.g. "visual: dark theme redesign of the
   run detail panel").
4. Push. The next CI run compares against what you just committed.

A diff you cannot explain is a regression, not a baseline to refresh.

### Failure artifacts

On a mismatch, Playwright writes the evidence into `test-results/`
(gitignored): `<name>-expected.png`, `<name>-actual.png` and
`<name>-diff.png`, plus the trace (`trace.zip`) when it is retained.
`npx playwright show-trace test-results/<...>/trace.zip` replays the steps.
The CI job `visual-baselines.yml` uploads `test-results/` as an artifact on
failure, so a red run is debuggable from the artifacts alone.

## Fixture additions behind the visual lane (#246)

The recorded map predates some of the states above; these keys were added so
every module resolves without a 404:

- `/projects/checkout.json/workflows` + `/workflows/wf-order-flow.json` —
  the Workflows module had no fixtures at all.
- `/test_runs/wip.json` (+ its empty defect list) — a run whose only row is
  Untested, so the Record-result dialog has a subject; nightly's rows all
  carry results. It is not in the fixture API's mutable `RUN_IDS`, so it is
  served read-only and never reset.
- `/projects/checkout.json/test_runs` — `wip.json` appended to the list.
- `/test_cases/TC-PROJECT-1/history` — the History tab had no fixture.
- `/reports/last-results` (bare) — the default "Every project" scope
  addresses it; the map only carried the `?projectId=` variants.

These are additions only: no existing fixture changed shape, and the
journeys never visit workflows or reports, so their assertions are
unaffected.
