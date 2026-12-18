import { useState, type FormEvent } from "react";
import { Button, NativeSelect, Textarea, TextInput } from "@mantine/core";
import type { TestCase } from "../../api/generated/index.js";
import type { ApiErrorInfo } from "../../api/errors.js";
import { ApiErrorNotice } from "../../app/ApiErrorNotice.js";
import { parseTags } from "../../app/tags.js";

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
}

interface CaseFormProps {
  submitLabel: string;
  /**
   * The case being edited. The identifier is shown but never offered for edit:
   * the API addresses a case by it, so renaming would leave the parents that
   * hold the old one behind. Absent when creating, where it is asked for.
   */
  caseId?: string;
  initialValues?: Partial<Omit<CaseFormValues, "testCaseId">>;
  busy?: boolean;
  error?: ApiErrorInfo | null;
  onSubmit: (values: CaseFormValues) => void;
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

  // The API keeps a priority and a severity it has already stored, so offering
  // an empty choice next to a stored value would only promise a clear the API
  // cannot perform. It is offered while the field is empty, where it holds.
  const priorityOptional = !initialValues?.priority;
  const severityOptional = !initialValues?.severity;

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmedTitle = title.trim();
    const trimmedExpected = expectedResult.trim();
    const trimmedId = testCaseId.trim();
    if (!trimmedTitle || !trimmedExpected) return;
    if (!caseId && !trimmedId) return;
    onSubmit({
      testCaseId: caseId ?? trimmedId,
      title: trimmedTitle,
      expectedResult: trimmedExpected,
      description: description.trim(),
      preconditions: preconditions.trim(),
      priority,
      severity,
      tags: parseTags(tags),
    });
  };

  return (
    <form
      className="case-form"
      onSubmit={handleSubmit}
      aria-label={`${submitLabel} form`}
    >
      {error && <ApiErrorNotice error={error} />}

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
          required
          withAsterisk={false}
          description="An identifier such as TC-LOGIN-3. It is fixed once created."
        />
      )}

      <TextInput
        label="Title"
        value={title}
        onChange={(event) => setTitle(event.currentTarget.value)}
        required
        withAsterisk={false}
      />

      <Textarea
        label="Expected result"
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
      </div>
    </form>
  );
}
