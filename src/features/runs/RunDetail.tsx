import {
  Modal,
  Button,
  NativeSelect,
  Table,
  Tabs,
  TextInput,
} from "@mantine/core";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import type {
  DefectLink,
  ImportSummary,
  TestCaseResult,
  TestConfiguration,
  TestRun,
} from "../../api/generated/index.js";
import { apiFetch } from "../../api/client.js";
import { readApiError, type ApiErrorInfo } from "../../api/errors.js";
import { useAuth } from "../../app/AuthProvider.js";
import { useProjectContext } from "../../app/ProjectContext.js";
import { Dialog } from "../../app/Dialog.js";
import { ApiErrorNotice } from "../../app/ApiErrorNotice.js";
import { LoadingSkeleton } from "../../components/StateViews.js";
import { toJsonKey } from "../../app/keys.js";
import { echoedDocument, echoedResult } from "../../app/echo.js";
import { formatTimestamp } from "../../app/format.js";
import { RunForm, type RunFormValues } from "./RunForm.js";
import { buildRunUpdateRequest } from "./runSelection.js";
import { ResultForm, type DefectLinkValues } from "./ResultForm.js";
import { ImportSection } from "./ImportSection.js";
import { describeImportSummary, type ImportRequest } from "./importResults.js";
import { RunConfigurationsSection } from "./RunConfigurationsSection.js";
import { RunMembershipSection } from "./RunMembershipSection.js";
import {
  RESULT_STATUSES,
  buildResultRequest,
  buildResultRows,
  snapshotCases,
  formatDuration,
  nextPendingRow,
  isPending,
  nextInQueue,
  type ResultStatus,
  type ResultSubmission,
} from "./results.js";

type Mode = "view" | "edit" | "duplicate" | "delete";

export function RunDetail({
  runId,
  projectId,
}: {
  runId: string;
  projectId?: string;
}) {
  const { client } = useAuth();
  const { setSelection, refreshProjects, announce } = useProjectContext();
  const fieldId = useId();
  const [run, setRun] = useState<TestRun | null>(null);
  const [configurations, setConfigurations] = useState<
    TestConfiguration[] | null
  >(null);
  /**
   * The read attempt is tagged with the run it answers: a first read or a run
   * change reads as loading during render, and the error belongs to the
   * attempt that failed. A reload of the same run — an action re-reading the
   * document it just changed — keeps the panel on screen, so the key does not
   * carry the reload; the effect needs no synchronous reset of its own.
   */
  const [loadState, setLoadState] = useState<{
    key: string;
    error: ApiErrorInfo | null;
  } | null>(null);
  const loading = loadState?.key !== runId;
  const error = loadState?.key === runId ? loadState.error : null;
  const [mode, setMode] = useState<Mode>("view");
  const [busy, setBusy] = useState(false);
  // The configuration options read is tagged with the home project and the
  // attempt that asked for it: opening the edit form bumps the attempt (an
  // event handler may setState freely), so the fresh read answers loading
  // during render, exactly as the synchronous reset the old helper performed.
  const [optionsAttempt, setOptionsAttempt] = useState(0);
  const [optionsDone, setOptionsDone] = useState<{ key: string } | null>(null);
  // The latest issued read: a preload overtaken by the edit form's fresh read
  // says nothing when it lands, so the render is never left reading as loading.
  const optionsIssued = useRef<string | null>(null);
  const [actionError, setActionError] = useState<ApiErrorInfo | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [newId, setNewId] = useState("");
  const [executing, setExecuting] = useState(false);
  const [resultCaseId, setResultCaseId] = useState<string | null>(null);
  // #460: the defect links belong to the case behind the result, fetched from
  // the defect route — the run document no longer carries them. The read is
  // tagged with the open result and the attempt that opened it, so opening a
  // result reads as loading during render and reopening the same result
  // re-reads rather than showing the stale list.
  const [defectsAttempt, setDefectsAttempt] = useState(0);
  const defectsKey =
    resultCaseId === null
      ? null
      : `${runId}\u0000${resultCaseId}\u0000${defectsAttempt}`;
  const [defectsState, setDefectsState] = useState<{
    key: string;
    defects: DefectLink[] | null;
    error: ApiErrorInfo | null;
  } | null>(null);
  const caseDefects =
    defectsState?.key === defectsKey ? defectsState.defects : null;
  const defectsError =
    defectsState?.key === defectsKey ? defectsState.error : null;
  // The detail panel shows either the results table or the import form; the
  // run's own fields stay above both.
  const [activeTab, setActiveTab] = useState<"cases" | "import">("cases");
  // #182: the home project's linkable inventory, read for the extend panel
  // and the configuration select. Identities are the label the API stores,
  // so the listings' id arrays are enough.
  const [projectCaseIds, setProjectCaseIds] = useState<string[]>([]);
  const [projectSuiteIds, setProjectSuiteIds] = useState<string[]>([]);
  const [linkConfigId, setLinkConfigId] = useState("");
  const [addCaseId, setAddCaseId] = useState("");
  const [addSuiteId, setAddSuiteId] = useState("");

  // A run names its home project in its own document, and a rename never
  // moves the run, so the selection's project is only a fallback.
  const homeProjectId = projectId ?? run?.projects?.[0]?.projectId;

  const optionsKey = homeProjectId
    ? `${homeProjectId}\u0000${optionsAttempt}`
    : null;
  const optionsLoading = optionsKey !== null && optionsDone?.key !== optionsKey;

  // #182 grew the project's configuration list from an edit-form detail into
  // something the view needs too: the link control offers the ones the run
  // does not already hold.
  // #182 grew the project's configuration list from an edit-form detail into
  // something the view needs too: the link control offers the ones the run
  // does not already hold. The read is pure — it answers with the documents
  // and its callers paint them, so the effect that preloads it never sets
  // state on its synchronous path.
  const readConfigurationOptions = async (
    home: string,
  ): Promise<TestConfiguration[]> => {
    const configIds = await apiFetch(() =>
      client.projects.listProjectConfigurations({ id: home }),
    );
    return Promise.all(
      configIds.map((configId) =>
        apiFetch(() =>
          client.configurations.getConfiguration({ id: configId }),
        ),
      ),
    );
  };

  // The read the render waits on: the latest issued key answers it, so a
  // preload overtaken by the edit form's fresh read never leaves the panel
  // reading as loading once the fresh read has landed.
  const finishOptionsRead = (key: string) => {
    if (optionsIssued.current === key) {
      setOptionsDone({ key });
    }
  };

  useEffect(() => {
    let cancelled = false;

    apiFetch(() => client.testRuns.getTestRun({ id: runId }))
      .then((document) => {
        if (cancelled) return;
        setRun(document);
        setLoadState({ key: runId, error: null });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setLoadState({
          key: runId,
          error: readApiError(err, "Failed to load test run"),
        });
      });

    return () => {
      cancelled = true;
    };
  }, [client, runId, reloadToken]);

  // The home project's inventories ride the run read: the extend panel and
  // the link control are only as fresh as the document they filter. A run
  // without a reachable home (deleted project) simply gets no panel.
  useEffect(() => {
    const home = projectId ?? run?.projects?.[0]?.projectId;
    if (!run || !home) return;
    let cancelled = false;
    Promise.all([
      apiFetch(() => client.projects.listProjectTestCases({ id: home })),
      apiFetch(() => client.projects.listProjectTestSuites({ id: home })),
    ])
      .then(([caseIds, suiteIds]) => {
        if (cancelled) return;
        setProjectCaseIds(caseIds as unknown as string[]);
        setProjectSuiteIds(suiteIds as unknown as string[]);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setActionError(
            readApiError(err, "Failed to load the project's cases and suites"),
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [client, run, projectId]);

  useEffect(() => {
    if (run && homeProjectId && configurations === null) {
      const key = `${homeProjectId}\u0000${optionsAttempt}`;
      optionsIssued.current = key;
      readConfigurationOptions(homeProjectId)
        .then((loaded) => {
          setConfigurations(loaded);
          finishOptionsRead(key);
        })
        .catch((err: unknown) => {
          setActionError(readApiError(err, "Failed to load configurations"));
          finishOptionsRead(key);
        });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run, homeProjectId, configurations]);

  // --- extend-the-run actions (#182) --------------------------------------
  // Each posts one route, then re-reads the run: the server owns the
  // snapshot's content (a placed case is captured with its current revision),
  // so the honest refresh is the document, not a guessed append.

  const mutateRunMembership = async (
    label: string,
    call: () => Promise<{ message: string }>,
  ) => {
    setBusy(true);
    setActionError(null);
    try {
      await call();
      announce(label);
      setReloadToken((token) => token + 1);
    } catch (err: unknown) {
      setActionError(readApiError(err, label));
    } finally {
      setBusy(false);
    }
  };

  const linkConfiguration = (configId: string) =>
    mutateRunMembership(`${configId} linked to the run.`, () =>
      apiFetch(() =>
        client.testRuns.addTestRunConfiguration({
          id: runId,
          requestBody: { configId },
        }),
      ),
    );

  const unlinkConfiguration = (configId: string) =>
    mutateRunMembership(`${configId} unlinked from the run.`, () =>
      apiFetch(() =>
        client.testRuns.removeTestRunConfiguration({ id: runId, configId }),
      ),
    );

  const addCaseToRun = (testCaseId: string) =>
    mutateRunMembership(`${testCaseId} added to the run.`, () =>
      apiFetch(() =>
        client.testRuns.addTestRunTestCase({
          id: runId,
          requestBody: { testCaseId },
        }),
      ),
    );

  const addSuiteToRun = (suiteId: string) =>
    mutateRunMembership(`${suiteId} added to the run.`, () =>
      apiFetch(() =>
        client.testRuns.addTestRunTestSuite({
          id: runId,
          requestBody: { suiteId },
        }),
      ),
    );

  const loadDefects = async (caseId: string): Promise<void> => {
    // The refresh tags the open result's question: the clear reads during
    // render as the snapshot not yet answering, and the fresh read answers it.
    const key = `${runId}\u0000${caseId}\u0000${defectsAttempt}`;
    setDefectsState({ key, defects: null, error: null });
    try {
      const listed = await apiFetch(() =>
        client.testRuns.listResultDefects({ id: runId, caseId }),
      );
      setDefectsState({ key, defects: listed.defects, error: null });
    } catch (err: unknown) {
      setDefectsState({
        key,
        defects: null,
        error: readApiError(err, "Failed to load the defect links"),
      });
    }
  };

  const hasResult = run?.results?.some(
    (result) => result.testCaseId === resultCaseId,
  );
  useEffect(() => {
    if (resultCaseId === null || !hasResult) return;
    let cancelled = false;
    const key = `${runId}\u0000${resultCaseId}\u0000${defectsAttempt}`;
    apiFetch(() =>
      client.testRuns.listResultDefects({ id: runId, caseId: resultCaseId }),
    )
      .then((listed) => {
        if (!cancelled) {
          setDefectsState({ key, defects: listed.defects, error: null });
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setDefectsState({
            key,
            defects: null,
            error: readApiError(err, "Failed to load the defect links"),
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [client, runId, resultCaseId, defectsAttempt, hasResult]);

  const startAction = (next: Mode) => {
    setActionError(null);
    setMode(next);
  };

  const cancelAction = () => {
    setActionError(null);
    setMode("view");
  };

  const startEdit = async () => {
    if (!run) return;
    setActionError(null);
    setMode("edit");
    if (homeProjectId) {
      // Opening the edit form reads the configurations afresh: the attempt
      // bump makes the form read as loading during render, and the fresh read
      // answers the attempt the bump created.
      const attempt = optionsAttempt + 1;
      const key = `${homeProjectId}\u0000${attempt}`;
      setOptionsAttempt(attempt);
      optionsIssued.current = key;
      try {
        const loaded = await readConfigurationOptions(homeProjectId);
        setConfigurations(loaded);
      } catch (err: unknown) {
        setActionError(readApiError(err, "Failed to load configurations"));
      } finally {
        finishOptionsRead(key);
      }
    }
  };

  const updateRun = async (values: RunFormValues) => {
    if (!run) return;
    const requestBody = buildRunUpdateRequest(
      run,
      values,
      configurations ?? [],
    );
    if (Object.keys(requestBody).length === 0) {
      cancelAction();
      return;
    }

    setBusy(true);
    setActionError(null);
    try {
      const updated = await apiFetch(() =>
        client.testRuns.updateTestRun({ id: runId, requestBody }),
      );
      setMode("view");
      // The stored run rides back in the echo (#459) — a run document is
      // fully self-describing, so painting it skips the re-read entirely.
      const echoed = echoedDocument<TestRun>(updated);
      if (echoed) {
        setRun(echoed);
      } else {
        setReloadToken((token) => token + 1);
      }
      refreshProjects();
      announce(updated.message);
    } catch (err: unknown) {
      setActionError(readApiError(err, "Failed to update test run"));
    } finally {
      setBusy(false);
    }
  };

  const duplicateRun = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = newId.trim();

    setBusy(true);
    setActionError(null);
    try {
      const duplicated = await apiFetch(() =>
        client.testRuns.duplicateTestRun({
          id: runId,
          requestBody: trimmed.length > 0 ? { newId: toJsonKey(trimmed) } : {},
        }),
      );
      setNewId("");
      setMode("view");
      refreshProjects();
      announce(duplicated.message);
      setSelection({ type: "run", id: duplicated.id, projectId });
    } catch (err: unknown) {
      setActionError(readApiError(err, "Failed to duplicate test run"));
    } finally {
      setBusy(false);
    }
  };

  const deleteRun = async () => {
    setBusy(true);
    setActionError(null);
    try {
      const deleted = await apiFetch(() =>
        client.testRuns.deleteTestRun({ id: runId }),
      );
      setMode("view");
      refreshProjects();
      setSelection(null);
      announce(deleted.message);
    } catch (err: unknown) {
      setActionError(readApiError(err, "Failed to delete test run"));
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="loading" role="status">
        <div className="loading__spinner" />
        <span className="sr-only">Loading test run…</span>
      </div>
    );
  }

  if (error) {
    return <ApiErrorNotice error={error} />;
  }

  if (!run) return null;

  const configuration = run.configurations?.[0];
  const rows = buildResultRows(run);
  const activeRow =
    resultCaseId === null
      ? null
      : (rows.find((row) => row.testCaseId === resultCaseId) ?? null);

  const initialCase = rows.find(isPending) ?? rows[0];
  const done = rows.filter((row) => !isPending(row)).length;
  const snapshot =
    executing && activeRow
      ? snapshotCases(run).get(activeRow.testCaseId)
      : undefined;
  const startResult = (caseId: string, execution = false) => {
    setExecuting(execution);
    setActionError(null);
    // Opening the result re-reads its defects: the attempt bump makes the
    // dialog read as loading during render, exactly as the effect's
    // synchronous reset used to.
    setDefectsAttempt((attempt) => attempt + 1);
    setResultCaseId(caseId);
  };

  const cancelResult = () => {
    setActionError(null);
    setResultCaseId(null);
  };

  // Painting an echoed result into the run state, in place: #459 means the
  // record route answers with the stored result, so the table can update
  // without reading the (much larger) run document back.
  const applyStoredResult = (stored: TestCaseResult): void => {
    setRun((previous) =>
      previous
        ? {
            ...previous,
            results: [
              ...(previous.results ?? []).filter(
                (result) => result.testCaseId !== stored.testCaseId,
              ),
              stored,
            ],
          }
        : previous,
    );
  };

  const recordResult = async (values: ResultSubmission, advance = false) => {
    if (!activeRow || busy) return;
    const requestBody = buildResultRequest(
      activeRow.testCaseId,
      values,
      activeRow.result,
    );

    setBusy(true);
    setActionError(null);
    try {
      const recorded = await apiFetch(() =>
        client.testRuns.recordTestRunResult({ id: runId, requestBody }),
      );
      const stored = echoedResult(recorded);
      if (stored) {
        applyStoredResult(stored);
      } else {
        setReloadToken((token) => token + 1);
      }
      if (advance && stored) {
        // The run state has not re-rendered yet, so the next row is computed
        // from what the table would show: the current listing with this
        // case's freshly echoed result painted in (#184).
        const index = rows.findIndex(
          (row) => row.testCaseId === activeRow.testCaseId,
        );
        const painted = rows.map((row) =>
          row.testCaseId === stored.testCaseId
            ? { ...row, result: stored, status: stored.status }
            : row,
        );
        const next = executing
          ? nextInQueue(painted, activeRow.testCaseId)
          : nextPendingRow(painted, index);
        if (next) {
          setResultCaseId(next.testCaseId);
          announce(
            `Recorded ${stored.status} for ${activeRow.testCaseId}. Now recording ${next.testCaseId}${next.title ? ` — ${next.title}` : ""}.`,
          );
          return;
        }
        announce(
          `Recorded ${stored.status} for ${activeRow.testCaseId}. ${executing && isPending({ ...activeRow, status: stored.status }) ? "This case is still pending." : "That was the last case awaiting execution."}`,
        );
        setResultCaseId(null);
        return;
      }
      setResultCaseId(null);
      announce(recorded.message);
    } catch (err: unknown) {
      setActionError(readApiError(err, "Failed to record test result"));
    } finally {
      setBusy(false);
    }
  };

  // An inline status change from the results table keeps everything the
  // stored result holds beyond the status — its comment, duration, defects and
  // timestamp travel back with the request, because the record route replaces
  // the whole result.
  const setRowStatus = async (
    testCaseId: string,
    status: ResultStatus,
  ): Promise<void> => {
    const row = buildResultRows(run).find((r) => r.testCaseId === testCaseId);
    setBusy(true);
    setActionError(null);
    try {
      const recorded = await apiFetch(() =>
        client.testRuns.recordTestRunResult({
          id: runId,
          requestBody: buildResultRequest(
            testCaseId,
            {
              status,
              notes: row?.result?.notes ?? "",
              durationMs: row?.result?.durationMs,
            },
            row?.result,
          ),
        }),
      );
      const stored = echoedResult(recorded);
      if (stored) {
        applyStoredResult(stored);
      } else {
        setReloadToken((token) => token + 1);
      }
      announce(recorded.message);
    } catch (err: unknown) {
      setActionError(readApiError(err, "Failed to record test result"));
    } finally {
      setBusy(false);
    }
  };

  // A link or an unlink writes the case document, never the run (#460), so
  // the defect list — not the run — is what comes back changed., so the run is read
  // again rather than the table being guessed at locally.
  const linkDefect = async (values: DefectLinkValues): Promise<boolean> => {
    if (!activeRow) return false;
    setBusy(true);
    setActionError(null);
    try {
      const linked = await apiFetch(() =>
        client.testRuns.linkResultDefect({
          id: runId,
          caseId: activeRow.testCaseId,
          requestBody: values,
        }),
      );
      // The link landed on the case document; only the case's list changes.
      await loadDefects(activeRow.testCaseId);
      announce(linked.message);
      return true;
    } catch (err: unknown) {
      setActionError(readApiError(err, "Failed to link defect"));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const unlinkDefect = async (linkId: string): Promise<boolean> => {
    if (!activeRow) return false;
    setBusy(true);
    setActionError(null);
    try {
      const unlinked = await apiFetch(() =>
        client.testRuns.unlinkResultDefect({
          id: runId,
          caseId: activeRow.testCaseId,
          linkId,
        }),
      );
      await loadDefects(activeRow.testCaseId);
      announce(unlinked.message);
      return true;
    } catch (err: unknown) {
      setActionError(readApiError(err, "Failed to unlink defect"));
      return false;
    } finally {
      setBusy(false);
    }
  };

  // An import rewrites the results the run records, so the run is read again
  // rather than the table being guessed at locally. The request the section
  // built carries the format, which is the route it goes to.
  const importResults = async (
    request: ImportRequest,
  ): Promise<ImportSummary> => {
    const summary = await apiFetch(() =>
      request.format === "json"
        ? client.testRuns.importJsonResults({
            id: runId,
            requestBody: request.body,
          })
        : client.testRuns.importJUnitResults({
            id: runId,
            requestBody: request.body,
          }),
    );
    setReloadToken((token) => token + 1);
    refreshProjects();
    announce(describeImportSummary(summary));
    return summary;
  };

  const skipTo =
    executing && activeRow
      ? nextInQueue(rows, activeRow.testCaseId)
      : undefined;
  const resultForm = activeRow && (
    <ResultForm
      execution={executing}
      onSkip={skipTo ? () => startResult(skipTo.testCaseId, true) : undefined}
      key={activeRow.testCaseId}
      row={activeRow}
      defects={caseDefects}
      defectsError={defectsError}
      busy={busy}
      error={actionError}
      onSubmit={recordResult}
      onLinkDefect={linkDefect}
      onUnlinkDefect={unlinkDefect}
      onCancel={cancelResult}
    />
  );
  return (
    <div className="detail-panel">
      <div className="detail-panel__header">
        <h2 className="detail-panel__title">
          {run.name ?? run.testRunId ?? runId}
        </h2>
        <p className="detail-panel__subtitle">Run ID: {runId}</p>
        {run.sourceWorkflowId && (
          <p className="detail-panel__subtitle">
            Source workflow: {run.sourceWorkflowId}
          </p>
        )}
      </div>

      <div className="detail-actions">
        {mode === "view" && initialCase && (
          <Button onClick={() => startResult(initialCase.testCaseId, true)}>
            Execute run
          </Button>
        )}
        <Button
          size="xs"
          onClick={() => {
            void startEdit();
          }}
        >
          Edit
        </Button>
        <Button
          size="xs"
          variant="subtle"
          onClick={() => startAction("duplicate")}
        >
          Duplicate
        </Button>
        <Button
          size="xs"
          color="red"
          variant="subtle"
          onClick={() => startAction("delete")}
        >
          Delete
        </Button>
      </div>

      {mode === "edit" ? (
        optionsLoading ? (
          <LoadingSkeleton rows={4} columns={1} />
        ) : configurations === null ? (
          <>
            {actionError && <ApiErrorNotice error={actionError} />}
            <div className="dialog__actions">
              <Button variant="subtle" onClick={cancelAction}>
                Cancel
              </Button>
            </div>
          </>
        ) : (
          <RunForm
            submitLabel="Save changes"
            initialValues={{
              name: run.name ?? "",
              tags: run.tags ?? [],
              configId: configuration?.configId ?? "",
            }}
            configurationOptions={configurations}
            busy={busy}
            error={actionError}
            onSubmit={updateRun}
            onCancel={cancelAction}
          />
        )
      ) : (
        <>
          <Tabs
            value={activeTab}
            onChange={(value) => {
              if (value) setActiveTab(value as "cases" | "import");
            }}
          >
            <Tabs.List aria-label="Run sections">
              <Tabs.Tab value="cases">Cases</Tabs.Tab>
              <Tabs.Tab value="import">Import</Tabs.Tab>
            </Tabs.List>
            <Tabs.Panel value={activeTab}>
              {activeTab === "cases" && (
                <>
                  {run.timestamp && (
                    <div className="detail-field">
                      <div className="detail-field__label">Timestamp</div>
                      <div className="detail-field__value">
                        {formatTimestamp(run.timestamp)}
                      </div>
                    </div>
                  )}

                  {run.tags && run.tags.length > 0 && (
                    <div className="detail-field">
                      <div className="detail-field__label">Tags</div>
                      <div className="tag-list">
                        {run.tags.map((tag) => (
                          <span key={tag} className="tag">
                            {tag}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  <RunConfigurationsSection
                    runConfigurations={run.configurations ?? []}
                    availableConfigurations={configurations ?? []}
                    homeProjectId={homeProjectId}
                    linkConfigId={linkConfigId}
                    onLinkConfigIdChange={setLinkConfigId}
                    onLink={linkConfiguration}
                    onUnlink={unlinkConfiguration}
                    busy={busy}
                    loading={optionsLoading}
                  />

                  {run.projects && run.projects.length > 0 && (
                    <div className="detail-field">
                      <div className="detail-field__label">
                        Projects ({run.projects.length})
                      </div>
                      <ul className="entity-list">
                        {run.projects.map((p) => (
                          <li key={p.projectId} className="entity-list__item">
                            <span className="entity-list__name">{p.name}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {run.testSuites && run.testSuites.length > 0 && (
                    <div className="detail-field">
                      <div className="detail-field__label">
                        Suites ({run.testSuites.length})
                      </div>
                      <ul className="entity-list">
                        {run.testSuites.map((s) => (
                          <li key={s.suiteId} className="entity-list__item">
                            <span className="entity-list__name">{s.name}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {homeProjectId && (
                    <RunMembershipSection
                      projectCaseIds={projectCaseIds}
                      projectSuiteIds={projectSuiteIds}
                      heldCaseIds={new Set(rows.map((row) => row.testCaseId))}
                      heldSuiteIds={
                        new Set(
                          (run.testSuites ?? []).map(
                            (entry) => entry.suiteId ?? "",
                          ),
                        )
                      }
                      addCaseId={addCaseId}
                      addSuiteId={addSuiteId}
                      onAddCaseIdChange={setAddCaseId}
                      onAddSuiteIdChange={setAddSuiteId}
                      onAddCase={addCaseToRun}
                      onAddSuite={addSuiteToRun}
                      busy={busy || mode !== "view"}
                    />
                  )}

                  {rows.length > 0 && (
                    <div className="detail-field">
                      <div className="detail-field__label">
                        Results ({rows.length})
                      </div>
                      {/* #276: the two entry paths write the same result — the
                          inline dropdown a quick status-only change, the dialog
                          the full record — so the relationship is stated next
                          to both, not left for the operator to guess. */}
                      <p
                        id={`${fieldId}-result-entry-hint`}
                        className="sr-only"
                      >
                        The status dropdown is a quick change: it records the
                        status and keeps the comment, duration and defects
                        already stored. Comment, duration and defects are edited
                        in the Record result dialog, which records the same
                        result.
                      </p>
                      <Table
                        className="data-table"
                        striped
                        highlightOnHover
                        withRowBorders={false}
                      >
                        <caption className="sr-only">
                          Results by test case. The status dropdown records a
                          quick status-only change and keeps the stored comment,
                          duration and defects; open a result to edit its
                          comment, duration and defects. Both paths record the
                          same result through the same route.
                        </caption>
                        <thead>
                          <tr>
                            <th scope="col">Case ID</th>
                            <th scope="col">Title</th>
                            <th scope="col">Status</th>
                            <th scope="col">Comment</th>
                            <th scope="col">Duration</th>
                            <th scope="col">Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {rows.map((row) => {
                            return (
                              <tr key={row.testCaseId}>
                                <td className="data-table__id">
                                  {row.testCaseId}
                                </td>
                                <td>{row.title ?? "—"}</td>
                                <td>
                                  {!(
                                    RESULT_STATUSES as readonly string[]
                                  ).includes(row.status) ? (
                                    // A status outside the recorded five — storage
                                    // a hand-edit reaches — is shown as it stands,
                                    // and only the dialog can change it.
                                    <span
                                      className={`status-badge status-badge--${row.status.toLowerCase()}`}
                                    >
                                      {row.status}
                                    </span>
                                  ) : (
                                    <NativeSelect
                                      aria-label={`Status for ${row.testCaseId}`}
                                      // #276: the native tooltip states what the
                                      // dropdown does and does not change, so it
                                      // never reads as a second, divergent save
                                      // path; aria-describedby carries the same
                                      // statement to assistive technology.
                                      title="Quick status — comment, duration and defects are edited in the Record result dialog; both paths record the same result."
                                      aria-describedby={`${fieldId}-result-entry-hint`}
                                      value={row.status}
                                      disabled={busy}
                                      onChange={(event) => {
                                        void setRowStatus(
                                          row.testCaseId,
                                          event.currentTarget
                                            .value as ResultStatus,
                                        );
                                      }}
                                      data={RESULT_STATUSES.map((status) => ({
                                        value: status,
                                        label: status,
                                      }))}
                                    />
                                  )}
                                </td>
                                <td>{row.result?.notes ?? "—"}</td>
                                <td>
                                  {formatDuration(row.result?.durationMs)}
                                </td>
                                <td>
                                  <Button
                                    size="compact-xs"
                                    variant="subtle"
                                    title="Full record — status, comment, duration and defects"
                                    onClick={() => startResult(row.testCaseId)}
                                  >
                                    {row.result
                                      ? "Edit result"
                                      : "Record result"}
                                  </Button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </Table>
                    </div>
                  )}
                </>
              )}

              {activeTab === "import" && (
                <>
                  <ImportSection busy={busy} onImport={importResults} />
                </>
              )}
            </Tabs.Panel>
          </Tabs>
        </>
      )}

      {mode === "duplicate" && (
        <Dialog title="Duplicate test run" onClose={cancelAction}>
          <form
            className="run-form"
            onSubmit={duplicateRun}
            aria-label="Duplicate test run form"
          >
            {actionError && <ApiErrorNotice error={actionError} />}
            <div className="form-field">
              <TextInput
                id={`${fieldId}-new-id`}
                label="New run ID"
                description="The copy keeps this run's name and drops its recorded results. Leave blank to derive the copy's ID from this one. A new ID is one name ending in .json, such as nightly-copy.json; the suffix is added for you if you leave it off."
                value={newId}
                onChange={(event) => setNewId(event.currentTarget.value)}
              />
            </div>
            <div className="dialog__actions">
              <Button variant="subtle" onClick={cancelAction} disabled={busy}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? "Duplicating…" : "Duplicate run"}
              </Button>
            </div>
          </form>
        </Dialog>
      )}

      {mode === "delete" && (
        <Dialog title="Delete test run" onClose={cancelAction}>
          <p className="dialog__body">
            Delete <strong>{run.name ?? runId}</strong> and the results it
            holds? This cannot be undone.
          </p>
          {actionError && <ApiErrorNotice error={actionError} />}
          <div className="dialog__actions">
            <Button variant="subtle" onClick={cancelAction} disabled={busy}>
              Cancel
            </Button>
            <Button color="red" onClick={deleteRun} disabled={busy}>
              {busy ? "Deleting…" : "Delete run"}
            </Button>
          </div>
        </Dialog>
      )}

      {activeRow &&
        (executing ? (
          <Modal
            opened
            fullScreen
            title={run.name ?? runId}
            onClose={() => {
              if (!busy) cancelResult();
            }}
            closeOnEscape={!busy}
          >
            <div className="execution">
              <aside>
                <strong>
                  {done} of {rows.length} complete
                </strong>
                <progress
                  aria-label="Execution progress"
                  value={done}
                  max={rows.length}
                />
                <nav aria-label="Execution queue">
                  {rows.map((row) => (
                    <button
                      key={row.testCaseId}
                      disabled={busy}
                      aria-current={row === activeRow ? "step" : undefined}
                      onClick={() => startResult(row.testCaseId, true)}
                    >
                      <small>
                        {row.testCaseId} &middot; {row.status}
                      </small>
                      {row.title ?? "Snapshot unavailable"}
                    </button>
                  ))}
                </nav>
              </aside>
              <section>
                <h2>{activeRow.title ?? activeRow.testCaseId}</h2>
                {snapshot ? (
                  <>
                    {snapshot.description && <p>{snapshot.description}</p>}
                    {snapshot.preconditions && (
                      <>
                        <h3>Preconditions</h3>
                        <p>{snapshot.preconditions}</p>
                      </>
                    )}
                    {snapshot.steps?.length ? (
                      <table>
                        <thead>
                          <tr>
                            <th>#</th>
                            <th>Action</th>
                            <th>Expected result</th>
                          </tr>
                        </thead>
                        <tbody>
                          {snapshot.steps.map((step, index) => (
                            <tr key={index}>
                              <td>{index + 1}</td>
                              <td>
                                {typeof step === "string" ? step : step.action}
                              </td>
                              <td>
                                {typeof step === "string"
                                  ? "—"
                                  : (step.expectedResult ?? "—")}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : (
                      <p>No steps recorded in this snapshot.</p>
                    )}
                    {snapshot.expectedResult && (
                      <>
                        <h3>Expected result</h3>
                        <p>{snapshot.expectedResult}</p>
                      </>
                    )}
                  </>
                ) : (
                  <p>This historical result has no case snapshot.</p>
                )}
              </section>
              <section>
                <h2>Result</h2>
                {resultForm}
              </section>
            </div>
          </Modal>
        ) : (
          <Dialog
            title={activeRow.result ? "Edit result" : "Record result"}
            onClose={cancelResult}
          >
            {resultForm}
          </Dialog>
        ))}
    </div>
  );
}
