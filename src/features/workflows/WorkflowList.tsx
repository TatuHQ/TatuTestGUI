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
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiErrorInfo | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [search, setSearch] = useState("");

  const [creating, setCreating] = useState(false);
  const [createBusy, setCreateBusy] = useState(false);
  const [createError, setCreateError] = useState<ApiErrorInfo | null>(null);
  const [options, setOptions] = useState<WorkflowStepOption[] | null>(null);
  const [optionsLoading, setOptionsLoading] = useState(false);
  const [optionsError, setOptionsError] = useState<ApiErrorInfo | null>(null);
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
    setLoading(true);
    setError(null);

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
          setLoading(false);
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(readApiError(err, "Failed to load workflows"));
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [client, projectId, reloadToken]);

  useEffect(() => {
    if (!creating) return;
    let cancelled = false;
    setOptionsLoading(true);
    setOptionsError(null);

    apiFetch(() => client.projects.getProject({ id: projectId }))
      .then((project) => {
        if (cancelled) return;
        setOptions(buildWorkflowStepOptions(project));
        setOptionsLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setOptionsError(
          readApiError(err, "Failed to load workflow step targets"),
        );
        setOptionsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [client, creating, projectId]);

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
