import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { EntityForm } from "./EntityForm.js";

describe("EntityForm", () => {
  it("submits the trimmed name and description with tags split and deduplicated", () => {
    const onSubmit = vi.fn();
    render(
      <EntityForm
        submitLabel="Create suite"
        onSubmit={onSubmit}
        onCancel={vi.fn()}
      />,
    );
    fireEvent.change(screen.getByLabelText("Name"), {
      target: { value: "  Checkout  " },
    });
    fireEvent.change(screen.getByLabelText("Description"), {
      target: { value: "  Desc  " },
    });
    fireEvent.change(screen.getByLabelText("Tags"), {
      target: { value: " a , b , a " },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create suite" }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith({
      name: "Checkout",
      description: "Desc",
      tags: ["a", "b"],
    });
  });

  it("does not submit when the name is blank", () => {
    const onSubmit = vi.fn();
    render(
      <EntityForm
        submitLabel="Create suite"
        onSubmit={onSubmit}
        onCancel={vi.fn()}
      />,
    );
    fireEvent.change(screen.getByLabelText("Name"), {
      target: { value: "   " },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create suite" }));
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("shows the derived-ID hint only when derivedIdLabel is set", () => {
    render(
      <EntityForm
        submitLabel="Create suite"
        derivedIdLabel="project"
        onSubmit={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    expect(screen.getByText(/The new project's ID/)).toBeTruthy();
  });

  it("blocks submit with a validation error when the name is not a single path component", () => {
    render(
      <EntityForm
        submitLabel="Create suite"
        derivedIdLabel="suite"
        onSubmit={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    fireEvent.change(screen.getByLabelText("Name"), {
      target: { value: "a/b" },
    });
    expect(
      screen.getByRole("alert").textContent ?? "",
    ).toMatch(/not a single path component/);
    expect(
      screen.getByRole("button", { name: "Create suite" }),
    ).toBeDisabled();
  });

  it("calls onCancel when Cancel is clicked", () => {
    const onCancel = vi.fn();
    render(
      <EntityForm
        submitLabel="Create suite"
        onSubmit={vi.fn()}
        onCancel={onCancel}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});