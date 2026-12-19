import { Button, Table, TextInput } from "@mantine/core";
import { useEffect, useState } from "react";
import type { Workflow } from "../../api/generated/index.js";
import { apiFetch } from "../../api/client.js";
import { readApiError, type ApiErrorInfo } from "../../api/errors.js";
import { useAuth } from "../../app/AuthProvider.js";
import { useProjectContext } from "../../app/ProjectContext.js";
import { Dialog } from "../../app/Dialog.js";
import { WorkflowForm, type WorkflowFormValues } from "./WorkflowForm.js";
import {
  buildWorkflowCreateRequest,
  buildWorkflowStepOptions,
  type WorkflowStepOption,
} from "./workflowSelection.js";
import { ClockIcon } from "../../components/Icon.js";
import { RowBreadcrumb } from "../../components/RowBreadcrumb.js";
import {
  EmptyState,
  ErrorState,
  LoadingSkeleton,
} from "../../components/StateViews.js";

interface WorkflowRow {
  /** The listing key: a rename never moves it. */
  id: string;
  workflow: Workflow;
}

interface WorkflowListProps {
  projectId: string;
  selectedWorkflowId: string | null;
  onSelectWorkflow: (id: string) => void;
}

/**
 * The workflows a project owns, and the cases and suites the create form
 * offers, all come from the project: the listing answers identifiers, and each
 * document is one read behind them.
 */
export function WorkflowList({
  projectId,
  selectedWorkflowId,
  onSelectWorkflow,
}: WorkflowListProps) {
  const { client } = useAuth();
  const { refreshProjects, announce } = useProjectContext();
  const [rows, setRows] = useState<WorkflowRow[]>([]);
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
  const [options, setOptions] = useState<WorkflowStepOption[] | null>(null);
  // The create form's target read is tagged with the question it answers —
  // project and the attempt that opened the form. Opening the form bumps
  // the attempt (an event handler may setState freely), so every opening
  // reads as loading during render and the effect needs no synchronous
  // reset of its own.
  const [optionsAttempt, setOptionsAttempt] = useState(0);
  const optionsKey = `${projectId}\u0000${optionsAttempt}`;
  const [optionsState, setOptionsState] = useState<{
    key: string;
    error: ApiErrorInfo | null;
  } | null>(null);
  const optionsLoading = creating && optionsState?.key !== optionsKey;
  const optionsError =
    optionsState !== null && optionsState.key === optionsKey
      ? optionsState.error
      : null;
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

    apiFetch(() => client.projects.listProjectWorkflows({ id: projectId }))
      .then(async (ids) => {
        const loaded = await Promise.all(
          ids.map((id) => apiFetch(() => client.workflows.getWorkflow({ id }))),
        );
        if (!cancelled) {
          // The listing key is what addresses the workflow: a document created
          // with an explicit `workflowId` carries an id that differs from its
          // key, and a rename never moves the key.
          setRows(ids.map((id, index) => ({ id, workflow: loaded[index]! })));
          setLoadState({ key: loadKey, error: null });
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setLoadState({
          key: loadKey,
          error: readApiError(err, "Failed to load workflows"),
        });
      });

    return () => {
      cancelled = true;
    };
  }, [client, projectId, reloadToken, loadKey]);

  useEffect(() => {
    if (!creating) return;
    let cancelled = false;

    apiFetch(() => client.projects.getProject({ id: projectId }))
      .then((project) => {
        if (cancelled) return;
        setOptions(buildWorkflowStepOptions(project));
        setOptionsState({ key: optionsKey, error: null });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setOptionsState({
          key: optionsKey,
          error: readApiError(err, "Failed to load workflow step targets"),
        });
      });

    return () => {
      cancelled = true;
    };
  }, [client, creating, projectId, optionsKey]);

  const createWorkflow = async (values: WorkflowFormValues) => {
    setCreateBusy(true);
    setCreateError(null);
    try {
      const created = await apiFetch(() =>
        client.projects.createProjectWorkflow({
          id: projectId,
          requestBody: buildWorkflowCreateRequest(values),
        }),
      );
      setCreating(false);
      refreshProjects();
      announce(created.message);
      onSelectWorkflow(created.id);
      setReloadToken((token) => token + 1);
    } catch (err: unknown) {
      setCreateError(readApiError(err, "Failed to create workflow"));
    } finally {
      setCreateBusy(false);
    }
  };

  const needle = search.trim().toLowerCase();
  const visible = needle
    ? rows.filter(
        (row) =>
          row.id.toLowerCase().includes(needle) ||
          row.workflow.name.toLowerCase().includes(needle) ||
          row.workflow.steps.length.toString().includes(needle) ||
          (row.workflow.tags ?? []).some((tag) =>
            tag.toLowerCase().includes(needle),
          ),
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
              // The attempt bump tags the next target read as a fresh
              // question: the form reads as loading during render, and the
              // effect's callback answers the bump it created.
              setOptionsAttempt((attempt) => attempt + 1);
              setCreating(true);
            }}
          >
            + New Workflow
          </Button>
        </div>
        <div className="case-list__actions-secondary">
          <TextInput
            placeholder="Search workflows…"
            aria-label="Search workflows"
            value={search}
            onChange={(event) => setSearch(event.currentTarget.value)}
          />
        </div>
      </div>

      {visible.length === 0 ? (
        <EmptyState
          icon={<ClockIcon />}
          message={
            rows.length === 0
              ? "No workflows yet"
              : "No workflows match the search"
          }
          action={
            rows.length === 0 ? (
              <Button
                onClick={() => {
                  setCreateError(null);
                  setOptions(null);
                  // Same fresh-question tag as the action-bar opening.
                  setOptionsAttempt((attempt) => attempt + 1);
                  setCreating(true);
                }}
              >
                + New Workflow
              </Button>
            ) : undefined
          }
        />
      ) : (
        <Table
          className="case-table workflow-table"
          aria-label="Workflows"
          striped
          highlightOnHover
          withRowBorders={false}
        >
          <thead>
            <tr>
              <th className="case-table__th">ID</th>
              <th className="case-table__th">Name</th>
              <th className="case-table__th">Steps</th>
              <th className="case-table__th">Tags</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((row) => (
              <tr
                key={row.id}
                className={`case-table__row ${
                  selectedWorkflowId === row.id
                    ? "case-table__row--selected"
                    : ""
                }`}
                onClick={() => onSelectWorkflow(row.id)}
              >
                <td className="case-table__td case-table__td--id">
                  <span className="case-table__id">{row.id}</span>
                  <RowBreadcrumb projectName={projectName} />
                </td>
                <td className="case-table__td">{row.workflow.name}</td>
                <td className="case-table__td">{row.workflow.steps.length}</td>
                <td className="case-table__td">
                  {(row.workflow.tags ?? []).join(", ") || "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}

      {creating && (
        <Dialog title="New workflow" onClose={() => setCreating(false)}>
          {optionsLoading ? (
            <LoadingSkeleton rows={3} columns={1} />
          ) : optionsError ? (
            <ErrorState
              code={optionsError.code}
              message={optionsError.message}
            />
          ) : options ? (
            <WorkflowForm
              submitLabel="Create workflow"
              idField
              stepOptions={options}
              busy={createBusy}
              error={createError}
              onSubmit={createWorkflow}
              onCancel={() => setCreating(false)}
            />
          ) : null}
        </Dialog>
      )}
    </div>
  );
}
