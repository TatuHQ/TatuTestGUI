# TatuTest GUI

Accessible web interface for [TatuTestAPI](http://192.168.2.252:3000/tatuhq/TatuTestAPI).

## Deployment identifiers (0.2.0)

0.2.0 is a clean-break deployment release: the nginx proxy variable is `TATU_API_URL`, the package
is `tatu-test-gui`, the generated client is `TatuApi`, and the image is
`192.168.2.252:3000/tatuhq/tatutestgui` (or `tatu-test-gui:local` from Compose). Update the proxy variable and
rebuild the container; no stored data is involved.

## Architecture

The GUI is a static single-page application. It holds **no server-side state**, so it scales independently of the API tier — add replicas behind a load balancer without shared storage or sticky sessions.

```text
Browser ──► GUI container (nginx, static assets)
               │
               │ HTTP/JSON
               ▼
          TatuTestAPI
               │
               ▼
        JSON files on a persistent volume
```

Every read and write goes through the documented API. The GUI never reads the storage volume, never talks to a database, and holds no privileged credentials.

## Modules

The shell lays out as a top bar (brand, project switcher, global search, account), an icon nav rail, and three panes — suite tree on the left, the active module's list in the centre, the selected entity's detail on the right.

| Module         | Centre pane                                                                                                                                                                                          | Detail                                                                                                                                                                                                                                                             |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Test cases     | `src/features/cases/CaseList.tsx` — table scoped by the tree node, with search, bulk tag/status operations, JSON export and case creation; the Last Results column reads `GET /reports/last-results` | `CaseDetail.tsx` — inline-editable header plus Details / Steps / Attachments / History tabs; Details shows the case's read-only defect list                                                                                                                        |
| Test runs      | `src/features/runs/RunList.tsx` — status-summary badges with configuration and tag filters                                                                                                           | `RunDetail.tsx` — Cases tab with inline status recording (the record echoes the stored result, painted in place) and the result dialog — where the case's own defect links are fetched from the defects route (TatuTestAPI#460) — and an Import tab for JUnit/JSON |
| Milestones     | `src/features/milestones/MilestoneList.tsx` — five-segment progress bars                                                                                                                             | `MilestoneDetail.tsx` — edit, duplicate, delete, linked suites/runs                                                                                                                                                                                                |
| Workflows      | `src/features/workflows/WorkflowList.tsx` — search over ID, name, step count and tags                                                                                                                | `WorkflowDetail.tsx` — inline-editable header, Details / Steps tabs with immediate-save step editing, duplicate and delete                                                                                                                                         |
| Configurations | `src/features/configurations/ConfigurationList.tsx`                                                                                                                                                  | `ConfigurationDetail.tsx`                                                                                                                                                                                                                                          |
| Reports        | `src/features/reports/ReportsView.tsx` — coverage and summary panels with scope filters                                                                                                              | —                                                                                                                                                                                                                                                                  |

Every list and panel renders the same three non-content states from
`src/components/StateViews.tsx`: `LoadingSkeleton` (a shimmer that respects
`prefers-reduced-motion`), `EmptyState` with its create action where one fits,
and `ErrorState` carrying the API's error code with a retry.

### Storage diagnostics (system administrators)

System administrators find a read-only **Storage diagnostics** panel at the
bottom of the Dashboard (`src/app/StorageDiagnosticsPanel.tsx`, mounted in
`src/app/Dashboard.tsx`). It renders the `GET /diagnostics` probe
(`StorageDiagnostics`) field by field — `storage`, `ready`, `exists`,
`writable`, `lockable` and `lockHeld` as Yes/No, and `lastWriteUnix` as epoch
seconds, or "unknown" when the API reports `null` — with loading and error
states from `StateViews` and no threshold or health judgement of its own. The
panel is hidden entirely for accounts that are not system administrators, and
the probe is not even requested for them.

Where the API addresses an entity by its listing key rather than a document id
— runs, milestones and configurations — every control that selects or labels
one shows the key, because a rename never moves it.

## Accessibility

Accessibility is **not a release gate** in this project (product decision). The former axe/contrast
CI gate and the Playwright accessibility suite were retired. Semantic HTML and keyboard operability
are still preferred where cheap, but builds are not blocked on WCAG conformance.

The Playwright harness (`scripts/e2e-static.mjs`, `scripts/e2e-api.mjs`, `e2e/fixtures.json`) is
retained for functional end-to-end tests (see #243); its accessibility specs were removed.

Quality evidence, recorded rather than gated: the dark-token contrast review is
[docs/accessibility/dark-contrast-review.md](docs/accessibility/dark-contrast-review.md), and the
per-release assistive-technology checklist is
[docs/accessibility/release-evidence-pack.md](docs/accessibility/release-evidence-pack.md).

## Performance budgets

A CI gate (`.forgejo/workflows/perf.yml`, script `scripts/perf-budget.mjs`) fails the run when the
production bundle grows past its budgets or the Lighthouse scores drop below their floors, and
publishes the run's reports (`perf-report/`: Lighthouse JSON + HTML, bundle measurement, summary) as
a workflow artifact with `retention-days: 30` — the DoD floor; the Forgejo server default
(`ARTIFACT_RETENTION_DAYS = 90`) only lengthens it.

| Budget                    | Baseline (issue #245) | Gate      | Gated?                 |
| ------------------------- | --------------------- | --------- | ---------------------- |
| JS raw                    | 817.88 kB             | 899.70 kB | yes                    |
| JS gzip                   | 179.46 kB             | 197.40 kB | yes                    |
| CSS raw                   | 306.83 kB             | 337.50 kB | yes                    |
| CSS gzip                  | 45.31 kB              | 49.80 kB  | yes                    |
| Lighthouse performance    | — (measured 96)       | ≥ 90      | yes                    |
| Lighthouse best-practices | — (measured 100)      | ≥ 95      | yes                    |
| Lighthouse accessibility  | — (measured 98)       | —         | **no — reported only** |

- Bundle budgets are baseline + 10% headroom (not round numbers). The script measures gzip level 9
  (deterministic); the baseline gzip figures are Vite's reporter estimates, and the headroom keeps
  both measurement methods under budget.
- Lighthouse floors sit below the measured minimum of three local runs with margin for CI
  host/browser variance, per `AgentRules/test/performance.md` (thresholds set before running,
  baseline compared over repeat runs). The gate is outside the fast unit suite: it runs in its own
  CI job and via `npm run perf` locally.
- Accessibility is measured and reported but **not gated** — same org decision as the Accessibility
  section above (AGENTS.md, PR #258); the category carries `"enforce": false` in
  `scripts/perf-budgets.json`.

Run it locally after `npm run build`:

```sh
npm run perf    # needs a Chrome/Chromium: system one, CHROME_PATH, or the local Playwright cache
```

CI resolves the browser differently: the ci-base job image ships Firefox ESR only, so the job
installs Debian's Chromium into the job container on every run — self-contained and identical on
both runner hosts (verified against the image locally: Chromium 156, Node 24, scores matching the
dev host). Raising a budget means editing `scripts/perf-budgets.json` with justification in the PR;
the baseline section records where the numbers came from. Making the gate a required merge check is
a branch-protection action (Settings → Branches), not part of the workflow.

## Design tokens

Colour, spacing, radius, type and layout values live in one token layer at the top of `src/styles.css`.
`src/styles.test.ts` enforces that layer: tokens are declared in `:root`, every `var()` reference
resolves to a declared token, no colour literal appears outside `:root`, and the `--color-` spelling is
used. It deliberately does not require every token to be referenced — tokens are the interface for the
component styles landing in the design-system tickets that follow. See
[docs/design-tokens.md](docs/design-tokens.md) before changing a colour.

The live reference is the `/design` route (#232). It renders the whole token layer — colour, spacing,
radius, type, layout — in both themes side by side, shows every shared component state (button variants
including disabled, the empty/loading/error trio, the open dialog, the file drop zone, the progress bar
at two values), and lists the WCAG contrast ratio next to every text pairing the token table enforces,
with a pass/fail verdict against the 4.5:1 ordinary-text bar. It reads the token values out of
`src/styles.css` at runtime — there is no second token source — computes ratios with the same math as
`src/styles.test.ts`, and needs no session, so the design system can be reviewed without signing in.
The real-browser axe run over both themes is pinned by `e2e/design-reference.spec.ts`.

**Dark theme (#197).** The dark token layer (`:root[data-theme="dark"]` in `src/styles.css`) ships
alongside the light one, and both themes' contrast pairings are asserted by the unit tables in
`src/styles.test.ts` and by the browser axe run above. Visual baselines for every module in both
themes are committed under `test-baselines/` (#246 — 54 PNGs, `*-light.png` / `*-dark.png`, e.g.
`dashboard-light.png` and `dashboard-dark.png`); see
[docs/design-tokens.md](docs/design-tokens.md) for the token-by-token dark overrides. **Dark is
reachable from the active shell** (#270): `ShellV3` mounts the theme toggle in its header, and one
click moves both theme layers — the custom `data-theme` tokens and Mantine's own
`data-mantine-color-scheme` palette — persisting the choice under `tatu-theme` and
`mantine-color-scheme-value`.

## Prerequisites

| Requirement   | Version     | Purpose                        |
| ------------- | ----------- | ------------------------------ |
| Node.js       | 26 or newer | Build and test the application |
| npm           | 11 or newer | Dependency management          |
| Docker Engine | 24 or newer | Build and run the container    |

## Local development

```sh
npm ci
npm run dev        # development server on http://localhost:5173
npm test           # unit and accessibility tests
npm run test:e2e   # end-to-end browser suite (functional; see #243)
npm run typecheck  # TypeScript only
npm run lint       # ESLint over source, e2e helpers and scripts
npm run format:check  # Prettier formatting check
npm run build      # production bundle
npm run perf       # performance budget gate (needs build + a Chrome/Chromium)
```

The `checks` CI job enforces both (Lint and Format check steps) on every pull request.

Point the application at an API with `VITE_API_BASE_URL`, read once at build time by `src/api/configure.ts`. When unset it calls `/api`, which nginx proxies to `TATU_API_URL` in the container.

## API client

Calls to the API go through a client generated from a pinned copy of the TatuTestAPI OpenAPI document, so the GUI cannot drift from the contract silently. Build it with `createApiClient()` in `src/api/configure.ts`; nothing else should construct HTTP calls.

```sh
npm run generate:client                # regenerate src/api/generated from api/openapi.json
npm run sync:openapi -- --ref <sha>    # move the pin to another TatuTestAPI revision
```

`src/api/generated/` is committed and never edited by hand — the `client-drift` CI job regenerates it and fails when the committed output is stale. `src/api/client.ts` holds the session around the generated client: the stored token pair, the `apiFetch` wrapper that retries once after a refresh, and the session-expired notification. It does not build requests of its own.

Every action available in the GUI must have an API equivalent, and every API error must be renderable here. When a view needs data the API cannot serve, raise an API issue instead of adding a workaround — the GUI is a display layer and more logic belongs in the API, not less. See [docs/api-client.md](docs/api-client.md).

## Authentication

The login screen exchanges credentials for a bearer token pair via `POST /auth/login`. The access token lives in memory only; the refresh token is stored in `localStorage` and rotated on every refresh, so a refresh token is single-use.

Data requests go through `apiFetch` in `src/api/client.ts`, and the client it hands the caller reads the stored access token once per request — a token stored after the client was built, by a sign-in or by a refresh, is the one the next request carries. A 401 response triggers one refresh-and-retry; concurrent 401s share that one exchange instead of burning the refresh token twice. When the refresh is refused the stored pair is discarded and the app returns to the login screen. Signing out revokes the refresh token with `POST /auth/logout`.

Set `VITE_DEBUG_LOGIN=true` at build time to pre-fill the form and to list the demo accounts below it. The list covers the accounts a seeded TatuTestAPI deployment can sign in as: `admin`, the bootstrap system administrator, and `viewer`, the account the seed grants ownership of `checkout.json` and no grant on `payments.json`. Their default passwords are `demo-admin-password` and `viewer-seed-password`; pass `VITE_DEMO_ADMIN_PASSWORD` and `VITE_DEMO_VIEWER_PASSWORD` when a deployment seeds its own. The seed creates no `owner` or `editor` account, and the API exposes no way to create one, so the GUI cannot offer those logins.

## Container

```sh
docker build --tag tatu-test-gui .
docker run --rm -p 8080:8080 -e TATU_API_URL=http://api:3000 tatu-test-gui
```

The image serves on port `8080` as an unprivileged user. `/healthz` is available for load balancer probes.

## Contribution rules

Repository and agent workflow rules live in [AGENTS.md](AGENTS.md).

### Execute a test run

Select a project, open **Test Runs**, choose a run and select **Execute run**.
The queue combines direct cases with cases in suite snapshots. When both contain
the same ID, the direct copy takes precedence. Choose a case to see its frozen
instructions. **Save & next** records the selected status and opens another
untested or retest case after confirmation. **Skip** moves to the next pending
case without saving. With focus on the status selector or a result button, use
Alt+Enter to save and Alt+N to skip. Selecting another case without
saving discards the current form edits. Use the run detail page to manage
membership, configurations and imports.
Save a result and reopen it to view or link defects.

Use **Start timer** to time the current case. Pause to make a manual correction,
resume to continue from that value, or reset to clear the duration. Saving
pauses the timer, including when a save fails. Switching cases without saving
discards the unsaved time. Reopening a result starts paused at its saved value.

Filter the execution queue by pending, failed or blocked cases. Filtering only
changes the visible list, preserving the current form. Save and Skip continue
through pending cases in the full run. When the project report has a latest
result from a different run, the queue shows its source separately.
Reopening execution in the same browser tab restores the selected case for that
account, project and run. If it has been removed, execution starts at the first
pending case or the first case of a completed run.

### Start a run from a workflow

Open a saved workflow in a project, choose **Start run**, enter a unique name
and select **Create run**. If a case or suite has been removed, replace its
reference on the Steps tab first. The new run opens with a snapshot of the
selected cases. Its source workflow ID remains on the run after deletion.
The confirmation checks project runs for references before deleting the
workflow. Older runs without a source workflow ID cannot be attributed.

### Edit case steps

In a case form or the Steps tab, drag the handle onto another row to move
the step to that position. Move up and Move down work from the keyboard.
Files stay with their step. Duplicate inserts a copy of the action and
expected result immediately below the original, without copying files.
Enter an action for each step or remove unused rows before saving.

### Create several cases in one suite

Select the suite and choose **+ New Case**. Leave **Case ID** blank for an
automatic ID or type a permanent one. **Save and create another** keeps the
destination and focuses a blank title after saving. Use **Create case** to
open the last case or **Cancel** to discard only the current draft. The list
refreshes when you leave the dialog. With no suite selected, new cases go
directly into the project.
