# Dark-theme contrast review (issue #234)

Status: **quality work, not a release gate** (accessibility exception, PR #258 / AGENTS.md).

## Conclusion

No failing pairings. The dark token block (`:root[data-theme="dark"]` in `src/styles.css`, shipped in #197) meets WCAG 2.1 SC 1.4.3 (4.5:1 for ordinary text) on every pairing the build-time contrast table asserts.

## Evidence

- `src/styles.test.ts` asserts, at build time, that every text token is ≥ 4.5:1 on every surface it is drawn on, and that every semantic badge/control pairing is ≥ 4.5:1 — for **both** the light `:root` block and the dark `:root[data-theme="dark"]` block. The suite (14 token/contrast tests) passes.
- The dark theme is now reachable from the shell (issue #270): the `ThemeToggle` drives both `data-theme` and Mantine's `data-mantine-color-scheme`, so the dark palette the table asserts is the palette a user actually sees.
- The `/design` reference (issue #232) renders all 73 light+dark text pairings with their live contrast ratios; all pass.
- The visual baselines (`test-baselines/`) capture every module in both themes, so a palette change that regresses contrast would also change the baselines.

## Findings

None. The dark palette's `--color-text*` semantic pairs and `--color-text` on the dark surfaces all pass 4.5:1 as declared. If a future token change drops a pairing below 4.5:1, `src/styles.test.ts` fails at build time — that is the automated guard, and the failure itself names the offending pairing (token values) so it becomes a fix ticket.

## Not done (deliberately)

- The retired e2e contrast/axe sweep is **not** revived (per #258). Runtime `color-contrast` coverage lives in `e2e/design-reference.spec.ts` (light + dark).
- A manual screen-reader pass over dark-theme page states is the separate manual audit ticket (#233), not this review.
