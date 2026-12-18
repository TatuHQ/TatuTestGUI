import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { apiFetch } from "./client.js";
import { readApiError } from "./errors.js";
import {
  BASE_DELAY_MS,
  MAX_DELAY_MS,
  MAX_RETRIES,
  backoffMs,
  observeFetch,
  setRetrySleeper,
} from "./retry.js";
import {
  errorEnvelope,
  jsonResponse,
  mockApi,
  resetTestApi,
} from "../test-utils.js";

const GATEWAY = () => errorEnvelope(502, "gateway", "upstream failed");

const PROJECTS = (requests: { url: string; method: string }[]) =>
  requests.filter((request) => request.url === "/api/projects");

beforeEach(() => {
  // Deterministic: the backoff sleeps are no-ops, so retry loops run instantly.
  setRetrySleeper(async () => {});
});

afterEach(() => {
  setRetrySleeper(null);
  resetTestApi();
});

describe("backoff schedule", () => {
  it("doubles the base delay and caps it", () => {
    expect(backoffMs(0, () => 0)).toBe(BASE_DELAY_MS); // 200
    expect(backoffMs(1, () => 0)).toBe(BASE_DELAY_MS * 2); // 400
    expect(backoffMs(2, () => 0)).toBe(MAX_DELAY_MS); // 800
    expect(backoffMs(10, () => 0)).toBe(MAX_DELAY_MS); // capped forever
  });

  it("keeps the jitter small (at most 10% on top)", () => {
    expect(backoffMs(0, () => 1)).toBeLessThanOrEqual(BASE_DELAY_MS * 1.1);
    expect(backoffMs(3, () => 1)).toBeLessThanOrEqual(MAX_DELAY_MS * 1.1);
    expect(backoffMs(0, () => 0)).toBeLessThan(backoffMs(0, () => 1));
  });
});

describe("bounded retry on transient failures", () => {
  it("retries a 502 GET and succeeds on the second attempt", async () => {
    let attempts = 0;
    const requests = mockApi(({ url, method }) => {
      if (url === "/api/projects" && method === "GET") {
        attempts += 1;
        return attempts === 1 ? GATEWAY() : jsonResponse(200, ["checkout"]);
      }
      throw new Error(`Unexpected request: ${method} ${url}`);
    });

    const projects = await apiFetch((client) =>
      client.projects.listProjects({}),
    );

    expect(projects).toEqual(["checkout"]);
    expect(PROJECTS(requests)).toHaveLength(2);
  });

  it("retries 503 and 504 the same way as 502", async () => {
    for (const status of [503, 504]) {
      resetTestApi();
      let attempts = 0;
      const requests = mockApi(({ url, method }) => {
        if (url === "/api/projects" && method === "GET") {
          attempts += 1;
          return attempts === 1
            ? errorEnvelope(status, "unavailable", "try again")
            : jsonResponse(200, ["checkout"]);
        }
        throw new Error(`Unexpected request: ${method} ${url}`);
      });

      const projects = await apiFetch((client) =>
        client.projects.listProjects({}),
      );
      expect(projects).toEqual(["checkout"]);
      expect(PROJECTS(requests)).toHaveLength(2);
    }
  });

  it("stops after MAX_RETRIES extra attempts — one outcome, no storm", async () => {
    const requests = mockApi(() => GATEWAY());

    let thrown: unknown;
    try {
      await apiFetch((client) => client.projects.listProjects({}));
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(Error);
    // The server's real envelope survives: readApiError still sees it.
    expect(readApiError(thrown, "fallback")).toEqual({
      code: "gateway",
      message: "upstream failed",
    });
    // 1 initial call + exactly MAX_RETRIES retries — bounded, never infinite.
    expect(PROJECTS(requests)).toHaveLength(1 + MAX_RETRIES);
  });

  it("does not retry a 500 — it is a real error, not a transient one", async () => {
    const requests = mockApi(() =>
      errorEnvelope(500, "internal", "storage broke"),
    );

    await expect(
      apiFetch((client) => client.projects.listProjects({})),
    ).rejects.toThrow();

    expect(PROJECTS(requests)).toHaveLength(1);
  });

  it("aborts the sequence when a retry answers a non-retryable error", async () => {
    let attempts = 0;
    const requests = mockApi(({ url, method }) => {
      if (url === "/api/projects" && method === "GET") {
        attempts += 1;
        return attempts === 1
          ? GATEWAY()
          : errorEnvelope(400, "invalid_request", "bad query");
      }
      throw new Error(`Unexpected request: ${method} ${url}`);
    });

    let thrown: unknown;
    try {
      await apiFetch((client) => client.projects.listProjects({}));
    } catch (error) {
      thrown = error;
    }

    expect(readApiError(thrown, "fallback")).toEqual({
      code: "invalid_request",
      message: "bad query",
    });
    expect(PROJECTS(requests)).toHaveLength(2);
  });

  it("leaves 401 to the refresh path, not the backoff", async () => {
    // No refresh token stored, so the refresh fails and the 401 escapes as-is:
    // exactly one call, no backoff retries on top of it.
    const requests = mockApi(() =>
      errorEnvelope(401, "missing_token", "no token"),
    );

    await expect(
      apiFetch((client) => client.projects.listProjects({})),
    ).rejects.toThrow();

    expect(PROJECTS(requests)).toHaveLength(1);
  });
});

describe("idempotency guard on writes", () => {
  it("never retries a POST write on 502", async () => {
    const requests = mockApi(() => GATEWAY());

    await expect(
      apiFetch((client) =>
        client.projects.createProject({ requestBody: { name: "checkout" } }),
      ),
    ).rejects.toThrow();

    expect(requests.filter((request) => request.method === "POST")).toHaveLength(
      1,
    );
  });

  it("never retries a DELETE write on 502", async () => {
    const requests = mockApi(() => GATEWAY());

    await expect(
      apiFetch((client) => client.projects.deleteProject({ id: "checkout.json" })),
    ).rejects.toThrow();

    expect(
      requests.filter((request) => request.method === "DELETE"),
    ).toHaveLength(1);
  });

  it("retries a write only when the caller opts in with retryWrites", async () => {
    const requests = mockApi(() => GATEWAY());

    await expect(
      apiFetch(
        (client) => client.projects.deleteProject({ id: "checkout.json" }),
        { retryWrites: true },
      ),
    ).rejects.toThrow();

    expect(
      requests.filter((request) => request.method === "DELETE"),
    ).toHaveLength(1 + MAX_RETRIES);
  });
});

describe("observeFetch", () => {
  it("installs exactly one wrapper and does not re-wrap on a repeat call", () => {
    const original = globalThis.fetch;
    observeFetch();
    const wrapped = globalThis.fetch;
    expect(wrapped).not.toBe(original);

    // A second call with the same global must not stack another wrapper.
    observeFetch();
    expect(globalThis.fetch).toBe(wrapped);
  });
});

describe("network failures", () => {
  it("retries a dropped connection on a GET and succeeds", async () => {
    let attempts = 0;
    const requests = mockApi(({ url, method }) => {
      if (url === "/api/projects" && method === "GET") {
        attempts += 1;
        if (attempts < 3) throw new TypeError("Failed to fetch");
        return jsonResponse(200, ["checkout"]);
      }
      throw new Error(`Unexpected request: ${method} ${url}`);
    });

    const projects = await apiFetch((client) =>
      client.projects.listProjects({}),
    );

    expect(projects).toEqual(["checkout"]);
    expect(PROJECTS(requests)).toHaveLength(3);
  });

  it("gives up on a persistent dropped connection and rethrows the TypeError", async () => {
    const requests = mockApi(() => {
      throw new TypeError("Failed to fetch");
    });

    await expect(
      apiFetch((client) => client.projects.listProjects({})),
    ).rejects.toThrow(TypeError);

    expect(PROJECTS(requests)).toHaveLength(1 + MAX_RETRIES);
  });

  it("never retries a POST whose connection dropped", async () => {
    const requests = mockApi(() => {
      throw new TypeError("Failed to fetch");
    });

    await expect(
      apiFetch((client) =>
        client.projects.createProject({ requestBody: { name: "checkout" } }),
      ),
    ).rejects.toThrow(TypeError);

    expect(requests.filter((request) => request.method === "POST")).toHaveLength(
      1,
    );
  });

  it("does not retry a network failure whose method is unknown", async () => {
    // A TypeError that never went through fetch carries no method: the guard
    // treats it as unsafe rather than guessing.
    let calls = 0;
    await expect(
      apiFetch(() => {
        calls += 1;
        return Promise.reject(new TypeError("Failed to fetch"));
      }),
    ).rejects.toThrow(TypeError);

    expect(calls).toBe(1);
  });
});