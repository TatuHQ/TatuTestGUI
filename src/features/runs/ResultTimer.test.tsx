import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ResultForm } from "./ResultForm.js";

function setup(durationMs?: number) {
  vi.useFakeTimers({ toFake: ["performance", "setInterval", "clearInterval"] });
  const submit = vi.fn();
  const form = (id: string) => (
    <ResultForm
      key={id}
      execution
      row={{
        testCaseId: id,
        status: "Passed",
        result:
          durationMs === undefined
            ? undefined
            : { testCaseId: id, status: "Passed", timestamp: "1", durationMs },
      }}
      defects={[]}
      onSubmit={submit}
      onCancel={vi.fn()}
      onLinkDefect={vi.fn()}
      onUnlinkDefect={vi.fn()}
    />
  );
  const view = render(form("A"));
  const advance = (ms: number) =>
    act(() => {
      vi.advanceTimersByTime(ms);
    });
  const click = (name: string) =>
    fireEvent.click(screen.getByRole("button", { name }));
  const duration = () => screen.getByLabelText("Duration (seconds)");
  return {
    submit,
    advance,
    click,
    duration,
    switchCase: () => view.rerender(form("B")),
  };
}

afterEach(() => {
  vi.useRealTimers();
});

it("pauses, accepts corrections and resets without counting idle time", () => {
  const { click, advance, duration } = setup();
  click("Start timer");
  advance(1500);
  click("Pause timer");
  advance(5000);
  expect(duration()).toHaveValue("1.5");
  fireEvent.change(duration(), { target: { value: "2.025" } });
  click("Resume timer");
  advance(750);
  click("Pause timer");
  expect(duration()).toHaveValue("2.775");
  click("Reset timer");
  expect(duration()).toHaveValue("");
});

it("saves the exact elapsed time between ticks and stays paused for a retry", () => {
  const { click, advance, submit, duration } = setup(1234);
  advance(10000);
  expect(duration()).toHaveValue("1.234");
  click("Resume timer");
  advance(126);
  click("Save & next");
  advance(8000);
  click("Save & next");
  expect(submit).toHaveBeenCalledTimes(2);
  for (const [result] of submit.mock.calls)
    expect(result.durationMs).toBe(1360);
});

it("drops unsaved elapsed time when moving to the next case", () => {
  const { click, advance, duration, switchCase } = setup();
  click("Start timer");
  advance(2000);
  switchCase();
  advance(3000);
  expect(duration()).toHaveValue("");
});
