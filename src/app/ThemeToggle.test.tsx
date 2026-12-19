import { MantineProvider, useMantineColorScheme } from "@mantine/core";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { colorSchemeManager, MANTINE_COLOR_SCHEME_KEY } from "./colorScheme.js";
import { ThemeToggle } from "./ThemeToggle.js";

/**
 * #270: dark is two layers, so the toggle is pinned on both. `data-theme`
 * selects the custom token block in `src/styles.css` (#197);
 * `data-mantine-color-scheme` selects Mantine's own palette — asserting only
 * the first would pass while every Mantine component stayed light (#246).
 */

/** Reports Mantine's own colour scheme, as any component in the tree reads it. */
function ColorSchemeProbe() {
  const { colorScheme } = useMantineColorScheme();
  return <output data-testid="mantine-scheme">{colorScheme}</output>;
}

function renderToggle() {
  return render(
    <MantineProvider
      colorSchemeManager={colorSchemeManager}
      defaultColorScheme="light"
    >
      <ThemeToggle />
      <ColorSchemeProbe />
    </MantineProvider>,
  );
}

/** Stands in for `prefers-color-scheme`, which jsdom does not model. */
function mockPrefersDark(dark: boolean) {
  vi.stubGlobal("matchMedia", () => ({
    matches: dark,
    media: "(prefers-color-scheme: dark)",
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }));
}

function toggleButton() {
  return screen.getByRole("button", { name: /Switch to (dark|light) theme/ });
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  document.documentElement.removeAttribute("data-theme");
  document.documentElement.removeAttribute("data-mantine-color-scheme");
  vi.unstubAllGlobals();
  mockPrefersDark(false);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("ThemeToggle", () => {
  it("renders a button whose accessible name announces the theme it switches to", () => {
    renderToggle();
    expect(toggleButton()).toBeInTheDocument();
  });

  it("flips the theme on click: the aria-label switches and data-theme follows", () => {
    renderToggle();
    const button = toggleButton();
    // The label names the theme the next click applies; that is the theme
    // this click will install.
    const themeApplied = button
      .getAttribute("aria-label")
      ?.match(/Switch to (dark|light) theme/)?.[1];
    expect(themeApplied).toBeDefined();

    fireEvent.click(button);

    expect(button.getAttribute("aria-label")).toBe(
      `Switch to ${themeApplied === "dark" ? "light" : "dark"} theme`,
    );
    expect(document.documentElement.getAttribute("data-theme")).toBe(
      themeApplied,
    );
  });

  it("persists the clicked choice under the tatu-theme key", () => {
    renderToggle();
    fireEvent.click(toggleButton());

    const stored = localStorage.getItem("tatu-theme");
    expect(stored).toBe(document.documentElement.getAttribute("data-theme"));
    expect(stored).toMatch(/^(light|dark)$/);
  });

  it("darkens BOTH layers on one click: the custom tokens and Mantine's palette", () => {
    renderToggle();

    // Light first: both layers are on light before anything is clicked.
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    expect(
      document.documentElement.getAttribute("data-mantine-color-scheme"),
    ).toBe("light");

    fireEvent.click(toggleButton());

    // The two attributes are the mechanisms each layer keys off; a real dark
    // render needs both (#246), and one click moves both (#270).
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(
      document.documentElement.getAttribute("data-mantine-color-scheme"),
    ).toBe("dark");

    // And Mantine's own state moved, not just the attribute: that is what every
    // component in the tree reads to pick its palette.
    expect(screen.getByTestId("mantine-scheme")).toHaveTextContent("dark");
  });

  it("persists the Mantine half under mantine-color-scheme-value, so a reload keeps it", () => {
    renderToggle();
    fireEvent.click(toggleButton());

    const attribute = document.documentElement.getAttribute("data-theme");
    expect(localStorage.getItem("tatu-theme")).toBe(attribute);
    expect(localStorage.getItem(MANTINE_COLOR_SCHEME_KEY)).toBe(attribute);

    // A remount reads both keys back and lands on the same theme without a click.
    document.documentElement.removeAttribute("data-theme");
    document.documentElement.removeAttribute("data-mantine-color-scheme");
    renderToggle();
    expect(document.documentElement.getAttribute("data-theme")).toBe(attribute);
    expect(
      document.documentElement.getAttribute("data-mantine-color-scheme"),
    ).toBe(attribute);
  });

  it("defaults to the OS preference when nothing is stored", () => {
    mockPrefersDark(true);
    renderToggle();

    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(
      document.documentElement.getAttribute("data-mantine-color-scheme"),
    ).toBe("dark");
  });

  it("defaults to light when nothing is stored and the OS asks for light", () => {
    renderToggle();

    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    expect(
      document.documentElement.getAttribute("data-mantine-color-scheme"),
    ).toBe("light");
  });

  it("lets a stored choice outrank the OS preference", () => {
    localStorage.setItem("tatu-theme", "light");
    mockPrefersDark(true);
    renderToggle();

    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    expect(
      document.documentElement.getAttribute("data-mantine-color-scheme"),
    ).toBe("light");
  });

  it("adopts a Mantine-side choice when the app's own key is empty", () => {
    // The visual harness (#246) seeds exactly this key before load, and a
    // choice made before the toggle reached the shell lives here too.
    localStorage.setItem(MANTINE_COLOR_SCHEME_KEY, "dark");
    mockPrefersDark(false);
    renderToggle();

    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(
      document.documentElement.getAttribute("data-mantine-color-scheme"),
    ).toBe("dark");
  });

  it("keeps focus on the toggle: clicking never steals it", () => {
    renderToggle();
    const button = toggleButton();
    button.focus();

    fireEvent.click(button);

    expect(document.activeElement).toBe(button);
  });
});
