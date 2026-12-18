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
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiErrorInfo | null>(null);
  const [creating, setCreating] = useState(false);
  const [createBusy, setCreateBusy] = useState(false);
  const [createError, setCreateError] = useState<ApiErrorInfo | null>(null);
  const [options, setOptions] = useState<WorkflowStepOption[] | null>(null);
  const [optionsLoading, setOptionsLoading] = useState(false);
  const [optionsError, setOptionsError] = useState<ApiErrorInfo | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    apiFetch(() => client.projects.listProjectWorkflows({ id: projectId }))
      .then((listed) => {
        if (!cancelled) {
          setWorkflows(listed as unknown as string[]);
          setLoading(false);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(readApiError(err, "Failed to load workflows"));
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [client, projectId]);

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
