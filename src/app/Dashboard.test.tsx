import { afterEach, describe, expect, test, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MantineProvider } from "@mantine/core";
import { Dashboard } from "./Dashboard.js";
import { AuthProvider } from "./AuthProvider.js";
import { ProjectProvider } from "./ProjectContext.js";
import {
  mockApi,
  jsonResponse,
  resetTestApi,
  bearerToken,
} from "../test-utils.js";
import { setRefreshToken } from "../api/client.js";
import type { Project } from "../api/generated/models/Project.js";

const CHECKOUT: Project = {
  projectId: "checkout.json",
  name: "Checkout",
  description: "Checkout flow regression project",
  tags: ["regression"],
};

const PAYMENTS: Project = {
  projectId: "payments.json",
  name: "Payments",
  description: "Payments regression project",
  tags: ["regression", "payments"],
};

const SESSION = {
  accessToken: "access-1",
  refreshToken: "refresh-2",
  tokenType: "Bearer",
  expiresIn: 900,
};

const ACCOUNT = { id: "u1", username: "admin", systemAdmin: true, roles: {} };

const DIAGNOSTICS = {
  storage: "filesystem",
  ready: true,
  exists: true,
  writable: true,
  lockable: true,
  lockHeld: false,
  lastWriteUnix: 1700000000,
};

function renderDashboard(onNavigate: (id: string) => void) {
  return render(
    <MantineProvider>
      <AuthProvider>
        <ProjectProvider>
          <Dashboard onNavigate={onNavigate} />
        </ProjectProvider>
      </AuthProvider>
    </MantineProvider>,
    { container: document.body },
  );
}

function setupApi() {
  setRefreshToken("refresh-1");
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  return mockApi((request) => {
    if (request.url === "/api/auth/refresh" && request.method === "POST") {
      return jsonResponse(200, SESSION);
    }
    if (request.url === "/api/auth/me" && request.method === "GET") {
      return jsonResponse(200, ACCOUNT);
    }
    if (request.url === "/api/projects" && request.method === "GET") {
      return jsonResponse(200, [CHECKOUT.projectId, PAYMENTS.projectId]);
    }
    if (
      request.url === "/api/projects/checkout.json" &&
      request.method === "GET"
    ) {
      return jsonResponse(200, CHECKOUT);
    }
    if (
      request.url === "/api/projects/payments.json" &&
      request.method === "GET"
    ) {
      return jsonResponse(200, PAYMENTS);
    }
    if (request.url === "/api/diagnostics" && request.method === "GET") {
      return jsonResponse(200, DIAGNOSTICS);
    }
    throw new Error(`Unexpected request: ${request.method} ${request.url}`);
  });
}

describe("Dashboard", () => {
  afterEach(() => {
    resetTestApi();
  });

  test("renders the dashboard heading and module labels", () => {
    setupApi();
    const onNavigate = vi.fn();
    renderDashboard(onNavigate);
    const heading = screen.getByText("Dashboard");
    expect(heading.textContent).toBe("Dashboard");
    expect(screen.getByText("Test Cases")).toBeInTheDocument();
    expect(screen.getByText("Test Runs")).toBeInTheDocument();
    expect(screen.getByText("Milestones")).toBeInTheDocument();
    expect(screen.getByText("Configurations")).toBeInTheDocument();
    expect(screen.getByText("Reports")).toBeInTheDocument();
  });

  test("lists projects fetched by the API", async () => {
    setupApi();
    const onNavigate = vi.fn();
    renderDashboard(onNavigate);
    await screen.findByText("Checkout");
    await screen.findByText("Payments");
    expect(onNavigate).not.toHaveBeenCalled();
  });

  test("module cards navigate on click", () => {
    setupApi();
    const onNavigate = vi.fn();
    renderDashboard(onNavigate);
    fireEvent.click(screen.getByText("Test Cases"));
    expect(onNavigate).toHaveBeenCalledWith("cases");
    fireEvent.click(screen.getByText("Test Runs"));
    expect(onNavigate).toHaveBeenCalledWith("runs");
    fireEvent.click(screen.getByText("Milestones"));
    expect(onNavigate).toHaveBeenCalledWith("milestones");
    fireEvent.click(screen.getByText("Configurations"));
    expect(onNavigate).toHaveBeenCalledWith("configurations");
    fireEvent.click(screen.getByText("Reports"));
    expect(onNavigate).toHaveBeenCalledWith("reports");
  });

  test("the checkout project card navigates to cases and records selection", async () => {
    setupApi();
    const onNavigate = vi.fn();
    renderDashboard(onNavigate);
    await screen.findByText("Checkout");
    fireEvent.click(screen.getByText("Checkout"));
    expect(onNavigate).toHaveBeenCalledWith("cases");
    expect(sessionStorage.getItem("selectedProjectId")).toBe("checkout.json");
  });

  test("renders with an authenticated API client", async () => {
    const requests = setupApi();
    const onNavigate = vi.fn();
    renderDashboard(onNavigate);
    await screen.findByText("Payments");
    const request = requests.find(
      (recorded) => recorded.url === "/api/projects",
    );
    expect(request).toBeDefined();
    expect(bearerToken(request!)).toBeTruthy();
  });

  test("shows the storage diagnostics panel for a system administrator", async () => {
    setupApi();
    const onNavigate = vi.fn();
    renderDashboard(onNavigate);
    await screen.findByText("Storage diagnostics");
    // The probe answers through the generated client's service route.
    await screen.findByText("filesystem");
  });
});
