import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { ProjectProvider, useProjectContext } from "./ProjectContext.js";

function Probe() {
  const {
    selectedProjectId,
    setSelectedProjectId,
    selection,
    setSelection,
    projectsVersion,
    refreshProjects,
    announcement,
    announce,
  } = useProjectContext();

  return (
    <div>
      <span data-testid="project">{selectedProjectId ?? "none"}</span>
      <span data-testid="version">{projectsVersion}</span>
      <span data-testid="selection">
        {selection ? selection.type + ":" + selection.id : "none"}
      </span>
      <span data-testid="announcement">{announcement?.message ?? "none"}</span>
      <button
        type="button"
        onClick={() => setSelectedProjectId("checkout.json")}
      >
        set
      </button>
      <button type="button" onClick={() => setSelectedProjectId(null)}>
        clear
      </button>
      <button
        type="button"
        onClick={() => setSelection({ type: "project", id: "checkout.json" })}
      >
        select
      </button>
      <button type="button" onClick={refreshProjects}>
        refresh
      </button>
      <button type="button" onClick={() => announce("saved")}>
        announce
      </button>
    </div>
  );
}

function renderProbe() {
  return render(
    <ProjectProvider>
      <Probe />
    </ProjectProvider>,
  );
}

describe("ProjectContext", () => {
  beforeEach(() => {
    sessionStorage.clear();
  });

  it("starts with no project selected and version zero", () => {
    renderProbe();

    expect(screen.getByTestId("project")).toHaveTextContent("none");
    expect(screen.getByTestId("version")).toHaveTextContent("0");
    expect(screen.getByTestId("selection")).toHaveTextContent("none");
    expect(screen.getByTestId("announcement")).toHaveTextContent("none");
  });

  it("persists the selected project in sessionStorage", () => {
    renderProbe();
    fireEvent.click(screen.getByRole("button", { name: "set" }));

    expect(screen.getByTestId("project")).toHaveTextContent("checkout.json");
    expect(sessionStorage.getItem("selectedProjectId")).toBe("checkout.json");
  });

  it("removes the stored project when the selection is cleared", () => {
    renderProbe();
    fireEvent.click(screen.getByRole("button", { name: "set" }));
    fireEvent.click(screen.getByRole("button", { name: "clear" }));

    expect(screen.getByTestId("project")).toHaveTextContent("none");
    expect(sessionStorage.getItem("selectedProjectId")).toBeNull();
  });

  it("carries the selection set through the context", () => {
    renderProbe();
    fireEvent.click(screen.getByRole("button", { name: "select" }));

    expect(screen.getByTestId("selection")).toHaveTextContent(
      "project:checkout.json",
    );
  });

  it("bumps the projects version when projects are refreshed", () => {
    renderProbe();
    fireEvent.click(screen.getByRole("button", { name: "refresh" }));

    expect(screen.getByTestId("version")).toHaveTextContent("1");
  });

  it("announces status changes through the context", () => {
    renderProbe();
    fireEvent.click(screen.getByRole("button", { name: "announce" }));

    expect(screen.getByTestId("announcement")).toHaveTextContent("saved");
  });
});
