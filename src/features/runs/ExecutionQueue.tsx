import { useEffect, useState } from "react";
import { useAuth } from "../../app/AuthProvider.js";
import { apiFetch } from "../../api/client.js";
import type { LastCaseResult } from "../../api/generated/index.js";
import { isPending, type ResultRow } from "./results.js";

export function resumeKey(
  user: string | null,
  project: string | undefined,
  run: string,
) {
  return user && project
    ? JSON.stringify(["tatu-execution", user, project, run])
    : null;
}

export function resumeCase(key: string | null, rows: ResultRow[]) {
  if (key) {
    try {
      const id = sessionStorage.getItem(key);
      const row = rows.find((item) => item.testCaseId === id);
      if (row) return row;
    } catch {
      // Private browsing may disallow storage.
    }
  }
  return rows.find(isPending) ?? rows[0];
}

interface Props {
  rows: ResultRow[];
  selected: ResultRow;
  storageKey: string | null;
  projectId?: string;
  runId: string;
  busy: boolean;
  onSelect: (id: string) => void;
}

export function ExecutionQueue({
  rows,
  selected,
  storageKey,
  projectId,
  runId,
  busy,
  onSelect,
}: Props) {
  const { client } = useAuth();
  const [filter, setFilter] = useState("all");
  const [history, setHistory] = useState<Map<string, LastCaseResult> | null>(
    null,
  );
  useEffect(() => {
    if (!storageKey) return;
    try {
      sessionStorage.setItem(storageKey, selected.testCaseId);
    } catch {
      // Execution remains available without session storage.
    }
  }, [selected.testCaseId, storageKey]);

  useEffect(() => {
    if (!projectId) return;
    let cancelled = false;
    apiFetch(() => client.reports.getLastResultsReport({ projectId }))
      .then((report) => {
        if (!cancelled)
          setHistory(
            new Map(
              report.cases
                .filter((item) => item.runId !== runId)
                .map((item) => [item.testCaseId, item]),
            ),
          );
      })
      .catch(() => {
        // Supplemental results must never block recording a new result.
        if (!cancelled) setHistory(null);
      });
    return () => {
      cancelled = true;
    };
  }, [client, projectId, runId]);

  const latest = history?.get(selected.testCaseId);
  const visible = rows.filter(
    (row) =>
      filter === "all" ||
      (filter === "pending"
        ? isPending(row)
        : row.status.trim().toLowerCase() === filter),
  );
  return (
    <>
      <label className="form-field">
        Filter queue
        <select
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
        >
          <option value="all">All cases</option>
          <option value="pending">Pending</option>
          <option value="failed">Failed</option>
          <option value="blocked">Blocked</option>
        </select>
      </label>
      {latest && (
        <p>
          Latest result for {selected.testCaseId} in {latest.runId}:{" "}
          {latest.status}
        </p>
      )}
      <nav aria-label="Execution queue">
        {visible.length === 0 && <p>No matching cases.</p>}
        {visible.map((row) => (
          <button
            key={row.testCaseId}
            disabled={busy}
            aria-current={row === selected ? "step" : undefined}
            onClick={() => onSelect(row.testCaseId)}
          >
            <small>
              {row.testCaseId} &middot; {row.status}
            </small>
            {row.title ?? "Snapshot unavailable"}
          </button>
        ))}
      </nav>
    </>
  );
}
