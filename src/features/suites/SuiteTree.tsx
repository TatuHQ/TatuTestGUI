import { Button, TextInput } from "@mantine/core";
import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import type {
  CompositionRequest,
  Project,
  TestCase,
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

/**
 * Row windowing (#238), the same model CaseList uses (#173): above this many
 * visible nodes the DOM carries only the scroll window plus overscan, and two
 * spacer rows hold the elided head and tail open so the scroll bar keeps its
 * meaning. Below the threshold nothing is windowed and the tree is plain.
 */
const VIRTUALIZE_AT = 1000;
/** Fixed pixel height of a tree row in windowed mode (see styles.css). */
const ROW_HEIGHT = 36;
const OVERSCAN = 8;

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

/**
 * One row of the flat visible list (#238): the two pinned nodes, each suite
 * header, and — for an expanded suite — the case rows it reveals. `suiteStart`
 * and `suiteEnd` bracket the flat rows a suite owns (header plus its cases),
 * so the renderer can keep cases inside their suite's `role="group"` even
 * when a window edge falls inside that group.
 */
interface TreeRow {
  kind: "pinned" | "suite" | "case";
  key: string;
  pinned?: "all" | "direct";
  suite?: TestSuite;
  testCase?: TestCase;
  /** Flat index of this suite's header row. */
  suiteStart: number;
  /** Flat index just past the suite's last case row (exclusive). */
  suiteEnd: number;
}

function buildVisibleRows(
  filteredSuites: TestSuite[],
  expanded: Set<string>,
): TreeRow[] {
  const rows: TreeRow[] = [
    {
      kind: "pinned",
      pinned: "all",
      key: "pinned-all",
      suiteStart: 0,
      suiteEnd: 1,
    },
    {
      kind: "pinned",
      pinned: "direct",
      key: "pinned-direct",
      suiteStart: 1,
      suiteEnd: 2,
    },
  ];
  for (const suite of filteredSuites) {
    const start = rows.length;
    const header: TreeRow = {
      kind: "suite",
      key: suite.suiteId,
      suite,
      suiteStart: start,
      suiteEnd: start + 1,
    };
    rows.push(header);
    const cases = suite.testCases ?? [];
    if (expanded.has(suite.suiteId)) {
      for (const testCase of cases) {
        rows.push({
          kind: "case",
          key: `${suite.suiteId}/${testCase.testCaseId}`,
          suite,
          testCase,
          suiteStart: start,
          suiteEnd: start + 1 + cases.length,
        });
      }
    }
    header.suiteEnd = rows.length;
  }
  return rows;
}

/**
 * The windowed slice of the flat visible list (#238): rows `start..end-1`
 * reach the DOM once virtualised. An edge that falls inside an expanded
 * suite's cases snaps back to that suite's header so its group still renders.
 * Shared by the render pass and the scroll handler (#279) so both agree on
 * which rows the DOM carries.
 */
function windowBounds(
  scrollTop: number,
  viewHeight: number,
  visible: TreeRow[],
  virtual: boolean,
): { start: number; end: number } {
  if (!virtual) return { start: 0, end: visible.length };
  let start = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
  const topRow = start > 0 ? visible[start] : undefined;
  if (topRow?.kind === "case") {
    start = topRow.suiteStart;
  }
  const end = Math.min(
    visible.length,
    Math.ceil((scrollTop + viewHeight) / ROW_HEIGHT) + OVERSCAN,
  );
  return { start, end };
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
  /**
   * The read attempt is tagged with the question it answers — project and
   * the mutation count that re-reads it — so a re-read reads as loading
   * during render; the effect needs no synchronous reset of its own.
   */
  const loadKey = `${projectId}\u0000${projectsVersion}`;
  const [loadState, setLoadState] = useState<{
    key: string;
    error: ApiErrorInfo | null;
  } | null>(null);
  const loading = loadState?.key !== loadKey;
  const error = loadState?.key === loadKey ? loadState.error : null;
  const [filter, setFilter] = useState("");
  const [expandedSuites, setExpandedSuites] = useState<Set<string>>(new Set());
  const [creating, setCreating] = useState(false);
  const [placement, setPlacement] = useState<PlacementTarget | null>(null);
  const [createBusy, setCreateBusy] = useState(false);
  const [createError, setCreateError] = useState<ApiErrorInfo | null>(null);

  // Windowing geometry (#238): the tree list scrolls itself and reports its
  // top offset and height; only the window intersection with overscan reaches
  // the DOM once the list is long. The roving tabindex walks the flat visible
  // list in windowed mode (APG tree pattern), so arrow keys can land on a row
  // the window reaches only after the scroll it triggers.
  const scrollRef = useRef<HTMLUListElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewHeight, setViewHeight] = useState(0);
  const [focusIndex, setFocusIndex] = useState(0);
  const pendingFocus = useRef<number | null>(null);

  // A filter and the rows it was set against belong to the project they were
  // chosen on, not to the next one the switcher lands on: the reset happens
  // during render when the project changes — the same reset the effect used
  // to perform — so the effect below never resets state synchronously.
  const [resetProjectId, setResetProjectId] = useState(projectId);
  if (resetProjectId !== projectId) {
    setResetProjectId(projectId);
    setFilter("");
    setExpandedSuites(new Set());
    setFocusIndex(0);
  }

  // A new filter is a new question: the view goes back to its top so the hits
  // start in the window rather than scrolled past it (#238, as in #173). The
  // scroll state resets during render when the question changes; the
  // container's own position is moved by an effect that touches the DOM only.
  const scrollKey = `${filter}\u0000${projectId}`;
  const [scrollResetKey, setScrollResetKey] = useState(scrollKey);
  if (scrollResetKey !== scrollKey) {
    setScrollResetKey(scrollKey);
    setScrollTop(0);
  }

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [scrollKey]);

  // The viewport height is read from the container itself: the scroll
  // listener reports it on every scroll, and the observer reports the
  // initial size and any resize — the effect body only subscribes. Keyed on
  // `loading` because the container is gated behind the skeleton: the effect
  // must (re)attach once the list actually mounts, not on first render.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setViewHeight(el.clientHeight));
    observer.observe(el);
    return () => observer.disconnect();
  }, [loading]);

  // Every suite mutation bumps `projectsVersion`, so the tree re-reads the
  // project it lists rather than holding a stale copy of its suites.
  useEffect(() => {
    let cancelled = false;
    apiFetch(() => client.projects.getProject({ id: projectId }))
      .then((data) => {
        if (!cancelled) {
          setProject(data);
          setLoadState({ key: loadKey, error: null });
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setLoadState({
            key: loadKey,
            error: readApiError(err, "Failed to load suites"),
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [client, projectId, projectsVersion, loadKey]);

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

  // The flat visible list the window slices (#238).
  const visible = buildVisibleRows(filteredSuites, expandedSuites);
  const virtual = visible.length > VIRTUALIZE_AT;
  const { start: windowStart, end: windowEnd } = windowBounds(
    scrollTop,
    viewHeight,
    visible,
    virtual,
  );
  const padTop = virtual ? windowStart * ROW_HEIGHT : 0;
  const padBottom = virtual
    ? Math.max(0, (visible.length - windowEnd) * ROW_HEIGHT)
    : 0;

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const nextTop = el.scrollTop;
    setScrollTop(nextTop);
    setViewHeight(el.clientHeight);
    // #279: in windowed mode the focused row carries the roving tabindex;
    // mouse-scrolling it out of the window unmounts it and focus falls to
    // <body>, so the arrow keys die. When the tree holds focus and the
    // focused row is elided, reassign focus and the roving tabindex to the
    // nearest row the new window still renders. Keyboard scroll (focusRow)
    // keeps its target inside the window, and focus elsewhere in the page is
    // left alone.
    if (!virtual) return;
    if (!el.contains(document.activeElement)) return;
    const { start, end } = windowBounds(
      nextTop,
      el.clientHeight,
      visible,
      virtual,
    );
    if (focusIndex >= start && focusIndex < end) return;
    const nearest = focusIndex < start ? start : end - 1;
    pendingFocus.current = nearest;
    setFocusIndex(nearest);
  };

  // Arrow-key focus (windowed mode): scroll the row into the window first
  // when it is elided — an elided row has no DOM node to focus — then focus
  // it once the window renders it.
  const focusRow = (index: number) => {
    const next = Math.max(0, Math.min(index, visible.length - 1));
    const el = scrollRef.current;
    if (el) {
      const top = next * ROW_HEIGHT;
      const bottom = top + ROW_HEIGHT;
      let target = el.scrollTop;
      if (top < target) target = top;
      else if (bottom > target + el.clientHeight)
        target = bottom - el.clientHeight;
      if (target !== el.scrollTop) {
        el.scrollTop = target;
        setScrollTop(target);
        setViewHeight(el.clientHeight);
      }
    }
    setFocusIndex(next);
    const button = scrollRef.current?.querySelector<HTMLButtonElement>(
      `[data-tree-index="${next}"]`,
    );
    if (button) button.focus();
    else pendingFocus.current = next;
  };

  useEffect(() => {
    if (pendingFocus.current === null) return;
    const index = pendingFocus.current;
    const button = scrollRef.current?.querySelector<HTMLButtonElement>(
      `[data-tree-index="${index}"]`,
    );
    if (!button) return;
    pendingFocus.current = null;
    button.focus();
  }, [focusIndex, scrollTop]);

  const onTreeKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
    if (!virtual) return;
    const holder =
      event.target instanceof HTMLElement
        ? event.target.closest("[data-tree-index]")
        : null;
    const current = holder
      ? Number(holder.getAttribute("data-tree-index"))
      : focusIndex;
    const row = visible[current];
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        focusRow(current + 1);
        break;
      case "ArrowUp":
        event.preventDefault();
        focusRow(current - 1);
        break;
      case "Home":
        event.preventDefault();
        focusRow(0);
        break;
      case "End":
        event.preventDefault();
        focusRow(visible.length - 1);
        break;
      case "ArrowRight": {
        event.preventDefault();
        const suite = row?.kind === "suite" ? row.suite : undefined;
        if (suite && (suite.testCases ?? []).length > 0) {
          if (expandedSuites.has(suite.suiteId)) focusRow(current + 1);
          else toggleSuite(suite.suiteId);
        }
        break;
      }
      case "ArrowLeft": {
        event.preventDefault();
        const suite = row?.kind === "suite" ? row.suite : undefined;
        if (suite && expandedSuites.has(suite.suiteId)) {
          toggleSuite(suite.suiteId);
        } else if (row?.kind === "case" && row.suite) {
          focusRow(row.suiteStart);
        }
        break;
      }
    }
  };

  // Row renderers over the flat window (#238). Below the threshold the window
  // is the whole list and no spacer renders, so the DOM matches the plain tree.
  const rowTabIndex = (index: number) =>
    virtual ? (index === focusIndex ? 0 : -1) : undefined;

  const renderPinned = (row: TreeRow, index: number): ReactNode => {
    const isAll = row.pinned === "all";
    const selected = isAll
      ? selectedSuiteId === null
      : selectedSuiteId === DIRECT_SUITE_ID;
    return (
      <li
        key={row.key}
        role="treeitem"
        aria-level={1}
        aria-selected={selected ? true : undefined}
      >
        <button
          type="button"
          data-tree-index={index}
          tabIndex={rowTabIndex(index)}
          onFocus={() => setFocusIndex(index)}
          className={`suite-tree__node suite-tree__node--pinned ${
            selected ? "suite-tree__node--active" : ""
          }`}
          onClick={() => onSelectSuite(isAll ? null : DIRECT_SUITE_ID)}
        >
          <span className="suite-tree__icon" aria-hidden="true">
            {isAll ? <FolderIcon /> : <FileIcon />}
          </span>
          <span className="suite-tree__label">
            {isAll ? "All test cases" : "Directly in project"}
          </span>
          <span className="suite-tree__count">
            {isAll ? totalCaseCount : directCaseCount}
          </span>
        </button>
      </li>
    );
  };

  // The suite's case rows inside its group: only the window slice reaches the
  // DOM, held open by a spacer when a window edge falls inside the group.
  const renderCases = (row: TreeRow): ReactNode[] => {
    const suite = row.suite!;
    const first = row.suiteStart + 1;
    const last = row.suiteEnd;
    const from = virtual ? Math.max(windowStart, first) : first;
    const to = virtual ? Math.min(windowEnd, last) : last;
    const nodes: ReactNode[] = [];
    if (from > first) {
      nodes.push(
        <li
          key={`${row.key}-head-spacer`}
          aria-hidden="true"
          style={{ height: (from - first) * ROW_HEIGHT }}
        />,
      );
    }
    for (let i = from; i < to; i++) {
      const caseRow = visible[i];
      if (!caseRow) continue;
      const testCase = caseRow.testCase;
      if (!testCase) continue;
      nodes.push(
        <li key={caseRow.key} role="none">
          <button
            type="button"
            role="treeitem"
            aria-level={2}
            aria-selected={
              selectedCaseId === testCase.testCaseId ? true : undefined
            }
            data-tree-index={i}
            tabIndex={rowTabIndex(i)}
            onFocus={() => setFocusIndex(i)}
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
        </li>,
      );
    }
    if (to < last) {
      nodes.push(
        <li
          key={`${row.key}-tail-spacer`}
          aria-hidden="true"
          style={{ height: (last - to) * ROW_HEIGHT }}
        />,
      );
    }
    return nodes;
  };

  const renderSuite = (row: TreeRow, index: number): ReactNode => {
    const suite = row.suite!;
    const cases = suite.testCases ?? [];
    const expanded = expandedSuites.has(suite.suiteId);
    const selected = selectedSuiteId === suite.suiteId;
    // When a case is selected the suite is a filter, not the selection: a
    // single-select tree reports exactly one aria-selected node (APG).
    const suiteSelected = selected && (selectedCaseId ?? null) === null;
    return (
      <li
        key={row.key}
        role="treeitem"
        aria-level={1}
        aria-expanded={cases.length > 0 ? expanded : undefined}
        aria-selected={suiteSelected ? true : undefined}
      >
        <button
          type="button"
          data-tree-index={index}
          tabIndex={rowTabIndex(index)}
          onFocus={() => setFocusIndex(index)}
          className={`suite-tree__node ${
            selected ? "suite-tree__node--active" : ""
          }`}
          onClick={() => {
            if (cases.length > 0) {
              toggleSuite(suite.suiteId);
            }
            onSelectSuite(suite.suiteId);
          }}
        >
          <span className="suite-tree__icon" aria-hidden="true">
            {cases.length > 0 ? (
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
        {cases.length > 0 && expanded && (
          <ul role="group">{renderCases(row)}</ul>
        )}
      </li>
    );
  };

  const renderWindow = (): ReactNode[] => {
    const nodes: ReactNode[] = [];
    let i = windowStart;
    while (i < windowEnd) {
      const row = visible[i];
      if (!row) break;
      if (row.kind === "suite") {
        nodes.push(renderSuite(row, i));
        // Its cases render inside the group; skip past them.
        i = row.suiteEnd;
      } else if (row.kind === "pinned") {
        nodes.push(renderPinned(row, i));
        i += 1;
      } else if (row.suite && row.testCase) {
        // Unreachable while the top edge snaps to a suite header; rendered
        // as a standalone level-2 treeitem so no row can be dropped.
        const suite = row.suite;
        const testCase = row.testCase;
        nodes.push(
          <li key={row.key} role="none">
            <button
              type="button"
              role="treeitem"
              aria-level={2}
              aria-selected={
                selectedCaseId === testCase.testCaseId ? true : undefined
              }
              data-tree-index={i}
              tabIndex={rowTabIndex(i)}
              onFocus={() => setFocusIndex(i)}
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
          </li>,
        );
        i += 1;
      } else {
        i += 1;
      }
    }
    return nodes;
  };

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
        <ul
          ref={scrollRef}
          className={`suite-tree__list ${
            virtual ? "suite-tree__list--virtual" : ""
          }`}
          role="tree"
          onScroll={virtual ? onScroll : undefined}
          onKeyDown={virtual ? onTreeKeyDown : undefined}
        >
          {virtual && padTop > 0 && (
            <li aria-hidden="true" style={{ height: padTop }} />
          )}

          {renderWindow()}

          {virtual && padBottom > 0 && (
            <li aria-hidden="true" style={{ height: padBottom }} />
          )}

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
