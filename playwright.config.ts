import { defineConfig, devices } from "@playwright/test";

/**
 * The browser gate (#123) and the visual-regression lane (#246).
 *
 * The suite runs against `vite preview` of the real production bundle, with
 * the recorded fixture API behind it (scripts/e2e-api.mjs). Unlike jsdom,
 * axe's colour-contrast rule runs here for real — which is the check #170
 * showed was missing. The build is part of the webServer command so a stale
 * dist can never be what CI green-lights.
 *
 * Two projects share the harness:
 * - `functional` runs the journey specs with the settings #123 established.
 * - `visual` runs `visual.spec.ts`, comparing every module/tab/dialog in
 *   both themes against the baselines in `test-baselines/`. It depends on
 *   `functional`, so the journeys' store mutations always finish before a
 *   screenshot reads the same stores; the visual lane is read-only. Its
 *   context is pinned (locale, timezone, colour scheme, reduced motion) so
 *   a baseline means the same pixels on every machine — the spec freezes
 *   the clock and kills transitions on top of that.
 */
const port = Number(process.env.E2E_PORT ?? 4173);
const apiPort = Number(process.env.E2E_API_PORT ?? 4174);

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  // The shared runner host is busy; a 5s visibility window is too tight for
  // the login/bootstrap round trip when several jobs run at once.
  timeout: process.env.CI ? 60_000 : 30_000,
  expect: { timeout: process.env.CI ? 15_000 : 5_000 },
  reporter: process.env.CI
    ? [["github"], ["html", { open: "never" }]]
    : [["list"]],
  // Baselines live outside the source tree, never next to src/: the visual
  // lane compares against test-baselines/<name>.png. Playwright passes the
  // name through basename(name, ext), so specs call toHaveScreenshot("dash-
  // board-dark") without an extension and {ext} appends ".png".
  snapshotDir: "test-baselines",
  snapshotPathTemplate: "{snapshotDir}/{arg}{ext}",
  use: {
    baseURL: `http://localhost:${port}`,
    trace: "retain-on-failure",
    // A failure must be debuggable without a re-run (AgentRules/test/ui.md).
    screenshot: "only-on-failure",
    video: "off",
  },
  projects: [
    {
      // The journeys #123 established: functional specs only.
      name: "functional",
      testIgnore: "**/visual.spec.ts",
      use: { ...devices["Desktop Chrome"] },
    },
    {
      // The #246 visual lane: read-only screenshots of every module, tab
      // and dialog in both themes. Depends on functional so the journeys'
      // store mutations finish before a screenshot reads the same stores.
      // The pinned context options make a baseline mean the same pixels on
      // every machine; the spec freezes the clock and kills transitions.
      name: "visual",
      testMatch: "**/visual.spec.ts",
      dependencies: ["functional"],
      use: {
        ...devices["Desktop Chrome"],
        // formatTimestamp uses toLocaleString(undefined): locale and
        // timezone must be pinned or a baseline drifts with the host.
        locale: "en-US",
        timezoneId: "UTC",
        // Pinned light. Since #270 the shell's ThemeToggle falls back to
        // prefers-color-scheme when nothing is stored, so this pin is now
        // load-bearing: on a dark-OS host the light baselines would otherwise
        // mount dark. Dark is made real by the spec — it seeds Mantine's
        // persisted scheme (localStorage `mantine-color-scheme-value`, the key
        // a toggle writes, which the provider forces onto
        // data-mantine-color-scheme at mount and ThemeToggle adopts for
        // data-theme) and sets data-theme on <html> once the shell has
        // mounted, the attribute ThemeToggle writes for the app's own dark
        // tokens.
        colorScheme: "light",
        reducedMotion: "reduce",
      },
    },
  ],
  webServer: [
    {
      command: "node scripts/e2e-api.mjs",
      port: apiPort,
      reuseExistingServer: !process.env.CI,
    },
    {
      // `npm run test:e2e` builds first; the static server is Node built-ins
      // only, so the Playwright container in CI never touches the host's
      // native build toolchain.
      command: "node scripts/e2e-static.mjs",
      port,
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
  ],
});
