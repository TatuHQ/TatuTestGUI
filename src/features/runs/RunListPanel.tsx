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
import { EntityForm, type EntityFormValues } from "../../app/EntityForm.js";
import { PlayIcon } from "../../components/Icon.js";

interface RunListPanelProps {
  projectId: string;
  selectedRunId: string | null;
  onSelectRun: (runId: string) => void;
}

export function RunListPanel({
  projectId,
  selectedRunId,
  onSelectRun,
}: RunListPanelProps) {
  const { client } = useAuth();
  const [runs, setRuns] = useState<string[]>([]);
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

  useEffect(() => {
    let cancelled = false;

    apiFetch(() => client.projects.listProjectTestRuns({ id: projectId }))
      .then((listed) => {
        if (!cancelled) {
          setRuns(listed as unknown as string[]);
          setLoadState({ key: projectId, error: null });
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setLoadState({
            key: projectId,
            error: readApiError(err, "Failed to load runs"),
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [client, projectId]);

  const createRun = async (values: EntityFormValues) => {
    setCreateBusy(true);
    setCreateError(null);
    try {
      const created = await apiFetch(() =>
        client.projects.addProjectTestRun({
          id: projectId,
          requestBody: { name: values.name },
        }),
      );
      setRuns([...runs, created.id]);
      setCreating(false);
      onSelectRun(created.id);
    } catch (err: unknown) {
      setCreateError(readApiError(err, "Failed to create run"));
    } finally {
      setCreateBusy(false);
    }
  };

  return (
    <Stack gap="xs">
      <Group justify="space-between" px="sm" pt="sm">
        <Text fw={700} size="sm">
          Runs
        </Text>
        <Button
          size="compact-sm"
          variant="subtle"
          title="New run"
          aria-label="New run"
          onClick={() => setCreating(true)}
        >
          +
        </Button>
      </Group>

      {creating && (
        <Dialog title="New run" onClose={() => setCreating(false)}>
          <EntityForm
            submitLabel="Create run"
            derivedIdLabel="run"
            busy={createBusy}
            error={createError}
            onSubmit={createRun}
            onCancel={() => setCreating(false)}
          />
        </Dialog>
      )}

      {loading ? (
        <LoadingSkeleton rows={4} columns={1} />
      ) : error ? (
        <ErrorState code={error.code} message={error.message} />
      ) : runs.length === 0 ? (
        <EmptyState icon={<PlayIcon />} message="No runs yet" />
      ) : (
        <Stack gap={2} px={4}>
          {runs.map((runId) => (
            <NavLink
              key={runId}
              label={runId}
              leftSection={<PlayIcon />}
              active={selectedRunId === runId}
              onClick={() => onSelectRun(runId)}
            />
          ))}
        </Stack>
      )}
    </Stack>
  );
}
