import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { type ComponentProps } from "react";
import { describe, expect, it, vi } from "vitest";
import { WorkflowForm } from "./WorkflowForm.js";
import type { WorkflowStepOption } from "./workflowSelection.js";

const OPTIONS: WorkflowStepOption[] = [
  { kind: "suite", id: "smoke.checkout.json", name: "Checkout smoke" },
  { kind: "case", id: "TC-LOGIN-1", name: "Log in" },
];

function renderForm(
  overrides: Partial<ComponentProps<typeof WorkflowForm>> = {},
) {
  const onSubmit = vi.fn();
  const onCancel = vi.fn();
  const result = render(
    <MantineProvider>
      <WorkflowForm
        submitLabel="Create workflow"
        idField
        stepOptions={OPTIONS}
        onSubmit={onSubmit}
        onCancel={onCancel}
        {...overrides}
      />
    </MantineProvider>,
  );
  return { onSubmit, onCancel, baseElement: result.baseElement };
}

describe("WorkflowForm", () => {
  it("opens with the stored values when they are given", () => {
    renderForm({
      submitLabel: "Save changes",
      initialValues: {
        name: "Nightly",
        description: "Every night.",
        workflowId: "nightly.json",
        tags: ["nightly", "smoke"],
        steps: [{ suiteId: "smoke.checkout.json" }],
      },
    });

    expect(screen.getByLabelText("Name")).toHaveValue("Nightly");
    expect(screen.getByLabelText("Description")).toHaveValue("Every night.");
    expect(screen.getByLabelText("Workflow ID")).toHaveValue("nightly.json");
    expect(screen.getByLabelText("Tags (comma-separated)")).toHaveValue(
      "nightly, smoke",
    );
    // The stored step renders selected against the project's targets.
    const select = screen.getByLabelText("Step 1 target");
    expect(select).toHaveValue("suite:smoke.checkout.json");
  });

  it("asks for the identifier only when the create form says so", () => {
    renderForm({ idField: false });
    expect(screen.queryByLabelText("Workflow ID")).not.toBeInTheDocument();
  });

  it("refuses to submit without a name or without a step", () => {
    const { onSubmit } = renderForm();

    // A name but no step: the API requires at least one step.
    fireEvent.change(screen.getByLabelText("Name"), {
      target: { value: "Nightly" },
    });
    fireEvent.submit(
      screen.getByRole("form", { name: "Create workflow form" }),
    );
    expect(onSubmit).not.toHaveBeenCalled();

    // A step but no name: the API requires the name.
    fireEvent.change(screen.getByLabelText("Name"), {
      target: { value: "" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add step" }));
    fireEvent.submit(
      screen.getByRole("form", { name: "Create workflow form" }),
    );
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("sends the trimmed name, the parsed tags and the ordered steps", () => {
    const { onSubmit } = renderForm();

    fireEvent.change(screen.getByLabelText("Name"), {
      target: { value: "  Nightly  " },
    });
    fireEvent.change(screen.getByLabelText("Description"), {
      target: { value: "Every night." },
    });
    // Blank entries and repeats are dropped by the parser.
    fireEvent.change(screen.getByLabelText("Tags (comma-separated)"), {
      target: { value: "nightly, smoke, nightly, " },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add step" }));
    fireEvent.change(screen.getByLabelText("Step 1 target"), {
      target: { value: "case:TC-LOGIN-1" },
    });
    // A second step, then reordered ahead of the first.
    fireEvent.click(screen.getByRole("button", { name: "Add step" }));
    fireEvent.change(screen.getByLabelText("Step 2 target"), {
      target: { value: "suite:smoke.checkout.json" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Move up step 2" }));

    fireEvent.submit(
      screen.getByRole("form", { name: "Create workflow form" }),
    );

    expect(onSubmit).toHaveBeenCalledWith({
      name: "Nightly",
      description: "Every night.",
      workflowId: "",
      tags: ["nightly", "smoke"],
      steps: [{ suiteId: "smoke.checkout.json" }, { testCaseId: "TC-LOGIN-1" }],
    });
  });

  it("removes a step and keeps the rest in order", () => {
    renderForm({
      initialValues: {
        name: "Nightly",
        steps: [
          { suiteId: "smoke.checkout.json" },
          { testCaseId: "TC-LOGIN-1" },
        ],
      },
    });

    fireEvent.click(screen.getByRole("button", { name: "Remove step 1" }));

    const select = screen.getByLabelText("Step 1 target");
    // The removed step is gone; what remains keeps its position and key.
    expect(select).toHaveValue("case:TC-LOGIN-1");
    expect(screen.queryByLabelText("Step 2 target")).not.toBeInTheDocument();
  });

  it("calls cancel when the form is dismissed", () => {
    const { onCancel } = renderForm();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("disables the controls while the request is in flight", () => {
    renderForm({
      busy: true,
      initialValues: {
        name: "Nightly",
        steps: [{ suiteId: "smoke.checkout.json" }],
      },
    });

    expect(
      screen.getByRole("button", { name: "Create workflow…" }),
    ).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    expect(screen.getByLabelText("Step 1 target")).toBeInTheDocument();
  });

  it("shows the API error envelope the caller hands it", () => {
    renderForm({
      error: { code: "conflict", message: "workflow was changed elsewhere" },
    });

    const notice = within(screen.getByRole("alert"));
    expect(notice.getByText("conflict")).toBeInTheDocument();
    expect(
      notice.getByText("workflow was changed elsewhere"),
    ).toBeInTheDocument();
  });

  it("has no accessibility violations", async () => {
    const { baseElement } = renderForm({
      initialValues: {
        name: "Nightly",
        steps: [{ suiteId: "smoke.checkout.json" }],
      },
    });

    const { default: axe } = await import("axe-core");
    const results = await axe.run(baseElement, {
      rules: { "color-contrast": { enabled: false } },
    });
    expect(results.violations).toEqual([]);
  });
});
