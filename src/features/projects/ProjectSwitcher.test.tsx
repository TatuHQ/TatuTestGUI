import { MantineProvider } from "@mantine/core";
import { AuthProvider } from "../../app/AuthProvider.js";
import { ProjectProvider } from "../../app/ProjectContext.js";
import { setRefreshToken } from "../../api/client.js";
import { jsonResponse, mockApi, resetTestApi } from "../../test-utils.js";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ProjectSwitcher } from "./ProjectSwitcher.js";

function mockSwitcherApi() {
  return mockApi(async (request) => {
    const url = request.url;
    if (request.method === "POST" && url === "/api/auth/refresh") {
      return jsonResponse(200, {
        accessToken: "access-1",
        refreshToken: "refresh-2",
        tokenType: "Bearer",
        expiresIn: 900,
      });
    }
    if (request.method === "GET" && url === "/api/auth/me") {
      return jsonResponse(200, {
        id: "u1",
        username: "admin",
        systemAdmin: true,
        roles: {},
      });
    }
    if (request.method === "GET" && url === "/api/projects") {
      return jsonResponse(200, ["checkout.json"]);
    }
    if (request.method === "GET" && url === "/api/projects/checkout.json") {
      return jsonResponse(200, {
        projectId: "checkout.json",
        name: "Checkout",
        description: "",
        tags: [],
      });
    }
    throw new Error(`Unexpected request: ${request.method} ${url}`);
  });
}

function renderSwitcher() {
  return render(
    <MantineProvider>
      <AuthProvider>
        <ProjectProvider>
          <ProjectSwitcher />
        </ProjectProvider>
      </AuthProvider>
    </MantineProvider>,
  );
}

describe("ProjectSwitcher", () => {
  beforeEach(() => {
    setRefreshToken("refresh-1");
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => {
    resetTestApi();
  });

  it("lists the loaded project", async () => {
    mockSwitcherApi();
    renderSwitcher();
    await screen.findByRole("option", { name: /Checkout \(checkout\.json\)/ });
  });

  it("selecting a project sets it", async () => {
    mockSwitcherApi();
    renderSwitcher();
    await screen.findByRole("option", { name: /Checkout \(checkout\.json\)/ });
    const select = screen.getByRole("combobox", { name: "Active project" });
    fireEvent.change(select, { target: { value: "checkout.json" } });
    expect(select).toHaveValue("checkout.json");
    expect(sessionStorage.getItem("selectedProjectId")).toBe("checkout.json");
  });

  it("the empty option clears the selection", async () => {
    mockSwitcherApi();
    renderSwitcher();
    await screen.findByRole("option", { name: /Checkout \(checkout\.json\)/ });
    const select = screen.getByRole("combobox", { name: "Active project" });
    fireEvent.change(select, { target: { value: "checkout.json" } });
    await waitFor(() =>
      expect(sessionStorage.getItem("selectedProjectId")).toBe("checkout.json"),
    );
    fireEvent.change(select, { target: { value: "" } });
    await waitFor(() =>
      expect(sessionStorage.getItem("selectedProjectId")).toBe(null),
    );
  });
});
