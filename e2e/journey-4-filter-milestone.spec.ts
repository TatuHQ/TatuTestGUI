import { test, expect } from "@playwright/test";
import {
  captureRequests,
  expectNoFailures,
  findRequest,
  guardPage,
  gotoModule,
  pickProject,
  signIn,
} from "./helpers.js";

// Journey 4 (#243): filter a milestone.
//
// Read-only: the journey never mutates, so it resets nothing and cannot
// collide with a parallel worker. The filter is client-side — the listing
// request fires once when the module mounts, and the search narrows the
// rendered rows against it.
test("filters the milestone list to one milestone", async ({ page }) => {
  const guards = guardPage(page);
  await signIn(page);
  await pickProject(page, "checkout.json");
  // Capture before navigating: the milestone listing is the request the
  // filter rides on, and it fires when the module mounts.
  const captured = captureRequests(page);
  await gotoModule(page, "Milestones");

  const rows = page.locator(".milestone-table tbody tr");

  // Both recorded milestones render, each with its name.
  await expect(rows).toHaveCount(2);
  await expect(
    page.locator(".milestone-table .case-table__id", { hasText: "v1.0.json" }),
  ).toBeVisible();
  await expect(
    page.locator(".milestone-table .case-table__id", { hasText: "v2.0.json" }),
  ).toBeVisible();
  await expect(rows.first()).toContainText("v1.0");

  // The exact request: the milestone listing the filter narrows.
  expect(
    findRequest(captured, "GET", "/api/projects/checkout.json/milestones"),
    "the milestone-listing request",
  ).toBeDefined();

  // "v2" matches the id and name of v2.0 only — v1.0 drops out.
  await page.getByLabel("Search milestones").fill("v2");
  await expect(rows).toHaveCount(1);
  await expect(page.locator(".milestone-table .case-table__id")).toHaveText(
    "v2.0.json",
  );
  await expect(rows.first()).toContainText("v2.0");

  // Nothing matches: the table is replaced by the empty state, not a blank.
  await page.getByLabel("Search milestones").fill("zzz-no-such-milestone");
  await expect(rows).toHaveCount(0);
  await expect(page.getByText("No milestones match the search")).toBeVisible();

  expectNoFailures(guards);
});
