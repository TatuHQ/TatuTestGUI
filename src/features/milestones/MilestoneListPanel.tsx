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
import { TargetIcon } from "../../components/Icon.js";

interface MilestoneListPanelProps {
  projectId: string;
  selectedMilestoneId: string | null;
  onSelectMilestone: (milestoneId: string) => void;
}

export function MilestoneListPanel({
  projectId,
  selectedMilestoneId,
  onSelectMilestone,
}: MilestoneListPanelProps) {
  const { client } = useAuth();
  const [milestones, setMilestones] = useState<string[]>([]);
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

    apiFetch(() => client.projects.listProjectMilestones({ id: projectId }))
      .then((listed) => {
        if (!cancelled) {
          setMilestones(listed as unknown as string[]);
          setLoadState({ key: projectId, error: null });
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setLoadState({
            key: projectId,
            error: readApiError(err, "Failed to load milestones"),
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [client, projectId]);

  const createMilestone = async (values: EntityFormValues) => {
    setCreateBusy(true);
    setCreateError(null);
    try {
      const created = await apiFetch(() =>
        client.projects.addProjectMilestone({
          id: projectId,
          requestBody: { name: values.name },
        }),
      );
      setMilestones([...milestones, created.id]);
      setCreating(false);
      onSelectMilestone(created.id);
    } catch (err: unknown) {
      setCreateError(readApiError(err, "Failed to create milestone"));
    } finally {
      setCreateBusy(false);
    }
  };

  return (
    <Stack gap="xs">
      <Group justify="space-between" px="sm" pt="sm">
        <Text fw={700} size="sm">
          Milestones
        </Text>
        <Button
          size="compact-sm"
          variant="subtle"
          title="New milestone"
          aria-label="New milestone"
          onClick={() => setCreating(true)}
        >
          +
        </Button>
      </Group>

      {creating && (
        <Dialog title="New milestone" onClose={() => setCreating(false)}>
          <EntityForm
            submitLabel="Create milestone"
            derivedIdLabel="milestone"
            busy={createBusy}
            error={createError}
            onSubmit={createMilestone}
            onCancel={() => setCreating(false)}
          />
        </Dialog>
      )}

      {loading ? (
        <LoadingSkeleton rows={4} columns={1} />
      ) : error ? (
        <ErrorState code={error.code} message={error.message} />
      ) : milestones.length === 0 ? (
        <EmptyState icon={<TargetIcon />} message="No milestones yet" />
      ) : (
        <Stack gap={2} px={4}>
          {milestones.map((milestoneId) => (
            <NavLink
              key={milestoneId}
              label={milestoneId}
              leftSection={<TargetIcon />}
              active={selectedMilestoneId === milestoneId}
              onClick={() => onSelectMilestone(milestoneId)}
            />
          ))}
        </Stack>
      )}
    </Stack>
  );
}
