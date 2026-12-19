# Design tokens

Every colour, spacing, radius, type and layout value in the GUI lives in the token layer of
[`src/styles.css`](../src/styles.css). Components reference the tokens through `var(...)` instead
of literals, so the palette can be reviewed and changed in one place. The layer ships in **two
blocks**:

- the **light block** — `:root` at the top of the file — which declares every token;
- the **dark block** — `:root[data-theme="dark"]` near the bottom of the file (#197) — which
  redeclares only the colour tokens, keyed off the `data-theme` attribute on `<html>`.

`src/styles.css` holds the **token layer, the global resets and the utilities**, with landed rules
grouped as:

- the **application-shell layout** — the top bar, the icon nav rail, the three-pane grid and its
  narrow-viewport behaviour;
- the **shared control primitives** — `.btn` with its variants, and the bare `input`/`select`/
  `textarea` box; and
- the **suite tree** — the left pane's hierarchy, its two pinned virtual nodes and the case rows a
  suite expands into; and
- the **module surfaces** — the case list and detail, runs, milestones, configurations, reports and
  the shared state views, styled by the design-phase tickets (#129–#133), and the modernisation
  pass (#180) which re-scaled the radius and shadow tiers, lifted the type floor and added the
  sticky table headers, tabular figures and hover elevation — all through these tokens, never
  literals.

The token names are frozen: later tickets consume them; rescaling a value is a design decision
recorded here, not a silent edit.

## How the dark theme works

Dark is not a second stylesheet — it is a cascade override. `ThemeToggle` writes
`data-theme="dark"` on `<html>` (and mirrors it to localStorage under `tatu-theme`); the
`:root[data-theme="dark"]` block then wins the cascade for every token it redeclares. Rules that
reference `var(--color-…)` keep working untouched: they simply resolve to the dark value.

The dark block redeclares **colour only**. Spacing, typography, radius, layout and transition
tokens are declared once in `:root` and inherited by both themes — a spacing or type rescale is
therefore a one-line change that applies everywhere, in either theme.

What the dark block redeclares (mirroring `src/styles.css` exactly):

| Group             | Tokens redeclared in dark                                                                                                                                                                    | How they differ from light                                                                                                                                     |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Neutrals          | `--color-bg`, `--color-surface`, `--color-surface-hover`, `--color-surface-active`, `--color-border`, `--color-border-light`, `--color-text`, `--color-text-secondary`, `--color-text-muted` | Dark slate surfaces (`#0f172a` … `#475569`) with light text (`#f1f5f9`, `#cbd5e1`). `--color-text-muted` matches `--color-text-secondary` in dark (`#cbd5e1`). |
| Brand             | `--color-primary`, `--color-primary-hover`, `--color-primary-light`, `--color-primary-text`                                                                                                  | `--color-primary` keeps `#2563eb`; the hover lifts to `#60a5fa` and the tint inverts to `#172554` so tinted surfaces read on dark backgrounds.                 |
| Semantic          | `--color-{success,warning,danger,info}` and their `-light` backgrounds                                                                                                                       | Saturated hues sit on deep tinted backgrounds (`#22c55e`/`#14532d`, `#f59e0b`/`#78350f`, `#ef4444`/`#7f1d1d`, `#06b6d4`/`#164e63`) instead of pale tints.      |
| Text on semantics | `--color-text-{success,danger,warning,info}`                                                                                                                                                 | Deepened for dark: `#86efac`, `#fca5a5`, `#fcd34d`, `#67e8f9` — the pairings that paint text on a `*-light` background.                                        |
| Backdrop          | `--color-backdrop`                                                                                                                                                                           | `rgba(0, 0, 0, 0.7)` — heavier than the light `rgba(15, 23, 42, 0.45)`.                                                                                        |
| Shadows           | `--shadow-{rest,raise,sm,md,lg}`                                                                                                                                                             | Same two-tier language, deeper alpha (0.2–0.5): shadows carry depth on dark surfaces where light ones would vanish.                                            |

Below the token block sit three **dark component overrides** (`:root[data-theme="dark"] .topbar__brand`,
`… .suite-tree__node--active`, `… .btn-danger`) that need per-element colours rather than token
swaps. The danger button's dark fill is the one colour literal outside `:root` in the file
(`#b91c1c`); the no-literal scan in `src/styles.test.ts` explicitly strips the dark block and these
overrides before checking, so the literal is allowed there and nowhere else.

## What the suite enforces

[`src/styles.test.ts`](../src/styles.test.ts) parses the stylesheet as text and fails the build when
any of these invariants breaks:

1. **Tokens are declared in `:root`.** The layer cannot be emptied out.
2. **Every `var(...)` reference resolves.** A `var(--x)` with no matching declaration in the
   stylesheet is a dangling custom property and fails the test.
3. **No colour literal outside `:root`.** A hex or `rgb()`/`rgba()` value anywhere else fails the
   test. The scan strips the `:root` block, the dark token block, the dark component overrides and
   comment blocks first (issue citations like `#127` are hex literals to a naive scan). Add a token
   and reference it.
4. **One spelling.** The colour prefix is `--color-`; the legacy `--colour-` spelling is rejected.
5. **The utilities exist.** `.sr-only` and `.truncate` are part of the public surface the components
   rely on.
6. **Contrast pairings hold in both themes** (see below).

Note that the suite does **not** assert that every token is referenced. Tokens are the interface for
rules that land in later tickets, so an unreferenced token is expected state here, not debt.

## Token groups

| Group       | Tokens                                                                                                                                                                                       | Notes                                                                                                                                                                                         |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Neutrals    | `--color-bg`, `--color-surface`, `--color-surface-hover`, `--color-surface-active`, `--color-border`, `--color-border-light`, `--color-text`, `--color-text-secondary`, `--color-text-muted` | Surfaces, dividers and the three text weights; redeclared per theme (see above)                                                                                                               |
| Brand       | `--color-primary`, `--color-primary-hover`, `--color-primary-light`, `--color-primary-text`                                                                                                  | `--color-primary-text` is the label colour on a filled primary control; redeclared per theme                                                                                                  |
| Semantic    | `--color-{success,warning,danger,info}` and their `-light` backgrounds, plus `--color-text-{success,warning,danger,info}`                                                                    | Status and feedback. The API's status and priority vocabularies map onto these rather than getting tokens of their own; redeclared per theme                                                  |
| Spacing     | `--space-1` … `--space-12`                                                                                                                                                                   | 4px base: 4, 8, 12, 16, 20, 24, 32, 40, 48. Shared by both themes                                                                                                                             |
| Typography  | `--font-family`, `--font-size-sm` … `--font-size-2xl`, `--font-weight-{normal,medium,semibold,bold}`, `--line-height-{tight,normal}`                                                         | 12–24px. #180 retired `--font-size-xs` (11px) — the floor is 12px — and date/ID/code cells carry `font-variant-numeric: tabular-nums`                                                         |
| Borders     | `--radius-{sm,md,lg,full}`                                                                                                                                                                   | 6/8/12px + pill (#180 re-scale; formerly 3/6/8). Shared by both themes                                                                                                                        |
| Shadows     | `--shadow-{rest,raise,sm,md,lg}`                                                                                                                                                             | `rest`/`raise` (#180) are the two-tier pair cards use at rest and on hover; the hover lift is a `transform`, so `prefers-reduced-motion` pins it flat. Redeclared per theme with deeper alpha |
| Layout      | `--topbar-height`, `--navrail-width`, `--leftpane-width`, `--rightpane-width`                                                                                                                | The shell geometry shared by the three-pane layout                                                                                                                                            |
| Transitions | `--transition-{fast,normal}`                                                                                                                                                                 |                                                                                                                                                                                               |

## Global resets

Alongside the tokens, the stylesheet owns the resets the whole application depends on: a
`border-box` box-sizing and zero margin/padding reset on `*`, the `body` default type and colours,
`font: inherit` on `button`/`input`/`select`/`textarea`, and a `:focus-visible` outline drawn from
`--color-primary`. A visible focus ring is preferred for usability, though it is no longer a conformance gate.

A `prefers-reduced-motion: reduce` block that collapses animation and transition durations is also
kept here as a global accessibility guarantee.

## Contrast

Accessibility is **not a release gate** in this project (product decision). The Playwright axe
`color-contrast` CI job was retired together with the accessibility suite. What remains is a set of
quality checks on the token layer, run in both themes:

- **Unit (`src/styles.test.ts`)** — computes WCAG ratios straight from the token values and fails
  `npm test` on a broken pairing. For **light**, it reads the `:root` block: every text token
  (`--color-text`, `--color-text-secondary`, `--color-text-muted`) against every surface it is drawn
  on (`--color-bg`, the three surface states, and the four `*-light` tints) must clear 4.5:1, plus a
  fixed grid of semantic badge and control pairings (deepened text on tinted backgrounds, error copy
  on plain surfaces, `--color-primary-text` on `--color-primary`, `--color-primary-hover` on
  `--color-primary-light`, `--color-primary` on `--color-surface`). For **dark**, the same two grids
  run against the values parsed out of `:root[data-theme="dark"]` — the dark control grid omits the
  `--color-primary` on `--color-surface` pairing, which does not hold against the dark surface.
- **Real browser (`e2e/design-reference.spec.ts`)** — opens the `/design` route (#232) with no
  session and runs axe's `color-contrast` rule against the token layer as the browser actually
  paints it, in light and then dark (via `setTheme` in `e2e/helpers.ts`, which clicks the real
  toggle and waits for `data-theme` to land). This is the one place the browser-level contrast rule
  runs; it is a quality check, not a conformance gate.

`/design` also lists the computed ratio next to every pairing the token table enforces, with a
pass/fail verdict against the 4.5:1 ordinary-text bar, reading the token values out of
`src/styles.css` at runtime — there is no second token source.

## Theme toggle status

The dark **token layer and its contrast tables are shipped and tested** (#197): the block is in
`src/styles.css`, both themes' pairings are asserted by `src/styles.test.ts`, and the browser axe
run covers both. **Dark is reachable from the active application shell** (#270): `ShellV3` mounts
`ThemeToggle` in its header, beside the account controls.

Dark is two layers, and the toggle moves both from one click (#246):

- `data-theme="dark"` on `<html>` selects the custom token block, persisted under `tatu-theme`;
- `data-mantine-color-scheme="dark"` on `<html>` selects Mantine's own palette, owned by
  `useMantineColorScheme()` and persisted under `mantine-color-scheme-value` through
  `localStorageColorSchemeManager`.

`main.tsx` hands `MantineProvider` the shared manager from `src/app/colorScheme.ts`, so a persisted
choice survives the reload; with nothing stored the provider falls back to light, and the toggle
resolves the OS `prefers-color-scheme` preference and writes it through the same manager, so the two
attributes can never disagree. `src/app/ThemeToggle.test.tsx` asserts both attributes, both keys and
the OS default; `src/app/ShellV3.test.tsx` asserts the toggle is mounted in the shell and drives it.

The visual-regression harness still seeds `data-theme` and Mantine's colour-scheme key directly
(`e2e/visual.spec.ts`) to keep captures deterministic — it does not depend on the shell's toggle.

## Screenshots

The authoritative per-module captures live in [`test-baselines/`](../test-baselines) at the
repository root (#246): 54 PNGs — every module, its tabs and its dialogs, in **both themes**
(`dashboard-light.png` / `dashboard-dark.png`, `cases-list-light.png` / `cases-list-dark.png`, and
so on). They are produced by the deterministic visual lane (`e2e/visual.spec.ts`: pinned locale,
timezone, colour scheme and reduced motion, frozen clock, fixture API data), compared in CI against
`test-baselines/<name>.png`, and updated only through the reviewed workflow in
[`e2e/README.md`](../e2e/README.md). Reference these paths from docs rather than copying binaries
elsewhere — they are the single source of visual truth and their paths are stable.

The former `docs/screenshots/modernise-180/` and `docs/screenshots/palette-aa/` directories were
removed as part of this refresh (#241): they held ad-hoc before/after captures from the #180
modernisation and the palette-AA work, referenced by nothing in the repo, and are superseded by the
light+dark baselines above. Git history retains them.

## Decisions recorded here

- The ~700 lines of legacy component rules that referenced the pre-rebuild token names were deleted
  with this rewrite rather than migrated, because they named 44 custom properties the new `:root`
  does not define. The components are being rebuilt from the token layer up.
- The semantic colours are four pairs (`success`/`warning`/`danger`/`info`, each with a `-light`
  companion) instead of the previous per-status and per-priority token families. Mapping the API's
  status and priority unions onto these is the responsibility of the tickets that render them, so
  no `--status-*` or `--priority-*` token exists.
- `--color-text-muted` is the lightest text value in the light layer (#172: `#5b6470`, measured
  ≥ 4.9:1 on every surface it is drawn on). It stays reserved for meta text — keys, parent paths,
  codes — and the `styles.test.ts` pair grid (both themes) is what keeps that promise when a token
  moves.
- Dark redeclares colours only. Keeping spacing, type, radius, layout and transition out of the
  dark block means a scale change lands once for both themes; the cost is that a theme cannot
  diverge on geometry, which is not a requirement here.
- `.btn` and the bare form-control box live in a shared-controls section rather than in any one
  component's ticket: the shell's JSX and every later module's JSX use `.btn`, `.btn-primary`, and
  `.btn-ghost`, and no design ticket owns those class names. `.btn-danger`'s hover state deepens the
  fill it already has, because the frozen layer names no danger-hover colour.
- The shell departs from the layout ticket in one place. The ticket hides `.pane-left` and
  `.pane-right` below 1024px, which strands the project hierarchy with no way to reach it again.
  That rule is kept, and a top-bar toggle (labelled, with `aria-expanded`) reveals the left pane as
  an overlay while `.app-layout--sidebar-open` is set, so the tree stays reachable from the
  keyboard on a narrow viewport.
- The suite tree's data is flat. `TestSuite` carries no parent field, so the ticket's recursive
  "nested suites" sketch has nothing to recurse over: the tree is one level deep and expanding a
  suite reveals the cases it holds. The two virtual nodes the case list filters on ("All test
  cases" and "Directly in project") are pinned above the project's suites and carry case counts,
  but selecting either clears the detail selection instead of opening a detail panel, because
  neither is an entity the API can return.
- A case row inside an expanded suite is a leaf, not a control: the ticket gives the tree no
  case-selection callback, and the centre pane's case list is what opens a case. The row therefore
  keeps the `.suite-tree__label`/`.suite-tree__count` spans but drops the pointer affordances the
  suite rows carry.
- The shell swaps the left pane by project: the project explorer (the only place a project can be
  created) renders while no project is active, and the suite tree takes its place once one is, with
  the pane's accessible name following. Picking the switcher's empty option returns to the
  explorer, so project creation stays reachable.
