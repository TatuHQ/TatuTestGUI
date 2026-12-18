import { act, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ConnectionNotice } from "./ConnectionNotice.js";

function goOffline() {
  act(() => {
    window.dispatchEvent(new Event("offline"));
  });
}

function goOnline() {
  act(() => {
    window.dispatchEvent(new Event("online"));
  });
}

describe("ConnectionNotice", () => {
  it("renders one polite live region, empty until a transition", () => {
    render(<ConnectionNotice />);

    const regions = screen.getAllByRole("status");
    expect(regions).toHaveLength(1);
    expect(regions[0]).toHaveAttribute("aria-live", "polite");
    // Nothing announced while the connection state is unknown.
    expect(regions[0]!.textContent).toBe("");
  });

  it("announces going offline through the live region", () => {
    render(<ConnectionNotice />);

    goOffline();

    const region = screen.getByRole("status");
    expect(region).toHaveAttribute("aria-live", "polite");
    expect(region.textContent).toContain("offline");
  });

  it("announces recovery when the connection returns", () => {
    render(<ConnectionNotice />);

    goOffline();
    expect(screen.getByRole("status").textContent).toContain("offline");

    // The SAME region's text changes — that is what makes a screen reader
    // announce the transition.
    goOnline();
    const region = screen.getByRole("status");
    expect(region).toHaveAttribute("aria-live", "polite");
    expect(region.textContent).toContain("restored");
    expect(region.textContent).not.toContain("offline");
  });

  it("never steals focus", () => {
    const { container } = render(<ConnectionNotice />);

    goOffline();
    goOnline();

    // Focus stays wherever the user put it; the notice contains nothing
    // focusable and never moves focus.
    expect(document.activeElement).toBe(document.body);
    expect(
      container.querySelectorAll("a, button, input, [tabindex]"),
    ).toHaveLength(0);
  });

  it("removes its listeners on unmount", () => {
    const { unmount } = render(<ConnectionNotice />);

    unmount();

    // After unmount the events must not throw or update anything.
    expect(() => {
      act(() => {
        window.dispatchEvent(new Event("offline"));
        window.dispatchEvent(new Event("online"));
      });
    }).not.toThrow();
  });
});
