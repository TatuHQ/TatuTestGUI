import { expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

/** Sign in through the real form; the fixture API accepts any credentials. */
export async function signIn(page: Page): Promise<void> {
  await page.goto("/");
  await page.fill("#username", "admin");
  await page.fill("#password", "e2e-password");
  await page.click(".login-form__submit");
  await expect(
    page.getByRole("combobox", { name: "Active project" }),
  ).toBeVisible();
}

/**
 * Point the shell at a seeded project. The combobox value is the proof the
 * selection landed — every module reads its own data once the project is
 * set, so each journey asserts its own outcome rather than a shared one.
 */
export async function pickProject(
  page: Page,
  id = "checkout.json",
): Promise<void> {
  const combobox = page.getByRole("combobox", { name: "Active project" });
  await combobox.selectOption(id);
  await expect(combobox).toHaveValue(id);
}

/**
 * Open a shell module through the sidebar. Mantine's NavLink renders an
 * unstyled `<a>` (no href, no implicit role) inside the shell's `<nav>` —
 * the only `<nav>` without an aria-label, so the project explorer and the
 * breadcrumb can never be mistaken for the module navigation.
 */
export async function gotoModule(page: Page, label: string): Promise<void> {
  await page
    .locator("nav:not([aria-label]) a", { hasText: label })
    .first()
    .click();
}

/**
 * Collect everything a journey must not produce: console errors, uncaught
 * page errors, and non-2xx/3xx API responses. Call once per page at test
 * start, assert clean at the end — a journey that mutates silently fails on
 * the error envelope the API answers, not on a mystery timeout.
 */
export interface PageGuards {
  consoleErrors: string[];
  pageErrors: string[];
  failedResponses: string[];
}

export function guardPage(page: Page): PageGuards {
  const guards: PageGuards = {
    consoleErrors: [],
    pageErrors: [],
    failedResponses: [],
  };
  page.on("console", (message) => {
    if (message.type() === "error") guards.consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => {
    guards.pageErrors.push(String(error));
  });
  page.on("response", (response) => {
    if (response.status() >= 400) {
      guards.failedResponses.push(
        `${response.request().method()} ${response.url()} → ${response.status()}`,
      );
    }
  });
  return guards;
}

export function expectNoFailures(guards: PageGuards): void {
  expect(guards.consoleErrors, "console errors during the journey").toEqual([]);
  expect(guards.pageErrors, "uncaught page errors during the journey").toEqual(
    [],
  );
  expect(
    guards.failedResponses,
    "failed network responses during the journey",
  ).toEqual([]);
}

/**
 * Re-clone the fixture API's mutable stores so a journey starts from the
 * recorded state on every repeat run. Scoped to the resources the journey
 * exclusively mutates, so parallel workers never wipe each other's state.
 */
export async function resetFixtureStores(scope: {
  project?: string;
  run?: string;
}): Promise<void> {
  const port = Number(process.env.E2E_API_PORT ?? 4174);
  const response = await fetch(`http://127.0.0.1:${port}/__e2e/reset`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(scope),
  });
  if (!response.ok) {
    throw new Error(
      `fixture reset failed: ${response.status} ${await response.text()}`,
    );
  }
}

/**
 * Every request the page made, so a journey can assert the exact call it
 * triggered — method, URL and body — next to the UI outcome it produced.
 */
export interface CapturedRequest {
  method: string;
  url: string;
  body: string | null;
}

export function captureRequests(page: Page): CapturedRequest[] {
  const captured: CapturedRequest[] = [];
  page.on("request", (request) => {
    captured.push({
      method: request.method(),
      url: request.url(),
      body: request.postData(),
    });
  });
  return captured;
}

export function findRequest(
  captured: CapturedRequest[],
  method: string,
  urlPart: string,
): CapturedRequest | undefined {
  return captured.find((entry) => {
    if (entry.method !== method) return false;
    try {
      // Match the pathname exactly (query string ignored) so a shorter route
      // can never shadow a longer one — e.g. `/results` vs `/results/.../defects`.
      return new URL(entry.url).pathname === urlPart;
    } catch {
      return entry.url === urlPart;
    }
  });
}

/**
 * Run axe — with `color-contrast` live, which only a real engine can compute —
 * over the page's current state, and fail listing every rule, impact and node
 * so a broken pairing points straight at its selector.
 */
export async function expectAccessible(
  page: Page,
  where: string,
): Promise<void> {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  const violations = results.violations.map(
    (violation) =>
      `${violation.id} (${violation.impact ?? "unknown"}) — ${violation.help}: ` +
      violation.nodes.map((node) => node.target.join(" ")).join(" | "),
  );
  expect(violations, `axe violations on ${where}`).toEqual([]);
}

/**
 * Point the shell at a theme through its toggle button. The wait is on the
 * observable state the toggle writes (`data-theme` on <html>) — never on a
 * wall-clock delay — so a theme applied late fails here with its selector,
 * not somewhere downstream with a mystery pixel diff.
 */
export async function setTheme(page: Page, theme: "light" | "dark") {
  const html = page.locator("html");
  const currentTheme = await html.getAttribute("data-theme");
  if (currentTheme !== theme) {
    await page
      .getByRole("button", {
        name: new RegExp(`switch to ${theme} theme`, "i"),
      })
      .click();
  }
  // Condition-based: the attribute is the proof the theme landed.
  await expect(html).toHaveAttribute("data-theme", theme);
}
