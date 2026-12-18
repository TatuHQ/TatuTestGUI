import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { MilestoneProgress } from "../api/generated/index.js";
import { ProgressBar } from "./ProgressBar.js";

function progress(
  overrides: Partial<MilestoneProgress> = {},
): MilestoneProgress {
  return {
    milestoneId: "m-1",
    totalCases: 100,
    passed: 50,
    failed: 25,
    blocked: 10,
    untested: 10,
    retest: 5,
    passPercentage: 50,
    ...overrides,
  };
}

describe("ProgressBar", () => {
  it("renders the bucket values as an accessible label", () => {
    render(<ProgressBar progress={progress()} />);
    const bar = screen.getByRole("img");
    expect(bar).toHaveAttribute(
      "aria-label",
      "Passed: 50, Failed: 25, Blocked: 10, Untested: 10, Retest: 5",
    );
  });

  it("draws one segment per non-empty bucket with proportional width", () => {
    const { container } = render(<ProgressBar progress={progress()} />);
    const segments = container.querySelectorAll(".progress-bar__segment");
    expect(segments).toHaveLength(5);
    // passed is 50 of 100, so half the bar
    expect(segments[0]).toHaveStyle({ width: "50%" });
    // retest is 5 of 100, so 5%
    expect(segments[4]).toHaveStyle({ width: "5%" });
  });

  it("skips empty buckets and never overflows when total is zero", () => {
    const { container } = render(
      <ProgressBar
        progress={progress({
          totalCases: 0,
          passed: 0,
          failed: 0,
          blocked: 0,
          untested: 0,
          retest: 0,
          passPercentage: 0,
        })}
      />,
    );
    expect(container.querySelectorAll(".progress-bar__segment")).toHaveLength(
      0,
    );
    // The bar itself still exists so assistive tech can announce it.
    expect(screen.getByRole("img")).toBeInTheDocument();
  });

  it("reflects updated values when the progress prop changes", () => {
    const { rerender } = render(<ProgressBar progress={progress()} />);
    expect(screen.getByRole("img")).toHaveAttribute(
      "aria-label",
      "Passed: 50, Failed: 25, Blocked: 10, Untested: 10, Retest: 5",
    );
    rerender(
      <ProgressBar
        progress={progress({ passed: 70, failed: 5, passPercentage: 70 })}
      />,
    );
    expect(screen.getByRole("img")).toHaveAttribute(
      "aria-label",
      "Passed: 70, Failed: 5, Blocked: 10, Untested: 10, Retest: 5",
    );
  });

  it("hides the legend by default and shows it with withCounts", () => {
    const { container, rerender } = render(
      <ProgressBar progress={progress()} />,
    );
    expect(container.querySelector(".progress-bar__legend")).toBeNull();

    rerender(<ProgressBar progress={progress()} withCounts />);
    const legend = container.querySelector(".progress-bar__legend");
    expect(legend).not.toBeNull();
    expect(legend).toHaveTextContent("Passed: 50");
    expect(legend).toHaveTextContent("Failed: 25");
    expect(legend).toHaveTextContent("Blocked: 10");
    expect(legend).toHaveTextContent("Untested: 10");
    expect(legend).toHaveTextContent("Retest: 5");
    expect(legend).toHaveTextContent("50% passed");
  });
});
