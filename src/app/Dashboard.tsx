import { useEffect, useState } from "react";
import {
  Badge,
  Card,
  Group,
  SimpleGrid,
  Stack,
  Text,
  ThemeIcon,
  Title,
} from "@mantine/core";
import type { Project } from "../api/generated/index.js";
import { apiFetch } from "../api/client.js";
import { readApiError, type ApiErrorInfo } from "../api/errors.js";
import { useAuth } from "./AuthProvider.js";
import { useProjectContext } from "./ProjectContext.js";
import { StorageDiagnosticsPanel } from "./StorageDiagnosticsPanel.js";
import {
  ChartIcon,
  ClipboardIcon,
  PlayIcon,
  SettingsIcon,
  TargetIcon,
} from "../components/Icon.js";

const MODULES = [
  {
    id: "cases",
    label: "Test Cases",
    icon: ClipboardIcon,
    hint: "Manage cases and steps",
  },
  {
    id: "runs",
    label: "Test Runs",
    icon: PlayIcon,
    hint: "Execute and record results",
  },
  {
    id: "milestones",
    label: "Milestones",
    icon: TargetIcon,
    hint: "Track release progress",
  },
  {
    id: "configurations",
    label: "Configurations",
    icon: SettingsIcon,
    hint: "Environment setups",
  },
  {
    id: "reports",
    label: "Reports",
    icon: ChartIcon,
    hint: "Coverage and summary",
  },
] as const;

type NavTarget = "cases" | "runs" | "milestones" | "configurations" | "reports";

export function Dashboard({
  onNavigate,
}: {
  onNavigate: (m: NavTarget) => void;
}) {
  const { client } = useAuth();
  const { setSelectedProjectId, setSelection } = useProjectContext();
  const [projects, setProjects] = useState<Project[]>([]);
  const [error, setError] = useState<ApiErrorInfo | null>(null);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    apiFetch(() => client.projects.listProjects({}))
      .then(async (ids) => {
        const docs = await Promise.all(
          ids.map((id) => apiFetch(() => client.projects.getProject({ id }))),
        );
        if (!cancelled) setProjects(docs);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(readApiError(err, "Failed to load projects"));
      });
    return () => {
      cancelled = true;
    };
  }, [client]);

  const openProject = (id: string) => {
    setSelectedProjectId(id);
    setSelection({ type: "project", id });
    onNavigate("cases");
  };

  return (
    <Stack p="lg" gap="lg">
      <div>
        <Title order={2}>Dashboard</Title>
        <Text c="dimmed" size="sm">
          Overview of your test workspace.
        </Text>
      </div>

      <SimpleGrid cols={{ base: 1, sm: 2, md: 3 }}>
        {MODULES.map((m) => (
          <Card
            key={m.id}
            withBorder
            shadow="sm"
            padding="lg"
            radius="md"
            onClick={() => onNavigate(m.id)}
            style={{ cursor: "pointer" }}
          >
            <Group wrap="nowrap" align="flex-start">
              <ThemeIcon variant="light" size="lg" radius="md">
                <m.icon />
              </ThemeIcon>
              <div>
                <Text fw={600}>{m.label}</Text>
                <Text size="sm" c="dimmed">
                  {m.hint}
                </Text>
              </div>
            </Group>
          </Card>
        ))}
      </SimpleGrid>

      <div>
        <Group justify="space-between" mb="xs">
          <Title order={3}>Projects</Title>
          <Badge variant="light">{projects.length}</Badge>
        </Group>
        {error ? (
          <Text c="red" size="sm">
            {error.message}
          </Text>
        ) : projects.length === 0 ? (
          <Text c="dimmed" size="sm">
            No projects yet.
          </Text>
        ) : (
          <SimpleGrid cols={{ base: 1, sm: 2, md: 3 }}>
            {projects.map((p) => (
              <Card
                key={p.projectId}
                withBorder
                shadow="sm"
                padding="md"
                radius="md"
                onClick={() => openProject(p.projectId)}
                style={{ cursor: "pointer" }}
              >
                <Text fw={600}>{p.name}</Text>
                <Text size="xs" c="dimmed">
                  {p.projectId}
                </Text>
              </Card>
            ))}
          </SimpleGrid>
        )}
      </div>

      {/* Gated inside the panel: rendered only for a system administrator. */}
      <StorageDiagnosticsPanel />
    </Stack>
  );
}
