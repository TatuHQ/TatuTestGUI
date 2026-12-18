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
import { SettingsIcon } from "../../components/Icon.js";

interface ConfigurationListPanelProps {
  projectId: string;
  selectedConfigId: string | null;
  onSelectConfiguration: (configId: string) => void;
}

export function ConfigurationListPanel({
  projectId,
  selectedConfigId,
  onSelectConfiguration,
}: ConfigurationListPanelProps) {
  const { client } = useAuth();
  const [configurations, setConfigurations] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiErrorInfo | null>(null);
  const [creating, setCreating] = useState(false);
  const [createBusy, setCreateBusy] = useState(false);
  const [createError, setCreateError] = useState<ApiErrorInfo | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    apiFetch(() => client.projects.listProjectConfigurations({ id: projectId }))
      .then((listed) => {
        if (!cancelled) {
          setConfigurations(listed as unknown as string[]);
          setLoading(false);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(readApiError(err, "Failed to load configurations"));
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [client, projectId]);

  const createConfiguration = async (values: EntityFormValues) => {
    setCreateBusy(true);
    setCreateError(null);
    try {
      const created = await apiFetch(() =>
        client.projects.addProjectConfiguration({
          id: projectId,
          requestBody: { name: values.name },
        }),
      );
      setConfigurations([...configurations, created.id]);
      setCreating(false);
      onSelectConfiguration(created.id);
    } catch (err: unknown) {
      setCreateError(readApiError(err, "Failed to create configuration"));
    } finally {
      setCreateBusy(false);
    }
  };

  return (
    <Stack gap="xs">
      <Group justify="space-between" px="sm" pt="sm">
        <Text fw={700} size="sm">
          Configurations
        </Text>
        <Button
          size="compact-sm"
          variant="subtle"
          title="New configuration"
          aria-label="New configuration"
          onClick={() => setCreating(true)}
        >
          +
        </Button>
      </Group>

      {creating && (
        <Dialog title="New configuration" onClose={() => setCreating(false)}>
          <EntityForm
            submitLabel="Create configuration"
            derivedIdLabel="configuration"
            busy={createBusy}
            error={createError}
            onSubmit={createConfiguration}
            onCancel={() => setCreating(false)}
          />
        </Dialog>
      )}

      {loading ? (
        <LoadingSkeleton rows={4} columns={1} />
      ) : error ? (
        <ErrorState code={error.code} message={error.message} />
      ) : configurations.length === 0 ? (
        <EmptyState icon={<SettingsIcon />} message="No configurations yet" />
      ) : (
        <Stack gap={2} px={4}>
          {configurations.map((configId) => (
            <NavLink
              key={configId}
              label={configId}
              leftSection={<SettingsIcon />}
              active={selectedConfigId === configId}
              onClick={() => onSelectConfiguration(configId)}
            />
          ))}
        </Stack>
      )}
    </Stack>
  );
}
