import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import {
  captureRequests,
  expectNoFailures,
  guardPage,
  gotoModule,
  pickProject,
  signIn,
} from "./helpers.js";

// Journey 5 (#243): export the case list.
//
// The export is a client-side blob download: the anchor carries the payload
// and the browser saves it, so no request carries it. The journey asserts
// the download's filename and parsed contents, and that no POST was made
// while exporting.
//
// The payments project is used deliberately: it is never mutated by any
// journey, so the reset in journey 1's beforeEach can never race this read.
const EXPECTED_IDS = [
  "TC-CATALOG-1",
  "TC-LOGIN-1",
  "TC-MOVE-1",
  "TC-ORDERS-1",
  "TC-SEARCH-1",
];

test("exports the visible case list", async ({ page }) => {
  const guards = guardPage(page);
  await signIn(page);
  await pickProject(page, "payments.json");
  // Capture after navigating so the sign-in POST is not counted: the
  // assertion is that exporting makes no request at all.
  await gotoModule(page, "Test Cases");
  const captured = captureRequests(page);

  // All five payments cases render — the three the project holds directly
  // and the two its smoke suite carries.
  await expect(page.locator(".case-table tbody tr")).toHaveCount(5);

  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export" }).click();
  const download = await downloadPromise;

  // The filename is the project id, and the payload is the visible cases.
  expect(download.suggestedFilename()).toBe("payments.json-cases.json");
  const payload: unknown = JSON.parse(
    readFileSync((await download.path())!, "utf8"),
  );
  expect(Array.isArray(payload)).toBe(true);
  expect(
    (payload as Array<{ testCaseId: string }>)
      .map((row) => row.testCaseId)
      .sort(),
  ).toEqual(EXPECTED_IDS);

  // Export is client-side: not one POST was made during it.
  expect(
    captured.filter((entry) => entry.method === "POST"),
    "no request carries the export",
  ).toEqual([]);

  expectNoFailures(guards);
});
