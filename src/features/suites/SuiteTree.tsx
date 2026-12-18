import { Button, TextInput } from "@mantine/core";
import { useEffect, useState } from "react";
import type {
  CompositionRequest,
  Project,
  TestSuite,
} from "../../api/generated/index.js";
import { apiFetch } from "../../api/client.js";
import { readApiError, type ApiErrorInfo } from "../../api/errors.js";
import { useAuth } from "../../app/AuthProvider.js";
import { useProjectContext } from "../../app/ProjectContext.js";
import { Dialog } from "../../app/Dialog.js";
import { EntityForm, type EntityFormValues } from "../../app/EntityForm.js";
import {
  PlacementDialog,
  type PlacementTarget,
} from "../../app/PlacementDialog.js";
import {
  ChevronDownIcon,
  ChevronRightIcon,
  FileIcon,
  FolderIcon,
} from "../../components/Icon.js";
import {
  EmptyState,
  ErrorState,
  LoadingSkeleton,
} from "../../components/StateViews.js";

/**
 * Selection sentinel for the "Directly in project" node: the cases the project
 * holds itself rather than through a suite.
 */
export const DIRECT_SUITE_ID = "__direct__";

interface SuiteTreeProps {
  projectId: string;
  selectedSuiteId: string | null;
  /** The case the detail pane holds, so the leaves can report aria-selected. */
  selectedCaseId?: string | null;
  onSelectSuite: (suiteId: string | null) => void;
  /**
   * A leaf is a case: choosing it scopes the centre list to the suite and
   * selects the case (#178). The tree used to render leaves as inert labels,
   * which read as broken UI.
   */
  onSelectCase: (suiteId: string, caseId: string) => void;
}

function countSuiteCases(suite: TestSuite): number {
  return (suite.testCases ?? []).length;
}

function countProjectCases(project: Project): number {
  const direct = (project.testCases ?? []).length;
  return (project.testSuites ?? []).reduce(
    (total, suite) => total + countSuiteCases(suite),
    direct,
  );
}

interface SuiteTreeNodeProps {
  suite: TestSuite;
  expanded: boolean;
  selected: boolean;
  selectedCaseId: string | null;
  onToggle: (suiteId: string) => void;
  onSelect: (suiteId: string) => void;
  onSelectCase: (suiteId: string, caseId: string) => void;
}

function SuiteTreeNode({
  suite,
  expanded,
  selected,
  selectedCaseId,
  onToggle,
  onSelect,
  onSelectCase,
}: SuiteTreeNodeProps) {
  const cases = suite.testCases ?? [];
  const hasCases = cases.length > 0;
  // When a case is selected the suite is a filter, not the selection: a
  // single-select tree reports exactly one aria-selected node (APG).
  const suiteSelected = selected && selectedCaseId === null;

  return (
    <li
      role="treeitem"
      aria-expanded={hasCases ? expanded : undefined}
      aria-selected={suiteSelected ? true : undefined}
    >
      <button
        type="button"
        className={`suite-tree__node ${selected ? "suite-tree__node--active" : ""}`}
        onClick={() => {
          if (hasCases) {
            onToggle(suite.suiteId);
          }
          onSelect(suite.suiteId);
        }}
      >
        <span className="suite-tree__icon" aria-hidden="true">
          {hasCases ? (
            expanded ? (
              <ChevronDownIcon />
            ) : (
              <ChevronRightIcon />
            )
          ) : (
            <FolderIcon />
          )}
        </span>
        <span className="suite-tree__label">{suite.name}</span>
        <span className="suite-tree__count">{cases.length}</span>
      </button>

      {hasCases && expanded && (
        <ul role="group">
          {cases.map((testCase) => (
            <li key={testCase.testCaseId} role="none">
              <button
                type="button"
                role="treeitem"
                aria-selected={
                  selectedCaseId === testCase.testCaseId ? true : undefined
                }
                className="suite-tree__node suite-tree__node--leaf"
                onClick={() => {
                  onSelectCase(suite.suiteId, testCase.testCaseId);
                }}
              >
                <span className="suite-tree__icon" aria-hidden="true">
                  <FileIcon />
                </span>
                <span className="suite-tree__label">{testCase.title}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

/**
 * The active project's suites as a tree, with the two virtual nodes the case
 * list filters on ("All test cases" and "Directly in project") pinned to the
 * top. The suite document has no parent field, so the tree is one level deep:
 * expanding a suite reveals the cases it holds.
 */
export function SuiteTree({
  projectId,
  selectedSuiteId,
  selectedCaseId,
  onSelectSuite,
  onSelectCase,
}: SuiteTreeProps) {
  const { client } = useAuth();
  const { projectsVersion, refreshProjects, announce } = useProjectContext();
  const [project, setProject] = useState<Project | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiErrorInfo | null>(null);
  const [filter, setFilter] = useState("");
  const [expandedSuites, setExpandedSuites] = useState<Set<string>>(new Set());
  const [creating, setCreating] = useState(false);
  const [placement, setPlacement] = useState<PlacementTarget | null>(null);
  const [createBusy, setCreateBusy] = useState(false);
  const [createError, setCreateError] = useState<ApiErrorInfo | null>(null);

  // Every suite mutation bumps `projectsVersion`, so the tree re-reads the
  // project it lists rather than holding a stale copy of its suites.
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    apiFetch(() => client.projects.getProject({ id: projectId }))
      .then((data) => {
        if (!cancelled) {
          setProject(data);
          setLoading(false);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(readApiError(err, "Failed to load suites"));
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [client, projectId, projectsVersion]);

  // A filter and the rows it was set against belong to the project they were
  // chosen on, not to the next one the switcher lands on.
  useEffect(() => {
    setFilter("");
    setExpandedSuites(new Set());
  }, [projectId]);

  const toggleSuite = (suiteId: string) => {
    setExpandedSuites((prev) => {
      const next = new Set(prev);
      if (next.has(suiteId)) {
        next.delete(suiteId);
      } else {
        next.add(suiteId);
      }
      return next;
    });
  };

  const openCreate = () => {
    setCreateError(null);
    setCreating(true);
  };

  const closeCreate = () => {
    setCreating(false);
    setCreateError(null);
  };

  const createSuite = async (values: EntityFormValues) => {
    setCreateBusy(true);
    setCreateError(null);
    try {
      // The API stores the create body verbatim and validates it against the
      // suite document, so a field the user left empty is left out rather than
      // written as an empty string. `CompositionRequest` documents the body as
      // name-only; the description and tags the schema omits are the fields
      // `TestSuite` declares and the route accepts.
      const requestBody: CompositionRequest & {
        description?: string;
        tags?: string[];
      } = {
        name: values.name,
        ...(values.description ? { description: values.description } : {}),
        ...(values.tags.length > 0 ? { tags: values.tags } : {}),
      };
      const created = await apiFetch(() =>
        client.projects.addProjectTestSuite({ id: projectId, requestBody }),
      );
      closeCreate();
      refreshProjects();
      announce(created.message);
      onSelectSuite(created.id);
    } catch (err: unknown) {
      setCreateError(readApiError(err, "Failed to create suite"));
    } finally {
      setCreateBusy(false);
    }
  };

  const directCaseCount = (project?.testCases ?? []).length;
  const totalCaseCount = project ? countProjectCases(project) : 0;
  const needle = filter.trim().toLowerCase();
  const filteredSuites = (project?.testSuites ?? []).filter((suite) =>
    needle === "" ? true : suite.name.toLowerCase().includes(needle),
  );

  return (
    <div className="suite-tree">
      <div className="suite-tree__header">
        <h2 className="suite-tree__title">Suites</h2>
        <Button
          size="compact-sm"
          variant="subtle"
          title="New suite"
          aria-label="New suite"
          onClick={openCreate}
        >
          +
        </Button>
        {/* #181: the suite action rides the pane toolbar, not the tree rows.
            A button inside a treeitem breaks the ARIA tree's one-focusable-
            per-node rule — the keyboard sweep would be the first to trip —
            so the selected node names the target and the toolbar acts. */}
        <Button
          variant="subtle"
          aria-label="Move/Copy the selected suite"
          disabled={selectedSuiteId === null}
          title={
            selectedSuiteId === null
              ? "Select a suite first"
              : `Move or copy ${selectedSuiteId}`
          }
          onClick={() =>
            selectedSuiteId &&
            setPlacement({
              kind: "suite",
              resourceId: selectedSuiteId,
              label: selectedSuiteId,
            })
          }
        >
          Move/Copy
        </Button>
      </div>

      {creating && (
        <Dialog title="New suite" onClose={closeCreate}>
          <EntityForm
            submitLabel="Create suite"
            derivedIdLabel="suite"
            busy={createBusy}
            error={createError}
            onSubmit={createSuite}
            onCancel={closeCreate}
          />
        </Dialog>
      )}

      <div className="suite-tree__search">
        <TextInput
          type="search"
          placeholder="Filter suites…"
          value={filter}
          onChange={(event) => setFilter(event.currentTarget.value)}
          aria-label="Filter suites"
        />
      </div>

      {loading ? (
        <LoadingSkeleton rows={5} columns={1} />
      ) : error ? (
        <ErrorState
          code={error.code}
          message={error.message}
          onRetry={refreshProjects}
        />
      ) : (
        <ul className="suite-tree__list" role="tree">
          <li
            role="treeitem"
            aria-selected={selectedSuiteId === null ? true : undefined}
          >
            <button
              type="button"
              className={`suite-tree__node suite-tree__node--pinned ${
                selectedSuiteId === null ? "suite-tree__node--active" : ""
              }`}
              onClick={() => onSelectSuite(null)}
            >
              <span className="suite-tree__icon" aria-hidden="true">
                <FolderIcon />
              </span>
              <span className="suite-tree__label">All test cases</span>
              <span className="suite-tree__count">{totalCaseCount}</span>
            </button>
          </li>

          <li
            role="treeitem"
            aria-selected={
              selectedSuiteId === DIRECT_SUITE_ID ? true : undefined
            }
          >
            <button
              type="button"
              className={`suite-tree__node suite-tree__node--pinned ${
                selectedSuiteId === DIRECT_SUITE_ID
                  ? "suite-tree__node--active"
                  : ""
              }`}
              onClick={() => onSelectSuite(DIRECT_SUITE_ID)}
            >
              <span className="suite-tree__icon" aria-hidden="true">
                <FileIcon />
              </span>
              <span className="suite-tree__label">Directly in project</span>
              <span className="suite-tree__count">{directCaseCount}</span>
            </button>
          </li>

          {filteredSuites.map((suite) => (
            <SuiteTreeNode
              key={suite.suiteId}
              suite={suite}
              expanded={expandedSuites.has(suite.suiteId)}
              selected={selectedSuiteId === suite.suiteId}
              selectedCaseId={selectedCaseId ?? null}
              onToggle={toggleSuite}
              onSelect={onSelectSuite}
              onSelectCase={onSelectCase}
            />
          ))}

          {filteredSuites.length === 0 && (
            <li
              className="suite-tree__empty"
              role="treeitem"
              aria-selected={false}
            >
              {needle === "" ? (
                <EmptyState
                  icon={<FolderIcon />}
                  message="No suites yet"
                  action={<Button onClick={openCreate}>+ New Suite</Button>}
                />
              ) : (
                `No suites match “${filter.trim()}”`
              )}
            </li>
          )}
        </ul>
      )}
      {placement && (
        <PlacementDialog
          target={placement}
          onClose={() => setPlacement(null)}
        />
      )}
    </div>
  );
}
