import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { jsonResponse, mockApi, resetTestApi } from "../test-utils.js";
import { AuthProvider } from "./AuthProvider.js";
import { colorSchemeManager } from "./colorScheme.js";
import { ShellV3 } from "./ShellV3.js";

/**
 * #270: the toggle has to be reachable from the live shell, not only from the
 * `/design` reference page. These tests render the real shell — the same tree
 * `App.tsx` routes to — and drive its header control.
 */

function renderShell() {
  return render(
    <MantineProvider colorSchemeManager={colorSchemeManager}>
      <MemoryRouter>
        <AuthProvider>
          <ShellV3 />
        </AuthProvider>
      </MemoryRouter>
    </MantineProvider>,
  );
}

function mockProjects() {
  mockApi(({ url, method }) => {
    if (url === "/api/projects" && method === "GET") {
      return jsonResponse(200, []);
    }
    throw new Error(`Unexpected request: ${method} ${url}`);
  });
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  document.documentElement.removeAttribute("data-theme");
  document.documentElement.removeAttribute("data-mantine-color-scheme");
});

afterEach(() => {
  resetTestApi();
});

describe("ShellV3 header", () => {
  it("mounts the theme toggle in the header, beside the account controls", () => {
    mockProjects();
    renderShell();

    const header = screen.getByRole("banner");
    const toggle = within(header).getByRole("button", {
      name: /Switch to (dark|light) theme/,
    });
    expect(toggle).toBeInTheDocument();
    // Subtle, not a primary control: the sign-out button stays the loud one.
    expect(
      within(header).getByRole("button", { name: "Sign out" }),
    ).toBeInTheDocument();
  });

  it("flips both theme layers from the shell's own control", () => {
    mockProjects();
    renderShell();

    fireEvent.click(
      within(screen.getByRole("banner")).getByRole("button", {
        name: /Switch to (dark|light) theme/,
      }),
    );

    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(
      document.documentElement.getAttribute("data-mantine-color-scheme"),
    ).toBe("dark");
    expect(localStorage.getItem("tatu-theme")).toBe("dark");
    expect(localStorage.getItem("mantine-color-scheme-value")).toBe("dark");
  });
});
