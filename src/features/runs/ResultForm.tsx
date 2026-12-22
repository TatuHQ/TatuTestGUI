import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import type { DefectLink } from "../../api/generated/index.js";
import type { ApiErrorInfo } from "../../api/errors.js";
import { ApiErrorNotice } from "../../app/ApiErrorNotice.js";
import {
  RESULT_STATUSES,
  formatDurationSeconds,
  parseDurationSeconds,
  type ResultRow,
  type ResultStatus,
  type ResultSubmission,
} from "./results.js";

export interface DefectLinkValues {
  trackerType: DefectLink["trackerType"];
  defectId: string;
  defectUrl: string;
}

const TRACKER_TYPES: DefectLink["trackerType"][] = [
  "jira",
  "github",
  "gitlab",
  "custom",
];

interface ResultFormProps {
  execution?: boolean;
  onSkip?: () => void;
  row: ResultRow;
  /**
   * The case's defect links (#460), fetched by the parent from the defect
   * route: the list belongs to the case, not to this run's result, so the
   * run document no longer carries it. `null` while it loads.
   */
  defects: DefectLink[] | null;
  defectsError?: ApiErrorInfo | null;
  busy?: boolean;
  error?: ApiErrorInfo | null;
  /** `advance` is the "Pass & next" flag: the parent moves to the next case
   * instead of closing, once the record lands (#184). */
  onSubmit: (values: ResultSubmission, advance: boolean) => void;
  /** Resolves `true` once the defect is linked, so the form can clear itself. */
  onLinkDefect: (values: DefectLinkValues) => Promise<boolean>;
  onUnlinkDefect: (linkId: string) => Promise<boolean>;
  onCancel: () => void;
}

interface RunningTimer {
  startedAt: number;
  previousMs: number;
}

function elapsedSeconds(timer: RunningTimer) {
  const elapsed = Math.round(performance.now() - timer.startedAt);
  return formatDurationSeconds(timer.previousMs + elapsed);
}

export function ResultForm({
  execution = false,
  onSkip,
  row,
  defects,
  defectsError = null,
  busy = false,
  error = null,
  onSubmit,
  onLinkDefect,
  onUnlinkDefect,
  onCancel,
}: ResultFormProps) {
  const fieldId = useId();
  const existing = row.result;
  const submitLabel = execution
    ? "Save & next"
    : existing
      ? "Save result"
      : "Record result";
  const [status, setStatus] = useState<ResultStatus>(
    RESULT_STATUSES.find((value) => value === existing?.status) ?? "Untested",
  );
  const [notes, setNotes] = useState(existing?.notes ?? "");
  const [duration, setDuration] = useState(
    formatDurationSeconds(existing?.durationMs),
  );
  const [durationError, setDurationError] = useState<string | null>(null);
  const [timer, setTimer] = useState<RunningTimer | null>(null);

  // Interval ticks refresh the display. Elapsed time comes from a monotonic
  // clock so a delayed tick never adds or drops time.
  useEffect(() => {
    if (!timer) return;
    const id = window.setInterval(
      () => setDuration(elapsedSeconds(timer)),
      250,
    );
    return () => window.clearInterval(id);
  }, [timer]);

  const startTimer = () => {
    const parsed = parseDurationSeconds(duration);
    setDurationError(parsed.error);
    if (parsed.error) return;
    setTimer({
      startedAt: performance.now(),
      previousMs: parsed.durationMs ?? 0,
    });
  };

  const pauseTimer = () => {
    if (!timer) return duration;
    const current = elapsedSeconds(timer);
    setTimer(null);
    setDuration(current);
    return current;
  };

  const [trackerType, setTrackerType] =
    useState<DefectLink["trackerType"]>("jira");
  const [defectId, setDefectId] = useState("");
  const [defectUrl, setDefectUrl] = useState("");

  // Set by the Pass & next button just before it submits, read by
  // handleSubmit: the flag rides the same validation, so the duration rules
  // never differ between the two ways out (#184).
  const advanceOnSubmit = useRef(false);

  // The form's first field takes focus when it opens — including when "Pass
  // & next" remounts it on the following case, which is the whole point of
  // the transition (#184, matching the shell's focus discipline).
  const statusRef = useRef<HTMLSelectElement>(null);
  useEffect(() => {
    statusRef.current?.focus();
  }, []);

  const handleShortcut = (
    event: KeyboardEvent<HTMLButtonElement | HTMLSelectElement>,
  ) => {
    if (
      !execution ||
      busy ||
      event.repeat ||
      !event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey
    )
      return;
    if (event.key === "Enter") {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    } else if (event.key.toLowerCase() === "n" && onSkip) {
      event.preventDefault();
      onSkip();
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const passAndNext = advanceOnSubmit.current;
    advanceOnSubmit.current = false;
    const parsed = parseDurationSeconds(pauseTimer());
    if (parsed.error !== null) {
      setDurationError(parsed.error);
      return;
    }
    setDurationError(null);
    // Pass & next records a pass whatever the form carries: the button is
    // the tester saying "it works, move on", so the status is the promise,
    // not the (possibly stale) select value (#184).
    onSubmit(
      {
        status: passAndNext ? "Passed" : status,
        notes,
        durationMs: parsed.durationMs,
      },
      execution || passAndNext,
    );
  };

  const handleLink = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const id = defectId.trim();
    const url = defectUrl.trim();
    if (id.length === 0 || url.length === 0) return;
    const linked = await onLinkDefect({
      trackerType,
      defectId: id,
      defectUrl: url,
    });
    if (!linked) return;
    setDefectId("");
    setDefectUrl("");
  };

  const linkReady = defectId.trim().length > 0 && defectUrl.trim().length > 0;

  return (
    <>
      {error && <ApiErrorNotice error={error} />}

      <p className="form-field__hint">
        Case ID: {row.testCaseId}
        {row.title ? `. ${row.title}` : ""}
      </p>

      <form
        className="run-form"
        onSubmit={handleSubmit}
        aria-label={`${submitLabel} form`}
      >
        <div className="form-field">
          <label htmlFor={`${fieldId}-status`}>Status</label>
          <select
            ref={statusRef}
            onKeyDown={handleShortcut}
            id={`${fieldId}-status`}
            value={status}
            onChange={(event) => setStatus(event.target.value as ResultStatus)}
          >
            {RESULT_STATUSES.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </div>

        <div className="form-field">
          <label htmlFor={`${fieldId}-notes`}>Comment</label>
          <textarea
            id={`${fieldId}-notes`}
            rows={2}
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
          />
        </div>

        <div className="form-field">
          <label htmlFor={`${fieldId}-duration`}>Duration (seconds)</label>
          <input
            id={`${fieldId}-duration`}
            type="text"
            inputMode="decimal"
            value={duration}
            readOnly={timer !== null || busy}
            onChange={(event) => {
              setDuration(event.target.value);
              setDurationError(null);
            }}
            aria-invalid={durationError === null ? undefined : true}
            aria-describedby={
              durationError === null
                ? `${fieldId}-duration-hint`
                : `${fieldId}-duration-error`
            }
          />
          {execution && (
            <div className="dialog__actions">
              <button
                type="button"
                className="btn btn-secondary"
                disabled={busy}
                onClick={timer ? pauseTimer : startTimer}
              >
                {timer
                  ? "Pause timer"
                  : duration.trim()
                    ? "Resume timer"
                    : "Start timer"}
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                disabled={busy || (!timer && !duration)}
                onClick={() => {
                  setTimer(null);
                  setDuration("");
                  setDurationError(null);
                }}
              >
                Reset timer
              </button>
            </div>
          )}
          {durationError === null ? (
            <p className="form-field__hint" id={`${fieldId}-duration-hint`}>
              {execution
                ? "Pause to edit the time. Reset clears the duration. Save before changing cases."
                : "How long the case took, in seconds. Leave it blank when it was not timed."}
            </p>
          ) : (
            <p
              className="form-field__hint"
              id={`${fieldId}-duration-error`}
              role="alert"
            >
              {durationError}
            </p>
          )}
        </div>

        {execution ? (
          <p className="form-field__hint">
            Save &amp; next (Alt+Enter) records this status.{" "}
            {onSkip && "Skip (Alt+N) moves on without saving."}
          </p>
        ) : (
          <>
            {/* #276: the advance to the next case is a choice the operator makes
            with the button, never a side effect of saving, and the two exits
            are stated so neither reads as "the" canonical save. */}
            <p id={`${fieldId}-advance-hint`} className="form-field__hint">
              Saving records this result and closes the form — the run stays on
              the case. &quot;Pass &amp; next&quot; records Passed and opens the
              next case awaiting execution: the run only moves on when that
              button is chosen, and the move is announced.
            </p>
          </>
        )}
        <div className="dialog__actions">
          <button
            onKeyDown={handleShortcut}
            type="button"
            className="btn btn-ghost"
            onClick={onCancel}
            disabled={busy}
          >
            Cancel
          </button>
          {execution && onSkip && (
            <button
              onKeyDown={handleShortcut}
              type="button"
              className="btn btn-secondary"
              disabled={busy}
              onClick={onSkip}
            >
              Skip
            </button>
          )}
          <button
            onKeyDown={handleShortcut}
            type="submit"
            className="btn btn-primary"
            disabled={busy}
          >
            {busy ? `${submitLabel}…` : submitLabel}
          </button>
          {!execution && (
            <button
              onKeyDown={handleShortcut}
              type="button"
              className="btn btn-secondary"
              disabled={busy}
              title="Records Passed and opens the next case awaiting execution — the only way the run moves on"
              aria-describedby={`${fieldId}-advance-hint`}
              onClick={(event) => {
                advanceOnSubmit.current = true;
                event.currentTarget.closest("form")?.requestSubmit();
              }}
            >
              Pass &amp; next
            </button>
          )}
        </div>
      </form>

      {!existing && (
        <p className="form-field__hint">
          Save a result and reopen it to link defects.
        </p>
      )}
      {existing && (
        <section
          className="detail-field"
          aria-labelledby={`${fieldId}-defects`}
        >
          <h3 className="detail-field__label" id={`${fieldId}-defects`}>
            Linked defects{defects === null ? "" : ` (${defects.length})`}
          </h3>
          {defectsError && <ApiErrorNotice error={defectsError} />}
          {defects === null && !defectsError && (
            <p className="form-field__hint" role="status">
              Loading the case&apos;s defect links…
            </p>
          )}
          {defects !== null && defects.length > 0 && (
            <ul className="entity-list">
              {defects!.map((defect) => (
                <li key={defect.linkId} className="entity-list__item">
                  <span className="entity-list__name">{defect.defectId}</span>
                  <span className="entity-list__meta">
                    {defect.trackerType}
                  </span>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => {
                      void onUnlinkDefect(defect.linkId);
                    }}
                    disabled={busy}
                  >
                    Unlink {defect.defectId}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <form
            className="run-form"
            onSubmit={handleLink}
            aria-label="Link defect form"
          >
            <div className="form-field">
              <label htmlFor={`${fieldId}-tracker`}>Tracker</label>
              <select
                id={`${fieldId}-tracker`}
                value={trackerType}
                onChange={(event) =>
                  setTrackerType(
                    event.target.value as DefectLink["trackerType"],
                  )
                }
              >
                {TRACKER_TYPES.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-field">
              <label htmlFor={`${fieldId}-defect-id`}>Defect ID</label>
              <input
                id={`${fieldId}-defect-id`}
                type="text"
                value={defectId}
                onChange={(event) => setDefectId(event.target.value)}
                aria-describedby={`${fieldId}-defect-id-hint`}
              />
              <p className="form-field__hint" id={`${fieldId}-defect-id-hint`}>
                The key the tracker issues, such as OPS-1. A defect the result
                already links is refused rather than linked twice.
              </p>
            </div>

            <div className="form-field">
              <label htmlFor={`${fieldId}-defect-url`}>Defect URL</label>
              <input
                id={`${fieldId}-defect-url`}
                type="text"
                value={defectUrl}
                onChange={(event) => setDefectUrl(event.target.value)}
                aria-describedby={`${fieldId}-defect-url-hint`}
              />
              <p className="form-field__hint" id={`${fieldId}-defect-url-hint`}>
                The page the tracker serves. Jira expects
                https://&lt;org&gt;.atlassian.net/browse/&lt;KEY&gt;.
              </p>
            </div>

            <div className="dialog__actions">
              <button
                type="submit"
                className="btn btn-primary"
                disabled={busy || !linkReady}
              >
                {busy ? "Linking…" : "Link defect"}
              </button>
            </div>
          </form>
        </section>
      )}
    </>
  );
}
