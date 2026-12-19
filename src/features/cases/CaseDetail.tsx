import { Button, NativeSelect, Tabs, Textarea, TextInput } from "@mantine/core";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useId } from "react";
import type {
  CaseHistoryEntry,
  Project,
  TestCase,
  TestCaseUpdateRequest,
  TestStep,
} from "../../api/generated/index.js";
import { apiFetch } from "../../api/client.js";
import { readApiError, type ApiErrorInfo } from "../../api/errors.js";
import { useAuth } from "../../app/AuthProvider.js";
import { useProjectContext } from "../../app/ProjectContext.js";
import { Dialog } from "../../app/Dialog.js";
import { ApiErrorNotice } from "../../app/ApiErrorNotice.js";
import { formatTimestamp } from "../../app/format.js";
import { parseTags } from "../../app/tags.js";
import {
  CASE_PRIORITIES,
  CASE_SEVERITIES,
  CaseForm,
  type CaseFormValues,
  type CasePriority,
  type CaseSeverity,
} from "./CaseForm.js";
import { ClockIcon } from "../../components/Icon.js";
import { StepsEditor } from "./StepsEditor.js";
import { comparableSteps } from "./steps.js";
import { AttachmentSection } from "./AttachmentSection.js";
import { echoedDocument } from "../../app/echo.js";
import {
  EmptyState,
  ErrorState,
  LoadingSkeleton,
} from "../../components/StateViews.js";

const TABS = ["Details", "Steps", "Attachments", "History"] as const;
type TabName = (typeof TABS)[number];

/** Where the case lives, so the header can name its parent. */
interface CaseLocation {
  testCase: TestCase;
  parentPath: string;
}

/**
 * A case identifier is unique inside its parent, not deployment-wide, so
 * `GET /test_cases/{id}` answers `409` when several parents hold the same case
 * (the seeded `TC-LOGIN-1` sits in two projects). A project document embeds
 * every case its suites carry plus the ones it owns itself, so it resolves the
 * case without the ambiguity — and names the parent it was found under.
 */
function findCaseInProject(
  project: Project,
  caseId: string,
): CaseLocation | undefined {
  const direct = (project.testCases ?? []).find(
    (testCase) => testCase.testCaseId === caseId,
  );
  if (direct) return { testCase: direct, parentPath: "project root" };

  for (const suite of project.testSuites ?? []) {
    const inSuite = (suite.testCases ?? []).find(
      (testCase) => testCase.testCaseId === caseId,
    );
    if (inSuite) return { testCase: inSuite, parentPath: suite.name };
  }

  return undefined;
}

export function CaseDetail({
  caseId,
  projectId,
}: {
  caseId: string;
  projectId?: string;
}) {
  const { client } = useAuth();
  const { setSelection, refreshProjects, announce } = useProjectContext();
  const fieldId = useId();
  // The snapshot carries the error too: it is tagged with the target it was
  // read for, so a target change clears both during render while a re-fetch
  // after a mutation leaves the case on screen until the fresh one lands.
  const [snapshot, setSnapshot] = useState<{
    key: string;
    location: CaseLocation | null;
    error: ApiErrorInfo | null;
  } | null>(null);
  const [mode, setMode] = useState<"view" | "edit" | "duplicate" | "delete">(
    "view",
  );
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<ApiErrorInfo | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [newId, setNewId] = useState("");
  const [newTitle, setNewTitle] = useState("");
  const [activeTab, setActiveTab] = useState<TabName>("Details");

  // The loaded case belongs to the target it was read for: a selection change
  // shows the skeleton rather than the previous case, while a re-fetch after a
  // mutation leaves the case on screen until the fresh one lands.
  const target = `${projectId ?? ""}\u0000${caseId}`;
  const location = snapshot?.key === target ? snapshot.location : null;
  const testCase = location?.testCase ?? null;
  const loading = snapshot?.key !== target;
  const error = snapshot?.key === target ? snapshot.error : null;

  useEffect(() => {
    let cancelled = false;

    const request = projectId
      ? apiFetch(() => client.projects.getProject({ id: projectId })).then(
          (project) => findCaseInProject(project, caseId),
        )
      : apiFetch(() => client.testCases.getTestCase({ id: caseId })).then(
          (resolved) =>
            resolved ? { testCase: resolved, parentPath: "—" } : undefined,
        );

    request
      .then((found) => {
        if (cancelled) return;
        setSnapshot({
          key: target,
          location: found ?? null,
          error: found
            ? null
            : {
                code: null,
                message: `Test case ${caseId} is not part of project ${projectId}`,
              },
        });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setSnapshot({
          key: target,
          location: null,
          error: readApiError(err, "Failed to load test case"),
        });
      });

    return () => {
      cancelled = true;
    };
  }, [client, caseId, projectId, target, reloadToken]);

  // A different case is a different question: the tab selection resets
  // during render — the same reset the effect used to perform — so the
  // first case of a selection never opens on the previous case's tab.
  const [tabKey, setTabKey] = useState(target);
  if (tabKey !== target) {
    setTabKey(target);
    setActiveTab("Details");
  }

  /**
   * Only the changed field travels: the API replaces every field a request
   * carries, so a value resent unchanged would still spend a revision
   * snapshot on the case.
   */
  const saveField = useCallback(
    async (field: TestCaseUpdateRequest) => {
      if (Object.keys(field).length === 0) return;
      setBusy(true);
      setActionError(null);
      try {
        const updated = await apiFetch(() =>
          client.testCases.updateTestCase({ id: caseId, requestBody: field }),
        );
        // The stored case — new `version`, new `lastModified` and all — rides
        // back in the echo (#459); painting it skips this panel's re-read.
        const echoed = echoedDocument<TestCase>(updated);
        if (echoed) {
          setSnapshot((previous) =>
            previous && previous.location
              ? {
                  ...previous,
                  location: { ...previous.location, testCase: echoed },
                }
              : previous,
          );
        } else {
          setReloadToken((token) => token + 1);
        }
        refreshProjects();
        announce(updated.message);
      } catch (err: unknown) {
        setActionError(readApiError(err, "Failed to save changes"));
      } finally {
        setBusy(false);
      }
    },
    [announce, caseId, client, refreshProjects],
  );

  const saveTitle = (event: { currentTarget: HTMLElement }) => {
    const next = (event.currentTarget.textContent ?? "").trim();
    if (!testCase || next.length === 0 || next === testCase.title) return;
    void saveField({ title: next });
  };

  const saveSteps = async (steps: TestStep[]): Promise<boolean> => {
    setBusy(true);
    setActionError(null);
    try {
      const updated = await apiFetch(() =>
        client.testCases.updateTestCase({ id: caseId, requestBody: { steps } }),
      );
      const echoed = echoedDocument<TestCase>(updated);
      if (echoed && location) {
        setSnapshot({
          key: target,
          location: { ...location, testCase: echoed },
          error: null,
        });
      } else {
        setReloadToken((token) => token + 1);
      }
      announce(updated.message);
      return true;
    } catch (err: unknown) {
      setActionError(readApiError(err, "Failed to save steps"));
      return false;
    } finally {
      setBusy(false);
    }
  };

  /**
   * Every attachment mutation re-reads the case: an upload is stored under a
   * name only the API knows, and a delete has to drop its row. It shares `busy`
   * with the step actions because a steps `PUT` sends the whole array — one
   * built from a document read before an upload would drop that file.
   */
  const mutateAttachments = async (
    request: () => Promise<{ message: string }>,
  ): Promise<void> => {
    setBusy(true);
    try {
      const response = await apiFetch(request);
      setReloadToken((token) => token + 1);
      refreshProjects();
      announce(response.message);
    } finally {
      setBusy(false);
    }
  };

  const uploadCaseAttachment = (file: File) =>
    mutateAttachments(() =>
      client.testCases.uploadTestCaseAttachment({
        id: caseId,
        formData: { file },
      }),
    );

  const deleteCaseAttachment = (filename: string) =>
    mutateAttachments(() =>
      client.testCases.deleteTestCaseAttachment({ id: caseId, filename }),
    );

  const uploadStepAttachment = (stepIndex: number, file: File) =>
    mutateAttachments(() =>
      client.testCases.uploadStepAttachment({
        id: caseId,
        stepIndex,
        formData: { file },
      }),
    );

  const deleteStepAttachment = (stepIndex: number, filename: string) =>
    mutateAttachments(() =>
      client.testCases.deleteStepAttachment({
        id: caseId,
        stepIndex,
        filename,
      }),
    );

  const updateCase = async (values: CaseFormValues) => {
    setBusy(true);
    setActionError(null);
    try {
      const requestBody: TestCaseUpdateRequest = {};
      if (values.title !== testCase?.title) requestBody.title = values.title;
      if (values.expectedResult !== testCase?.expectedResult)
        requestBody.expectedResult = values.expectedResult;
      if (values.description !== testCase?.description)
        requestBody.description = values.description;
      if (values.preconditions !== testCase?.preconditions)
        requestBody.preconditions = values.preconditions;
      if (values.priority && values.priority !== testCase?.priority)
        requestBody.priority = values.priority;
      if (values.severity && values.severity !== testCase?.severity)
        requestBody.severity = values.severity;
      if (JSON.stringify(values.tags) !== JSON.stringify(testCase?.tags))
        requestBody.tags = values.tags;
      // #274: the edit form carries the case's steps too. Stored and typed
      // steps are compared trimmed on both sides, so untouched steps never
      // register as changed and spend a revision snapshot; changed ones travel
      // in the same single update as the other fields.
      if (
        JSON.stringify(values.steps) !==
        JSON.stringify(comparableSteps(testCase?.steps))
      ) {
        requestBody.steps = values.steps;
      }

      if (Object.keys(requestBody).length > 0) {
        const updated = await apiFetch(() =>
          client.testCases.updateTestCase({
            id: caseId,
            requestBody,
          }),
        );
        setReloadToken((token) => token + 1);
        announce(updated.message);
      }
      setMode("view");
    } catch (err: unknown) {
      setActionError(readApiError(err, "Failed to update test case"));
    } finally {
      setBusy(false);
    }
  };

  const duplicateCase = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setActionError(null);
    try {
      const trimmedId = newId.trim();
      const trimmedTitle = newTitle.trim();
      const duplicated = await apiFetch(() =>
        client.testCases.duplicateTestCase({
          id: caseId,
          requestBody: {
            ...(trimmedId ? { newId: trimmedId } : {}),
            ...(trimmedTitle ? { newTitle: trimmedTitle } : {}),
          },
        }),
      );
      setMode("view");
      setNewId("");
      setNewTitle("");
      refreshProjects();
      announce(duplicated.message);
      setSelection({ type: "case", id: duplicated.id, projectId });
    } catch (err: unknown) {
      setActionError(readApiError(err, "Failed to duplicate test case"));
    } finally {
      setBusy(false);
    }
  };

  const deleteCase = async () => {
    setBusy(true);
    setActionError(null);
    try {
      const deleted = await apiFetch(() =>
        client.testCases.deleteTestCase({ id: caseId }),
      );
      setMode("view");
      refreshProjects();
      setSelection(null);
      announce(deleted.message);
    } catch (err: unknown) {
      setActionError(readApiError(err, "Failed to delete test case"));
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return <LoadingSkeleton rows={4} columns={1} />;
  }

  if (error) {
    return (
      <ErrorState
        code={error.code}
        message={error.message}
        onRetry={() => {
          // The retry clears the error the same pass the old reset effect
          // performed, then re-reads the case for the same target.
          setSnapshot((previous) =>
            previous && previous.key === target
              ? { ...previous, error: null }
              : previous,
          );
          setReloadToken((token) => token + 1);
        }}
      />
    );
  }

  if (!testCase || !location) return null;

  const tagValue = (testCase.tags ?? []).join(", ");

  return (
    <div className="case-detail">
      <div className="case-detail__header">
        <div className="case-detail__id-row">
          <span className="case-detail__id">{testCase.testCaseId}</span>
          <span className="case-detail__parent">{location.parentPath}</span>
        </div>
        {/* Inline-editable title: contentEditable is natively keyboard
            operable, and the handlers are save-on-blur plus an Enter
            shortcut, so the heading keeps its semantics without a button role. */}
        {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions */}
        <h2
          className="case-detail__title"
          contentEditable
          suppressContentEditableWarning
          onBlur={saveTitle}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              event.currentTarget.blur();
            }
          }}
        >
          {testCase.title}
        </h2>
        <div className="detail-actions">
          <Button
            size="xs"
            onClick={() => {
              setActionError(null);
              setMode("edit");
            }}
          >
            Edit
          </Button>
          <Button
            size="xs"
            variant="subtle"
            onClick={() => {
              setActionError(null);
              setMode("duplicate");
            }}
          >
            Duplicate
          </Button>
          <Button
            size="xs"
            color="red"
            variant="subtle"
            onClick={() => {
              setActionError(null);
              setMode("delete");
            }}
          >
            Delete
          </Button>
        </div>
      </div>

      {actionError && (
        <div className="case-detail__error">
          <ApiErrorNotice error={actionError} />
        </div>
      )}

      <Tabs
        value={activeTab}
        onChange={(value) => {
          if (value) setActiveTab(value as TabName);
        }}
        style={{
          flex: 1,
          minHeight: 0,
          display: "flex",
          flexDirection: "column",
        }}
      >
        <Tabs.List aria-label="Test case sections">
          {TABS.map((tab) => (
            <Tabs.Tab key={tab} value={tab}>
              {tab}
            </Tabs.Tab>
          ))}
        </Tabs.List>
        <Tabs.Panel value={activeTab} className="case-detail__content">
          {activeTab === "Details" && (
            <div className="case-detail__grid">
              <NativeSelect
                label="Priority"
                value={testCase.priority ?? ""}
                disabled={busy}
                onChange={(event) =>
                  void saveField({
                    priority:
                      (event.currentTarget.value as CasePriority) || undefined,
                  })
                }
                data={[
                  { value: "", label: "Unset" },
                  ...CASE_PRIORITIES.map((priority) => ({
                    value: priority,
                    label: priority,
                  })),
                ]}
              />
              <NativeSelect
                label="Severity"
                value={testCase.severity ?? ""}
                disabled={busy}
                onChange={(event) =>
                  void saveField({
                    severity:
                      (event.currentTarget.value as CaseSeverity) || undefined,
                  })
                }
                data={[
                  { value: "", label: "Unset" },
                  ...CASE_SEVERITIES.map((severity) => ({
                    value: severity,
                    label: severity,
                  })),
                ]}
              />
              <div className="case-detail__field--wide">
                <TextInput
                  label="Tags (comma-separated)"
                  defaultValue={tagValue}
                  disabled={busy}
                  key={`tags-${caseId}-${tagValue}`}
                  onBlur={(event) => {
                    const tags = parseTags(event.target.value);
                    const current = testCase.tags ?? [];
                    const changed =
                      tags.length !== current.length ||
                      tags.some((tag, index) => tag !== current[index]);
                    if (changed) void saveField({ tags });
                  }}
                />
                <span className="case-detail__chips">
                  {(testCase.tags ?? []).map((tag) => (
                    <span key={tag} className="tag">
                      {tag}
                    </span>
                  ))}
                </span>
              </div>
              <div className="case-detail__field--wide">
                <Textarea
                  label="Precondition"
                  defaultValue={testCase.preconditions ?? ""}
                  disabled={busy}
                  key={`pre-${caseId}-${testCase.preconditions ?? ""}`}
                  minRows={2}
                  onBlur={(event) => {
                    const next = event.target.value;
                    if (next !== (testCase.preconditions ?? "")) {
                      void saveField({ preconditions: next });
                    }
                  }}
                />
              </div>
              <div className="case-detail__field--wide">
                <Textarea
                  label="Description"
                  defaultValue={testCase.description ?? ""}
                  disabled={busy}
                  key={`desc-${caseId}-${testCase.description ?? ""}`}
                  minRows={2}
                  onBlur={(event) => {
                    const next = event.target.value;
                    if (next !== (testCase.description ?? "")) {
                      void saveField({ description: next });
                    }
                  }}
                />
              </div>
              {/* The case's own defect links (#460): written through the run
                result routes, stored and read with the case. */}
              <div className="case-detail__field case-detail__field--wide">
                <span>Defects ({(testCase.defectLinks ?? []).length})</span>
                {(testCase.defectLinks ?? []).length > 0 ? (
                  <ul className="entity-list">
                    {(testCase.defectLinks ?? []).map((defect) => (
                      <li key={defect.linkId} className="entity-list__item">
                        <span className="entity-list__name">
                          {defect.defectId}
                        </span>
                        <span className="entity-list__meta">
                          {defect.trackerType}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="form-field__hint">
                    No defects are linked to this case. Links are made from a
                    run&apos;s result.
                  </p>
                )}
              </div>
              <div className="case-detail__field--wide">
                <Textarea
                  label="Expected Result"
                  defaultValue={testCase.expectedResult ?? ""}
                  disabled={busy}
                  key={`exp-${caseId}-${testCase.expectedResult ?? ""}`}
                  minRows={2}
                  onBlur={(event) => {
                    const next = event.target.value;
                    if (next !== (testCase.expectedResult ?? "")) {
                      void saveField({ expectedResult: next });
                    }
                  }}
                />
              </div>
            </div>
          )}

          {activeTab === "Steps" && (
            <StepsEditor
              steps={testCase.steps ?? []}
              busy={busy}
              error={actionError}
              onSave={saveSteps}
              onDismissError={() => setActionError(null)}
              renderStepAttachments={(step, index) => (
                <AttachmentSection
                  scope={`step ${index + 1}`}
                  attachments={step.attachments ?? []}
                  busy={busy}
                  onUpload={(file) => uploadStepAttachment(index, file)}
                  onDelete={(filename) => deleteStepAttachment(index, filename)}
                />
              )}
            />
          )}

          {activeTab === "Attachments" && (
            <AttachmentSection
              scope="this case"
              attachments={testCase.attachments ?? []}
              busy={busy}
              onUpload={uploadCaseAttachment}
              onDelete={deleteCaseAttachment}
              onDownload={(filename) =>
                apiFetch(() =>
                  client.testCases.downloadTestCaseAttachment({
                    id: caseId,
                    filename,
                  }),
                )
              }
            />
          )}

          {activeTab === "History" && <HistoryTab caseId={caseId} />}
        </Tabs.Panel>
      </Tabs>

      {mode === "edit" && testCase && (
        <Dialog title="Edit case" onClose={() => setMode("view")}>
          <CaseForm
            submitLabel="Save changes"
            caseId={testCase.testCaseId}
            initialValues={{
              title: testCase.title ?? "",
              expectedResult: testCase.expectedResult ?? "",
              description: testCase.description ?? "",
              preconditions: testCase.preconditions ?? "",
              priority: testCase.priority ?? "",
              severity: testCase.severity ?? "",
              tags: testCase.tags ?? [],
              // #274: the edit form carries the stored steps, so they can be
              // reordered or edited in place instead of only in the Steps tab.
              steps: testCase.steps ?? [],
            }}
            busy={busy}
            error={actionError}
            onSubmit={updateCase}
            onCancel={() => setMode("view")}
          />
        </Dialog>
      )}

      {mode === "duplicate" && (
        <Dialog title="Duplicate case" onClose={() => setMode("view")}>
          <form
            className="case-form"
            onSubmit={duplicateCase}
            aria-label="Duplicate case form"
          >
            {actionError && <ApiErrorNotice error={actionError} />}

            <div className="form-field">
              <label htmlFor={`${fieldId}-new-id`}>New ID (optional)</label>
              <input
                id={`${fieldId}-new-id`}
                type="text"
                value={newId}
                onChange={(event) => setNewId(event.target.value)}
                aria-describedby={`${fieldId}-new-id-hint`}
              />
              <p className="form-field__hint" id={`${fieldId}-new-id-hint`}>
                Leave blank to derive the copy&apos;s ID from the source.
              </p>
            </div>

            <div className="form-field">
              <label htmlFor={`${fieldId}-new-title`}>
                New title (optional)
              </label>
              <input
                id={`${fieldId}-new-title`}
                type="text"
                value={newTitle}
                onChange={(event) => setNewTitle(event.target.value)}
                aria-describedby={`${fieldId}-new-title-hint`}
              />
              <p className="form-field__hint" id={`${fieldId}-new-title-hint`}>
                Leave blank to keep the source title.
              </p>
            </div>

            <div className="dialog__actions">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setMode("view")}
                disabled={busy}
              >
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={busy}>
                {busy ? "Duplicating…" : "Duplicate case"}
              </button>
            </div>
          </form>
        </Dialog>
      )}

      {mode === "delete" && (
        <Dialog title="Delete case" onClose={() => setMode("view")}>
          <p className="dialog__body">
            Delete “{testCase.title}” ({testCase.testCaseId})? Every test suite
            that holds it loses it, and the case is gone from the project. This
            cannot be undone.
          </p>

          {actionError && <ApiErrorNotice error={actionError} />}

          <div className="dialog__actions">
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setMode("view")}
              disabled={busy}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => void deleteCase()}
              disabled={busy}
            >
              {busy ? "Deleting…" : "Delete case"}
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

/**
 * The case's recorded revisions. Snapshots only advance on qualifying updates
 * (`title`, `steps`, `preconditions`, `expectedResult`), so the list is the
 * API's, never a count of saves.
 */
function HistoryTab({ caseId }: { caseId: string }) {
  const { client } = useAuth();
  // The read result is tagged with the case it belongs to: a different case
  // reads as no history during render, which is the reset the effect used
  // to perform before loading.
  const [history, setHistory] = useState<{
    caseId: string;
    entries: CaseHistoryEntry[] | null;
    error: ApiErrorInfo | null;
  } | null>(null);
  const [snapshot, setSnapshot] = useState<TestCase | null>(null);
  const [snapshotError, setSnapshotError] = useState<ApiErrorInfo | null>(null);

  const loaded = history?.caseId === caseId ? history : null;
  const entries = loaded?.entries ?? null;
  const error = loaded?.error ?? null;

  useEffect(() => {
    let cancelled = false;

    apiFetch(() => client.testCases.listTestCaseHistory({ id: caseId }))
      .then((entriesLoaded) => {
        if (!cancelled) {
          setHistory({ caseId, entries: entriesLoaded, error: null });
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setHistory({
            caseId,
            entries: null,
            error: readApiError(err, "Failed to load case history"),
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [client, caseId]);

  const viewVersion = async (version: number) => {
    setSnapshotError(null);
    try {
      setSnapshot(
        await apiFetch(() =>
          client.testCases.getTestCaseVersion({ id: caseId, version }),
        ),
      );
    } catch (err: unknown) {
      setSnapshotError(readApiError(err, "Failed to read the revision"));
    }
  };

  if (error) {
    return (
      <ErrorState
        code={error.code}
        message={error.message}
        onRetry={() => {
          setHistory((previous) =>
            previous && previous.caseId === caseId
              ? { ...previous, entries: null, error: null }
              : previous,
          );
        }}
      />
    );
  }

  if (entries === null) {
    return <LoadingSkeleton rows={3} columns={1} />;
  }

  if (entries.length === 0) {
    return (
      <EmptyState
        icon={<ClockIcon />}
        message="No revisions yet — they arrive with the first qualifying update."
      />
    );
  }

  return (
    <>
      <ul className="history-list">
        {entries.map((entry) => (
          <li key={entry.version} className="history-list__row">
            <span className="history-list__version">v{entry.version}</span>
            <span className="history-list__when">
              {formatTimestamp(entry.lastModified)}
            </span>
            <span className="history-list__fields">
              {entry.changedFields.join(", ")}
            </span>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => void viewVersion(entry.version)}
            >
              View
            </button>
          </li>
        ))}
      </ul>
      {snapshotError && <ApiErrorNotice error={snapshotError} />}
      {snapshot && (
        <Dialog
          title={`Revision v${snapshot.version} — ${snapshot.title}`}
          onClose={() => setSnapshot(null)}
        >
          <div className="history-snapshot">
            {snapshot.description && (
              <p className="history-snapshot__description">
                {snapshot.description}
              </p>
            )}
            <ol className="history-snapshot__steps">
              {(snapshot.steps ?? []).map((step, index) => (
                <li key={index}>
                  {typeof step === "string" ? step : step.action}
                </li>
              ))}
            </ol>
            <p className="history-snapshot__expected">
              Expected: {snapshot.expectedResult}
            </p>
            <div className="dialog__actions">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setSnapshot(null)}
              >
                Close
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </>
  );
}
