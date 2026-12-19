import { Button, TextInput } from "@mantine/core";
import { useCallback, useEffect, useId, useState, type FormEvent } from "react";
import type {
  Milestone,
  MilestoneProgress,
} from "../../api/generated/index.js";
import { apiFetch } from "../../api/client.js";
import { readApiError, type ApiErrorInfo } from "../../api/errors.js";
import { useAuth } from "../../app/AuthProvider.js";
import { echoedDocument } from "../../app/echo.js";
import { ApiErrorNotice } from "../../app/ApiErrorNotice.js";
import { Dialog } from "../../app/Dialog.js";
import { toJsonKey } from "../../app/keys.js";
import { ProgressBar } from "../../components/ProgressBar.js";
import { LoadingSkeleton } from "../../components/StateViews.js";
import { useProjectContext } from "../../app/ProjectContext.js";
import { MilestoneForm, type MilestoneFormValues } from "./MilestoneForm.js";
import {
  buildMilestoneSelectionOptions,
  buildMilestoneUpdateRequest,
  type MilestoneSelectionOptions,
} from "./milestoneSelection.js";

type Mode = "view" | "edit" | "duplicate" | "delete";

export function MilestoneDetail({
  milestoneId,
  projectId,
}: {
  milestoneId: string;
  projectId?: string;
}) {
  const { client } = useAuth();
  const { setSelection, refreshProjects, announce } = useProjectContext();
  const fieldId = useId();
  const [milestone, setMilestone] = useState<Milestone | null>(null);
  const [progress, setProgress] = useState<MilestoneProgress | null>(null);
  const [mode, setMode] = useState<Mode>("view");
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<ApiErrorInfo | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  /**
   * The read attempt is tagged with the question it answers — milestone and
   * reload attempt — so a retry reads as loading during render; the effect
   * needs no synchronous reset of its own.
   */
  const loadKey = `${milestoneId}\u0000${reloadToken}`;
  const [loadState, setLoadState] = useState<{
    key: string;
    error: ApiErrorInfo | null;
  } | null>(null);
  const loading = loadState?.key !== loadKey;
  const error = loadState?.key === loadKey ? loadState.error : null;
  // The edit form's option read is tagged with the question it answers —
  // project, edit mode and the attempt that opened the form. Opening the
  // form bumps the attempt (an event handler may setState freely), so every
  // opening reads as loading during render and the effect needs no
  // synchronous reset of its own.
  const [optionsAttempt, setOptionsAttempt] = useState(0);
  const [options, setOptions] = useState<MilestoneSelectionOptions | null>(
    null,
  );
  const optionsKey = `${projectId}\u0000${mode}\u0000${optionsAttempt}`;
  const [optionsState, setOptionsState] = useState<{
    key: string;
    error: ApiErrorInfo | null;
  } | null>(null);
  const optionsLoading =
    mode === "edit" && !!projectId && optionsState?.key !== optionsKey;
  const optionsError =
    optionsState?.key === optionsKey ? optionsState.error : null;
  const [newId, setNewId] = useState("");

  // Progress is derived over the linked runs, so an edit re-reads just it;
  // the milestone document itself arrives in the write's echo (#459). A
  // failed refresh keeps the last progress the API actually reported.
  const loadProgress = useCallback(async () => {
    try {
      setProgress(
        await apiFetch(() =>
          client.milestones.getMilestoneProgress({ id: milestoneId }),
        ),
      );
    } catch {
      // left as stored
    }
  }, [client, milestoneId]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      apiFetch(() => client.milestones.getMilestone({ id: milestoneId })),
      apiFetch(() =>
        client.milestones.getMilestoneProgress({ id: milestoneId }),
      ),
    ])
      .then(([m, p]) => {
        if (cancelled) return;
        setMilestone(m);
        setProgress(p);
        setLoadState({ key: loadKey, error: null });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setLoadState({
          key: loadKey,
          error: readApiError(err, "Failed to load milestone"),
        });
      });

    return () => {
      cancelled = true;
    };
  }, [client, milestoneId, reloadToken, loadKey]);

  // The suites and runs a milestone can link are only read once the edit form
  // asks for them, and only while the project it belongs to is known: with no
  // project there is nothing to offer, and the form then leaves the stored
  // links alone rather than showing an empty set as the truth.
  useEffect(() => {
    if (mode !== "edit" || !projectId) return;
    let cancelled = false;

    const loadOptions = async () => {
      const project = await apiFetch(() =>
        client.projects.getProject({ id: projectId }),
      );
      const runIds = await apiFetch(() =>
        client.projects.listProjectTestRuns({ id: projectId }),
      );
      const runs = await Promise.all(
        runIds.map(async (id) => {
          const run = await apiFetch(() => client.testRuns.getTestRun({ id }));
          // The listing key is what a milestone links: a run document need not
          // carry a `testRunId`, and a rename never moves the key.
          return { id, name: run.name ?? id };
        }),
      );
      return buildMilestoneSelectionOptions(project, runs);
    };

    loadOptions()
      .then((loaded) => {
        if (cancelled) return;
        setOptions(loaded);
        setOptionsState({ key: optionsKey, error: null });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setOptionsState({
          key: optionsKey,
          error: readApiError(err, "Failed to load milestone options"),
        });
      });

    return () => {
      cancelled = true;
    };
  }, [client, mode, projectId, optionsKey]);

  // The linked lists name what the milestone links, not the keys it is stored
  // under: a suite is named from its project, a run from its own document.
  // A key whose document cannot be read — or a suite with no project to ask —
  // stays as stored: a name is never invented. The edit form's full option
  // set is still only read once the form is asked for (#275).
  const [suiteNames, setSuiteNames] = useState<Record<string, string>>({});
  const [runNames, setRunNames] = useState<Record<string, string>>({});

  useEffect(() => {
    if (mode === "edit" || !milestone) return;
    const suiteIds = milestone.testSuiteIds ?? [];
    const runIds = milestone.testRunIds ?? [];
    let cancelled = false;

    const loadSuiteNames = async () => {
      if (suiteIds.length === 0 || !projectId) return;
      try {
        const project = await apiFetch(() =>
          client.projects.getProject({ id: projectId }),
        );
        if (cancelled) return;
        const names: Record<string, string> = {};
        for (const suite of project.testSuites ?? []) {
          names[suite.suiteId] = suite.name;
        }
        setSuiteNames(names);
      } catch {
        // The suite keys stay as stored.
      }
    };

    const loadRunNames = async () => {
      const names: Record<string, string> = {};
      await Promise.all(
        runIds.map(async (id) => {
          try {
            const run = await apiFetch(() =>
              client.testRuns.getTestRun({ id }),
            );
            // The listing key is what a milestone links: a run document need
            // not carry a `testRunId`, and a rename never moves the key.
            names[id] = run.name ?? id;
          } catch {
            // This run key stays as stored.
          }
        }),
      );
      if (!cancelled) setRunNames(names);
    };

    void loadSuiteNames();
    void loadRunNames();

    return () => {
      cancelled = true;
    };
  }, [client, mode, milestone, projectId]);

  const startAction = (next: Mode) => {
    setActionError(null);
    // Opening the form clears the options and bumps the attempt, so it never
    // shows an empty set and then swaps itself out under the user's typing —
    // and the fresh attempt reads as loading during render.
    if (next === "edit" && projectId) {
      setOptions(null);
      setOptionsAttempt((attempt) => attempt + 1);
    }
    setMode(next);
  };

  const cancelAction = () => {
    setActionError(null);
    setMode("view");
  };

  const updateMilestone = async (values: MilestoneFormValues) => {
    if (!milestone) return;
    const requestBody = buildMilestoneUpdateRequest(milestone, values);
    if (Object.keys(requestBody).length === 0) {
      setMode("view");
      return;
    }

    setBusy(true);
    setActionError(null);
    try {
      const updated = await apiFetch(() =>
        client.milestones.updateMilestone({ id: milestoneId, requestBody }),
      );
      setMode("view");
      // The write answers with the stored document (#459): paint it and skip
      // this panel's re-read of the milestone. Progress is derived from the
      // linked runs, so it is read again either way.
      void loadProgress();
      const echoed = echoedDocument<Milestone>(updated);
      if (echoed) {
        setMilestone(echoed);
      } else {
        setReloadToken((token) => token + 1);
      }
      refreshProjects();
      announce(updated.message);
    } catch (err: unknown) {
      setActionError(readApiError(err, "Failed to update milestone"));
    } finally {
      setBusy(false);
    }
  };

  // The copy keeps the source's links and derives the same progress; the key
  // it is stored under is what addresses it, so the dialog asks for one.
  const duplicateMilestone = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = newId.trim();

    setBusy(true);
    setActionError(null);
    try {
      const duplicated = await apiFetch(() =>
        client.milestones.duplicateMilestone({
          id: milestoneId,
          requestBody: trimmed.length > 0 ? { newId: toJsonKey(trimmed) } : {},
        }),
      );
      setNewId("");
      setMode("view");
      refreshProjects();
      announce(duplicated.message);
      setSelection({ type: "milestone", id: duplicated.id, projectId });
    } catch (err: unknown) {
      setActionError(readApiError(err, "Failed to duplicate milestone"));
    } finally {
      setBusy(false);
    }
  };

  const deleteMilestone = async () => {
    setBusy(true);
    setActionError(null);
    try {
      const deleted = await apiFetch(() =>
        client.milestones.deleteMilestone({ id: milestoneId }),
      );
      setMode("view");
      refreshProjects();
      setSelection(null);
      announce(deleted.message);
    } catch (err: unknown) {
      setActionError(readApiError(err, "Failed to delete milestone"));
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

  if (!milestone) return null;

  return (
    <div className="detail-panel">
      <div className="detail-panel__header">
        <h2 className="detail-panel__title">{milestone.name}</h2>
        <p className="detail-panel__subtitle">
          Storage key: {milestone.milestoneId}
        </p>
      </div>

      <div className="detail-actions">
        <Button size="xs" onClick={() => startAction("edit")}>
          Edit
        </Button>
        <Button
          size="xs"
          variant="subtle"
          onClick={() => startAction("duplicate")}
        >
          Duplicate
        </Button>
        <Button
          size="xs"
          color="red"
          variant="subtle"
          onClick={() => startAction("delete")}
        >
          Delete
        </Button>
      </div>

      {mode === "edit" ? (
        projectId && optionsLoading ? (
          <LoadingSkeleton rows={4} columns={1} />
        ) : projectId && optionsError ? (
          <ApiErrorNotice error={optionsError} />
        ) : (
          <MilestoneForm
            submitLabel="Save changes"
            initialValues={{
              name: milestone.name,
              description: milestone.description ?? "",
              status: milestone.status ?? "",
              startDate: milestone.startDate ?? "",
              targetDate: milestone.targetDate ?? "",
              suiteIds: milestone.testSuiteIds ?? [],
              runIds: milestone.testRunIds ?? [],
            }}
            suiteOptions={options?.suites}
            runOptions={options?.runs}
            busy={busy}
            error={actionError}
            onSubmit={updateMilestone}
            onCancel={cancelAction}
          />
        )
      ) : (
        <>
          {milestone.description && (
            <div className="detail-field">
              <div className="detail-field__label">Description</div>
              <div className="detail-field__value">{milestone.description}</div>
            </div>
          )}

          {milestone.status && (
            <div className="detail-field">
              <div className="detail-field__label">Status</div>
              <div className="detail-field__value">{milestone.status}</div>
            </div>
          )}

          {milestone.startDate && (
            <div className="detail-field">
              <div className="detail-field__label">Start Date</div>
              <div className="detail-field__value">{milestone.startDate}</div>
            </div>
          )}

          {milestone.targetDate && (
            <div className="detail-field">
              <div className="detail-field__label">Target Date</div>
              <div className="detail-field__value">{milestone.targetDate}</div>
            </div>
          )}

          {progress && (
            <div className="detail-field">
              <div className="detail-field__label">
                Progress ({progress.totalCases} cases)
              </div>
              <ProgressBar progress={progress} withCounts />
            </div>
          )}

          {milestone.testSuiteIds && milestone.testSuiteIds.length > 0 && (
            <div className="detail-field">
              <div className="detail-field__label">
                Linked Suites ({milestone.testSuiteIds.length})
              </div>
              <ul className="entity-list">
                {milestone.testSuiteIds.map((id) => (
                  <li key={id} className="entity-list__item">
                    <span className="entity-list__name">
                      {suiteNames[id] ?? id}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {milestone.testRunIds && milestone.testRunIds.length > 0 && (
            <div className="detail-field">
              <div className="detail-field__label">
                Linked Runs ({milestone.testRunIds.length})
              </div>
              <ul className="entity-list">
                {milestone.testRunIds.map((id) => (
                  <li key={id} className="entity-list__item">
                    <span className="entity-list__name">
                      {runNames[id] ?? id}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}

      {mode === "delete" && (
        <Dialog title="Delete milestone" onClose={cancelAction}>
          <p className="dialog__body">
            Delete “{milestone.name}” (stored as {milestone.milestoneId})? The
            suites and runs it links stay where they are. This cannot be undone.
          </p>

          {actionError && <ApiErrorNotice error={actionError} />}

          <div className="dialog__actions">
            <Button variant="subtle" onClick={cancelAction} disabled={busy}>
              Cancel
            </Button>
            <Button color="red" onClick={deleteMilestone} disabled={busy}>
              {busy ? "Deleting…" : "Delete milestone"}
            </Button>
          </div>
        </Dialog>
      )}

      {mode === "duplicate" && (
        <Dialog title="Duplicate milestone" onClose={cancelAction}>
          <form
            className="case-form"
            onSubmit={duplicateMilestone}
            aria-label="Duplicate milestone form"
          >
            {actionError && <ApiErrorNotice error={actionError} />}

            <div className="form-field">
              <TextInput
                id={`${fieldId}-new-id`}
                label="New key (optional)"
                description="The copy keeps this milestone's name, dates, status and linked suites and runs. Leave blank to derive the copy's key from this one; a new key is one name ending in .json, and the suffix is added for you if you leave it off."
                value={newId}
                onChange={(event) => setNewId(event.currentTarget.value)}
              />
            </div>

            <div className="dialog__actions">
              <Button variant="subtle" onClick={cancelAction} disabled={busy}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? "Duplicating…" : "Duplicate milestone"}
              </Button>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  );
}
