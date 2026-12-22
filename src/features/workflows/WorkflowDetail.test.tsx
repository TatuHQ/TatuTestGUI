import { MantineProvider } from "@mantine/core";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { AuthProvider } from "../../app/AuthProvider.js";
import {
  ProjectProvider,
  useProjectContext,
} from "../../app/ProjectContext.js";
import {
  errorEnvelope,
  jsonResponse,
  mockApi,
  resetTestApi,
  type RequestHandler,
} from "../../test-utils.js";
import { WorkflowDetail } from "./WorkflowDetail.js";

const WORKFLOW = {
  workflowId: "wf1.json",
  name: "Nightly",
  description: "Everything, every night.",
  steps: [
    { suiteId: "smoke.checkout.json" },
    // A target the project no longer holds: the editor flags it.
    { testCaseId: "TC-GONE" },
  ],
  tags: ["nightly", "smoke"],
};

const PROJECT = {
  projectId: "checkout.json",
  name: "Checkout",
  testCases: [{ testCaseId: "TC-LOGIN-1", title: "Log in" }],
  testSuites: [
    {
      suiteId: "smoke.checkout.json",
      name: "Checkout smoke",
      testCases: [{ testCaseId: "TC-LOGIN-1", title: "Log in" }],
    },
  ],
};

function DetailProbe() {
  const { selection, announcement } = useProjectContext();
  return (
    <>
      <span data-testid="selection">
        {selection ? `${selection.type}:${selection.id}` : "none"}
      </span>
      <span data-testid="announcement">{announcement?.message ?? ""}</span>
    </>
  );
}

function renderDetail(workflowId = "wf1.json") {
  return render(
    <MantineProvider>
      <AuthProvider>
        <ProjectProvider>
          <nav aria-label="Workflow detail probe">
            <WorkflowDetail workflowId={workflowId} projectId="checkout.json" />
            <DetailProbe />
          </nav>
        </ProjectProvider>
      </AuthProvider>
    </MantineProvider>,
  );
}

/** The reads a workflow detail makes: the document and the project's targets. */
function detailHandler(
  overrides: Record<string, (body: unknown) => Response> = {},
): RequestHandler {
  return ({ url, method, body }) => {
    const key = `${method} ${url}`;
    const override = overrides[key];
    if (override) return override(body);
    if (key === "GET /api/projects/checkout.json/test_runs")
      return jsonResponse(200, []);
    if (key === "GET /api/workflows/wf1.json") {
      return jsonResponse(200, WORKFLOW);
    }
    if (key === "GET /api/projects/checkout.json") {
      return jsonResponse(200, PROJECT);
    }
    throw new Error(`Unexpected request: ${method} ${url}`);
  };
}

function openTab(name: "Details" | "Steps") {
  fireEvent.click(screen.getByRole("tab", { name }));
}

afterEach(() => {
  resetTestApi();
});

describe("WorkflowDetail", () => {
  it("renders the workflow document with its steps named", async () => {
    const requests = mockApi(detailHandler());
    const { baseElement } = renderDetail();

    await screen.findByRole("heading", { name: "Nightly" });
    expect(screen.getByText("Storage key: wf1.json")).toBeInTheDocument();
    expect(screen.getByText("Everything, every night.")).toBeInTheDocument();
    // Tags render as individual chips, not as joined text.
    expect(screen.getByText("nightly")).toBeInTheDocument();
    expect(screen.getByText("smoke")).toBeInTheDocument();
    // The resolved step carries its name, the dangling one its bare key.
    expect(
      screen.getByText("1. Checkout smoke (smoke.checkout.json)"),
    ).toBeInTheDocument();
    expect(screen.getByText("2. case:TC-GONE")).toBeInTheDocument();
    expect(
      screen.getByText("not reachable from this project"),
    ).toBeInTheDocument();

    // Showing a workflow costs its document and the project's targets, nothing
    // else: the writes wait for the actions that ask for them.
    expect(requests.map((request) => request.url).sort()).toEqual([
      "/api/projects/checkout.json",
      "/api/workflows/wf1.json",
    ]);

    const { default: axe } = await import("axe-core");
    const results = await axe.run(baseElement, {
      rules: { "color-contrast": { enabled: false } },
    });
    expect(results.violations).toEqual([]);
  });

  it("shows a loading status while the reads are in flight", () => {
    mockApi(() => new Promise<Response>(() => {}));
    renderDetail();

    expect(screen.getByRole("status")).toBeInTheDocument();
    expect(screen.queryByRole("heading")).not.toBeInTheDocument();
  });

  it("shows the API error envelope when the workflow read fails", async () => {
    mockApi(
      detailHandler({
        "GET /api/workflows/wf1.json": () =>
          errorEnvelope(404, "not_found", "no such workflow"),
      }),
    );
    renderDetail();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("not_found");
    expect(alert).toHaveTextContent("no such workflow");
  });

  it("keeps the workflow readable when the project's targets fail to load", async () => {
    mockApi(
      detailHandler({
        "GET /api/projects/checkout.json": () =>
          errorEnvelope(403, "forbidden", "no grant on this project"),
      }),
    );
    renderDetail();

    // The document is the truth: it renders even when the options do not.
    await screen.findByRole("heading", { name: "Nightly" });

    // The steps tab reports the failed read and disables the controls.
    openTab("Steps");
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("forbidden");
    expect(alert).toHaveTextContent("no grant on this project");
    expect(screen.getByLabelText("Step 1 target")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Add step" })).toBeDisabled();

    // Editing stays shut: the form cannot be offered without the targets.
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(
      screen.queryByRole("form", { name: "Save changes form" }),
    ).not.toBeInTheDocument();
    expect((await screen.findAllByRole("alert")).length).toBeGreaterThan(0);
  });

  it("saves the renamed workflow from the inline heading", async () => {
    const requests = mockApi(
      detailHandler({
        "PUT /api/workflows/wf1.json": () =>
          jsonResponse(200, { message: "Resource updated" }),
      }),
    );
    renderDetail();
    await screen.findByRole("heading", { name: "Nightly" });

    const heading = screen.getByRole("heading", { name: "Nightly" });
    heading.textContent = "Nightly v2";
    fireEvent.blur(heading);

    await waitFor(() => {
      const puts = requests.filter((request) => request.method === "PUT");
      expect(puts).toHaveLength(1);
    });
    // One field, one write: the API partially merges, the rest stay.
    expect(requests.find((request) => request.method === "PUT")?.body).toEqual({
      name: "Nightly v2",
    });
    expect(await screen.findByTestId("announcement")).toHaveTextContent(
      "Resource updated",
    );
    // Without an echo the document is read again.
    expect(
      requests.filter(
        (request) =>
          request.method === "GET" && request.url === "/api/workflows/wf1.json",
      ),
    ).toHaveLength(2);
  });

  it("leaves the workflow alone when the heading is blurred unchanged", async () => {
    const requests = mockApi(detailHandler());
    renderDetail();
    await screen.findByRole("heading", { name: "Nightly" });

    const heading = screen.getByRole("heading", { name: "Nightly" });
    fireEvent.blur(heading);

    expect(requests.filter((request) => request.method === "PUT")).toEqual([]);
  });

  it("sends only the changed field when the workflow is edited", async () => {
    const requests = mockApi(
      detailHandler({
        "PUT /api/workflows/wf1.json": () =>
          jsonResponse(200, { message: "Resource updated" }),
      }),
    );
    renderDetail();
    await screen.findByRole("heading", { name: "Nightly" });

    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    const form = await screen.findByRole("form", { name: "Save changes form" });
    // The stored values open already filled in, including the steps.
    expect(within(form).getByLabelText("Name")).toHaveValue("Nightly");
    expect(within(form).getByLabelText("Step 1 target")).toHaveValue(
      "suite:smoke.checkout.json",
    );

    fireEvent.change(within(form).getByLabelText("Description"), {
      target: { value: "Shorter." },
    });
    fireEvent.submit(form);

    await waitFor(() => {
      expect(
        screen.queryByRole("form", { name: "Save changes form" }),
      ).not.toBeInTheDocument();
    });

    const puts = requests.filter((request) => request.method === "PUT");
    expect(puts).toHaveLength(1);
    expect(puts[0]?.url).toBe("/api/workflows/wf1.json");
    // An unchanged field is left out, and the identifier is never sent: the
    // API stores it without moving the workflow.
    expect(puts[0]?.body).toEqual({ description: "Shorter." });
    expect(await screen.findByTestId("announcement")).toHaveTextContent(
      "Resource updated",
    );
  });

  it("sends nothing when an edit changes no field", async () => {
    const requests = mockApi(detailHandler());
    renderDetail();
    await screen.findByRole("heading", { name: "Nightly" });

    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    const form = await screen.findByRole("form", { name: "Save changes form" });
    fireEvent.submit(form);

    await waitFor(() => {
      expect(
        screen.queryByRole("form", { name: "Save changes form" }),
      ).not.toBeInTheDocument();
    });
    expect(requests.filter((request) => request.method === "PUT")).toEqual([]);
  });

  it("retargets a step by sending the whole steps array", async () => {
    const requests = mockApi(
      detailHandler({
        "PUT /api/workflows/wf1.json": () =>
          jsonResponse(200, { message: "Resource updated" }),
      }),
    );
    renderDetail();
    await screen.findByRole("heading", { name: "Nightly" });

    openTab("Steps");
    fireEvent.change(screen.getByLabelText("Step 1 target"), {
      target: { value: "case:TC-LOGIN-1" },
    });

    await waitFor(() => {
      const puts = requests.filter((request) => request.method === "PUT");
      expect(puts).toHaveLength(1);
    });
    // The API replaces the list wholesale, so the complete ordered array rides.
    expect(requests.find((request) => request.method === "PUT")?.body).toEqual({
      steps: [{ testCaseId: "TC-LOGIN-1" }, { testCaseId: "TC-GONE" }],
    });
  });

  it("reorders a step by sending the whole steps array", async () => {
    const requests = mockApi(
      detailHandler({
        "PUT /api/workflows/wf1.json": () =>
          jsonResponse(200, { message: "Resource updated" }),
      }),
    );
    renderDetail();
    await screen.findByRole("heading", { name: "Nightly" });

    openTab("Steps");
    fireEvent.click(screen.getByRole("button", { name: "Move down step 1" }));

    await waitFor(() => {
      const puts = requests.filter((request) => request.method === "PUT");
      expect(puts).toHaveLength(1);
    });
    expect(requests.find((request) => request.method === "PUT")?.body).toEqual({
      steps: [{ testCaseId: "TC-GONE" }, { suiteId: "smoke.checkout.json" }],
    });
  });

  it("deletes a step after a confirmation", async () => {
    const requests = mockApi(
      detailHandler({
        "PUT /api/workflows/wf1.json": () =>
          jsonResponse(200, { message: "Resource updated" }),
      }),
    );
    renderDetail();
    await screen.findByRole("heading", { name: "Nightly" });

    openTab("Steps");
    fireEvent.click(screen.getByRole("button", { name: "Delete step 1" }));

    const dialog = await screen.findByRole("dialog", { name: "Delete step" });
    // Nothing is sent until the confirmation is answered.
    expect(requests.filter((request) => request.method === "PUT")).toEqual([]);

    fireEvent.click(
      within(dialog).getByRole("button", { name: "Delete step" }),
    );

    await waitFor(() => {
      expect(
        screen.queryByRole("dialog", { name: "Delete step" }),
      ).not.toBeInTheDocument();
    });
    expect(requests.find((request) => request.method === "PUT")?.body).toEqual({
      steps: [{ testCaseId: "TC-GONE" }],
    });
  });

  it("duplicates the workflow and selects the copy", async () => {
    const requests = mockApi(
      detailHandler({
        "POST /api/workflows/wf1.json/duplicate": () =>
          jsonResponse(200, {
            message: "Workflow duplicated",
            id: "copy.json",
          }),
      }),
    );
    renderDetail();
    await screen.findByRole("heading", { name: "Nightly" });

    fireEvent.click(screen.getByRole("button", { name: "Duplicate" }));
    const dialog = await screen.findByRole("dialog", {
      name: "Duplicate workflow",
    });

    fireEvent.change(within(dialog).getByLabelText("New key (optional)"), {
      target: { value: "copy" },
    });
    fireEvent.submit(
      within(dialog).getByRole("form", { name: "Duplicate workflow form" }),
    );

    await waitFor(() => {
      expect(
        screen.queryByRole("dialog", { name: "Duplicate workflow" }),
      ).not.toBeInTheDocument();
    });

    const posts = requests.filter((request) => request.method === "POST");
    expect(posts).toHaveLength(1);
    expect(posts[0]?.url).toBe("/api/workflows/wf1.json/duplicate");
    // A hand-typed key is completed, so the friendly path cannot ask for a bare one.
    expect(posts[0]?.body).toEqual({ newId: "copy.json" });
    expect(await screen.findByTestId("announcement")).toHaveTextContent(
      "Workflow duplicated",
    );
    expect(screen.getByTestId("selection")).toHaveTextContent(
      "workflow:copy.json",
    );
  });

  it("duplicates with a derived key when the field is left blank", async () => {
    const requests = mockApi(
      detailHandler({
        "POST /api/workflows/wf1.json/duplicate": () =>
          jsonResponse(200, { message: "Workflow duplicated", id: "wf2.json" }),
      }),
    );
    renderDetail();
    await screen.findByRole("heading", { name: "Nightly" });

    fireEvent.click(screen.getByRole("button", { name: "Duplicate" }));
    const dialog = await screen.findByRole("dialog", {
      name: "Duplicate workflow",
    });
    fireEvent.submit(
      within(dialog).getByRole("form", { name: "Duplicate workflow form" }),
    );

    await waitFor(() => {
      expect(
        screen.queryByRole("dialog", { name: "Duplicate workflow" }),
      ).not.toBeInTheDocument();
    });
    // No key typed: the API derives the copy's from this one.
    expect(requests.find((request) => request.method === "POST")?.body).toEqual(
      {},
    );
  });

  it("opens the run created by the project workflow endpoint", async () => {
    const requests = mockApi(
      detailHandler({
        "GET /api/workflows/wf1.json": () =>
          jsonResponse(200, {
            ...WORKFLOW,
            steps: [{ testCaseId: "TC-LOGIN-1" }],
          }),
        "POST /api/projects/checkout.json/workflows/wf1.json/run": () =>
          jsonResponse(201, { id: "smoke.json", message: "Run created" }),
      }),
    );
    renderDetail();
    fireEvent.click(await screen.findByRole("button", { name: "Start run" }));
    fireEvent.change(screen.getByLabelText("Run name"), {
      target: { value: " smoke " },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create run" }));
    await waitFor(() =>
      expect(screen.getByTestId("selection")).toHaveTextContent(
        "run:smoke.json",
      ),
    );
    expect(
      requests
        .filter((request) => request.method === "POST")
        .map((request) => request.body),
    ).toEqual([{ name: "smoke" }]);
  });

  it("explains a missing workflow target without creating a run", async () => {
    const requests = mockApi(detailHandler());
    renderDetail();
    fireEvent.click(await screen.findByRole("button", { name: "Start run" }));
    fireEvent.change(screen.getByLabelText("Run name"), {
      target: { value: "stale" },
    });
    expect(
      await screen.findByText(/missing case or suite/),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create run" })).toBeDisabled();
    expect(requests.some((request) => request.method === "POST")).toBe(false);
  });

  it("warns before deletion when a project run identifies this workflow", async () => {
    mockApi(
      detailHandler({
        "GET /api/projects/checkout.json/test_runs": () =>
          jsonResponse(200, ["legacy.json", "smoke.json"]),
        "GET /api/test_runs/legacy.json": () =>
          jsonResponse(200, { name: "Legacy" }),
        "GET /api/test_runs/smoke.json": () =>
          jsonResponse(200, { name: "Smoke", sourceWorkflowId: "wf1.json" }),
      }),
    );
    renderDetail();
    fireEvent.click(await screen.findByRole("button", { name: "Delete" }));
    expect(
      await screen.findByText(/Run Smoke references this workflow/),
    ).toBeInTheDocument();
  });

  it("deletes the workflow after a confirmation and clears the selection", async () => {
    const requests = mockApi(
      detailHandler({
        "DELETE /api/projects/checkout.json/workflows/wf1.json": () =>
          jsonResponse(200, { message: "Resource deleted" }),
      }),
    );
    renderDetail();
    await screen.findByRole("heading", { name: "Nightly" });

    fireEvent.click(screen.getByRole("button", { name: "Delete" }));

    const dialog = await screen.findByRole("dialog", {
      name: "Delete workflow",
    });
    // Older snapshots may have no workflow ID.
    expect(dialog).toHaveTextContent(
      "runs made from this workflow keep their results",
    );
    expect(requests.filter((request) => request.method === "DELETE")).toEqual(
      [],
    );

    await waitFor(() =>
      expect(
        within(dialog).getByRole("button", { name: "Delete workflow" }),
      ).toBeEnabled(),
    );
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Delete workflow" }),
    );

    await waitFor(() => {
      expect(
        screen.queryByRole("dialog", { name: "Delete workflow" }),
      ).not.toBeInTheDocument();
    });

    const deletes = requests.filter((request) => request.method === "DELETE");
    // Project-scoped requests must substitute both path parameters.
    expect(deletes).toHaveLength(1);
    expect(deletes[0]?.url).toBe(
      "/api/projects/checkout.json/workflows/wf1.json",
    );
    expect(await screen.findByTestId("announcement")).toHaveTextContent(
      "Resource deleted",
    );
    expect(screen.getByTestId("selection")).toHaveTextContent("none");
  });

  it("keeps the confirmation open and shows the envelope when deletion is rejected", async () => {
    mockApi(
      detailHandler({
        "DELETE /api/projects/checkout.json/workflows/wf1.json": () =>
          errorEnvelope(403, "forbidden", "insufficient role"),
      }),
    );
    renderDetail();
    await screen.findByRole("heading", { name: "Nightly" });

    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    const dialog = await screen.findByRole("dialog", {
      name: "Delete workflow",
    });
    await waitFor(() =>
      expect(
        within(dialog).getByRole("button", { name: "Delete workflow" }),
      ).toBeEnabled(),
    );
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Delete workflow" }),
    );

    const alert = await within(dialog).findByRole("alert");
    expect(alert).toHaveTextContent("forbidden");
    expect(alert).toHaveTextContent("insufficient role");
    expect(
      screen.getByRole("dialog", { name: "Delete workflow" }),
    ).toBeInTheDocument();
  });
});
