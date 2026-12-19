import { afterEach, describe, expect, test, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MantineProvider } from "@mantine/core";
import { StorageDiagnosticsPanel } from "./StorageDiagnosticsPanel.js";
import { AuthProvider } from "./AuthProvider.js";
import {
  mockApi,
  jsonResponse,
  errorEnvelope,
  resetTestApi,
  type RecordedRequest,
} from "../test-utils.js";
import { setRefreshToken } from "../api/client.js";

const SESSION = {
  accessToken: "access-1",
  refreshToken: "refresh-2",
  tokenType: "Bearer",
  expiresIn: 900,
};

const ADMIN_ACCOUNT = {
  id: "u1",
  username: "admin",
  systemAdmin: true,
  roles: {},
};

const VIEWER_ACCOUNT = {
  id: "u2",
  username: "viewer",
  systemAdmin: false,
  roles: { "checkout.json": "owner" },
};

const DIAGNOSTICS = {
  storage: "filesystem",
  ready: true,
  exists: true,
  writable: false,
  lockable: true,
  lockHeld: false,
  lastWriteUnix: 1700000000,
};

function setupApi(
  account: typeof ADMIN_ACCOUNT | typeof VIEWER_ACCOUNT,
  diagnostics: (request: RecordedRequest) => Response = () =>
    jsonResponse(200, DIAGNOSTICS),
) {
  setRefreshToken("refresh-1");
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  return mockApi((request: RecordedRequest) => {
    if (request.url === "/api/auth/refresh" && request.method === "POST") {
      return jsonResponse(200, SESSION);
    }
    if (request.url === "/api/auth/me" && request.method === "GET") {
      return jsonResponse(200, account);
    }
    if (request.url === "/api/diagnostics" && request.method === "GET") {
      return diagnostics(request);
    }
    throw new Error(`Unexpected request: ${request.method} ${request.url}`);
  });
}

function renderPanel() {
  return render(
    <MantineProvider>
      <AuthProvider>
        <StorageDiagnosticsPanel />
      </AuthProvider>
    </MantineProvider>,
    { container: document.body },
  );
}

describe("StorageDiagnosticsPanel", () => {
  afterEach(() => {
    resetTestApi();
  });

  test("an administrator sees every diagnostics field as a plain labelled value", async () => {
    setupApi(ADMIN_ACCOUNT);
    renderPanel();

    await screen.findByText("Storage diagnostics");
    // Values mirror the API exactly: booleans as Yes/No, the epoch as-is.
    await screen.findByText("filesystem");
    expect(screen.getByText("Ready")).toBeInTheDocument();
    expect(screen.getByText("Data directory exists")).toBeInTheDocument();
    expect(screen.getByText("Writable")).toBeInTheDocument();
    expect(screen.getByText("Lockable")).toBeInTheDocument();
    expect(screen.getByText("Lock held")).toBeInTheDocument();
    // ready/exists/lockable are true, writable/lockHeld false in the fixture.
    expect(screen.getAllByText("Yes")).toHaveLength(3);
    expect(screen.getAllByText("No")).toHaveLength(2);
    expect(screen.getByText("1700000000")).toBeInTheDocument();
    // No health judgement of our own: no status colour classes beyond Mantine's.
    expect(screen.queryByText(/healthy|degraded|critical/i)).toBeNull();
  });

  test("a null lastWriteUnix renders as unknown, never a date", async () => {
    setupApi(ADMIN_ACCOUNT, () =>
      jsonResponse(200, { ...DIAGNOSTICS, lastWriteUnix: null }),
    );
    renderPanel();

    await screen.findByText("Storage diagnostics");
    await screen.findByText("unknown");
  });

  test("an administrator's retry re-fetches after an error", async () => {
    let fail = true;
    setupApi(ADMIN_ACCOUNT, () =>
      fail
        ? errorEnvelope(500, "internal_error", "Probe failed")
        : jsonResponse(200, DIAGNOSTICS),
    );
    renderPanel();

    // The error state reuses StateViews: role=alert with the API's envelope.
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByText("Probe failed")).toBeInTheDocument();
    expect(screen.getByText("Error code: internal_error")).toBeInTheDocument();

    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await screen.findByText("1700000000");
  });

  test("a non-administrator sees no panel and no probe request", async () => {
    const requests = setupApi(VIEWER_ACCOUNT);
    renderPanel();

    // Hidden entirely, not merely disabled.
    expect(screen.queryByText("Storage diagnostics")).toBeNull();
    // And the request is never even made.
    expect(requests.filter((r) => r.url === "/api/diagnostics")).toHaveLength(
      0,
    );
  });
});
