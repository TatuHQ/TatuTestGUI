import { Button, Group, NavLink, Stack, Text } from "@mantine/core";
import { useEffect, useState } from "react";
import { apiFetch } from "../../api/client.js";
import { readApiError, type ApiErrorInfo } from "../../api/errors.js";
import { useAuth } from "../../app/AuthProvider.js";
import {
  EmptyState,
  ErrorState,
  LoadingSkeleton,
} from "../../components/StateViews.js";
import { Dialog } from "../../app/Dialog.js";
import { ClockIcon } from "../../components/Icon.js";
import { WorkflowForm, type WorkflowFormValues } from "./WorkflowForm.js";
import {
  buildWorkflowCreateRequest,
  buildWorkflowStepOptions,
  type WorkflowStepOption,
} from "./workflowSelection.js";

interface WorkflowListPanelProps {
  projectId: string;
  selectedWorkflowId: string | null;
  onSelectWorkflow: (workflowId: string) => void;
}

/**
 * The panel lists the workflows a project owns by their listing key, and the
 * create dialog reads the project's cases and suites once it opens: a step is
 * required, so the form cannot be offered without them.
 */
export function WorkflowListPanel({
  projectId,
  selectedWorkflowId,
  onSelectWorkflow,
}: WorkflowListPanelProps) {
  const { client } = useAuth();
  const [workflows, setWorkflows] = useState<string[]>([]);
  /**
   * The read attempt is tagged with the project it answers, so a project
   * switch reads as loading during render — the reset the effect used to
   * perform — and the effect needs no synchronous reset of its own.
   */
  const [loadState, setLoadState] = useState<{
    key: string;
    error: ApiErrorInfo | null;
  } | null>(null);
  const loading = loadState?.key !== projectId;
  const error = loadState?.key === projectId ? loadState.error : null;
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

  useEffect(() => {
    let cancelled = false;

    apiFetch(() => client.projects.listProjectWorkflows({ id: projectId }))
      .then((listed) => {
        if (!cancelled) {
          setWorkflows(listed as unknown as string[]);
          setLoadState({ key: projectId, error: null });
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setLoadState({
            key: projectId,
            error: readApiError(err, "Failed to load workflows"),
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [client, projectId]);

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
      setWorkflows([...workflows, created.id]);
      setCreating(false);
      onSelectWorkflow(created.id);
    } catch (err: unknown) {
      setCreateError(readApiError(err, "Failed to create workflow"));
    } finally {
      setCreateBusy(false);
    }
  };

  return (
    <Stack gap="xs">
      <Group justify="space-between" px="sm" pt="sm">
        <Text fw={700} size="sm">
          Workflows
        </Text>
        <Button
          size="compact-sm"
          variant="subtle"
          title="New workflow"
          aria-label="New workflow"
          onClick={() => {
            setCreateError(null);
            setOptions(null);
            // The attempt bump tags the next target read as a fresh question:
            // the form reads as loading during render, and the effect's
            // callback answers the bump it created.
            setOptionsAttempt((attempt) => attempt + 1);
            setCreating(true);
          }}
        >
          +
        </Button>
      </Group>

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

      {loading ? (
        <LoadingSkeleton rows={4} columns={1} />
      ) : error ? (
        <ErrorState code={error.code} message={error.message} />
      ) : workflows.length === 0 ? (
        <EmptyState icon={<ClockIcon />} message="No workflows yet" />
      ) : (
        <Stack gap={2} px={4}>
          {workflows.map((workflowId) => (
            <NavLink
              key={workflowId}
              label={workflowId}
              leftSection={<ClockIcon />}
              active={selectedWorkflowId === workflowId}
              onClick={() => onSelectWorkflow(workflowId)}
            />
          ))}
        </Stack>
      )}
    </Stack>
  );
}
