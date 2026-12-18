import type {
  Project,
  Workflow,
  WorkflowCreateRequest,
  WorkflowStep,
  WorkflowUpdateRequest,
} from "../../api/generated/index.js";
import type { WorkflowFormValues } from "./WorkflowForm.js";

/**
 * A target a workflow step can reference, named by the project that holds it.
 * A step carries exactly one of the two: a case or a suite.
 */
export interface WorkflowStepOption {
  kind: "case" | "suite";
  id: string;
  name: string;
}

/** The select value a step target round-trips through: `case:TC-1`, `suite:s1`. */
export function optionKey(kind: "case" | "suite", id: string): string {
  return `${kind}:${id}`;
}

/**
 * The key of a stored step, or null when it carries neither reference (the
 * schema allows both fields to be absent; the API refuses such a step, so the
 * editor shows the raw index rather than inventing a target).
 */
export function stepKey(step: WorkflowStep): string | null {
  if (step.testCaseId !== undefined) return optionKey("case", step.testCaseId);
  if (step.suiteId !== undefined) return optionKey("suite", step.suiteId);
  return null;
}

/**
 * Every case and suite a workflow belonging to one project can step through.
 * A case the project holds directly comes first, then the cases each suite
 * carries; a case a suite repeats is offered once.
 */
export function buildWorkflowStepOptions(
  project: Project,
): WorkflowStepOption[] {
  const options: WorkflowStepOption[] = [];
  const seen = new Set<string>();

  for (const suite of project.testSuites ?? []) {
    const key = optionKey("suite", suite.suiteId);
    if (!seen.has(key)) {
      seen.add(key);
      options.push({ kind: "suite", id: suite.suiteId, name: suite.name });
    }
  }

  const addCase = (testCase: { testCaseId: string; title: string }) => {
    const key = optionKey("case", testCase.testCaseId);
    if (!seen.has(key)) {
      seen.add(key);
      options.push({
        kind: "case",
        id: testCase.testCaseId,
        name: testCase.title,
      });
    }
  };

  for (const testCase of project.testCases ?? []) addCase(testCase);
  for (const suite of project.testSuites ?? []) {
    for (const testCase of suite.testCases ?? []) addCase(testCase);
  }

  return options;
}

/**
 * The name a step shows: the option's name when the project still holds its
 * target, the bare key when it no longer does. A dangling step is the API's
 * `invalid_request`, so the editor flags what the project cannot resolve
 * rather than dropping it silently.
 */
export function stepLabel(
  step: WorkflowStep,
  options: WorkflowStepOption[],
): string | null {
  const key = stepKey(step);
  if (key === null) return null;
  const option = options.find(
    (candidate) => optionKey(candidate.kind, candidate.id) === key,
  );
  return option ? `${option.name} (${option.id})` : key;
}

/**
 * The option list a step target select offers: the project's suites, then its
 * cases, plus the stored step's own target when the project no longer
 * resolves it, so editing a dangling step never blanks its value.
 */
export function buildStepSelectData(
  steps: WorkflowStep[],
  index: number,
  stepOptions?: WorkflowStepOption[],
): Array<{
  group: string;
  items: Array<{ value: string; label: string }>;
}> {
  const covered = new Set(
    (stepOptions ?? []).map((option) => optionKey(option.kind, option.id)),
  );
  const storedKey = steps[index] ? stepKey(steps[index]!) : null;
  const extra =
    storedKey && !covered.has(storedKey)
      ? [{ value: storedKey, label: `${storedKey} (not in this project)` }]
      : [];
  return [
    {
      group: "Suites",
      items: (stepOptions ?? [])
        .filter((option) => option.kind === "suite")
        .map((option) => ({
          value: optionKey(option.kind, option.id),
          label: `${option.name} (${option.id})`,
        })),
    },
    {
      group: "Cases",
      items: [
        ...(stepOptions ?? [])
          .filter((option) => option.kind === "case")
          .map((option) => ({
            value: optionKey(option.kind, option.id),
            label: `${option.name} (${option.id})`,
          })),
        ...extra,
      ],
    },
  ];
}

/**
 * The step a fresh one starts on: the project's first target, or an empty
 * step when the project holds nothing to offer (the API refuses an empty
 * step, so callers block submit until a target is picked).
 */
export function firstStep(stepOptions?: WorkflowStepOption[]): WorkflowStep {
  const first = stepOptions?.[0];
  if (!first) return {};
  return first.kind === "case"
    ? { testCaseId: first.id }
    : { suiteId: first.id };
}

/**
 * Steps are ordered: the workflow runs them in the stored order, so a
 * comparison is position-sensitive and a reorder is a change.
 */
export function sameSteps(
  left: WorkflowStep[],
  right: WorkflowStep[],
): boolean {
  return (
    left.length === right.length &&
    left.every((step, index) => stepKey(step) === stepKey(right[index]!))
  );
}

function sameTags(left: string[], right: string[]): boolean {
  return (
    left.length === right.length &&
    left.every((tag, index) => tag === right[index])
  );
}

/**
 * The body a create carries. `name` and `steps` are required by the API (one
 * step at least, at most 512); the API rejects an unknown field and stores a
 * supplied empty string as the value, so a blank optional is left out.
 */
export function buildWorkflowCreateRequest(
  values: WorkflowFormValues,
): WorkflowCreateRequest {
  return {
    name: values.name,
    steps: values.steps,
    ...(values.workflowId ? { workflowId: values.workflowId } : {}),
    ...(values.description ? { description: values.description } : {}),
    ...(values.tags.length > 0 ? { tags: values.tags } : {}),
  };
}

/**
 * Only the fields the user changed: the API partially merges the body and
 * keeps every field it does not carry, so an emptied description is sent as an
 * empty string to clear it and an untouched one is left out.
 *
 * `workflowId` is never one of them. The API writes a body `workflowId` into
 * the document without moving the workflow, so an edit would leave the resource
 * answering under its old key with a different identifier stored inside.
 */
export function buildWorkflowUpdateRequest(
  workflow: Workflow,
  values: WorkflowFormValues,
): WorkflowUpdateRequest {
  const requestBody: WorkflowUpdateRequest = {};

  if (values.name !== workflow.name) {
    requestBody.name = values.name;
  }
  if (values.description !== (workflow.description ?? "")) {
    requestBody.description = values.description;
  }
  if (!sameTags(workflow.tags ?? [], values.tags)) {
    requestBody.tags = values.tags;
  }
  // The steps are an ordered list: a reorder is a change, and the array is
  // sent whole because the API replaces it wholesale.
  if (!sameSteps(workflow.steps, values.steps)) {
    requestBody.steps = values.steps;
  }

  return requestBody;
}
