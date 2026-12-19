import type { TestStep } from "../../api/generated/index.js";

/**
 * A step as the API stores it: a bare string carries a step with no expected
 * result, an object carries both. (#274: the create form and the update
 * comparison both need one shape to work on.)
 */
export function normaliseStep(step: string | TestStep): TestStep {
  return typeof step === "string" ? { action: step } : step;
}

/** A stored step list, every entry as an object. */
export function normaliseSteps(
  steps: Array<string | TestStep> | undefined,
): TestStep[] {
  return (steps ?? []).map(normaliseStep);
}

/**
 * A step trimmed for the wire: the action is required, and an empty
 * expectation is dropped so a step the user left blank carries nothing.
 * Everything else the step carries is kept — an update replaces the whole
 * array, so a dropped attachment would be a deletion.
 */
export function wireStep(step: TestStep): TestStep {
  const next: TestStep = { ...step, action: step.action.trim() };
  const expectedResult = (step.expectedResult ?? "").trim();
  if (expectedResult) {
    next.expectedResult = expectedResult;
  } else {
    delete next.expectedResult;
  }
  return next;
}

/**
 * The steps of a case document, trimmed the same way the form sends them, so
 * the changed-check compares stored against typed on one footing: untouched
 * steps never register as changed.
 */
export function comparableSteps(
  steps: Array<string | TestStep> | undefined,
): TestStep[] {
  return normaliseSteps(steps).map(wireStep);
}
