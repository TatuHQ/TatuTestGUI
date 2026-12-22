import { Button, NativeSelect, Tabs } from "@mantine/core";
import { useEffect, useId, useState, type FormEvent } from "react";
import type {
  Workflow,
  WorkflowStep,
  WorkflowUpdateRequest,
} from "../../api/generated/index.js";
import { apiFetch } from "../../api/client.js";
import { readApiError, type ApiErrorInfo } from "../../api/errors.js";
import { useAuth } from "../../app/AuthProvider.js";
import { useProjectContext } from "../../app/ProjectContext.js";
import { echoedDocument } from "../../app/echo.js";
import { ApiErrorNotice } from "../../app/ApiErrorNotice.js";
import { Dialog } from "../../app/Dialog.js";
import { toJsonKey } from "../../app/keys.js";
import { LoadingSkeleton } from "../../components/StateViews.js";
import { WarningIcon } from "../../components/Icon.js";
import {
  WorkflowForm,
  MAX_WORKFLOW_STEPS,
  type WorkflowFormValues,
} from "./WorkflowForm.js";
import {
  buildStepSelectData,
  buildWorkflowStepOptions,
  buildWorkflowUpdateRequest,
  firstStep,
  optionKey,
  stepKey,
  stepLabel,
  type WorkflowStepOption,
} from "./workflowSelection.js";

const TABS = ["Details", "Steps"] as const;
type TabName = (typeof TABS)[number];

type Mode = "run" | "view" | "edit" | "duplicate" | "delete";

/**
 * The workflow pane: the stored document plus the project's step targets, so
 * the steps tab can name every step and flag the ones the project no longer
 * resolves. A failed target load leaves the workflow readable with editing
 * disabled — the document is the truth, the options are only the offer.
 */
export function WorkflowDetail({
  workflowId,
  projectId,
  onRunCreated,
}: {
  onRunCreated?: () => void;
  workflowId: string;
  projectId?: string;
}) {
  const { client } = useAuth();
  const { setSelection, refreshProjects, announce } = useProjectContext();
  const fieldId = useId();
  const [runName, setRunName] = useState("");
  const [impact, setImpact] = useState<string | null>(null);
  const [workflow, setWorkflow] = useState<Workflow | null>(null);
  const [mode, setMode] = useState<Mode>("view");
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<ApiErrorInfo | null>(null);
  const [deleting, setDeleting] = useState<number | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  /**
   * The read attempt is tagged with the question it answers — workflow and
   * reload attempt — so a reload reads as loading during render; the effect
   * needs no synchronous reset of its own.
   */
  const loadKey = `${workflowId}\u0000${reloadToken}`;
  const [loadState, setLoadState] = useState<{
    key: string;
    error: ApiErrorInfo | null;
  } | null>(null);
  const loading = loadState?.key !== loadKey;
  const error = loadState?.key === loadKey ? loadState.error : null;
  const [activeTab, setActiveTab] = useState<TabName>("Details");
  const [options, setOptions] = useState<WorkflowStepOption[] | null>(null);
  /**
   * The target read answers its project: a project switch reads the error
   * away during render — the reset the effect used to perform — and the
   * callback answers the project it read.
   */
  const [optionsState, setOptionsState] = useState<{
    key: string;
    error: ApiErrorInfo | null;
  } | null>(null);
  const optionsError =
    optionsState !== null && optionsState.key === projectId
      ? optionsState.error
      : null;
  const [newId, setNewId] = useState("");

  // The pane answers one workflow at a time: switching it goes back to the
  // Details tab during render — the reset the effect used to perform.
  const tabResetKey = `${workflowId}\u0000${projectId ?? ""}`;
  const [tabResetAnswered, setTabResetAnswered] = useState(tabResetKey);
  if (tabResetAnswered !== tabResetKey) {
    setTabResetAnswered(tabResetKey);
    setActiveTab("Details");
  }

  useEffect(() => {
    let cancelled = false;

    apiFetch(() => client.workflows.getWorkflow({ id: workflowId }))
      .then((loaded) => {
        if (!cancelled) {
          setWorkflow(loaded);
          setLoadState({ key: loadKey, error: null });
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setLoadState({
            key: loadKey,
            error: readApiError(err, "Failed to load workflow"),
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [client, workflowId, reloadToken, loadKey]);

  // The targets a step can reference come from the project; they arrive with
  // the document, and a failure here leaves the workflow on screen with the
  // step controls disabled rather than blanking the list.
  useEffect(() => {
    if (!projectId) return;
    let cancelled = false;

    apiFetch(() => client.projects.getProject({ id: projectId }))
      .then((project) => {
        if (cancelled) return;
        setOptions(buildWorkflowStepOptions(project));
        setOptionsState({ key: projectId, error: null });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setOptionsState({
          key: projectId,
          error: readApiError(err, "Failed to load workflow step targets"),
        });
      });

    return () => {
      cancelled = true;
    };
  }, [client, projectId]);

  /** One field, one write: the API partially merges, so the untouched fields stay. */
  const saveField = async (field: WorkflowUpdateRequest) => {
    if (Object.keys(field).length === 0) return;
    setBusy(true);
    setActionError(null);
    try {
      const updated = await apiFetch(() =>
        client.workflows.updateWorkflow({ id: workflowId, requestBody: field }),
      );
      // The stored document rides back in the echo (#459): paint it and skip
      // this panel's re-read.
      const echoed = echoedDocument<Workflow>(updated);
      if (echoed) {
        setWorkflow(echoed);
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
  };

  // Inline-editable name: contentEditable is natively keyboard operable, and
  // the handlers are save-on-blur plus an Enter shortcut, so the heading keeps
  // its semantics without a button role.
  const saveTitle = (event: { currentTarget: HTMLElement }) => {
    const next = (event.currentTarget.textContent ?? "").trim();
    if (!workflow || next.length === 0 || next === workflow.name) return;
    void saveField({ name: next });
  };

  const updateWorkflow = async (values: WorkflowFormValues) => {
    if (!workflow) return;
    const requestBody = buildWorkflowUpdateRequest(workflow, values);
    if (Object.keys(requestBody).length === 0) {
      setMode("view");
      return;
    }

    setBusy(true);
    setActionError(null);
    try {
      const updated = await apiFetch(() =>
        client.workflows.updateWorkflow({ id: workflowId, requestBody }),
      );
      setMode("view");
      const echoed = echoedDocument<Workflow>(updated);
      if (echoed) {
        setWorkflow(echoed);
      } else {
        setReloadToken((token) => token + 1);
      }
      refreshProjects();
      announce(updated.message);
    } catch (err: unknown) {
      setActionError(readApiError(err, "Failed to update workflow"));
    } finally {
      setBusy(false);
    }
  };

  /**
   * The steps travel as the whole array: the API replaces the stored list
   * wholesale, so every change — a retarget, a reorder, a removal, an addition —
   * sends the complete ordered list.
   */
  const saveSteps = async (steps: WorkflowStep[]): Promise<boolean> => {
    setBusy(true);
    setActionError(null);
    try {
      const updated = await apiFetch(() =>
        client.workflows.updateWorkflow({
          id: workflowId,
          requestBody: { steps },
        }),
      );
      const echoed = echoedDocument<Workflow>(updated);
      if (echoed) {
        setWorkflow(echoed);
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

  const retargetStep = async (index: number, key: string) => {
    if (!workflow) return;
    const [kind, id] = [
      key.slice(0, key.indexOf(":")),
      key.slice(key.indexOf(":") + 1),
    ];
    const next = workflow.steps.map((step, position) =>
      position === index
        ? kind === "case"
          ? { testCaseId: id }
          : { suiteId: id }
        : step,
    );
    await saveSteps(next);
  };

  const moveStep = async (index: number, offset: number) => {
    if (!workflow) return;
    const target = index + offset;
    const step = workflow.steps[index];
    const other = workflow.steps[target];
    if (!step || !other) return;
    const next = [...workflow.steps];
    next[index] = other;
    next[target] = step;
    await saveSteps(next);
  };

  // The copy keeps the source's steps; the key it is stored under is what
  // addresses it, so the dialog asks for one.
  const duplicateWorkflow = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = newId.trim();

    setBusy(true);
    setActionError(null);
    try {
      const duplicated = await apiFetch(() =>
        client.workflows.duplicateWorkflow({
          id: workflowId,
          requestBody: trimmed.length > 0 ? { newId: toJsonKey(trimmed) } : {},
        }),
      );
      setNewId("");
      setMode("view");
      refreshProjects();
      announce(duplicated.message);
      setSelection({ type: "workflow", id: duplicated.id, projectId });
    } catch (err: unknown) {
      setActionError(readApiError(err, "Failed to duplicate workflow"));
    } finally {
      setBusy(false);
    }
  };

  // The run list contains IDs only. Stop after the first match and avoid
  // loading entire projects worth of run snapshots in parallel.
  useEffect(() => {
    if (mode !== "delete" || !projectId) return;
    let cancelled = false;
    const checkRuns = async () => {
      const ids = await apiFetch(() =>
        client.projects.listProjectTestRuns({ id: projectId }),
      );
      for (const id of ids) {
        if (cancelled) return;
        const run = await apiFetch(() => client.testRuns.getTestRun({ id }));
        if (run.sourceWorkflowId === workflowId) {
          if (!cancelled)
            setImpact(
              `Run ${run.name ?? id} references this workflow. Its source link will no longer open.`,
            );
          return;
        }
      }
      if (!cancelled) setImpact("");
    };
    void checkRuns().catch(() => {
      if (!cancelled)
        setImpact(
          "Could not verify references to this workflow. Existing runs will keep their snapshots.",
        );
    });
    return () => {
      cancelled = true;
    };
  }, [client, mode, projectId, workflowId]);

  const createRun = async (event: FormEvent) => {
    event.preventDefault();
    const name = runName.trim();
    if (!projectId || !name || busy) return;
    setBusy(true);
    setActionError(null);
    try {
      const created = await apiFetch(() =>
        client.projects.runFromProjectWorkflow({
          id: projectId,
          workflowId,
          requestBody: { name },
        }),
      );
      setMode("view");
      refreshProjects();
      onRunCreated?.();
      setSelection({ type: "run", id: created.id, projectId });
      announce(created.message);
    } catch (err: unknown) {
      setActionError(readApiError(err, "Failed to start workflow run"));
    } finally {
      setBusy(false);
    }
  };

  const deleteWorkflow = async () => {
    setBusy(true);
    setActionError(null);
    try {
      const deleted = await apiFetch(() =>
        projectId
          ? client.projects.deleteProjectWorkflow({ id: projectId, workflowId })
          : client.workflows.deleteWorkflow({ id: workflowId }),
      );
      setMode("view");
      refreshProjects();
      setSelection(null);
      announce(deleted.message);
    } catch (err: unknown) {
      setActionError(readApiError(err, "Failed to delete workflow"));
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return <LoadingSkeleton rows={4} columns={1} />;
  }

  if (error) {
    return <ApiErrorNotice error={error} />;
  }

  if (!workflow) return null;

  const steps = workflow.steps ?? [];
  const covered = new Set(
    (options ?? []).map((option) => optionKey(option.kind, option.id)),
  );
  // A step is flagged only once the project's targets are known: while they
  // are loading, or when the load failed, the project cannot answer yet.
  const isDangling = (step: WorkflowStep): boolean => {
    const key = stepKey(step);
    return key !== null && options !== null && !covered.has(key);
  };

  return (
    <div className="detail-panel">
      <div className="detail-panel__header">
        {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions */}
        <h2
          className="detail-panel__title"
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
          {workflow.name}
        </h2>
        <p className="detail-panel__subtitle">
          Storage key: {workflow.workflowId}
        </p>
      </div>

      <div className="detail-actions">
        {projectId && (
          <Button
            size="xs"
            disabled={busy}
            onClick={() => {
              setActionError(null);
              setRunName("");
              setMode("run");
            }}
          >
            Start run
          </Button>
        )}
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
            setImpact(null);
            setMode("delete");
          }}
        >
          Delete
        </Button>
      </div>

      {actionError && mode === "view" && (
        <div className="detail-panel__error">
          <ApiErrorNotice error={actionError} />
        </div>
      )}

      {mode === "edit" ? (
        optionsError ? (
          <ApiErrorNotice error={optionsError} />
        ) : (
          <WorkflowForm
            submitLabel="Save changes"
            initialValues={{
              name: workflow.name,
              description: workflow.description ?? "",
              workflowId: workflow.workflowId,
              tags: workflow.tags ?? [],
              steps: steps,
            }}
            stepOptions={options ?? undefined}
            busy={busy}
            error={actionError}
            onSubmit={updateWorkflow}
            onCancel={() => {
              setActionError(null);
              setMode("view");
            }}
          />
        )
      ) : (
        <Tabs
          value={activeTab}
          onChange={(value) => {
            if (value) setActiveTab(value as TabName);
          }}
        >
          <Tabs.List aria-label="Workflow sections">
            {TABS.map((tab) => (
              <Tabs.Tab key={tab} value={tab}>
                {tab}
              </Tabs.Tab>
            ))}
          </Tabs.List>
          <Tabs.Panel value={activeTab}>
            {activeTab === "Details" && (
              <>
                {workflow.description && (
                  <div className="detail-field">
                    <div className="detail-field__label">Description</div>
                    <div className="detail-field__value">
                      {workflow.description}
                    </div>
                  </div>
                )}

                <div className="detail-field">
                  <div className="detail-field__label">Tags</div>
                  {(workflow.tags ?? []).length > 0 ? (
                    <span className="case-detail__chips">
                      {(workflow.tags ?? []).map((tag) => (
                        <span key={tag} className="tag">
                          {tag}
                        </span>
                      ))}
                    </span>
                  ) : (
                    <p className="form-field__hint">No tags.</p>
                  )}
                </div>

                <div className="detail-field">
                  <div className="detail-field__label">
                    Steps ({steps.length})
                  </div>
                  <ol className="entity-list" aria-label="Workflow steps">
                    {steps.map((step, index) => (
                      <li key={index} className="entity-list__item">
                        <span className="entity-list__name">
                          {index + 1}.{" "}
                          {stepLabel(step, options ?? []) ?? "(no target)"}
                        </span>
                        {isDangling(step) && (
                          <span className="entity-list__meta">
                            not reachable from this project
                          </span>
                        )}
                      </li>
                    ))}
                  </ol>
                </div>
              </>
            )}

            {activeTab === "Steps" && (
              <div className="steps-editor">
                <div className="steps-editor__header">
                  <div className="detail-field__label">
                    Steps ({steps.length})
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={
                      busy ||
                      options === null ||
                      options.length === 0 ||
                      steps.length >= MAX_WORKFLOW_STEPS
                    }
                    onClick={() =>
                      void saveSteps([
                        ...steps,
                        firstStep(options ?? undefined),
                      ])
                    }
                  >
                    Add step
                  </button>
                </div>

                {optionsError && <ApiErrorNotice error={optionsError} />}

                {steps.length === 0 ? (
                  <p className="steps-editor__empty">No steps recorded.</p>
                ) : (
                  <ol className="steps-list" aria-label="Workflow steps">
                    {steps.map((step, index) => (
                      <li key={index} className="steps-list__item">
                        <div className="workflow-step-row">
                          <span className="steps-list__action">
                            {index + 1}.{" "}
                            {stepLabel(step, options ?? []) ?? "(no target)"}
                          </span>
                          {isDangling(step) && (
                            <span className="steps-list__dangling" role="note">
                              <WarningIcon />
                              The project no longer resolves this target — the
                              workflow refuses to run it until it is retargeted.
                            </span>
                          )}
                        </div>
                        <NativeSelect
                          aria-label={`Step ${index + 1} target`}
                          value={stepKey(step) ?? ""}
                          disabled={busy || options === null}
                          data={buildStepSelectData(
                            steps,
                            index,
                            options ?? undefined,
                          )}
                          onChange={(event) =>
                            void retargetStep(index, event.currentTarget.value)
                          }
                        />
                        <div className="steps-list__controls">
                          <button
                            type="button"
                            className="btn btn-sm btn-ghost"
                            aria-label={`Move up step ${index + 1}`}
                            onClick={() => void moveStep(index, -1)}
                            disabled={busy || index === 0}
                          >
                            Move up
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm btn-ghost"
                            aria-label={`Move down step ${index + 1}`}
                            onClick={() => void moveStep(index, 1)}
                            disabled={busy || index === steps.length - 1}
                          >
                            Move down
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm btn-danger"
                            aria-label={`Delete step ${index + 1}`}
                            onClick={() => {
                              setActionError(null);
                              setDeleting(index);
                            }}
                            disabled={busy}
                          >
                            Delete
                          </button>
                        </div>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            )}
          </Tabs.Panel>
        </Tabs>
      )}

      {deleting !== null && (
        <Dialog title="Delete step" onClose={() => setDeleting(null)}>
          <p className="dialog__body">
            Delete step {deleting + 1} of {steps.length}
            {stepLabel(steps[deleting]!, options ?? [])
              ? `: “${stepLabel(steps[deleting]!, options ?? [])}”`
              : ""}
            ? The remaining steps keep their order.
          </p>

          {actionError && <ApiErrorNotice error={actionError} />}

          <div className="dialog__actions">
            <Button
              variant="subtle"
              onClick={() => setDeleting(null)}
              disabled={busy}
            >
              Cancel
            </Button>
            <Button
              color="red"
              onClick={() => {
                const index = deleting;
                setDeleting(null);
                void saveSteps(
                  steps.filter((_, position) => position !== index),
                );
              }}
              disabled={busy}
            >
              {busy ? "Deleting…" : "Delete step"}
            </Button>
          </div>
        </Dialog>
      )}

      {mode === "run" && (
        <Dialog
          title="Start workflow run"
          onClose={() => {
            if (!busy) setMode("view");
          }}
        >
          <form className="run-form" onSubmit={createRun}>
            <div className="form-field">
              <label htmlFor={`${fieldId}-run-name`}>Run name</label>
              <input
                id={`${fieldId}-run-name`}
                required
                disabled={busy}
                value={runName}
                onChange={(event) => setRunName(event.currentTarget.value)}
              />
            </div>
            {steps.some(isDangling) && (
              <p role="alert">
                This workflow has a missing case or suite. Open Steps to replace
                or remove it before starting a run.
              </p>
            )}
            {actionError && <ApiErrorNotice error={actionError} />}
            <div className="dialog__actions">
              <Button
                type="button"
                variant="subtle"
                disabled={busy}
                onClick={() => setMode("view")}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={busy || !runName.trim() || steps.some(isDangling)}
              >
                {busy ? "Starting…" : "Create run"}
              </Button>
            </div>
          </form>
        </Dialog>
      )}

      {mode === "delete" && (
        <Dialog title="Delete workflow" onClose={() => setMode("view")}>
          <p className="dialog__body">
            Delete “{workflow.name}” (stored as {workflow.workflowId})? The
            cases and suites it steps through stay where they are, and runs made
            from this workflow keep their results. This cannot be undone.
          </p>
          {projectId && impact !== "" && (
            <p role="status">{impact ?? "Checking existing runs…"}</p>
          )}

          {actionError && <ApiErrorNotice error={actionError} />}

          <div className="dialog__actions">
            <Button
              variant="subtle"
              onClick={() => setMode("view")}
              disabled={busy}
            >
              Cancel
            </Button>
            <Button
              color="red"
              onClick={() => void deleteWorkflow()}
              disabled={busy || (!!projectId && impact === null)}
            >
              {busy ? "Deleting…" : "Delete workflow"}
            </Button>
          </div>
        </Dialog>
      )}

      {mode === "duplicate" && (
        <Dialog
          title="Duplicate workflow"
          onClose={() => {
            setNewId("");
            setMode("view");
          }}
        >
          <form
            className="case-form"
            onSubmit={duplicateWorkflow}
            aria-label="Duplicate workflow form"
          >
            {actionError && <ApiErrorNotice error={actionError} />}

            <div className="form-field">
              <label htmlFor={`${fieldId}-new-id`}>New key (optional)</label>
              <input
                id={`${fieldId}-new-id`}
                type="text"
                value={newId}
                onChange={(event) => setNewId(event.target.value)}
                aria-describedby={`${fieldId}-new-id-hint`}
              />
              <p className="form-field__hint" id={`${fieldId}-new-id-hint`}>
                Leave blank to derive the copy&apos;s key from this one. The
                copy keeps the source&apos;s name and steps; a copy is refused
                when any step target is not reachable in its project.
              </p>
            </div>

            <div className="dialog__actions">
              <Button
                variant="subtle"
                onClick={() => {
                  setNewId("");
                  setMode("view");
                }}
                disabled={busy}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? "Duplicating…" : "Duplicate workflow"}
              </Button>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  );
}
