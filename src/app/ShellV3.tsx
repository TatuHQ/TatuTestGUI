import { useState } from "react";
import { useLocation, useNavigate } from "react-router";
import {
  AppShell,
  Avatar,
  Box,
  Burger,
  Button,
  Group,
  NavLink,
  ScrollArea,
  Text,
  ThemeIcon,
} from "@mantine/core";
import { useAuth } from "./AuthProvider.js";
import { ProjectProvider, useProjectContext } from "./ProjectContext.js";
import { ProjectSwitcher } from "../features/projects/ProjectSwitcher.js";
import { ProjectExplorer } from "../features/projects/ProjectExplorer.js";
import { ProjectDetail } from "../features/projects/ProjectDetail.js";
import { SuiteDetail } from "../features/suites/SuiteDetail.js";
import { DIRECT_SUITE_ID, SuiteTree } from "../features/suites/SuiteTree.js";
import { CaseList } from "../features/cases/CaseList.js";
import { CaseDetail } from "../features/cases/CaseDetail.js";
import { RunList } from "../features/runs/RunList.js";
import { RunListPanel } from "../features/runs/RunListPanel.js";
import { RunDetail } from "../features/runs/RunDetail.js";
import { MilestoneList } from "../features/milestones/MilestoneList.js";
import { MilestoneListPanel } from "../features/milestones/MilestoneListPanel.js";
import { MilestoneDetail } from "../features/milestones/MilestoneDetail.js";
import { WorkflowList } from "../features/workflows/WorkflowList.js";
import { WorkflowListPanel } from "../features/workflows/WorkflowListPanel.js";
import { WorkflowDetail } from "../features/workflows/WorkflowDetail.js";
import { ConfigurationList } from "../features/configurations/ConfigurationList.js";
import { ConfigurationListPanel } from "../features/configurations/ConfigurationListPanel.js";
import { ConfigurationDetail } from "../features/configurations/ConfigurationDetail.js";
import { ReportsView } from "../features/reports/ReportsView.js";
import { GlobalSearch } from "./GlobalSearch.js";
import { ThemeToggle } from "./ThemeToggle.js";
import { Dashboard } from "./Dashboard.js";
import {
  ChartIcon,
  ClipboardIcon,
  ClockIcon,
  PlayIcon,
  SettingsIcon,
  TargetIcon,
} from "../components/Icon.js";

type ModuleId =
  | "dashboard"
  | "cases"
  | "runs"
  | "milestones"
  | "workflows"
  | "configurations"
  | "reports";

const NAV_ITEMS = [
  { id: "dashboard", label: "Dashboard", icon: ChartIcon },
  { id: "cases", label: "Test Cases", icon: ClipboardIcon },
  { id: "runs", label: "Test Runs", icon: PlayIcon },
  { id: "milestones", label: "Milestones", icon: TargetIcon },
  { id: "workflows", label: "Workflows", icon: ClockIcon },
  { id: "configurations", label: "Configurations", icon: SettingsIcon },
  { id: "reports", label: "Reports", icon: ChartIcon },
] as const;

const MODULE_SET = new Set<string>(NAV_ITEMS.map((item) => item.id));

function ShellV3Content() {
  const { username, logout } = useAuth();
  const { selectedProjectId, setSelectedProjectId, selection, setSelection } =
    useProjectContext();
  const navigate = useNavigate();
  const location = useLocation();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const pathSegment = location.pathname.split("/").filter(Boolean)[0] ?? "";
  const activeModule: ModuleId = (
    MODULE_SET.has(pathSegment) ? pathSegment : "dashboard"
  ) as ModuleId;

  const [suiteScope, setSuiteScope] = useState<string | null>(null);

  // A node picked in one project's tree does not describe the next project.
  // Adjusting during render resets the scope in the same pass that adopts
  // the new project — one render short of a commit-then-effect cycle — and
  // lands on the same final state the reset effect produced.
  const [scopeProjectId, setScopeProjectId] = useState(selectedProjectId);
  if (scopeProjectId !== selectedProjectId) {
    setScopeProjectId(selectedProjectId);
    setSuiteScope(null);
  }

  const selectSuite = (suiteId: string | null) => {
    setSuiteScope(suiteId);
    if (suiteId === null || suiteId === DIRECT_SUITE_ID) {
      setSelection(null);
      return;
    }
    setSelection({
      type: "suite",
      id: suiteId,
      projectId: selectedProjectId ?? undefined,
    });
  };

  const handleNavigate = (moduleId: ModuleId) => {
    navigate(`/${moduleId}`);
    setSelection(null);
    setSidebarOpen(false);
  };

  const renderCenter = () => {
    if (activeModule === "reports") {
      return <ReportsView />;
    }

    if (!selectedProjectId) {
      return (
        <Text c="dimmed" ta="center" mt="xl">
          Select a project to view{" "}
          {NAV_ITEMS.find((i) => i.id === activeModule)?.label.toLowerCase() ??
            ""}
        </Text>
      );
    }

    switch (activeModule) {
      case "cases":
        return (
          <CaseList
            projectId={selectedProjectId}
            suiteFilter={suiteScope}
            selectedCaseId={selection?.type === "case" ? selection.id : null}
            onSelectCase={(caseId) =>
              setSelection({
                type: "case",
                id: caseId,
                projectId: selectedProjectId,
              })
            }
            onCreateRun={() => {
              navigate("/runs");
              setSelection(null);
            }}
          />
        );
      case "runs":
        return (
          <RunList
            projectId={selectedProjectId}
            selectedRunId={selection?.type === "run" ? selection.id : null}
            onSelectRun={(runId) =>
              setSelection({
                type: "run",
                id: runId,
                projectId: selectedProjectId,
              })
            }
          />
        );
      case "milestones":
        return (
          <MilestoneList
            projectId={selectedProjectId}
            selectedMilestoneId={
              selection?.type === "milestone" ? selection.id : null
            }
            onSelectMilestone={(milestoneId) =>
              setSelection({
                type: "milestone",
                id: milestoneId,
                projectId: selectedProjectId,
              })
            }
          />
        );
      case "workflows":
        return (
          <WorkflowList
            projectId={selectedProjectId}
            selectedWorkflowId={
              selection?.type === "workflow" ? selection.id : null
            }
            onSelectWorkflow={(workflowId) =>
              setSelection({
                type: "workflow",
                id: workflowId,
                projectId: selectedProjectId,
              })
            }
          />
        );
      case "configurations":
        return (
          <ConfigurationList
            projectId={selectedProjectId}
            selectedConfigId={
              selection?.type === "configuration" ? selection.id : null
            }
            onSelectConfiguration={(configId) =>
              setSelection({
                type: "configuration",
                id: configId,
                projectId: selectedProjectId,
              })
            }
          />
        );
      default:
        return null;
    }
  };

  const renderDetail = () => {
    if (!selection) {
      return (
        <Text c="dimmed" ta="center" mt="xl" px="md">
          Select an entity to see its details
        </Text>
      );
    }

    switch (selection.type) {
      case "project":
        return <ProjectDetail projectId={selection.id} />;
      case "suite":
        return (
          <SuiteDetail suiteId={selection.id} projectId={selection.projectId} />
        );
      case "case":
        return (
          <CaseDetail caseId={selection.id} projectId={selection.projectId} />
        );
      case "run":
        return (
          <RunDetail runId={selection.id} projectId={selection.projectId} />
        );
      case "milestone":
        return (
          <MilestoneDetail
            milestoneId={selection.id}
            projectId={selection.projectId}
          />
        );
      case "workflow":
        return (
          <WorkflowDetail
            onRunCreated={() => void navigate("/runs")}
            workflowId={selection.id}
            projectId={selection.projectId}
          />
        );
      case "configuration":
        return (
          <ConfigurationDetail
            configId={selection.id}
            projectId={selection.projectId}
          />
        );
      default:
        return null;
    }
  };

  const renderLeftPanel = () => {
    if (!selectedProjectId) {
      return <ProjectExplorer />;
    }
    switch (activeModule) {
      case "cases":
        return (
          <SuiteTree
            projectId={selectedProjectId}
            selectedSuiteId={suiteScope}
            selectedCaseId={selection?.type === "case" ? selection.id : null}
            onSelectSuite={selectSuite}
            onSelectCase={(suiteId, caseId) => {
              navigate("/cases");
              setSuiteScope(suiteId);
              setSelection({
                type: "case",
                id: caseId,
                projectId: selectedProjectId ?? undefined,
              });
              setSidebarOpen(false);
            }}
          />
        );
      case "runs":
        return (
          <RunListPanel
            projectId={selectedProjectId}
            selectedRunId={selection?.type === "run" ? selection.id : null}
            onSelectRun={(runId) =>
              setSelection({
                type: "run",
                id: runId,
                projectId: selectedProjectId,
              })
            }
          />
        );
      case "milestones":
        return (
          <MilestoneListPanel
            projectId={selectedProjectId}
            selectedMilestoneId={
              selection?.type === "milestone" ? selection.id : null
            }
            onSelectMilestone={(milestoneId) =>
              setSelection({
                type: "milestone",
                id: milestoneId,
                projectId: selectedProjectId,
              })
            }
          />
        );
      case "workflows":
        return (
          <WorkflowListPanel
            projectId={selectedProjectId}
            selectedWorkflowId={
              selection?.type === "workflow" ? selection.id : null
            }
            onSelectWorkflow={(workflowId) =>
              setSelection({
                type: "workflow",
                id: workflowId,
                projectId: selectedProjectId,
              })
            }
          />
        );
      case "configurations":
        return (
          <ConfigurationListPanel
            projectId={selectedProjectId}
            selectedConfigId={
              selection?.type === "configuration" ? selection.id : null
            }
            onSelectConfiguration={(configId) =>
              setSelection({
                type: "configuration",
                id: configId,
                projectId: selectedProjectId,
              })
            }
          />
        );
      default:
        return null;
    }
  };

  const border = "1px solid var(--mantine-color-default-border)";

  return (
    <AppShell
      header={{ height: 60 }}
      navbar={{
        width: 250,
        breakpoint: "sm",
        collapsed: { mobile: !sidebarOpen },
      }}
      padding={0}
    >
      <AppShell.Header>
        <Group h="100%" px="md" gap="sm" wrap="nowrap">
          <Burger
            opened={sidebarOpen}
            onClick={() => setSidebarOpen((o) => !o)}
            hiddenFrom="sm"
            size="sm"
          />
          <Text fw={700} size="lg">
            TatuTest
          </Text>
          <ProjectSwitcher />
          <Box style={{ flex: 1 }} />
          <GlobalSearch
            onPick={(hit) => {
              setSelectedProjectId(hit.projectId);
              if (hit.type === "case") navigate("/cases");
              if (hit.type === "run") navigate("/runs");
              if (hit.type === "milestone") navigate("/milestones");
              if (hit.type === "configuration") navigate("/configurations");
              if (hit.type === "suite") {
                navigate("/cases");
                setSuiteScope(hit.id);
              }
              if (hit.type === "project") {
                setSuiteScope(null);
                setSidebarOpen(false);
              }
              setSelection({
                type: hit.type,
                id: hit.id,
                projectId: hit.projectId,
              });
            }}
          />
          {/* The theme toggle sits with the account controls, ahead of the
              avatar: it is the one header control that changes the whole page
              rather than the selection, so it stays last and subtle (#270). */}
          <ThemeToggle />
          <Avatar size="sm" radius="xl" color="blue">
            {username?.slice(0, 1).toUpperCase() ?? "U"}
          </Avatar>
          <Text size="sm" fw={500} visibleFrom="sm">
            {username}
          </Text>
          <Button variant="subtle" size="sm" onClick={logout}>
            Sign out
          </Button>
        </Group>
      </AppShell.Header>

      <AppShell.Navbar p="sm">
        <AppShell.Section grow component={ScrollArea}>
          {NAV_ITEMS.map((item) => (
            <NavLink
              key={item.id}
              label={item.label}
              leftSection={
                <ThemeIcon variant="light" size="md">
                  <item.icon />
                </ThemeIcon>
              }
              active={activeModule === item.id}
              onClick={() => handleNavigate(item.id)}
              mb={2}
            />
          ))}
        </AppShell.Section>
      </AppShell.Navbar>

      <AppShell.Main>
        {activeModule === "dashboard" ? (
          <Dashboard onNavigate={handleNavigate} />
        ) : (
          <Box style={{ display: "flex", height: "100%", minHeight: 0 }}>
            <Box
              style={{
                width: 264,
                borderRight: border,
                overflow: "auto",
                flexShrink: 0,
              }}
            >
              {renderLeftPanel()}
            </Box>
            <Box style={{ flex: 1, minWidth: 0, overflow: "auto" }}>
              {renderCenter()}
            </Box>
            <Box
              style={{
                width: 420,
                borderLeft: border,
                overflow: "auto",
                flexShrink: 0,
              }}
            >
              {renderDetail()}
            </Box>
          </Box>
        )}
      </AppShell.Main>
    </AppShell>
  );
}

export function ShellV3() {
  return (
    <ProjectProvider>
      <ShellV3Content />
    </ProjectProvider>
  );
}
