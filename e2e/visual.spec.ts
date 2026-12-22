/**
 * The visual-regression lane (#246).
 *
 * Every module, its tabs and its dialogs, in both themes — 27 states per
 * theme, 54 baselines in `test-baselines/`. The lane is read-only: dialogs
 * are opened but never submitted, so parallel workers cannot interfere, and
 * each test re-clones the two mutable fixture stores the journeys mutate
 * before reading them.
 *
 * The determinism stack, bottom to top:
 * - `playwright.config.ts` pins the visual context: locale en-US, timezone
 *   UTC, colour scheme light, reduced motion. A baseline means the same
 *   pixels on every machine. Since #270 the shell's `ThemeToggle` falls back
 *   to `prefers-color-scheme` when nothing is stored, so the light pin is
 *   load-bearing: on a dark-OS host the light baselines would mount dark.
 * - Dark is real, through the two mechanisms the app itself uses:
 *   Mantine's palette keys off `data-mantine-color-scheme`, which its
 *   provider FORCES on mount from localStorage (`mantine-color-scheme-value`)
 *   — the key a toggle writes — so the harness seeds that key before mount;
 *   setting the attribute directly would not survive the provider's mount
 *   effect. The app's own dark tokens key off `data-theme` on <html>, which
 *   cannot be set at document_start (documentElement is null there), so the
 *   spec sets it once the shell has mounted — motion is off and the clock
 *   is frozen, so nothing races.
 * - The clock is frozen here (2026-01-02T03:04:05Z) via addInitScript, so
 *   any "now" default or relative time renders the same string everywhere.
 * - Transitions and animations are disabled by an injected stylesheet, so
 *   a screenshot never catches a fade mid-flight.
 * - Fonts are awaited before every shot (`document.fonts.ready`).
 * - Data comes only from the recorded fixture API (`e2e/fixtures.json`).
 *
 * Snapshot names encode module + state + theme (`run-import-dark`), and the
 * config maps them to `test-baselines/<name>.png`.
 *
 * Baseline updates are never automatic: `npm run visual:update` regenerates
 * them, a human reviews `git diff -- test-baselines` and commits the result
 * (the full workflow is in e2e/README.md). CI never passes
 * `--update-snapshots` — in CI a diff is a failure, not an auto-accept.
 */
import { expect, test, type Page } from "@playwright/test";
import { gotoModule, pickProject, resetFixtureStores, signIn } from "./helpers";

/** The frozen clock instant: 2026-01-02T03:04:05Z. */
const FROZEN_NOW_MS = Date.parse("2026-01-02T03:04:05Z");

// Plain JS, evaluated before any page script on every navigation: Date.now()
// and new Date() return the frozen instant; parsed dates stay real, so the
// timestamp formatting the fixtures feed keeps working.
const FREEZE_CLOCK = `
  const RealDate = Date;
  const frozen = ${FROZEN_NOW_MS};
  class FrozenDate extends RealDate {
    constructor(...args) {
      if (args.length === 0) {
        super(frozen);
      } else {
        super(...args);
      }
    }
    static now() {
      return frozen;
    }
  }
  window.Date = FrozenDate;
`;

const MOTION_OFF = `
  *, *::before, *::after {
    transition: none !important;
    animation: none !important;
    scroll-behavior: auto !important;
  }
`;

/**
 * The one screenshot primitive: fonts settled, then the viewport compared
 * against `test-baselines/<name>.png`. The 0.02 pixel ratio is the lenient
 * start #246 asked for — tighten it once the suite has proven stable.
 */
async function shot(page: Page, name: string): Promise<void> {
  await page.evaluate(() => document.fonts.ready);
  // Playwright 1.63 validates that the matcher name carries a '.png' or
  // '.webp' extension; `{arg}{ext}` in the snapshot template re-joins them,
  // so the baseline path stays `<name>.png` under test-baselines/.
  await expect(page).toHaveScreenshot(`${name}.png`, {
    maxDiffPixelRatio: 0.02,
  });
}

/**
 * Sign in, freeze the clock, kill motion — the deterministic start.
 *
 * Dark is made real through the two mechanisms the app itself uses:
 * - Mantine reads its persisted scheme from localStorage before mount
 *   (localStorageColorSchemeManager), so seeding the key a toggle writes
 *   makes the provider mount dark. Setting the attribute directly does
 *   not survive: the provider overwrites it on mount.
 * - The app's own tokens key off data-theme on <html>. documentElement is
 *   null at document_start, so the attribute is set once the shell has
 *   mounted — before any shot, with motion disabled, so nothing races. Since
 *   #270 the mounted toggle adopts the seeded Mantine key and writes
 *   data-theme itself; setting it here keeps the lane deterministic without
 *   depending on the toggle.
 */
async function openApp(page: Page, theme: "light" | "dark"): Promise<void> {
  await page.addInitScript(FREEZE_CLOCK);
  if (theme === "dark") {
    await page.addInitScript(
      `localStorage.setItem("mantine-color-scheme-value", "dark");`,
    );
  }
  await signIn(page);
  if (theme === "dark") {
    await page.evaluate(() => {
      document.documentElement.setAttribute("data-theme", "dark");
    });
  }
  await page.addStyleTag({ content: MOTION_OFF });
}

const THEMES = ["light", "dark"] as const;

for (const theme of THEMES) {
  test.describe(`${theme} theme`, () => {
    test.beforeEach(async () => {
      // The journeys mutate the checkout project (journey-1) and the nightly
      // run (journey-2, -3); re-clone both so every visual test reads the
      // pristine recorded fixtures, whatever order the projects ran in.
      await resetFixtureStores({
        project: "checkout.json",
        run: "nightly.json",
      });
    });

    test("dashboard", async ({ page }) => {
      await openApp(page, theme);
      await shot(page, `dashboard-${theme}`);
    });

    test("cases: list, detail tabs, edit dialog", async ({ page }) => {
      await openApp(page, theme);
      await pickProject(page, "checkout.json");
      await gotoModule(page, "Test Cases");
      await shot(page, `cases-list-${theme}`);

      // TC-PROJECT-1 detail; Details is the default tab.
      await page
        .locator(".case-table .case-table__id", { hasText: "TC-PROJECT-1" })
        .click();
      await expect(page.locator(".case-detail__title")).toHaveText(
        "Reach the checkout page",
      );
      await shot(page, `case-detail-${theme}`);

      // Tabs: prove the selection landed (aria-selected) before the shot —
      // the panels render in the same commit as the tab state.
      await page.getByRole("tab", { name: "Steps", exact: true }).click();
      await expect(
        page.getByRole("tab", { name: "Steps", exact: true }),
      ).toHaveAttribute("aria-selected", "true");
      await shot(page, `case-detail-steps-${theme}`);

      await page.getByRole("tab", { name: "Attachments", exact: true }).click();
      await expect(
        page.getByRole("tab", { name: "Attachments", exact: true }),
      ).toHaveAttribute("aria-selected", "true");
      await shot(page, `case-detail-attachments-${theme}`);

      await page.getByRole("tab", { name: "History", exact: true }).click();
      await expect(
        page.getByRole("tab", { name: "History", exact: true }),
      ).toHaveAttribute("aria-selected", "true");
      // The fixture history holds two versions; the rows prove the panel.
      await expect(page.locator(".history-list__row")).toHaveCount(2);
      await shot(page, `case-detail-history-${theme}`);

      // The edit dialog: opened, shot, closed — never saved (read-only lane).
      await page.getByRole("button", { name: "Edit", exact: true }).click();
      const dialog = page.getByRole("dialog");
      await expect(
        dialog.getByRole("heading", { name: "Edit case" }),
      ).toBeVisible();
      await shot(page, `case-edit-dialog-${theme}`);
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();

      // The create dialog: same read-only discipline — opened, shot, closed.
      await page.getByRole("button", { name: /\+ New Case/ }).click();
      await expect(
        dialog.getByRole("heading", { name: "New case" }),
      ).toBeVisible();
      await shot(page, `case-new-dialog-${theme}`);
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
    });

    test("runs: list, nightly detail, edit result, import tab", async ({
      page,
    }) => {
      await openApp(page, theme);
      await pickProject(page, "checkout.json");
      await gotoModule(page, "Test Runs");
      await shot(page, `runs-list-${theme}`);

      // The create dialog from the list toolbar: opened, shot, closed.
      await page.getByRole("button", { name: /\+ New Run/ }).click();
      const createDialog = page.getByRole("dialog");
      await expect(
        createDialog.getByRole("heading", { name: "New run" }),
      ).toBeVisible();
      await shot(page, `run-new-dialog-${theme}`);
      await page.keyboard.press("Escape");
      await expect(createDialog).toBeHidden();

      // nightly detail — the Cases tab is the default and carries the
      // results table ("Results (5)" is the recorded fixture's shape).
      await page
        .locator(".run-table .case-table__id", { hasText: "nightly.json" })
        .click();
      await expect(page.locator(".detail-panel__title")).toHaveText("nightly");
      await expect(
        page.getByText("Results (5)", { exact: true }),
      ).toBeVisible();
      await shot(page, `run-detail-${theme}`);

      // Edit result on a recorded row: TC-LOGIN-2 carries three seeded
      // defect links, so the dialog's defect section renders them — the
      // count is asserted because the fetch is condition-waited, not slept.
      const resultsTable = page.getByRole("table", {
        name: /Results by test case/,
      });
      await resultsTable
        .getByRole("row", { name: /TC-LOGIN-2/ })
        .getByRole("button", { name: /Edit result/ })
        .click();
      const dialog = page.getByRole("dialog");
      await expect(
        dialog.getByRole("heading", { name: "Edit result" }),
      ).toBeVisible();
      await expect(dialog.getByText("Linked defects (3)")).toBeVisible();
      await shot(page, `run-edit-result-dialog-${theme}`);
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();

      await page.getByRole("tab", { name: "Import", exact: true }).click();
      await expect(
        page.getByRole("tab", { name: "Import", exact: true }),
      ).toHaveAttribute("aria-selected", "true");
      await expect(page.locator(".import-section")).toBeVisible();
      await shot(page, `run-import-${theme}`);
    });

    test("runs: record-result dialog", async ({ page }) => {
      await openApp(page, theme);
      await pickProject(page, "checkout.json");
      await gotoModule(page, "Test Runs");

      // wip is the fixture run whose only row is Untested, so the table
      // offers "Record result" — nightly's rows all carry results already.
      await page
        .locator(".run-table .case-table__id", { hasText: "wip.json" })
        .click();
      await expect(page.locator(".detail-panel__title")).toHaveText("wip");
      await page
        .getByRole("button", { name: "Record result", exact: true })
        .click();

      const dialog = page.getByRole("dialog");
      await expect(
        dialog.getByRole("heading", { name: "Record result" }),
      ).toBeVisible();
      // The defect section renders only for an existing result record;
      // wip's row is Untested with no stored result, so the create-mode
      // form shows status, comment and duration — nothing else.
      await expect(
        dialog.getByRole("form", { name: "Record result form" }),
      ).toBeVisible();
      await shot(page, `run-record-result-dialog-${theme}`);
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
    });

    test("runs: duplicate and delete dialogs", async ({ page }) => {
      await openApp(page, theme);
      await pickProject(page, "checkout.json");
      await gotoModule(page, "Test Runs");

      // wip is the representative entity: its detail header offers both
      // actions. Dialogs are opened and closed — nothing is submitted, and
      // wip is served read-only (not in the fixture API's mutable set), so
      // the store stays pristine either way.
      await page
        .locator(".run-table .case-table__id", { hasText: "wip.json" })
        .click();
      await expect(page.locator(".detail-panel__title")).toHaveText("wip");

      await page
        .getByRole("button", { name: "Duplicate", exact: true })
        .click();
      const dialog = page.getByRole("dialog");
      await expect(
        dialog.getByRole("heading", { name: "Duplicate test run" }),
      ).toBeVisible();
      await shot(page, `run-duplicate-dialog-${theme}`);
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();

      await page.getByRole("button", { name: "Delete", exact: true }).click();
      await expect(
        dialog.getByRole("heading", { name: "Delete test run" }),
      ).toBeVisible();
      await shot(page, `run-delete-dialog-${theme}`);
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
    });

    test("milestones: list and detail", async ({ page }) => {
      await openApp(page, theme);
      await pickProject(page, "checkout.json");
      await gotoModule(page, "Milestones");
      await shot(page, `milestones-list-${theme}`);

      // The create dialog from the list toolbar: opened, shot, closed.
      await page.getByRole("button", { name: /\+ New Milestone/ }).click();
      const dialog = page.getByRole("dialog");
      await expect(
        dialog.getByRole("heading", { name: "New milestone" }),
      ).toBeVisible();
      await shot(page, `milestone-new-dialog-${theme}`);
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();

      await page
        .locator(".milestone-table .case-table__id", { hasText: "v1.0.json" })
        .click();
      await expect(page.locator(".detail-panel__title")).toHaveText("v1.0");
      await shot(page, `milestone-detail-${theme}`);
    });

    test("workflows: list, detail tabs, create dialog", async ({ page }) => {
      await openApp(page, theme);
      await pickProject(page, "checkout.json");
      await gotoModule(page, "Workflows");
      await shot(page, `workflows-list-${theme}`);

      await page
        .locator(".workflow-table .case-table__id", {
          hasText: "wf-order-flow.json",
        })
        .click();
      await expect(page.locator(".detail-panel__title")).toHaveText(
        "Order flow",
      );
      await shot(page, `workflow-detail-${theme}`);

      // Steps tab: the workflow's step list. Selection is proven by
      // aria-selected before the shot — the panel renders in the same
      // commit as the tab state.
      await page.getByRole("tab", { name: "Steps", exact: true }).click();
      await expect(
        page.getByRole("tab", { name: "Steps", exact: true }),
      ).toHaveAttribute("aria-selected", "true");
      await shot(page, `workflow-detail-steps-${theme}`);

      // The create dialog from the list toolbar: opened, shot, closed.
      await page.getByRole("button", { name: /\+ New Workflow/ }).click();
      const dialog = page.getByRole("dialog");
      await expect(
        dialog.getByRole("heading", { name: "New workflow" }),
      ).toBeVisible();
      await shot(page, `workflow-new-dialog-${theme}`);
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
    });

    test("configurations: list, detail, create dialog", async ({ page }) => {
      await openApp(page, theme);
      await pickProject(page, "checkout.json");
      await gotoModule(page, "Configurations");
      await shot(page, `configurations-list-${theme}`);

      // The create dialog from the list toolbar: opened, shot, closed.
      await page.getByRole("button", { name: /\+ New Configuration/ }).click();
      const dialog = page.getByRole("dialog");
      await expect(
        dialog.getByRole("heading", { name: "New configuration" }),
      ).toBeVisible();
      await shot(page, `configuration-new-dialog-${theme}`);
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();

      await page
        .locator(".config-table .case-table__id", {
          hasText: "chrome-linux.json",
        })
        .click();
      await expect(page.locator(".detail-panel__title")).toHaveText(
        "chrome-linux",
      );
      await shot(page, `configuration-detail-${theme}`);
    });

    test("reports", async ({ page }) => {
      await openApp(page, theme);
      await pickProject(page, "checkout.json");
      await gotoModule(page, "Reports");
      // The default scope is "Every project": the bare coverage, summary
      // and last-results fixtures answer it.
      await shot(page, `reports-${theme}`);
    });
  });
}
