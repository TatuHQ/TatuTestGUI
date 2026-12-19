import { Badge, Button, NativeSelect, Table, TextInput } from "@mantine/core";
import { useEffect, useMemo, useState } from "react";
import type { TestConfiguration, TestRun } from "../../api/generated/index.js";
import { apiFetch } from "../../api/client.js";
import { readApiError, type ApiErrorInfo } from "../../api/errors.js";
import { useAuth } from "../../app/AuthProvider.js";
import { useProjectContext } from "../../app/ProjectContext.js";
import { Dialog } from "../../app/Dialog.js";
import { formatTimestamp } from "../../app/format.js";
import { parseTags } from "../../app/tags.js";
import { RunForm, type RunFormValues } from "./RunForm.js";
import { deriveRunStatus, type RunStatus } from "./results.js";
import {
  buildRunCreateRequest,
  buildRunSelectionOptions,
  type RunSelectionOptions,
} from "./runSelection.js";
import { PlayIcon } from "../../components/Icon.js";
import { RowBreadcrumb } from "../../components/RowBreadcrumb.js";
import {
  EmptyState,
  ErrorState,
  LoadingSkeleton,
} from "../../components/StateViews.js";

interface RunRow {
  /** The listing key: a run document need not carry a `testRunId`. */
  id: string;
  name: string;
  run: TestRun;
}

interface RunListProps {
  projectId: string;
  selectedRunId: string | null;
  onSelectRun: (runId: string) => void;
}

const STATUS_COLOR: Record<string, string> = {
  passed: "green",
  failed: "red",
  blocked: "yellow",
  untested: "gray",
  retest: "blue",
};

const STATUS_SUMMARY: { status: string; label: string }[] = [
  { status: "Passed", label: "passed" },
  { status: "Failed", label: "failed" },
  { status: "Blocked", label: "blocked" },
  { status: "Retest", label: "retest" },
  { status: "Untested", label: "untested" },
];

/** The colour each derived run status (#276) reads as, next to the counts. */
const RUN_STATUS_COLOR: Record<RunStatus, string> = {
  "In progress": "blue",
  Completed: "green",
  Empty: "gray",
};

function statusCounts(run: TestRun): Map<string, number> {
  const counts = new Map<string, number>();
  const recorded = new Set(
    (run.results ?? []).map((result) => result.testCaseId),
  );
  for (const result of run.results ?? []) {
    counts.set(result.status, (counts.get(result.status) ?? 0) + 1);
  }
  const untested = (run.testCases ?? []).filter(
    (testCase) => !recorded.has(testCase.testCaseId),
  ).length;
  if (untested > 0)
    counts.set("Untested", (counts.get("Untested") ?? 0) + untested);
  return counts;
}

export function RunList({
  projectId,
  selectedRunId,
  onSelectRun,
}: RunListProps) {
  const { client } = useAuth();
  const { refreshProjects, announce } = useProjectContext();
  const [rows, setRows] = useState<RunRow[]>([]);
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
  const [configurationFilter, setConfigurationFilter] = useState("");
  const [tagFilter, setTagFilter] = useState("");

  const [creating, setCreating] = useState(false);
  const [createBusy, setCreateBusy] = useState(false);
  const [createError, setCreateError] = useState<ApiErrorInfo | null>(null);
  // The create form's option read is tagged with the question it answers —
  // project and the attempt that opened the form. Opening the form bumps
  // the attempt (an event handler may setState freely), so every opening
  // reads as loading during render and the effect needs no synchronous
  // reset of its own.
  const [optionsAttempt, setOptionsAttempt] = useState(0);
  const [runOptions, setRunOptions] = useState<RunSelectionOptions | null>(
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

    apiFetch(() => client.projects.listProjectTestRuns({ id: projectId }))
      .then(async (ids) => {
        const loaded = await Promise.all(
          ids.map(async (id) => {
            const run = await apiFetch(() =>
              client.testRuns.getTestRun({ id }),
            );
            return { id, name: run.name ?? id, run };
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
          error: readApiError(err, "Failed to load test runs"),
        });
      });

    return () => {
      cancelled = true;
    };
  }, [client, projectId, reloadToken, loadKey]);

  // The cases and suites a run can cover are only read once the form is asked
  // for, so a plain list of runs costs one request per run it lists.
  useEffect(() => {
    if (!creating) return;
    let cancelled = false;

    const loadOptions = async () => {
      const project = await apiFetch(() =>
        client.projects.getProject({ id: projectId }),
      );
      const configIds = await apiFetch(() =>
        client.projects.listProjectConfigurations({ id: projectId }),
      );
      const configurations = await Promise.all(
        configIds.map((configId) =>
          apiFetch(() =>
            client.configurations.getConfiguration({ id: configId }),
          ),
        ),
      );
      return buildRunSelectionOptions(project, configurations);
    };

    loadOptions()
      .then((options) => {
        if (cancelled) return;
        setRunOptions(options);
        setOptionsState({ key: optionsKey, error: null });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setOptionsState({
          key: optionsKey,
          error: readApiError(err, "Failed to load run options"),
        });
      });

    return () => {
      cancelled = true;
    };
  }, [client, creating, projectId, optionsKey]);

  const createRun = async (values: RunFormValues) => {
    if (!runOptions) return;
    setCreateBusy(true);
    setCreateError(null);
    try {
      const created = await apiFetch(() =>
        client.projects.addProjectTestRun({
          id: projectId,
          requestBody: buildRunCreateRequest(values, runOptions),
        }),
      );
      setCreating(false);
      refreshProjects();
      announce(created.message);
      onSelectRun(created.id);
      setReloadToken((token) => token + 1);
    } catch (err: unknown) {
      setCreateError(readApiError(err, "Failed to create test run"));
    } finally {
      setCreateBusy(false);
    }
  };

  const configurationOptions = useMemo(() => {
    const byId = new Map<string, TestConfiguration>();
    for (const row of rows) {
      for (const config of row.run.configurations ?? []) {
        if (config.configId) byId.set(config.configId, config);
      }
    }
    return [...byId.values()];
  }, [rows]);

  const visible = rows.filter((row) => {
    const needle = search.trim().toLowerCase();
    if (
      needle &&
      !row.name.toLowerCase().includes(needle) &&
      !row.id.toLowerCase().includes(needle)
    ) {
      return false;
    }
    if (configurationFilter) {
      const match = (row.run.configurations ?? []).some(
        (config) => config.configId === configurationFilter,
      );
      if (!match) return false;
    }
    const tags = parseTags(tagFilter);
    if (tags.length > 0) {
      const runTags = row.run.tags ?? [];
      if (!tags.every((tag) => runTags.includes(tag))) return false;
    }
    return true;
  });

  if (loading) {
    return <LoadingSkeleton rows={6} columns={6} />;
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
              setRunOptions(null);
              // The attempt bump tags the next options read as a fresh
              // question: the form reads as loading during render, and the
              // effect's callback answers the bump it created.
              setOptionsAttempt((attempt) => attempt + 1);
              setCreating(true);
            }}
          >
            + New Run
          </Button>
          <NativeSelect
            aria-label="Filter by configuration"
            value={configurationFilter}
            onChange={(event) =>
              setConfigurationFilter(event.currentTarget.value)
            }
            data={[
              { value: "", label: "All configurations" },
              ...configurationOptions.map((config) => ({
                value: config.configId,
                label: config.name,
              })),
            ]}
          />
          <TextInput
            placeholder="Filter by tags…"
            aria-label="Filter runs by tags"
            value={tagFilter}
            onChange={(event) => setTagFilter(event.currentTarget.value)}
          />
        </div>
        <div className="case-list__actions-secondary">
          <TextInput
            placeholder="Search runs…"
            aria-label="Search runs"
            value={search}
            onChange={(event) => setSearch(event.currentTarget.value)}
          />
        </div>
      </div>

      {visible.length === 0 ? (
        <EmptyState
          icon={<PlayIcon />}
          message={
            rows.length === 0 ? "No test runs yet" : "No runs match the filters"
          }
          action={
            rows.length === 0 ? (
              <Button
                onClick={() => {
                  setCreateError(null);
                  setRunOptions(null);
                  // Same fresh-question tag as the action-bar opening.
                  setOptionsAttempt((attempt) => attempt + 1);
                  setCreating(true);
                }}
              >
                + New Run
              </Button>
            ) : undefined
          }
        />
      ) : (
        <Table
          className="case-table run-table"
          aria-label="Test runs"
          striped
          highlightOnHover
          withRowBorders={false}
        >
          <thead>
            <tr>
              <th className="case-table__th">ID</th>
              <th className="case-table__th">Name</th>
              <th className="case-table__th">Status</th>
              <th className="case-table__th">Created</th>
              <th className="case-table__th">Status Summary</th>
              <th className="case-table__th">Configuration</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((row) => {
              const counts = statusCounts(row.run);
              // #276: the API carries no run status, so the listing reads one
              // out of the result statuses the run already records — the
              // operator never has to infer "in progress" from the name.
              const runStatus = deriveRunStatus(row.run);
              return (
                <tr
                  key={row.id}
                  className={`case-table__row ${
                    selectedRunId === row.id ? "case-table__row--selected" : ""
                  }`}
                  onClick={() => onSelectRun(row.id)}
                >
                  <td className="case-table__td case-table__td--id">
                    <span className="case-table__id">{row.id}</span>
                    <RowBreadcrumb projectName={projectName} />
                  </td>
                  <td className="case-table__td">{row.name}</td>
                  <td className="case-table__td">
                    <Badge
                      variant="light"
                      color={RUN_STATUS_COLOR[runStatus]}
                      aria-label={`Run status: ${runStatus}`}
                    >
                      {runStatus}
                    </Badge>
                  </td>
                  <td className="case-table__td case-table__td--date">
                    {formatTimestamp(row.run.timestamp)}
                  </td>
                  <td className="case-table__td run-table__badges">
                    {STATUS_SUMMARY.map(({ status, label }) => {
                      const count = counts.get(status) ?? 0;
                      if (count === 0) return null;
                      return (
                        <Badge
                          key={status}
                          variant="light"
                          color={STATUS_COLOR[label] ?? "gray"}
                        >
                          {count} {label}
                        </Badge>
                      );
                    })}
                  </td>
                  <td className="case-table__td">
                    {row.run.configurations?.[0]?.name ?? "—"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      )}

      {creating && (
        <Dialog title="New run" onClose={() => setCreating(false)}>
          {optionsLoading ? (
            <LoadingSkeleton rows={3} columns={1} />
          ) : optionsError ? (
            <ErrorState
              code={optionsError.code}
              message={optionsError.message}
            />
          ) : runOptions ? (
            <RunForm
              submitLabel="Create run"
              suiteOptions={runOptions.suites}
              caseOptions={runOptions.cases}
              configurationOptions={runOptions.configurations}
              busy={createBusy}
              error={createError}
              onSubmit={createRun}
              onCancel={() => setCreating(false)}
            />
          ) : null}
        </Dialog>
      )}
    </div>
  );
}
