import { MantineProvider } from "@mantine/core";
import { act, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { colorSchemeManager } from "./app/colorScheme.js";
import { App } from "./App.js";

/**
 * The app's routes live at the App level now (/design sits above the auth
 * gate), so every render needs router context — and `main.tsx` mounts
 * `MantineProvider` above the app, whose colour scheme the `/design` page's
 * ThemeToggle reads (#270), so the test tree carries the same wrapper. The
 * journeys themselves are covered by the e2e specs; these tests pin the
 * unauthenticated behaviour.
 */
function renderApp(initialEntries?: string[]) {
  return render(
    <MantineProvider colorSchemeManager={colorSchemeManager}>
      <MemoryRouter initialEntries={initialEntries}>
        <App />
      </MemoryRouter>
    </MantineProvider>,
  );
}

beforeEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe("App", () => {
  it("renders the login screen when not authenticated", () => {
    renderApp();
    expect(
      screen.getByRole("heading", { name: "TatuTest" }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Username")).toBeInTheDocument();
    expect(screen.getByLabelText("Password")).toBeInTheDocument();
  });

  it("login form has a submit button", () => {
    renderApp();
    expect(
      screen.getByRole("button", { name: /sign in/i }),
    ).toBeInTheDocument();
  });

  it("login screen is accessible", async () => {
    const { default: axe } = await import("axe-core");
    const { container } = renderApp();
    const results = await axe.run(container, {
      rules: { "color-contrast": { enabled: false } },
    });
    expect(results.violations).toEqual([]);
  });

  it("mounts exactly one connection notice, announced when going offline", () => {
    renderApp();

    // One live region for the whole app, present on the login screen too.
    const regions = screen.getAllByRole("status");
    expect(regions).toHaveLength(1);
    expect(regions[0]).toHaveAttribute("aria-live", "polite");
    expect(regions[0]!.textContent).toBe("");

    act(() => {
      window.dispatchEvent(new Event("offline"));
    });
    expect(screen.getByRole("status").textContent).toContain("offline");
  });

  it("renders the design reference at /design without a session (#232)", async () => {
    renderApp(["/design"]);
    // The route is code-split (lazy), so the reference resolves async.
    expect(
      // The lazy chunk can outlive the default one-second DOM query on CI.
      await screen.findByRole(
        "heading",
        { name: "Design system" },
        { timeout: 4000 },
      ),
    ).toBeInTheDocument();
    // No sign-in: the auth gate is below the route, not around it.
    expect(screen.queryByLabelText("Username")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "TatuTest" }),
    ).not.toBeInTheDocument();
  });
});
