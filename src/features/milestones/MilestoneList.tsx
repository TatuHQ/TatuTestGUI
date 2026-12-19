import { Button, Table, TextInput } from "@mantine/core";
import { useEffect, useState } from "react";
import type {
  Milestone,
  MilestoneProgress,
} from "../../api/generated/index.js";
import { apiFetch } from "../../api/client.js";
import { readApiError, type ApiErrorInfo } from "../../api/errors.js";
import { useAuth } from "../../app/AuthProvider.js";
import { useProjectContext } from "../../app/ProjectContext.js";
import { Dialog } from "../../app/Dialog.js";
import { MilestoneForm, type MilestoneFormValues } from "./MilestoneForm.js";
import {
  buildMilestoneCreateRequest,
  buildMilestoneSelectionOptions,
  type MilestoneSelectionOptions,
} from "./milestoneSelection.js";
import { TargetIcon } from "../../components/Icon.js";
import { RowBreadcrumb } from "../../components/RowBreadcrumb.js";
import {
  EmptyState,
  ErrorState,
  LoadingSkeleton,
} from "../../components/StateViews.js";
import { ProgressBar } from "../../components/ProgressBar.js";

interface MilestoneRow {
  /** The listing key: a rename never moves it. */
  id: string;
  milestone: Milestone;
  /** Null when the progress route failed; the row then carries no bar. */
  progress: MilestoneProgress | null;
}

/**
 * The row's explicit number beside the bar (#275): the pass share as a whole
 * percent and the cases behind it, so the share never has to be read by eye.
 * The API's `passPercentage` arrives unrounded; the compact list label rounds
 * it, and the detail pane keeps the API's exact figure.
 */
function formatMilestoneProgress(progress: MilestoneProgress): string {
  return `${Math.round(progress.passPercentage ?? 0)}% (${progress.passed ?? 0}/${progress.totalCases ?? 0})`;
}

interface MilestoneListProps {
  projectId: string;
  selectedMilestoneId: string | null;
  onSelectMilestone: (id: string) => void;
}

/**
 * Milestones, their progress, and the suites/runs the create form offers all
 * come from the project: the progress route is one cheap request per
 * milestone, and a failure there only removes the bar.
 */
export function MilestoneList({
  projectId,
  selectedMilestoneId,
  onSelectMilestone,
}: MilestoneListProps) {
  const { client } = useAuth();
  const { refreshProjects, announce } = useProjectContext();
  const [rows, setRows] = useState<MilestoneRow[]>([]);
  const [reloadToken, setReloadToken] = useState(0);
  /**
   * The read attempt is tagged with the question it answers — project and
   * reload attempt — so a retry reads as loading during render; the effect
   * needs no synchronous reset of its own.
   */
  const loadKey = `${projectId}\u0000${reloadToken}`;
  const [loadState, setLoadState] = useState<{
    key: string;
    error: ApiErrorInfo | null;
  } | null>(null);
  const loading = loadState?.key !== loadKey;
  const error = loadState?.key === loadKey ? loadState.error : null;
  const [search, setSearch] = useState("");

  const [creating, setCreating] = useState(false);
  const [createBusy, setCreateBusy] = useState(false);
  const [createError, setCreateError] = useState<ApiErrorInfo | null>(null);
  // The create form's option read is tagged with the question it answers —
  // project and the attempt that opened the form. Opening the form bumps
  // the attempt (an event handler may setState freely), so every opening
  // reads as loading during render and the effect needs no synchronous
  // reset of its own.
  const [optionsAttempt, setOptionsAttempt] = useState(0);
  const [options, setOptions] = useState<MilestoneSelectionOptions | null>(
    null,
  );
  const optionsKey = `${projectId}\u0000${optionsAttempt}`;
  const [optionsState, setOptionsState] = useState<{
    key: string;
    error: ApiErrorInfo | null;
  } | null>(null);
  const optionsLoading = creating && optionsState?.key !== optionsKey;
  const optionsError =
    optionsState?.key === optionsKey ? optionsState.error : null;
  const [projectName, setProjectName] = useState(projectId);

  useEffect(() => {
    let cancelled = false;
    apiFetch(() => client.projects.getProject({ id: projectId }))
      .then((project) => {
        if (!cancelled) setProjectName(project.name ?? project.projectId);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [client, projectId]);

  useEffect(() => {
    let cancelled = false;

    apiFetch(() => client.projects.listProjectMilestones({ id: projectId }))
      .then(async (ids) => {
        const loaded = await Promise.all(
          ids.map(async (id) => {
            const milestone = await apiFetch(() =>
              client.milestones.getMilestone({ id }),
            );
            let progress: MilestoneProgress | null = null;
            try {
              progress = await apiFetch(() =>
                client.milestones.getMilestoneProgress({ id }),
              );
            } catch {
              // A milestone whose run set cannot be counted shows no bar.
            }
            return { id, milestone, progress };
          }),
        );
        if (!cancelled) {
          setRows(loaded);
          setLoadState({ key: loadKey, error: null });
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setLoadState({
          key: loadKey,
          error: readApiError(err, "Failed to load milestones"),
        });
      });

    return () => {
      cancelled = true;
    };
  }, [client, projectId, reloadToken, loadKey]);

  useEffect(() => {
    if (!creating) return;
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
  }, [client, creating, projectId, optionsKey]);

  const createMilestone = async (values: MilestoneFormValues) => {
    setCreateBusy(true);
    setCreateError(null);
    try {
      const created = await apiFetch(() =>
        client.projects.addProjectMilestone({
          id: projectId,
          requestBody: buildMilestoneCreateRequest(values),
        }),
      );
      setCreating(false);
      refreshProjects();
      announce(created.message);
      onSelectMilestone(created.id);
      setReloadToken((token) => token + 1);
    } catch (err: unknown) {
      setCreateError(readApiError(err, "Failed to create milestone"));
    } finally {
      setCreateBusy(false);
    }
  };

  const needle = search.trim().toLowerCase();
  const visible = needle
    ? rows.filter(
        (row) =>
          row.id.toLowerCase().includes(needle) ||
          row.milestone.name.toLowerCase().includes(needle),
      )
    : rows;

  if (loading) {
    return <LoadingSkeleton rows={5} columns={4} />;
  }

  if (error) {
    return (
      <ErrorState
        code={error.code}
        message={error.message}
        onRetry={() => setReloadToken((token) => token + 1)}
      />
    );
  }

  return (
    <div className="case-list">
      <div className="case-list__actions">
        <div className="case-list__actions-primary">
          <Button
            size="sm"
            onClick={() => {
              setCreateError(null);
              setOptions(null);
              setOptionsAttempt((attempt) => attempt + 1);
              setCreating(true);
            }}
          >
            + New Milestone
          </Button>
        </div>
        <div className="case-list__actions-secondary">
          <TextInput
            placeholder="Search milestones…"
            aria-label="Search milestones"
            value={search}
            onChange={(event) => setSearch(event.currentTarget.value)}
          />
        </div>
      </div>

      {visible.length === 0 ? (
        <EmptyState
          icon={<TargetIcon />}
          message={
            rows.length === 0
              ? "No milestones yet"
              : "No milestones match the search"
          }
          action={
            rows.length === 0 ? (
              <Button
                onClick={() => {
                  setCreateError(null);
                  setOptions(null);
                  setOptionsAttempt((attempt) => attempt + 1);
                  setCreating(true);
                }}
              >
                + New Milestone
              </Button>
            ) : undefined
          }
        />
      ) : (
        <Table
          className="case-table milestone-table"
          aria-label="Milestones"
          striped
          highlightOnHover
          withRowBorders={false}
        >
          <thead>
            <tr>
              <th className="case-table__th">ID</th>
              <th className="case-table__th">Name</th>
              <th className="case-table__th">Status</th>
              <th className="case-table__th">Progress</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((row) => (
              <tr
                key={row.id}
                className={`case-table__row ${
                  selectedMilestoneId === row.id
                    ? "case-table__row--selected"
                    : ""
                }`}
                onClick={() => onSelectMilestone(row.id)}
              >
                <td className="case-table__td case-table__td--id">
                  <span className="case-table__id">{row.id}</span>
                  <RowBreadcrumb projectName={projectName} />
                </td>
                <td className="case-table__td">{row.milestone.name}</td>
                <td className="case-table__td">
                  {row.milestone.status ?? "—"}
                </td>
                <td className="case-table__td">
                  {row.progress ? (
                    <div className="milestone-progress">
                      <ProgressBar progress={row.progress} />
                      <span className="milestone-progress__text">
                        {formatMilestoneProgress(row.progress)}
                      </span>
                    </div>
                  ) : (
                    "—"
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}

      {creating && (
        <Dialog title="New milestone" onClose={() => setCreating(false)}>
          {optionsLoading ? (
            <LoadingSkeleton rows={3} columns={1} />
          ) : optionsError ? (
            <ErrorState
              code={optionsError.code}
              message={optionsError.message}
            />
          ) : options ? (
            <MilestoneForm
              submitLabel="Create milestone"
              idField
              suiteOptions={options.suites}
              runOptions={options.runs}
              busy={createBusy}
              error={createError}
              onSubmit={createMilestone}
              onCancel={() => setCreating(false)}
            />
          ) : null}
        </Dialog>
      )}
    </div>
  );
}
