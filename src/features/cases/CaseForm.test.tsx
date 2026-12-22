import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen } from "@testing-library/react";
import { type ComponentProps } from "react";
import { describe, expect, it, vi } from "vitest";
import { CaseForm, type CaseFormValues } from "./CaseForm.js";

function renderForm(overrides: Partial<ComponentProps<typeof CaseForm>> = {}) {
  const onSubmit = vi.fn();
  const onCancel = vi.fn();
  const result = render(
    <MantineProvider>
      <CaseForm
        submitLabel="Create case"
        onSubmit={onSubmit}
        onCancel={onCancel}
        {...overrides}
      />
    </MantineProvider>,
  );
  return { onSubmit, onCancel, baseElement: result.baseElement };
}

/** Fill the fields the submit guard requires, so handleSubmit runs. */
function fillRequired() {
  fireEvent.change(screen.getByLabelText("Case ID"), {
    target: { value: "TC-NEW-1" },
  });
  fireEvent.change(screen.getByLabelText("Title"), {
    target: { value: "A new case" },
  });
  fireEvent.change(screen.getByLabelText("Expected result"), {
    target: { value: "It works" },
  });
}

/** The steps the form handed its caller, in typed order. */
function submittedSteps(
  onSubmit: ReturnType<typeof vi.fn>,
): CaseFormValues["steps"] {
  const values = onSubmit.mock.calls[0]?.[0] as CaseFormValues | undefined;
  expect(values).toBeDefined();
  return values!.steps;
}

describe("CaseForm steps editor (#274)", () => {
  it("renders without steps and offers the editor", () => {
    renderForm();

    expect(screen.queryByLabelText("Step 1 action")).not.toBeInTheDocument();
    expect(screen.getByText("Steps (0)")).toBeInTheDocument();
    expect(
      screen.getByText(/Add steps here, or create the case and add them later/),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add step" })).toBeEnabled();
  });

  it("adds, edits and submits steps in typed order", () => {
    const { onSubmit } = renderForm();
    fillRequired();

    fireEvent.click(screen.getByRole("button", { name: "Add step" }));
    fireEvent.change(screen.getByLabelText("Step 1 action"), {
      target: { value: "Open the page" },
    });
    fireEvent.change(screen.getByLabelText("Step 1 expected result"), {
      target: { value: "The page loads" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add step" }));
    fireEvent.change(screen.getByLabelText("Step 2 action"), {
      target: { value: "Click checkout" },
    });
    expect(screen.getByText("Steps (2)")).toBeInTheDocument();

    fireEvent.submit(screen.getByRole("form", { name: "Create case form" }));

    expect(submittedSteps(onSubmit)).toEqual([
      { action: "Open the page", expectedResult: "The page loads" },
      { action: "Click checkout" },
    ]);
  });

  it("reorders steps with the move controls", () => {
    renderForm();

    fireEvent.click(screen.getByRole("button", { name: "Add step" }));
    fireEvent.change(screen.getByLabelText("Step 1 action"), {
      target: { value: "First" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add step" }));
    fireEvent.change(screen.getByLabelText("Step 2 action"), {
      target: { value: "Second" },
    });

    // The first step cannot move up; the last cannot move down.
    expect(screen.getByLabelText("Move up step 1")).toBeDisabled();
    expect(screen.getByLabelText("Move down step 2")).toBeDisabled();

    fireEvent.click(screen.getByLabelText("Move down step 1"));

    // The order swapped: step 1 now carries what step 2 carried.
    expect(screen.getByLabelText("Step 1 action")).toHaveValue("Second");
    expect(screen.getByLabelText("Step 2 action")).toHaveValue("First");
  });

  it("inserts independent instructions without sharing files", () => {
    const original = {
      action: "Open cart",
      expectedResult: "Cart visible",
      attachments: [
        {
          filename: "cart.png",
          originalName: "cart.png",
          mimeType: "image/png",
          size: 42,
        },
      ],
    };
    const { onSubmit } = renderForm({
      initialValues: { steps: [original, "Pay"] },
    });
    fillRequired();
    fireEvent.click(screen.getByLabelText("Duplicate step 1"));
    expect(screen.getByLabelText("Step 2 action")).toHaveValue(original.action);
    fireEvent.change(screen.getByLabelText("Step 2 action"), {
      target: { value: "Refresh cart" },
    });
    fireEvent.submit(screen.getByRole("form", { name: "Create case form" }));
    expect(submittedSteps(onSubmit)).toEqual([
      original,
      { action: "Refresh cart", expectedResult: "Cart visible" },
      { action: "Pay" },
    ]);
  });

  it("moves to the drop position without swapping intervening rows", () => {
    const { onSubmit } = renderForm({
      initialValues: { steps: ["One", "Two", "Three"] },
    });
    fillRequired();
    const first = screen.getByLabelText("Step 1 action").closest("li")!;
    const third = screen.getByLabelText("Step 3 action").closest("li")!;
    const dataTransfer = { setData: vi.fn() };
    fireEvent.dragStart(first.querySelector('[draggable="true"]')!, {
      dataTransfer,
    });
    fireEvent.dragOver(third, { dataTransfer });
    fireEvent.drop(third, { dataTransfer });
    fireEvent.submit(screen.getByRole("form", { name: "Create case form" }));
    expect(submittedSteps(onSubmit).map((step) => step.action)).toEqual([
      "Two",
      "Three",
      "One",
    ]);
  });

  it("removes a step and keeps the others in order", () => {
    renderForm();

    const actions = ["Alpha", "Beta", "Gamma"];
    for (let position = 0; position < actions.length; position += 1) {
      fireEvent.click(screen.getByRole("button", { name: "Add step" }));
      fireEvent.change(screen.getByLabelText(`Step ${position + 1} action`), {
        target: { value: actions[position] },
      });
    }

    fireEvent.click(screen.getByLabelText("Remove step 2"));

    expect(screen.getByText("Steps (2)")).toBeInTheDocument();
    expect(screen.getByLabelText("Step 1 action")).toHaveValue("Alpha");
    expect(screen.getByLabelText("Step 2 action")).toHaveValue("Gamma");
    expect(screen.queryByLabelText("Step 3 action")).not.toBeInTheDocument();
  });

  it("drops a step left without an action on submit", () => {
    const { onSubmit } = renderForm();
    fillRequired();

    fireEvent.click(screen.getByRole("button", { name: "Add step" }));
    fireEvent.change(screen.getByLabelText("Step 1 action"), {
      target: { value: "Kept" },
    });
    // A second step added but never filled in.
    fireEvent.click(screen.getByRole("button", { name: "Add step" }));

    fireEvent.submit(screen.getByRole("form", { name: "Create case form" }));

    expect(submittedSteps(onSubmit)).toEqual([{ action: "Kept" }]);
  });

  it("trims actions and drops an empty expected result", () => {
    const { onSubmit } = renderForm();
    fillRequired();

    fireEvent.click(screen.getByRole("button", { name: "Add step" }));
    fireEvent.change(screen.getByLabelText("Step 1 action"), {
      target: { value: "  Open the page  " },
    });
    fireEvent.change(screen.getByLabelText("Step 1 expected result"), {
      target: { value: "   " },
    });

    fireEvent.submit(screen.getByRole("form", { name: "Create case form" }));

    // Trimmed action, no expectedResult key at all — the wire shape the
    // batched update sends.
    expect(submittedSteps(onSubmit)).toEqual([{ action: "Open the page" }]);
  });

  it("seeds from initialValues, including bare-string steps", () => {
    const { onSubmit } = renderForm({
      caseId: "TC-EDIT-1",
      initialValues: {
        title: "Existing",
        expectedResult: "Seen",
        steps: ["a bare string", { action: "typed", expectedResult: "seen" }],
      },
    });

    // The API's mixed shape normalises to objects: a bare string carries the
    // action only.
    expect(screen.getByLabelText("Step 1 action")).toHaveValue("a bare string");
    expect(screen.getByLabelText("Step 1 expected result")).toHaveValue("");
    expect(screen.getByLabelText("Step 2 action")).toHaveValue("typed");
    expect(screen.getByLabelText("Step 2 expected result")).toHaveValue("seen");

    fireEvent.submit(screen.getByRole("form", { name: "Create case form" }));

    expect(submittedSteps(onSubmit)).toEqual([
      { action: "a bare string" },
      { action: "typed", expectedResult: "seen" },
    ]);
  });

  it("disables the step editor while busy", () => {
    renderForm({
      busy: true,
      initialValues: { steps: [{ action: "Stored" }] },
    });

    expect(screen.getByLabelText("Step 1 action")).toBeDisabled();
    expect(screen.getByLabelText("Step 1 expected result")).toBeDisabled();
    expect(screen.getByLabelText("Move up step 1")).toBeDisabled();
    expect(screen.getByLabelText("Move down step 1")).toBeDisabled();
    expect(screen.getByLabelText("Remove step 1")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Add step" })).toBeDisabled();
  });

  it("has no accessibility violations with steps typed", async () => {
    const { baseElement } = renderForm({
      initialValues: {
        steps: [
          { action: "Open the page", expectedResult: "The page loads" },
          { action: "Click checkout" },
        ],
      },
    });

    const { default: axe } = await import("axe-core");
    const results = await axe.run(baseElement, {
      rules: { "color-contrast": { enabled: false } },
    });
    expect(results.violations).toEqual([]);
  });
});
