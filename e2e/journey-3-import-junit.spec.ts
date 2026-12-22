import { test, expect } from "@playwright/test";
import {
  captureRequests,
  expectNoFailures,
  findRequest,
  guardPage,
  gotoModule,
  pickProject,
  resetFixtureStores,
  signIn,
} from "./helpers.js";

// Journey 3 (#243): import JUnit results into a run.
//
// The report names three cases: TC-SEARCH-1 and TC-MOVE-1 the run does not
// record yet (imported: one passed, one failed) and TC-LOGIN-1, which the
// run already records (a duplicate). The fixture API answers the summary the
// live API would: imported 2, skipped 1, duplicates 1, errors 0, and the
// per-status counts of what was imported. The import tab's summary table
// always renders all seven rows, blank counts as zero.
//
// The beforeEach reset re-clones the run document, so the duplicate stays a
// duplicate on every repeat run.
const JUNIT_REPORT = `<?xml version="1.0" encoding="UTF-8"?>
<testsuites name="checkout smoke">
  <testsuite name="smoke" tests="3">
    <testcase name="TC-SEARCH-1" classname="checkout.smoke" time="1.2"/>
    <testcase name="TC-MOVE-1" classname="checkout.smoke" time="0.4">
      <failure message="move failed">The move did not land</failure>
    </testcase>
    <testcase name="TC-LOGIN-1" classname="checkout.smoke" time="0.9"/>
  </testsuite>
</testsuites>`;

const SUMMARY_ROWS: Array<[label: string, value: string]> = [
  ["Imported", "2"],
  ["Skipped", "1"],
  ["Passed", "1"],
  ["Failed", "1"],
  ["Blocked", "0"],
  ["Already recorded", "1"],
  ["Unusable", "0"],
];

test.beforeEach(async () => {
  await resetFixtureStores({ run: "nightly-import.json" });
});

test("imports a JUnit report into a run", async ({ page }) => {
  const guards = guardPage(page);
  await signIn(page);
  await pickProject(page, "checkout.json");
  await gotoModule(page, "Test Runs");
  const captured = captureRequests(page);

  // Open the nightly-import run.
  await page
    .locator(".run-table .case-table__id", { hasText: "nightly-import.json" })
    .click();
  await expect(page.locator(".detail-panel__title")).toHaveText(
    "nightly-import",
  );

  // The import tab carries a picker per format; the JUnit one takes the
  // report file, which the API reads as the raw body.
  await page.getByRole("tab", { name: "Import", exact: true }).click();
  await page.getByLabel("Import JUnit XML results").setInputFiles({
    name: "report.xml",
    mimeType: "application/xml",
    buffer: Buffer.from(JUNIT_REPORT, "utf8"),
  });

  // The summary names the file and states all seven counts the API answered.
  await expect(page.locator(".import-summary__source")).toHaveText(
    "Imported from report.xml",
  );

  // The exact request: the report travels verbatim as the POST body.
  const importRequest = findRequest(
    captured,
    "POST",
    "/api/test_runs/nightly-import.json/import/junit",
  );
  expect(importRequest, "the junit-import request").toBeDefined();
  expect(importRequest?.body).toBe(JUNIT_REPORT);
  expect(
    captured.filter(
      (entry) => entry.method === "POST" && entry.url.includes("/import/junit"),
    ),
    "exactly one import request",
  ).toHaveLength(1);

  await expect(page.locator(".import-summary__stat")).toHaveCount(7);
  for (const [label, value] of SUMMARY_ROWS) {
    await expect(
      page
        .locator(".import-summary__stat")
        .filter({ has: page.locator("dt", { hasText: label }) })
        .locator(".import-summary__stat-value"),
    ).toHaveText(value);
  }

  expectNoFailures(guards);
});
