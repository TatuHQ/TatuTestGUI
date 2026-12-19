# Release accessibility evidence pack (issue #247)

A per-release checklist recording what was verified manually, on which assistive technology. This is **quality evidence, not a release gate** (accessibility exception, PR #258 / AGENTS.md) — a missing or incomplete pack is an advisory, not a blocker.

## How to use

Copy the template below into the release notes for each release, fill the environment column, and tick the boxes you actually performed. Keep it short enough to actually complete; leave a row blank rather than fabricating a check.

## Template

| Check                                                                                                               | Environment                                          | Verified |
| ------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- | -------- |
| Keyboard-only walkthrough of every module, tab and dialog (Tab/Shift+Tab, arrow keys, Enter/Escape)                 | e.g. Chrome 131 / Linux, keyboard only               | ☐        |
| Screen-reader pass: page structure, landmarks, table/role announcements, live regions (`role="status"` / aria-live) | e.g. Orca 47 / Linux, or NVDA 2026.1 / Windows       | ☐        |
| 200% zoom: no content clipped or unreachable; horizontal scroll where expected                                      | e.g. Firefox 133 / Linux                             | ☐        |
| `prefers-reduced-motion: reduce`: no auto-playing/looping motion                                                    | browser emulation                                    | ☐        |
| Forced colours / high-contrast mode: text and focus indicators remain visible                                       | e.g. Windows high-contrast, or Firefox forced-colors | ☐        |
| Focus visible everywhere; no focus traps in dialogs; focus restored on close                                        | keyboard-only pass                                   | ☐        |

## Evidence

- Automated coverage that supplements (never replaces) the manual pass: `src/styles.test.ts` (build-time contrast for light + dark), `e2e/design-reference.spec.ts` (runtime axe with live `color-contrast` in both themes), `e2e/journey-*.spec.ts` (keyboard/axe smoke across modules).
- Record who verified what and the date in the release note; link the release note to this file.

## Notes

- Automated axe catches roughly a third of defects (per README); this manual pack is the primary assistive-technology assurance.
- The manual screen-reader audit across every module is tracked separately as #233; this template is the _recording_ surface for it and for the other checks.
