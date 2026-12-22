import { Badge, Button, Table } from "@mantine/core";
import { useEffect, useMemo, useRef, useState } from "react";
import type {
  LastCaseResult,
  Project,
  TestCase,
} from "../../api/generated/index.js";
import { ClipboardIcon } from "../../components/Icon.js";
import { RowBreadcrumb } from "../../components/RowBreadcrumb.js";
import { apiFetch } from "../../api/client.js";
import { readApiError, type ApiErrorInfo } from "../../api/errors.js";
import { useAuth } from "../../app/AuthProvider.js";
import { useProjectContext } from "../../app/ProjectContext.js";
import { Dialog } from "../../app/Dialog.js";
import {
  PlacementDialog,
  type PlacementTarget,
} from "../../app/PlacementDialog.js";
import { parseTags } from "../../app/tags.js";
import { formatTimestamp } from "../../app/format.js";
import {
  RESULT_STATUSES,
  buildResultRequest,
  buildResultRows,
  type ResultStatus,
} from "../runs/results.js";
import { CaseForm, type CaseFormValues } from "./CaseForm.js";
import { DIRECT_SUITE_ID } from "../suites/SuiteTree.js";
import {
  EmptyState,
  ErrorState,
  LoadingSkeleton,
} from "../../components/StateViews.js";

/**
 * Row windowing (#173). Above this many visible cases the DOM carries only
 * the scroll view plus overscan; the elided head and tail are held open by
 * two spacer rows so the scroll bar keeps its meaning. Below the threshold
 * nothing is windowed and the table is plain.
 */
const STATUS_COLOR: Record<string, string> = {
  passed: "green",
  failed: "red",
  blocked: "yellow",
  untested: "gray",
  retest: "blue",
};

const VIRTUALIZE_AT = 1000;
/** The fixed pixel height of a list row in windowed mode (see styles.css). */
const ROW_HEIGHT = 48;
const OVERSCAN = 8;

/** A row of the table: the case document and the parent that carries it. */
interface CaseRow {
  testCase: TestCase;
  /** Suite name for the breadcrumb column; absent for a project-level case. */
  parentPath: string;
  suiteId?: string;
}

interface CaseListProps {
  projectId: string;
  /** `null` = all, `DIRECT_SUITE_ID` = project-level only, else a suite id. */
  suiteFilter: string | null;
  selectedCaseId: string | null;
  onSelectCase: (caseId: string) => void;
  /** Hands off to the runs module, which owns run creation. */
  onCreateRun: () => void;
}

/**
 * One read of the project document answers every scope: it embeds the cases
 * its suites carry plus the ones it holds itself. `GET /test_cases/{id}` on a
 * bare identifier is a 409 when several parents share one — the seeded
 * `TC-LOGIN-1` does — so the list can never be built case by case.
 */
function buildRows(project: Project): CaseRow[] {
  return [
    ...(project.testCases ?? []).map((testCase) => ({
      testCase,
      parentPath: "project root",
    })),
    ...(project.testSuites ?? []).flatMap((suite) =>
      (suite.testCases ?? []).map((testCase) => ({
        testCase,
        parentPath: suite.name,
        suiteId: suite.suiteId,
      })),
    ),
  ];
}

export function CaseList({
  projectId,
  suiteFilter,
  selectedCaseId,
  onSelectCase,
  onCreateRun,
}: CaseListProps) {
  const { client } = useAuth();
  const { projectsVersion, refreshProjects, announce } = useProjectContext();
  const [reloadToken, setReloadToken] = useState(0);
  /**
   * The read result is tagged with the question it answers — project,
   * invalidation version and reload attempt. A change of any of them reads
   * as loading during render, which is the reset the effect used to perform
   * before fetching, so the effect needs no synchronous reset of its own.
   */
  const loadKey = `${projectId}\u0000${projectsVersion}\u0000${reloadToken}`;
  const [snapshot, setSnapshot] = useState<{
    key: string;
    rows: CaseRow[];
    projectName: string;
    lastResults: Map<string, LastCaseResult> | null;
    lastResultsFailed: boolean;
    error: ApiErrorInfo | null;
  } | null>(null);
  const loaded = snapshot?.key === loadKey ? snapshot : null;
  const rows = useMemo(() => loaded?.rows ?? [], [loaded]);
  const projectName = loaded?.projectName ?? projectId;
  const loading = snapshot?.key !== loadKey;
  const error = loaded?.error ?? null;
  // The latest recorded result per case, read once with the project document
  // (GET /reports/last-results, TatuTestAPI#457). Null while loading; a
  // failed read leaves the column on its fallback rather than lying about
  // every case as untested.
  const lastResults = loaded?.lastResults ?? null;
  const lastResultsFailed = loaded?.lastResultsFailed ?? false;

  const [filter, setFilter] = useState("");
  // Windowing geometry: the scroll container reports its top offset and
  // height; only the intersection with the overscan reaches the DOM once the
  // list is long. Inline pixel geometry is the one style no token can carry.
  const scrollRef = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewHeight, setViewHeight] = useState(0);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  // A new question answers with a fresh selection: the reset the effect used
  // to perform happens during render, so toggles keep owning the set freely.
  const [checkedKey, setCheckedKey] = useState(loadKey);
  if (checkedKey !== loadKey) {
    setCheckedKey(loadKey);
    setChecked(new Set());
  }
  // #181: the row action's dialog state; one placement at a time.
  const [placement, setPlacement] = useState<PlacementTarget | null>(null);
  const [bulkTagValue, setBulkTagValue] = useState("");
  const [bulkRunId, setBulkRunId] = useState("");
  const [bulkStatus, setBulkStatus] = useState<ResultStatus>("Passed");
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkResult, setBulkResult] = useState<string | null>(null);
  const [runIds, setRunIds] = useState<string[]>([]);

  const [creating, setCreating] = useState(false);
  const [createBusy, setCreateBusy] = useState(false);
  const [createError, setCreateError] = useState<ApiErrorInfo | null>(null);

  useEffect(() => {
    let cancelled = false;

    // Two reads build the pane: the project document answers the list, and
    // the last-results report answers the column no per-case route can. The
    // report is not allowed to fail the list — a degraded column reads the
    // same way a failed bulk count does — so its rejection is converted at
    // creation: even when the project read fails first, no rejected promise
    // is left unhandled.
    const project = apiFetch(() =>
      client.projects.getProject({ id: projectId }),
    );
    const results = apiFetch(() =>
      client.reports.getLastResultsReport({ projectId }),
    ).then(
      (report) => report,
      () => null,
    );

    project
      .then(async (loadedProject) => {
        if (cancelled) return;
        const report = await results;
        if (cancelled) return;
        setSnapshot({
          key: loadKey,
          rows: buildRows(loadedProject),
          projectName: loadedProject.name ?? loadedProject.projectId,
          lastResults: report
            ? new Map(report.cases.map((entry) => [entry.testCaseId, entry]))
            : null,
          lastResultsFailed: !report,
          error: null,
        });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setSnapshot({
          key: loadKey,
          rows: [],
          projectName: projectId,
          lastResults: null,
          lastResultsFailed: false,
          error: readApiError(err, "Failed to load test cases"),
        });
      });

    return () => {
      cancelled = true;
    };
  }, [client, projectId, projectsVersion, reloadToken, loadKey]);

  // The bulk status change records against a run the operator picks, and the
  // run list is one cheap request made when the toolbar first needs it.
  useEffect(() => {
    if (checked.size === 0 || runIds.length > 0) return;
    let cancelled = false;
    apiFetch(() => client.projects.listProjectTestRuns({ id: projectId }))
      .then((ids) => {
        if (!cancelled) setRunIds(ids);
      })
      .catch(() => {
        // The run picker stays empty; the tag operations do not need it.
      });
    return () => {
      cancelled = true;
    };
  }, [client, projectId, checked.size, runIds.length]);

  const scoped = useMemo(
    () =>
      rows.filter((row) =>
        suiteFilter === null
          ? true
          : suiteFilter === DIRECT_SUITE_ID
            ? row.suiteId === undefined
            : row.suiteId === suiteFilter,
      ),
    [rows, suiteFilter],
  );

  const suiteName = useMemo(() => {
    if (suiteFilter === null || suiteFilter === DIRECT_SUITE_ID) return null;
    const row = rows.find((entry) => entry.suiteId === suiteFilter);
    return row ? row.parentPath : null;
  }, [rows, suiteFilter]);

  // #272: the tag facet — every tag the scoped cases actually carry, most
  // used first, capped so the strip stays a toolbar rather than a wall. It
  // answers "which tags exist here?" and clicking a chip drives the same
  // search predicate as typing the tag.
  const tagFacet = useMemo(() => {
    const counts = new Map<string, number>();
    for (const row of scoped) {
      for (const tag of row.testCase.tags ?? []) {
        counts.set(tag, (counts.get(tag) ?? 0) + 1);
      }
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 10);
  }, [scoped]);

  // #272 (F-01): the search answers ID, title AND tags — the same substring
  // predicate WorkflowList uses for its tag column — so typing "auth" finds
  // the cases tagged `auth` instead of dead-ending on ID naming.
  const needle = filter.trim().toLowerCase();
  const visible = needle
    ? scoped.filter(
        (row) =>
          row.testCase.testCaseId.toLowerCase().includes(needle) ||
          row.testCase.title.toLowerCase().includes(needle) ||
          (row.testCase.tags ?? []).some((tag) =>
            tag.toLowerCase().includes(needle),
          ),
      )
    : scoped;

  const virtual = visible.length > VIRTUALIZE_AT;
  const windowStart = virtual
    ? Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN)
    : 0;
  const windowEnd = virtual
    ? Math.min(
        visible.length,
        Math.ceil((scrollTop + viewHeight) / ROW_HEIGHT) + OVERSCAN,
      )
    : visible.length;
  const window = visible.slice(windowStart, windowEnd);
  const padTop = windowStart * ROW_HEIGHT;
  const padBottom = Math.max(0, (visible.length - windowEnd) * ROW_HEIGHT);

  // A new filter is a new question; the view goes back to its top so the
  // answer starts in the window rather than scrolled past it. The scroll
  // state resets during render when the question changes — the same reset
  // the effect used to perform — while the container's own position is
  // moved by an effect that touches the DOM only.
  const scrollKey = `${filter}\u0000${projectId}\u0000${suiteFilter}`;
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

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    setScrollTop(el.scrollTop);
    setViewHeight(el.clientHeight);
  };

  const allChecked =
    visible.length > 0 &&
    visible.every((row) => checked.has(row.testCase.testCaseId));

  const toggleRow = (caseId: string) => {
    setBulkResult(null);
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(caseId)) next.delete(caseId);
      else next.add(caseId);
      return next;
    });
  };

  const toggleAll = () => {
    setBulkResult(null);
    setChecked(
      allChecked
        ? new Set()
        : new Set(visible.map((r) => r.testCase.testCaseId)),
    );
  };

  const reload = () => setReloadToken((token) => token + 1);

  const applyBulkTags = async (mode: "add" | "remove") => {
    const tags = parseTags(bulkTagValue);
    if (tags.length === 0 || checked.size === 0) return;
    setBulkBusy(true);
    setBulkResult(null);
    let done = 0;
    const failed: string[] = [];
    for (const row of rows) {
      if (!checked.has(row.testCase.testCaseId)) continue;
      const current = row.testCase.tags ?? [];
      const nextTags =
        mode === "add"
          ? [...new Set([...current, ...tags])]
          : current.filter((tag) => !tags.includes(tag));
      try {
        await apiFetch(() =>
          client.testCases.updateTestCase({
            id: row.testCase.testCaseId,
            requestBody: { tags: nextTags },
          }),
        );
        done += 1;
      } catch {
        failed.push(row.testCase.testCaseId);
      }
    }
    setBulkBusy(false);
    setBulkTagValue("");
    refreshProjects();
    const outcome = `${mode === "add" ? "Tagged" : "Untagged"} ${done} of ${checked.size} cases`;
    setBulkResult(
      failed.length > 0
        ? `${outcome}; ${failed.length} failed (${failed.join(", ")})`
        : outcome,
    );
    announce(outcome);
  };

  const applyBulkStatus = async () => {
    if (!bulkRunId || checked.size === 0) return;
    setBulkBusy(true);
    setBulkResult(null);
    try {
      const run = await apiFetch(() =>
        client.testRuns.getTestRun({ id: bulkRunId }),
      );
      const resultRows = buildResultRows(run);
      let done = 0;
      const failed: string[] = [];
      for (const caseId of checked) {
        const row = resultRows.find((r) => r.testCaseId === caseId);
        if (!row) {
          failed.push(caseId);
          continue;
        }
        try {
          await apiFetch(() =>
            client.testRuns.recordTestRunResult({
              id: bulkRunId,
              requestBody: buildResultRequest(
                caseId,
                {
                  status: bulkStatus,
                  notes: row.result?.notes ?? "",
                  durationMs: row.result?.durationMs,
                },
                row.result,
              ),
            }),
          );
          done += 1;
        } catch {
          failed.push(caseId);
        }
      }
      // The column shows recorded results, so the report is read back.
      refreshProjects();
      const outcome = `Recorded ${bulkStatus} for ${done} of ${checked.size} cases in ${bulkRunId}`;
      setBulkResult(
        failed.length > 0
          ? `${outcome}; ${failed.length} skipped (${failed.join(", ")})`
          : outcome,
      );
      announce(outcome);
    } catch (err: unknown) {
      setBulkResult(
        readApiError(err, "Failed to load the run to record against").message,
      );
    } finally {
      setBulkBusy(false);
    }
  };

  /**
   * #273 (F-02): Export carries exactly the rows on screen, and both the file
   * name and the announcement say so. A narrowed export never silently wears
   * the plain project name: the marker keeps it apart from the whole-project
   * dump, and the announcement names the scope that narrowed it.
   */
  const exportScope = [
    ...(suiteFilter === DIRECT_SUITE_ID
      ? ["project-level cases only"]
      : suiteFilter !== null
        ? [`suite “${suiteName ?? suiteFilter}”`]
        : []),
    ...(needle ? [`search “${needle}”`] : []),
  ];

  const exportCases = () => {
    const payload = visible.map((row) => row.testCase);
    const fileName =
      exportScope.length === 0
        ? `${projectId}-cases.json`
        : `${projectId}-cases-filtered.json`;
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(payload, null, 2)], {
        type: "application/json",
      }),
    );
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = fileName;
    anchor.click();
    URL.revokeObjectURL(url);
    announce(
      exportScope.length === 0
        ? `Exported all ${payload.length} cases`
        : `Exported ${payload.length} filtered cases (${exportScope.join(", ")})`,
    );
  };

  const [createdCount, setCreatedCount] = useState(0);
  const submitting = useRef(false);
  const closeCreate = () => {
    if (submitting.current) return;
    setCreating(false);
    if (createdCount > 0) refreshProjects();
    setCreatedCount(0);
  };

  const createCase = async (values: CaseFormValues, another = false) => {
    if (submitting.current) return;
    submitting.current = true;
    setCreateBusy(true);
    setCreateError(null);
    try {
      const requestBody = {
        ...(values.testCaseId
          ? { testCaseId: values.testCaseId }
          : { allocateId: true }),
        title: values.title,
        expectedResult: values.expectedResult,
        ...(values.description ? { description: values.description } : {}),
        ...(values.preconditions
          ? { preconditions: values.preconditions }
          : {}),
        ...(values.priority ? { priority: values.priority } : {}),
        ...(values.severity ? { severity: values.severity } : {}),
        ...(values.tags.length > 0 ? { tags: values.tags } : {}),
      };
      const created = await apiFetch(() =>
        suiteFilter !== null && suiteFilter !== DIRECT_SUITE_ID
          ? client.testSuites.addTestSuiteCase({ id: suiteFilter, requestBody })
          : client.projects.addProjectTestCase({ id: projectId, requestBody }),
      );
      // #274: the composition body carries no steps, so a typed step list
      // lands in ONE update right after the create — never one PUT per step.
      // Zero steps means zero updates: the case is created bare.
      if (values.steps.length > 0) {
        try {
          await apiFetch(() =>
            client.testCases.updateTestCase({
              id: created.id,
              requestBody: { steps: values.steps },
            }),
          );
        } catch (err: unknown) {
          // The case exists; only its steps were lost. The dialog closes
          // either way — resubmitting would clash with the case just created
          // — and the announcement says what did not land.
          setCreatedCount(0);
          setCreating(false);
          refreshProjects();
          announce(
            `${created.message}; the steps were not saved (${readApiError(err, "Failed to save steps").message})`,
          );
          onSelectCase(created.id);
          return;
        }
      }
      if (another) {
        // Refresh once on exit so loading never unmounts the fresh draft.
        setCreatedCount((count) => count + 1);
        announce(`Created ${created.id}. Ready for another case.`);
        return;
      }
      setCreatedCount(0);
      setCreating(false);
      refreshProjects();
      announce(created.message);
      onSelectCase(created.id);
    } catch (err: unknown) {
      setCreateError(readApiError(err, "Failed to create test case"));
    } finally {
      submitting.current = false;
      setCreateBusy(false);
    }
  };

  if (loading) {
    return <LoadingSkeleton rows={8} columns={6} />;
  }

  if (error) {
    return (
      <ErrorState code={error.code} message={error.message} onRetry={reload} />
    );
  }

  return (
    <div className="case-list">
      <nav className="case-list__breadcrumb" aria-label="Breadcrumb">
        <span className="case-list__crumb">{projectName}</span>
        {suiteFilter !== null &&
          suiteFilter !== DIRECT_SUITE_ID &&
          suiteName && (
            <>
              <span className="case-list__crumb-sep" aria-hidden="true">
                /
              </span>
              <span className="case-list__crumb case-list__crumb--current">
                {suiteName}
              </span>
            </>
          )}
        {suiteFilter === DIRECT_SUITE_ID && (
          <>
            <span className="case-list__crumb-sep" aria-hidden="true">
              /
            </span>
            <span className="case-list__crumb case-list__crumb--current">
              Directly in project
            </span>
          </>
        )}
      </nav>

      <div className="case-list__actions">
        <div className="case-list__actions-primary">
          <button className="btn btn-primary" onClick={onCreateRun}>
            Create test run
          </button>
          <button
            className="btn btn-ghost"
            onClick={exportCases}
            disabled={visible.length === 0}
            title={
              exportScope.length === 0
                ? "Download every case in the project as JSON"
                : "Download the filtered cases shown as JSON"
            }
          >
            Export
          </button>
        </div>
        <div className="case-list__actions-secondary">
          <button
            className="btn btn-primary btn-sm"
            onClick={() => {
              setCreateError(null);
              setCreating(true);
            }}
          >
            + New Case
          </button>
          <input
            type="search"
            className="case-list__search"
            placeholder="Search cases or tags…"
            aria-label="Search cases"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
          />
          {/* #272: the count speaks for the FULL filtered set — the model,
              not the rendered window — so a tag search can be trusted as
              complete (F-01: "how do I know there isn't one hiding?"). */}
          <span className="case-list__count">
            {needle.length > 0
              ? `${visible.length} of ${scoped.length} cases`
              : `${scoped.length} ${scoped.length === 1 ? "case" : "cases"}`}
          </span>
        </div>
      </div>

      {tagFacet.length > 0 && (
        <div
          className="case-list__tag-facet"
          role="group"
          aria-label="Filter cases by tag"
        >
          {tagFacet.map(([tag, count]) => (
            <button
              key={tag}
              className={`tag case-list__tag-chip ${
                needle === tag.toLowerCase()
                  ? "case-list__tag-chip--active"
                  : ""
              }`}
              aria-pressed={needle === tag.toLowerCase()}
              title={`${count} ${count === 1 ? "case" : "cases"} tagged ${tag}`}
              onClick={() => setFilter(tag)}
            >
              {tag}
            </button>
          ))}
        </div>
      )}

      {checked.size > 0 && (
        <div
          className="bulk-toolbar"
          role="toolbar"
          aria-label="Bulk case operations"
        >
          <span className="bulk-toolbar__count">{checked.size} selected</span>
          <input
            className="bulk-toolbar__tags"
            type="text"
            placeholder="tags, comma, separated"
            aria-label="Tags for bulk operations"
            value={bulkTagValue}
            onChange={(event) => setBulkTagValue(event.target.value)}
          />
          <button
            className="btn btn-ghost btn-sm"
            onClick={() => void applyBulkTags("add")}
            disabled={bulkBusy}
          >
            Add tags
          </button>
          <button
            className="btn btn-ghost btn-sm"
            onClick={() => void applyBulkTags("remove")}
            disabled={bulkBusy}
          >
            Remove tags
          </button>
          <label className="bulk-toolbar__field">
            <span className="sr-only">Record status against run</span>
            <select
              className="bulk-toolbar__select"
              value={bulkRunId}
              onChange={(event) => setBulkRunId(event.target.value)}
              aria-label="Run to record against"
            >
              <option value="">Run…</option>
              {runIds.map((id) => (
                <option key={id} value={id}>
                  {id}
                </option>
              ))}
            </select>
            <select
              className="bulk-toolbar__select"
              value={bulkStatus}
              onChange={(event) =>
                setBulkStatus(event.target.value as ResultStatus)
              }
              aria-label="Status to record"
            >
              {RESULT_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {status}
                </option>
              ))}
            </select>
            <button
              className="btn btn-ghost btn-sm"
              onClick={() => void applyBulkStatus()}
              disabled={bulkBusy || bulkRunId.length === 0}
            >
              Record status
            </button>
          </label>
          <button
            className="btn btn-ghost btn-sm"
            onClick={() => {
              setChecked(new Set());
              setBulkResult(null);
            }}
          >
            Clear selection
          </button>
          {bulkBusy && (
            <span className="bulk-toolbar__status" role="status">
              Working…
            </span>
          )}
        </div>
      )}
      {bulkResult && (
        <p className="bulk-toolbar__result" role="status">
          {bulkResult}
        </p>
      )}

      {visible.length === 0 ? (
        <EmptyState
          icon={<ClipboardIcon />}
          message={
            needle.length > 0
              ? "No test cases match the search"
              : "No test cases found"
          }
          action={
            needle.length === 0 ? (
              <button
                className="btn btn-primary"
                onClick={() => {
                  setCreateError(null);
                  setCreating(true);
                }}
              >
                + New Case
              </button>
            ) : undefined
          }
        />
      ) : (
        <div
          ref={scrollRef}
          className={`case-list__scroll ${virtual ? "case-list__scroll--virtual" : ""}`}
          onScroll={onScroll}
          tabIndex={virtual ? 0 : undefined}
          role={virtual ? "region" : undefined}
          aria-label={virtual ? "Test cases, scrollable" : undefined}
        >
          <Table
            className="case-table"
            role="grid"
            aria-label="Test cases"
            striped
            highlightOnHover
            withRowBorders={false}
          >
            <thead>
              <tr>
                <th className="case-table__th case-table__th--check">
                  <input
                    type="checkbox"
                    aria-label="Select all"
                    checked={allChecked}
                    onChange={toggleAll}
                  />
                </th>
                <th className="case-table__th">ID</th>
                <th className="case-table__th">Title</th>
                <th className="case-table__th">Tags</th>
                <th className="case-table__th">Last Results</th>
                <th className="case-table__th">Updated</th>
              </tr>
            </thead>
            <tbody>
              {virtual && padTop > 0 && (
                <tr
                  aria-hidden="true"
                  style={{ height: padTop, background: "transparent" }}
                >
                  <td colSpan={6} />
                </tr>
              )}
              {window.map((row) => {
                const { testCase } = row;
                return (
                  <tr
                    key={`${row.suiteId ?? "direct"}/${testCase.testCaseId}`}
                    className={`case-table__row ${
                      selectedCaseId === testCase.testCaseId
                        ? "case-table__row--selected"
                        : ""
                    }`}
                    onClick={() => onSelectCase(testCase.testCaseId)}
                  >
                    <td className="case-table__td">
                      <input
                        type="checkbox"
                        aria-label={`Select ${testCase.testCaseId}`}
                        checked={checked.has(testCase.testCaseId)}
                        onClick={(event) => event.stopPropagation()}
                        onChange={() => toggleRow(testCase.testCaseId)}
                      />
                    </td>
                    <td className="case-table__td case-table__td--id">
                      <span className="case-table__id">
                        {testCase.testCaseId}
                      </span>
                      <RowBreadcrumb
                        projectName={projectName}
                        suiteName={
                          row.parentPath === "project root"
                            ? undefined
                            : row.parentPath
                        }
                      />
                      <Button
                        size="xs"
                        variant="subtle"
                        aria-label={`Move/Copy ${testCase.testCaseId}`}
                        onClick={(event) => {
                          event.stopPropagation();
                          setPlacement({
                            kind: "case",
                            resourceId: testCase.testCaseId ?? "",
                            label: testCase.testCaseId ?? "",
                          });
                        }}
                      >
                        Move/Copy
                      </Button>
                    </td>
                    <td className="case-table__td">
                      <span className="case-table__title">
                        {testCase.title}
                        {testCase.version !== undefined && (
                          <span className="case-table__version">
                            {` (v${testCase.version})`}
                          </span>
                        )}
                      </span>
                    </td>
                    {/* #272: the tags ride on the row so a tag search match
                        can be confirmed without opening the case. Three
                        chips keep the fixed windowed row height intact; the
                        overflow chip carries the rest in its tooltip. */}
                    <td className="case-table__td case-table__td--tags">
                      {(() => {
                        const tags = testCase.tags ?? [];
                        if (tags.length === 0) {
                          return (
                            <span className="case-table__uncovered">—</span>
                          );
                        }
                        const shown = tags.slice(0, 3);
                        const hidden = tags.length - shown.length;
                        return (
                          <span
                            className="case-table__tags"
                            title={
                              hidden > 0
                                ? `Tags: ${tags.join(", ")}`
                                : undefined
                            }
                          >
                            {shown.map((tag, index) => (
                              <span key={`${tag}-${index}`} className="tag">
                                {tag}
                              </span>
                            ))}
                            {hidden > 0 && (
                              <span
                                className="tag"
                                title={`Also tagged: ${tags.slice(3).join(", ")}`}
                              >
                                +{hidden}
                              </span>
                            )}
                          </span>
                        );
                      })()}
                    </td>
                    <td className="case-table__td">
                      {lastResults ? (
                        lastResults.get(testCase.testCaseId) ? (
                          (() => {
                            const last = lastResults.get(testCase.testCaseId)!;
                            return (
                              <Badge
                                variant="light"
                                color={
                                  STATUS_COLOR[last.status.toLowerCase()] ??
                                  "gray"
                                }
                                title={`Last recorded in ${last.runId} at ${formatTimestamp(last.timestamp)}`}
                              >
                                {last.status}
                              </Badge>
                            );
                          })()
                        ) : (
                          <span
                            className="case-table__uncovered"
                            title="No run in scope has recorded a result for this case"
                          >
                            —
                          </span>
                        )
                      ) : lastResultsFailed ? (
                        // The report failed: fall back to priority rather than
                        // painting every case as if nothing had been recorded.
                        testCase.priority ? (
                          <span
                            className={`status-badge status-badge--priority status-badge--${testCase.priority.toLowerCase()}`}
                            title="Priority — last results could not be loaded"
                          >
                            {testCase.priority}
                          </span>
                        ) : (
                          "—"
                        )
                      ) : (
                        <span className="skeleton-cell case-table__skeleton" />
                      )}
                    </td>
                    <td className="case-table__td case-table__td--date">
                      {formatTimestamp(testCase.lastModified)}
                    </td>
                  </tr>
                );
              })}
              {virtual && padBottom > 0 && (
                <tr
                  aria-hidden="true"
                  style={{ height: padBottom, background: "transparent" }}
                >
                  <td colSpan={6} />
                </tr>
              )}
            </tbody>
          </Table>
        </div>
      )}

      {creating && (
        <Dialog key={createdCount} title="New case" onClose={closeCreate}>
          <CaseForm
            submitLabel="Create case"
            busy={createBusy}
            error={createError}
            onSubmit={createCase}
            onCancel={closeCreate}
          />
        </Dialog>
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
