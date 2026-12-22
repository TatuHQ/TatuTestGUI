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

// Journey 2 (#243): run a case, record a result, and link a defect to it.
//
// The nightly run holds four results — TC-LOGIN-1, TC-PROJECT-1 from its
// direct snapshot plus TC-LOGIN-2 and TC-CART-1 from its suite.
// TC-MOVE-1 is the fifth row and has no recorded result. TC-PROJECT-1 is re-recorded as Passed (the stored
// timestamp travels back with the edit so the result is not re-dated), and
// TC-LOGIN-2 — whose result already carries three defect links — gains a
// fourth. The beforeEach reset re-clones the run document and the defect
// store, so repeat runs and parallel workers stay deterministic.
const NOTES = "Reran after the fix";
const DEFECT_ID = "OPS-9";
const DEFECT_URL = "https://tracker.example/OPS-9";

test.beforeEach(async () => {
  await resetFixtureStores({ run: "nightly.json" });
});

test("records a result and links a defect", async ({ page }) => {
  const guards = guardPage(page);
  await signIn(page);
  await pickProject(page, "checkout.json");
  await gotoModule(page, "Test Runs");
  const captured = captureRequests(page);

  // Open the nightly run. The id text is matched exactly so the nightly.json
  // row can never be confused with nightly-import.json.
  await page
    .locator(".run-table .case-table__id", { hasText: "nightly.json" })
    .click();

  // The detail panel paints the run: its name, and the four result rows the
  // document carries.
  await expect(page.locator(".detail-panel__title")).toHaveText("nightly");
  await expect(page.getByText("Results (5)")).toBeVisible();

  const resultsTable = page.locator("table").filter({
    has: page.locator("caption", { hasText: "Results by test case" }),
  });
  const projectRow = resultsTable.locator("tbody tr").filter({
    has: page.locator(".data-table__id", { hasText: "TC-PROJECT-1" }),
  });

  // TC-PROJECT-1 already holds a result, so the dialog edits it: the status
  // moves to Passed, the comment is written, and the duration stays blank —
  // which clears the stored duration rather than inventing one.
  await projectRow.getByRole("button", { name: "Edit result" }).click();
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByRole("heading", { name: "Edit result" }),
  ).toBeVisible();
  await dialog.getByLabel(/^Status$/).selectOption("Passed");
  await dialog.getByLabel(/^Comment$/).fill(NOTES);
  await expect(dialog.getByLabel(/^Duration \(seconds\)$/)).toHaveValue("");
  await dialog.getByRole("button", { name: "Save result" }).click();

  // The exact request: the record route replaces the whole result, so the
  // body carries the status, the comment, and the stored timestamp — and no
  // duration, which is how the API clears one.
  const record = findRequest(
    captured,
    "POST",
    "/api/test_runs/nightly.json/results",
  );
  expect(record, "the result-record request").toBeDefined();
  expect(JSON.parse(record?.body ?? "")).toEqual({
    testCaseId: "TC-PROJECT-1",
    status: "Passed",
    notes: NOTES,
    timestamp: "1790811986",
  });

  // The dialog closes and the row paints the stored result in place.
  await expect(dialog).toBeHidden();
  await expect(projectRow.getByLabel("Status for TC-PROJECT-1")).toHaveValue(
    "Passed",
  );
  await expect(projectRow).toContainText(NOTES);

  // TC-LOGIN-2's result already links three defects — the dialog re-reads
  // the defect route when it opens, not the run document (#460).
  const loginRow = resultsTable.locator("tbody tr").filter({
    has: page.locator(".data-table__id", { hasText: "TC-LOGIN-2" }),
  });
  await loginRow.getByRole("button", { name: "Edit result" }).click();
  await expect(
    dialog.getByRole("heading", { name: "Edit result" }),
  ).toBeVisible();
  await expect(dialog.getByText("Linked defects (3)")).toBeVisible();

  await dialog.getByLabel(/^Tracker$/).selectOption("custom");
  await dialog.getByLabel(/^Defect ID$/).fill(DEFECT_ID);
  await dialog.getByLabel(/^Defect URL$/).fill(DEFECT_URL);
  await dialog.getByRole("button", { name: "Link defect" }).click();

  // The exact request: the defect route on the result, with the tracker,
  // the key and the page the tracker serves.
  const link = findRequest(
    captured,
    "POST",
    "/api/test_runs/nightly.json/results/TC-LOGIN-2/defects",
  );
  expect(link, "the defect-link request").toBeDefined();
  expect(JSON.parse(link?.body ?? "")).toEqual({
    trackerType: "custom",
    defectId: DEFECT_ID,
    defectUrl: DEFECT_URL,
  });

  // The link lands on the case, so only the case's list is re-read: four
  // links now, and OPS-9 among them.
  await expect(dialog.getByText("Linked defects (4)")).toBeVisible();
  await expect(
    dialog.locator(".entity-list__name", { hasText: DEFECT_ID }),
  ).toBeVisible();

  expectNoFailures(guards);
});
