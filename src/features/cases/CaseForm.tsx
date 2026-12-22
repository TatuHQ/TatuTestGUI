import { useId, useState, type FormEvent } from "react";
import { Button, NativeSelect, Textarea, TextInput } from "@mantine/core";
import type { TestStep, TestCase } from "../../api/generated/index.js";
import type { ApiErrorInfo } from "../../api/errors.js";
import { ApiErrorNotice } from "../../app/ApiErrorNotice.js";
import { parseTags } from "../../app/tags.js";
import { normaliseSteps, wireStep } from "./steps.js";
import { useStepOrder } from "./StepOrder.js";

export type CasePriority = NonNullable<TestCase["priority"]>;
export type CaseSeverity = NonNullable<TestCase["severity"]>;

export const CASE_PRIORITIES: CasePriority[] = [
  "Low",
  "Medium",
  "High",
  "Critical",
];

export const CASE_SEVERITIES: CaseSeverity[] = [
  "Trivial",
  "Minor",
  "Major",
  "Critical",
];

export interface CaseFormValues {
  testCaseId: string;
  title: string;
  expectedResult: string;
  description: string;
  preconditions: string;
  /** An empty string leaves the field out of the request body. */
  priority: CasePriority | "";
  /** An empty string leaves the field out of the request body. */
  severity: CaseSeverity | "";
  tags: string[];
  /**
   * The ordered steps typed in the form (#274). The create route's body has
   * no steps field, so the caller sends these in one batched update right
   * after the case exists; an empty array means no update is needed.
   */
  steps: TestStep[];
}

interface CaseFormProps {
  submitLabel: string;
  /**
   * The case being edited. The identifier is shown but never offered for edit:
   * the API addresses a case by it, so renaming would leave the parents that
   * hold the old one behind. Absent when creating, where it is asked for.
   */
  caseId?: string;
  /**
   * The stored values. `steps` accepts the API's mixed shape — a bare string
   * for a step with no expectation — and the form normalises it to objects.
   */
  initialValues?: Partial<Omit<CaseFormValues, "testCaseId" | "steps">> & {
    steps?: Array<string | TestStep>;
  };
  busy?: boolean;
  error?: ApiErrorInfo | null;
  onSubmit: (values: CaseFormValues, another?: boolean) => void;
  onCancel: () => void;
}

export function CaseForm({
  submitLabel,
  caseId,
  initialValues,
  busy = false,
  error = null,
  onSubmit,
  onCancel,
}: CaseFormProps) {
  const fieldId = useId();
  const [attempted, setAttempted] = useState(false);
  const [testCaseId, setTestCaseId] = useState("");
  const [title, setTitle] = useState(initialValues?.title ?? "");
  const [expectedResult, setExpectedResult] = useState(
    initialValues?.expectedResult ?? "",
  );
  const [description, setDescription] = useState(
    initialValues?.description ?? "",
  );
  const [preconditions, setPreconditions] = useState(
    initialValues?.preconditions ?? "",
  );
  const [priority, setPriority] = useState<CasePriority | "">(
    initialValues?.priority ?? "",
  );
  const [severity, setSeverity] = useState<CaseSeverity | "">(
    initialValues?.severity ?? "",
  );
  const [tags, setTags] = useState(initialValues?.tags?.join(", ") ?? "");
  // #274: steps are typed here, not after creation. The API's create body has
  // no steps field, so the caller batches them into one update once the case
  // exists; the editor never saves on its own.
  const [steps, setSteps] = useState<TestStep[]>(() =>
    normaliseSteps(initialValues?.steps),
  );

  // The API keeps a priority and a severity it has already stored, so offering
  // an empty choice next to a stored value would only promise a clear the API
  // cannot perform. It is offered while the field is empty, where it holds.
  const priorityOptional = !initialValues?.priority;
  const severityOptional = !initialValues?.severity;

  const addStep = () =>
    setSteps((prev) => (busy ? prev : [...prev, { action: "" }]));

  const changeStep = (
    index: number,
    field: "action" | "expectedResult",
    value: string,
  ) =>
    setSteps((prev) =>
      prev.map((step, position) =>
        position === index ? { ...step, [field]: value } : step,
      ),
    );

  const order = useStepOrder(steps, busy, setSteps);

  const remove = (index: number) =>
    setSteps((prev) => prev.filter((_, position) => position !== index));

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmedTitle = title.trim();
    const trimmedExpected = expectedResult.trim();
    const trimmedId = testCaseId.trim();
    setAttempted(true);
    if (!trimmedTitle || !trimmedExpected) return;
    if (busy) return;
    const another =
      (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value") ===
      "another";
    onSubmit(
      {
        testCaseId: caseId ?? trimmedId,
        title: trimmedTitle,
        expectedResult: trimmedExpected,
        description: description.trim(),
        preconditions: preconditions.trim(),
        priority,
        severity,
        tags: parseTags(tags),
        // Trimmed and ordered as typed; a step left without an action carries
        // nothing, so it is left out rather than sent empty.
        steps: steps.map(wireStep).filter((step) => step.action.length > 0),
      },
      another,
    );
  };

  return (
    <form
      className="case-form"
      onSubmit={handleSubmit}
      aria-label={`${submitLabel} form`}
    >
      {error && <ApiErrorNotice error={error} />}

      <TextInput
        label="Title"
        error={attempted && !title.trim() ? "Enter a title." : undefined}
        value={title}
        onChange={(event) => setTitle(event.currentTarget.value)}
        required
        withAsterisk={false}
      />

      {caseId ? (
        <p className="form-field__hint">
          Case ID: {caseId}. The identifier is fixed, and the API addresses the
          case by it.
        </p>
      ) : (
        <TextInput
          label="Case ID"
          value={testCaseId}
          onChange={(event) => setTestCaseId(event.currentTarget.value)}
          withAsterisk={false}
          description="Leave blank for an automatic ID or enter a permanent ID such as TC-LOGIN-3."
        />
      )}

      <Textarea
        label="Expected result"
        error={
          attempted && !expectedResult.trim()
            ? "Enter an expected result."
            : undefined
        }
        value={expectedResult}
        onChange={(event) => setExpectedResult(event.currentTarget.value)}
        minRows={2}
        required
        withAsterisk={false}
      />

      <Textarea
        label="Description"
        value={description}
        onChange={(event) => setDescription(event.currentTarget.value)}
        minRows={3}
      />

      <Textarea
        label="Preconditions"
        value={preconditions}
        onChange={(event) => setPreconditions(event.currentTarget.value)}
        minRows={2}
      />

      <NativeSelect
        label="Priority"
        value={priority}
        onChange={(event) =>
          setPriority(event.currentTarget.value as CasePriority | "")
        }
        data={[
          ...(priorityOptional ? [{ value: "", label: "Not set" }] : []),
          ...CASE_PRIORITIES.map((value) => ({ value, label: value })),
        ]}
      />

      <NativeSelect
        label="Severity"
        value={severity}
        onChange={(event) =>
          setSeverity(event.currentTarget.value as CaseSeverity | "")
        }
        data={[
          ...(severityOptional ? [{ value: "", label: "Not set" }] : []),
          ...CASE_SEVERITIES.map((value) => ({ value, label: value })),
        ]}
      />

      <TextInput
        label="Tags"
        value={tags}
        onChange={(event) => setTags(event.currentTarget.value)}
        description="Separate tags with commas."
      />

      {/* #274: steps belong to the form, not to a pane visited after saving.
          The list is edited in place — nothing is sent per step — and the
          whole array travels with the create or the update. */}
      <fieldset
        className="form-field"
        aria-describedby={`${fieldId}-steps-hint`}
      >
        <legend>Steps ({steps.length})</legend>

        {steps.length === 0 ? (
          <p className="form-field__hint">
            Optional. Add steps here, or create the case and add them later from
            the Steps tab.
          </p>
        ) : (
          <ol className="steps-list" aria-label="Case steps">
            {steps.map((step, index) => (
              <li
                key={index}
                className="steps-list__item"
                {...order.target(index)}
              >
                <div className="form-field">
                  <label htmlFor={`${fieldId}-step-${index}-action`}>
                    Step {index + 1} action
                  </label>
                  <input
                    id={`${fieldId}-step-${index}-action`}
                    type="text"
                    value={step.action}
                    onChange={(event) =>
                      changeStep(index, "action", event.target.value)
                    }
                    required
                    pattern={String.raw`.*\S.*`}
                    title="Enter a non-blank action or remove this step."
                    aria-required="true"
                    disabled={busy}
                  />
                </div>
                <div className="form-field">
                  <label htmlFor={`${fieldId}-step-${index}-expected`}>
                    Step {index + 1} expected result
                  </label>
                  <input
                    id={`${fieldId}-step-${index}-expected`}
                    type="text"
                    value={step.expectedResult ?? ""}
                    onChange={(event) =>
                      changeStep(index, "expectedResult", event.target.value)
                    }
                    disabled={busy}
                  />
                </div>
                <div className="steps-list__controls">
                  {order.controls(index)}
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    aria-label={`Move up step ${index + 1}`}
                    onClick={() => order.move(index, index - 1)}
                    disabled={busy || index === 0}
                  >
                    Move up
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    aria-label={`Move down step ${index + 1}`}
                    onClick={() => order.move(index, index + 1)}
                    disabled={busy || index === steps.length - 1}
                  >
                    Move down
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    aria-label={`Remove step ${index + 1}`}
                    onClick={() => remove(index)}
                    disabled={busy}
                  >
                    Remove
                  </button>
                </div>
              </li>
            ))}
          </ol>
        )}

        <button
          type="button"
          className="btn btn-sm"
          onClick={addStep}
          disabled={busy}
        >
          Add step
        </button>
        <p className="form-field__hint" id={`${fieldId}-steps-hint`}>
          Enter an action for each step or remove the blank row. Use the Steps
          tab to attach a file to a step.
        </p>
      </fieldset>

      <div className="dialog__actions">
        <Button
          type="button"
          variant="subtle"
          onClick={onCancel}
          disabled={busy}
        >
          Cancel
        </Button>
        <Button type="submit" disabled={busy}>
          {busy ? `${submitLabel}…` : submitLabel}
        </Button>
        {!caseId && (
          <Button type="submit" value="another" variant="light" disabled={busy}>
            Save and create another
          </Button>
        )}
      </div>
    </form>
  );
}
