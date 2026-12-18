import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { ThemeToggle } from "./ThemeToggle.js";

describe("ThemeToggle", () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute("data-theme");
  });

  it("renders a button whose accessible name announces the theme it switches to", () => {
    render(<ThemeToggle />);
    expect(
      screen.getByRole("button", { name: /Switch to (dark|light) theme/ }),
    ).toBeInTheDocument();
  });

  it("flips the theme on click: the aria-label switches and data-theme follows", () => {
    render(<ThemeToggle />);
    const button = screen.getByRole("button", {
      name: /Switch to (dark|light) theme/,
    });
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
    render(<ThemeToggle />);
    fireEvent.click(screen.getByRole("button"));

    const stored = localStorage.getItem("tatu-theme");
    expect(stored).toBe(document.documentElement.getAttribute("data-theme"));
    expect(stored).toMatch(/^(light|dark)$/);
  });
});
