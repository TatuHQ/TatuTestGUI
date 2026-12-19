import { test, expect } from "@playwright/test";
import {
  expectAccessible,
  expectNoFailures,
  guardPage,
  setTheme,
} from "./helpers.js";

// #232: the design reference renders without a session — it sits above the
// auth gate — and stays accessible in both themes. This is the one place
// axe's colour-contrast rule runs against the token layer as the browser
// actually paints it, in light and dark, with the dark overrides included.
test("design reference: unauthenticated, accessible in light and dark", async ({
  page,
}) => {
  const guards = guardPage(page);

  // No signIn: the route must render with no session at all.
  await page.goto("/design");
  await expect(
    page.getByRole("heading", { name: "Design system" }),
  ).toBeVisible();
  await expect(page.getByLabel("Username")).toHaveCount(0);

  // Light first (the app's default), then dark through the real toggle.
  await expectAccessible(page, "design reference, light theme");

  await setTheme(page, "dark");
  await expectAccessible(page, "design reference, dark theme");

  expectNoFailures(guards);
});
