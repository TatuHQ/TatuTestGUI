import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ApiErrorNotice } from "./ApiErrorNotice.js";

describe("ApiErrorNotice", () => {
  it("renders an element with role alert", () => {
    render(<ApiErrorNotice error={{ code: null, message: "Boom" }} />);

    expect(screen.getByRole("alert")).toBeDefined();
  });

  it("shows both code and message when code is set", () => {
    render(<ApiErrorNotice error={{ code: "invalid_id", message: "Bad id" }} />);

    expect(screen.getByText("invalid_id")).toBeDefined();
    expect(screen.getByText("Bad id")).toBeDefined();
  });

  it("shows only the message when code is null", () => {
    const { container } = render(
      <ApiErrorNotice error={{ code: null, message: "Boom" }} />,
    );

    expect(screen.getByText("Boom")).toBeDefined();
    expect(container.querySelector(".error-display__code")).toBeNull();
  });
});