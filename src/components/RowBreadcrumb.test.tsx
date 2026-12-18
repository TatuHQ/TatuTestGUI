import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { RowBreadcrumb } from "./RowBreadcrumb.js";

describe("RowBreadcrumb", () => {
  it("renders the project name on its own when no suite is given", () => {
    const { container } = render(<RowBreadcrumb projectName="Checkout API" />);
    expect(screen.getByText("Checkout API")).toBeInTheDocument();
    expect(container.querySelectorAll(".row-breadcrumb__crumb")).toHaveLength(
      1,
    );
    expect(container.querySelector(".row-breadcrumb__sep")).toBeNull();
    expect(screen.getByLabelText("Checkout API")).toBeInTheDocument();
  });

  it("renders project and suite as a path when a suite is given", () => {
    const { container } = render(
      <RowBreadcrumb projectName="Checkout API" suiteName="Smoke suite" />,
    );
    expect(screen.getByText("Checkout API")).toBeInTheDocument();
    expect(screen.getByText("Smoke suite")).toBeInTheDocument();
    // The separator is decoration: visible, but hidden from assistive tech.
    const sep = container.querySelector(".row-breadcrumb__sep");
    expect(sep).not.toBeNull();
    expect(sep).toHaveAttribute("aria-hidden", "true");
    expect(
      screen.getByLabelText("Checkout API / Smoke suite"),
    ).toBeInTheDocument();
  });

  it("reflects a changed name when the props update", () => {
    const { rerender } = render(<RowBreadcrumb projectName="Old project" />);
    expect(screen.getByText("Old project")).toBeInTheDocument();
    rerender(
      <RowBreadcrumb projectName="New project" suiteName="Regression" />,
    );
    expect(screen.getByText("New project")).toBeInTheDocument();
    expect(screen.getByText("Regression")).toBeInTheDocument();
    expect(
      screen.getByLabelText("New project / Regression"),
    ).toBeInTheDocument();
  });
});
