import { useId, useState, type FormEvent } from "react";
import { NativeSelect } from "@mantine/core";
import type { WorkflowStep } from "../../api/generated/index.js";
import type { ApiErrorInfo } from "../../api/errors.js";
import { ApiErrorNotice } from "../../app/ApiErrorNotice.js";
import { parseTags } from "../../app/tags.js";
import {
  buildStepSelectData,
  firstStep,
  stepKey,
  type WorkflowStepOption,
} from "./workflowSelection.js";

/** The API's step ceiling: a create body carries at most 512 steps. */
export const MAX_WORKFLOW_STEPS = 512;

export interface WorkflowFormValues {
  name: string;
  description: string;
  /** An empty string lets the API derive the identifier from the name. */
  workflowId: string;
  /** Comma-separated as typed; parsed into the array the body carries. */
  tags: string[];
  /** Ordered: the workflow runs the steps in this order. */
  steps: WorkflowStep[];
}

interface WorkflowFormProps {
  submitLabel: string;
  initialValues?: Partial<WorkflowFormValues>;
  /**
   * The cases and suites a step can reference. Omitted while the targets are
   * unknown, so the editor never offers an empty set as if it were the truth.
   */
  stepOptions?: WorkflowStepOption[];
  /**
   * Ask for an identifier. Only the create form does: the API stores a body
   * identifier into the document without moving the workflow.
   */
  idField?: boolean;
  busy?: boolean;
  error?: ApiErrorInfo | null;
  onSubmit: (values: WorkflowFormValues) => void;
  onCancel: () => void;
}

export function WorkflowForm({
  submitLabel,
  initialValues,
  stepOptions,
  idField = false,
  busy = false,
  error = null,
  onSubmit,
  onCancel,
}: WorkflowFormProps) {
  const fieldId = useId();
  const [name, setName] = useState(initialValues?.name ?? "");
  const [workflowId, setWorkflowId] = useState(initialValues?.workflowId ?? "");
  const [description, setDescription] = useState(
    initialValues?.description ?? "",
  );
  const [tagsInput, setTagsInput] = useState(
    (initialValues?.tags ?? []).join(", "),
  );
  const [steps, setSteps] = useState<WorkflowStep[]>(
    initialValues?.steps ?? [],
  );

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedName = name.trim();
    // The API requires at least one step; a name-only body is refused, so the
    // form sends nothing until a target exists.
    if (trimmedName.length === 0 || steps.length === 0) return;
    onSubmit({
      name: trimmedName,
      description: description.trim(),
      workflowId: workflowId.trim(),
      tags: parseTags(tagsInput),
      steps,
    });
  };

  const setData = (index: number, key: string) => {
    const [kind, id] = [
      key.slice(0, key.indexOf(":")),
      key.slice(key.indexOf(":") + 1),
    ];
    setSteps((prev) =>
      prev.map((step, position) =>
        position === index
          ? kind === "case"
            ? { testCaseId: id }
            : { suiteId: id }
          : step,
      ),
    );
  };

  const move = (index: number, offset: number) => {
    const target = index + offset;
    setSteps((prev) => {
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      next[index] = prev[target]!;
      next[target] = prev[index]!;
      return next;
    });
  };

  const remove = (index: number) => {
    setSteps((prev) => prev.filter((_, position) => position !== index));
  };

  return (
    <form
      className="workflow-form"
      onSubmit={handleSubmit}
      aria-label={`${submitLabel} form`}
    >
      {error && <ApiErrorNotice error={error} />}

      <div className="form-field">
        <label htmlFor={`${fieldId}-name`}>Name</label>
        <input
          id={`${fieldId}-name`}
          value={name}
          onChange={(event) => setName(event.target.value)}
          required
          aria-required="true"
          aria-describedby={`${fieldId}-name-hint`}
        />
        <p className="form-field__hint" id={`${fieldId}-name-hint`}>
          Renaming a workflow leaves it where it is: the API keeps addressing it
          by the key the project holds it by.
        </p>
      </div>

      {idField && (
        <div className="form-field">
          <label htmlFor={`${fieldId}-id`}>Workflow ID</label>
          <input
            id={`${fieldId}-id`}
            value={workflowId}
            onChange={(event) => setWorkflowId(event.target.value)}
            aria-describedby={`${fieldId}-id-hint`}
          />
          <p className="form-field__hint" id={`${fieldId}-id-hint`}>
            Leave blank to derive it from the name. The API stores it as given
            and addresses the workflow by the file that holds it, so it cannot
            be changed later.
          </p>
        </div>
      )}

      <div className="form-field">
        <label htmlFor={`${fieldId}-description`}>Description</label>
        <textarea
          id={`${fieldId}-description`}
          rows={3}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
        />
      </div>

      <div className="form-field">
        <label htmlFor={`${fieldId}-tags`}>Tags (comma-separated)</label>
        <input
          id={`${fieldId}-tags`}
          value={tagsInput}
          onChange={(event) => setTagsInput(event.target.value)}
          aria-describedby={`${fieldId}-tags-hint`}
        />
        <p className="form-field__hint" id={`${fieldId}-tags-hint`}>
          Blank entries and repeats are dropped.
        </p>
      </div>

      <fieldset
        className="form-field"
        aria-describedby={`${fieldId}-steps-hint`}
      >
        <legend>Steps ({steps.length})</legend>

        {steps.length === 0 ? (
          <p className="form-field__hint">
            A workflow needs at least one step. Add one below.
          </p>
        ) : (
          <ol className="option-list" aria-label="Workflow steps">
            {steps.map((step, index) => (
              <li key={index} className="option-list__item">
                <div className="workflow-step-row">
                  <NativeSelect
                    aria-label={`Step ${index + 1} target`}
                    value={stepKey(step) ?? ""}
                    disabled={busy || !stepOptions}
                    data={buildStepSelectData(steps, index, stepOptions)}
                    onChange={(event) =>
                      setData(index, event.currentTarget.value)
                    }
                  />
                  <div className="workflow-step-controls">
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      aria-label={`Move up step ${index + 1}`}
                      onClick={() => move(index, -1)}
                      disabled={busy || index === 0}
                    >
                      Move up
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      aria-label={`Move down step ${index + 1}`}
                      onClick={() => move(index, 1)}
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
                </div>
              </li>
            ))}
          </ol>
        )}

        <button
          type="button"
          className="btn btn-sm"
          onClick={() =>
            setSteps((prev) =>
              prev.length >= MAX_WORKFLOW_STEPS
                ? prev
                : [...prev, firstStep(stepOptions)],
            )
          }
          disabled={
            busy ||
            !stepOptions ||
            stepOptions.length === 0 ||
            steps.length >= MAX_WORKFLOW_STEPS
          }
          aria-describedby={`${fieldId}-add-step-hint`}
        >
          Add step
        </button>
        <p className="form-field__hint" id={`${fieldId}-add-step-hint`}>
          {stepOptions && stepOptions.length === 0
            ? "This project has no cases or suites to reference yet."
            : `A new step starts on the project's first target; change it before saving. At most ${MAX_WORKFLOW_STEPS} steps.`}
        </p>
        <p className="form-field__hint" id={`${fieldId}-steps-hint`}>
          Each step references exactly one test case or one suite, reachable
          from this project. The workflow runs them in this order.
        </p>
      </fieldset>

      <div className="dialog__actions">
        <button
          type="button"
          className="btn btn-ghost"
          onClick={onCancel}
          disabled={busy}
        >
          Cancel
        </button>
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? `${submitLabel}…` : submitLabel}
        </button>
      </div>
    </form>
  );
}
