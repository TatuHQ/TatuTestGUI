/**
 * Bounded retry for transient API failures (issue #239).
 *
 * Lives in the hand-written layer, never in `src/api/generated/**`: the
 * generated client stays a pure translation of the contract, and every
 * `apiFetch` call goes through `isRetryable` + `waitForRetry` here.
 *
 * Policy:
 * - Retryable statuses: 502, 503, 504 only. A 500 is a real server error with
 *   an envelope the caller should see; retrying it would just delay that.
 * - Network failures (the `TypeError` `fetch` throws on a dropped connection)
 *   are retryable too, but only when the request's method is known and safe
 *   to repeat. The generated client cannot annotate a bare `TypeError`, so
 *   `observeFetch()` below records the method of a request that failed with
 *   one. It never fetches anything itself — it sits between the generated
 *   client and the network and only tags the error it rethrows.
 * - Idempotency guard: only GET/HEAD/OPTIONS are retried automatically.
 *   POST/PUT/PATCH/DELETE are retried only when the caller opts in via
 *   `apiFetch(fn, { retryWrites: true })` — i.e. only when it knows replaying
 *   cannot duplicate the effect (an upsert PUT, say). A network failure whose
 *   method cannot be determined is NEVER retried: being conservative beats
 *   risking a duplicate write.
 * - Backoff: `BASE_DELAY_MS` doubling per attempt, capped at `MAX_DELAY_MS`,
 *   with a small jitter (up to 10%) so concurrent clients do not retry in
 *   lockstep. Schedule: 200, 400, 800, 800, … ms — at most `MAX_RETRIES`
 *   extra attempts, so a failing sequence produces ONE outcome, fast.
 */

/** Methods that are safe to repeat: replaying one cannot duplicate a side effect. */
export const IDEMPOTENT_METHODS: ReadonlySet<string> = new Set([
  "GET",
  "HEAD",
  "OPTIONS",
]);

/** Gateway-class statuses a retry can plausibly fix. */
export const RETRYABLE_STATUSES: ReadonlySet<number> = new Set([502, 503, 504]);

/** Extra attempts after the first failure. Total calls: 1 + MAX_RETRIES. */
export const MAX_RETRIES = 3;
export const BASE_DELAY_MS = 200;
export const MAX_DELAY_MS = 800;

/** Jitter: up to 10% on top of the base delay, so retries are not in lockstep. */
const JITTER_FACTOR = 0.1;

/**
 * The backoff schedule, as a pure function so tests can assert it exactly:
 * attempt 0 → 200 ms, 1 → 400 ms, 2+ → capped at 800 ms, plus jitter in
 * `[0, 10%]` of that. `random` is injectable for deterministic tests.
 */
export function backoffMs(
  attempt: number,
  random: () => number = Math.random,
): number {
  const base = Math.min(BASE_DELAY_MS * 2 ** attempt, MAX_DELAY_MS);
  return Math.round(base * (1 + random() * JITTER_FACTOR));
}

type Sleeper = (ms: number) => Promise<void>;

const defaultSleep: Sleeper = (ms) =>
  new Promise((resolve) => setTimeout(resolve, ms));

let sleep: Sleeper = defaultSleep;

/** Sleeps before retry `attempt` (0-based). */
export function waitForRetry(attempt: number): Promise<void> {
  return sleep(backoffMs(attempt));
}

/**
 * Test seam: replaces the clock so retry loops run instantly and
 * deterministically. Pass `null` to restore real timers.
 */
export function setRetrySleeper(fn: Sleeper | null): void {
  sleep = fn ?? defaultSleep;
}

/* ---------------------------------------------------------------------------
 * Network-failure method observation
 * ------------------------------------------------------------------------- */

const OBSERVED_METHOD = "__apiObservedMethod";

/** The method a `fetch` call carried, from whichever shape it arrived in. */
function methodFromFetchArgs(
  input: unknown,
  init?: RequestInit,
): string | undefined {
  const method =
    init?.method ?? (input instanceof Request ? input.method : undefined);
  return typeof method === "string" ? method.toUpperCase() : undefined;
}

let installedFetch: typeof fetch | null = null;

/**
 * Installs (once) a thin observer around the global `fetch` so a network
 * `TypeError` can be tagged with the method that failed. The observer
 * delegates every call to the real `fetch` — it issues no requests of its own
 * — and re-wraps whenever the global has been replaced (a test stub, for
 * instance), so it never leaks a stale wrapper or stacks wrappers.
 */
export function observeFetch(): void {
  const current = globalThis.fetch;
  if (typeof current !== "function" || current === installedFetch) return;

  const wrapper = async (
    input: RequestInfo | URL,
    init?: RequestInit,
  ): Promise<Response> => {
    try {
      return await current(input, init);
    } catch (error) {
      if (error instanceof TypeError) {
        const method = methodFromFetchArgs(input, init);
        if (method !== undefined) {
          Object.defineProperty(error, OBSERVED_METHOD, {
            value: method,
            configurable: true,
          });
        }
      }
      throw error;
    }
  };

  installedFetch = wrapper;
  globalThis.fetch = wrapper;
}

/** The method recorded for a network `TypeError`, when one is known. */
export function observedMethod(error: unknown): string | undefined {
  const value = (error as Record<string, unknown> | null)?.[OBSERVED_METHOD];
  return typeof value === "string" ? value : undefined;
}

/* ---------------------------------------------------------------------------
 * Classification
 * ------------------------------------------------------------------------- */

/**
 * Whether a failed call is worth retrying, given the caller's `retryWrites`
 * opt-in. `retryWrites` extends the guard to non-idempotent methods for
 * callers that know the operation is safe to replay.
 */
export function isRetryable(error: unknown, retryWrites = false): boolean {
  const status = (error as { status?: number } | null)?.status;

  if (status === undefined) {
    // Network failure: only a `TypeError` from `fetch`, and only when the
    // method is known — an unknown method is treated as unsafe, never retried.
    if (!(error instanceof TypeError)) return false;
    const method = observedMethod(error);
    if (method === undefined) return false;
    return IDEMPOTENT_METHODS.has(method) || retryWrites;
  }

  if (!RETRYABLE_STATUSES.has(status)) return false;

  // The generated ApiError carries the request options it failed with.
  const method = (error as { request?: { method?: string } }).request?.method;
  if (method === undefined) return false;
  return IDEMPOTENT_METHODS.has(method.toUpperCase()) || retryWrites;
}