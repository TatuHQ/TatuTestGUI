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

// Journey 1 (#243): create a case with a step. The case is created through
// the real form and its step through the real editor, so the journey asserts
// both requests the GUI makes and the UI each one paints.
//
// The case id is exclusive to this journey: no fixture carries it, and the
// beforeEach reset re-clones the project document, so a repeat run starts
// from the recorded state and parallel workers never collide.
const CASE_ID = "TC-E2E-243";
const CASE_TITLE = "E2E journey 1 case";
const CASE_EXPECTED_RESULT = "The case is created and stored in the project";
const STEP_ACTION = "Open the checkout page";
const STEP_EXPECTED_RESULT = "The checkout page loads";

test.beforeEach(async () => {
  await resetFixtureStores({ project: "checkout.json" });
});

test("creates a case and records a step", async ({ page }) => {
  const guards = guardPage(page);
  await signIn(page);
  await pickProject(page, "checkout.json");
  await gotoModule(page, "Test Cases");
  const captured = captureRequests(page);

  // The new-case dialog opens over the list.
  await page.getByRole("button", { name: "+ New Case" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "New case" })).toBeVisible();

  // Exercise explicit IDs. Empty optional metadata stays out of the request.
  await dialog.getByLabel("Case ID").fill(CASE_ID);
  await dialog.getByLabel("Title").fill(CASE_TITLE);
  await dialog.getByLabel("Expected result").fill(CASE_EXPECTED_RESULT);
  await dialog.getByRole("button", { name: "Create case" }).click();

  // The exact request: POST the project's test-case route with only the
  // required fields — the optional ones are absent, not empty.
  const create = findRequest(
    captured,
    "POST",
    "/api/projects/checkout.json/test_cases",
  );
  expect(create, "the case-create request").toBeDefined();
  expect(JSON.parse(create?.body ?? "")).toEqual({
    testCaseId: CASE_ID,
    title: CASE_TITLE,
    expectedResult: CASE_EXPECTED_RESULT,
  });

  // The dialog closes and the created case opens in the detail panel.
  await expect(dialog).toBeHidden();
  await expect(page.locator(".case-detail__id")).toHaveText(CASE_ID);
  await expect(page.locator(".case-detail__title")).toHaveText(CASE_TITLE);

  // The case also joins the list behind the panel.
  await expect(
    page.locator(".case-table__id", { hasText: CASE_ID }),
  ).toBeVisible();

  // The Steps tab starts empty: the editor's own header counts the steps.
  await page.getByRole("tab", { name: "Steps", exact: true }).click();
  await expect(page.getByText("Steps (0)")).toBeVisible();
  await expect(page.getByText("No steps recorded.")).toBeVisible();

  await page.getByRole("button", { name: "Add step" }).click();
  const stepForm = page.locator('form[aria-label="Add step form"]');
  await stepForm.getByLabel("Action").fill(STEP_ACTION);
  await stepForm.getByLabel("Expected result").fill(STEP_EXPECTED_RESULT);
  await stepForm.getByRole("button", { name: "Save step" }).click();

  // The exact request: PUT the case with the whole step list — the editor
  // replaces steps wholesale, so the body carries the one stored step.
  const update = findRequest(captured, "PUT", `/api/test_cases/${CASE_ID}`);
  expect(update, "the step-save request").toBeDefined();
  expect(JSON.parse(update?.body ?? "")).toEqual({
    steps: [{ action: STEP_ACTION, expectedResult: STEP_EXPECTED_RESULT }],
  });

  // The editor closes, the header counts one step, and the step is listed.
  await expect(stepForm).toBeHidden();
  await expect(page.getByText("Steps (1)")).toBeVisible();
  await expect(
    page.locator(".steps-list li", { hasText: STEP_ACTION }),
  ).toBeVisible();

  expectNoFailures(guards);
});

test("creates two cases in sequence without entering IDs", async ({ page }) => {
  const guards = guardPage(page);
  await signIn(page);
  await pickProject(page, "checkout.json");
  await gotoModule(page, "Test Cases");
  const requests = captureRequests(page);
  await page.getByRole("button", { name: "+ New Case" }).click();
  const dialog = page.getByRole("dialog");
  const title = dialog.getByLabel("Title", { exact: true });
  const expected = dialog.getByLabel("Expected result", { exact: true });
  await title.fill("First quick case");
  await expected.fill("First result");
  await dialog.getByRole("button", { name: "Save and create another" }).click();
  await expect(title).toHaveValue("");
  await expect(title).toBeFocused();
  await expect(expected).toHaveValue("");
  await title.fill("Second quick case");
  await expected.fill("Second result");
  await dialog.getByRole("button", { name: "Create case" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator(".case-detail__title")).toHaveText(
    "Second quick case",
  );
  await expect(
    page.locator(".case-table__id", { hasText: /^TC-000000000000000[12]$/ }),
  ).toHaveCount(2);
  const first = findRequest(
    requests,
    "POST",
    "/api/projects/checkout.json/test_cases",
  );
  expect(JSON.parse(first?.body ?? "")).toMatchObject({ allocateId: true });
  expectNoFailures(guards);
});
