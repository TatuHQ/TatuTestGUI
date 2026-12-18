import { MantineProvider } from "@mantine/core";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  errorEnvelope,
  jsonResponse,
  mockApi,
  resetTestApi,
  type RequestHandler,
} from "../../test-utils.js";
import { AuthProvider } from "../../app/AuthProvider.js";
import { ProjectProvider } from "../../app/ProjectContext.js";
import { setRetrySleeper } from "../../api/retry.js";
import { WorkflowList } from "./WorkflowList.js";

const PROJECT = {
  projectId: "checkout.json",
  name: "Checkout",
  testSuites: [
    {
      suiteId: "smoke.checkout.json",
      name: "Checkout smoke",
      testCases: [{ testCaseId: "TC-LOGIN-1", title: "Log in" }],
    },
  ],
};

const NIGHTLY = {
  workflowId: "nightly.json",
  name: "Nightly",
  description: "Everything, every night.",
  steps: [{ suiteId: "smoke.checkout.json" }, { testCaseId: "TC-LOGIN-1" }],
  tags: ["nightly", "smoke"],
};

const SMOKE = {
  workflowId: "smoke.json",
  name: "Smoke",
  steps: [{ suiteId: "smoke.checkout.json" }],
};

function renderList(onSelect: (id: string) => void = () => {}) {
  return render(
    <MantineProvider>
      <AuthProvider>
        <ProjectProvider>
          {/* The shell mounts the list inside `main`; the axe region rule
              needs that landmark present. */}
          <main aria-label="Workflows">
            <WorkflowList
              projectId="checkout.json"
              selectedWorkflowId={null}
              onSelectWorkflow={onSelect}
            />
          </main>
        </ProjectProvider>
      </AuthProvider>
    </MantineProvider>,
  );
}

/** The reads the list makes: the project's name, the listing, and each document. */
function listHandler(
  overrides: Record<string, (body: unknown) => Response> = {},
): RequestHandler {
  return ({ url, method, body }) => {
    const key = `${method} ${url}`;
    const override = overrides[key];
    if (override) return override(body);
    if (key === "GET /api/projects/checkout.json") {
      return jsonResponse(200, PROJECT);
    }
    if (key === "GET /api/projects/checkout.json/workflows") {
      return jsonResponse(200, ["nightly.json", "smoke.json"]);
    }
    if (key === "GET /api/workflows/nightly.json") {
      return jsonResponse(200, NIGHTLY);
    }
    if (key === "GET /api/workflows/smoke.json") {
      return jsonResponse(200, SMOKE);
    }
    throw new Error(`Unexpected request: ${method} ${url}`);
  };
}

afterEach(() => {
  resetTestApi();
});

describe("WorkflowList", () => {
  it("lists the workflows with their key, name, step count and tags", async () => {
    mockApi(listHandler());
    const { baseElement } = renderList();

    await waitFor(() => expect(screen.getAllByRole("row")).toHaveLength(3));
    expect(screen.getByText("nightly.json")).toBeInTheDocument();
    expect(screen.getByText("Nightly")).toBeInTheDocument();
    expect(screen.getByText("smoke.json")).toBeInTheDocument();
    expect(screen.getByText("Smoke")).toBeInTheDocument();
    // Two steps and two tags for the nightly workflow.
    expect(screen.getByText("2")).toBeInTheDocument();
    expect(screen.getByText("nightly, smoke")).toBeInTheDocument();
    // A workflow without tags carries a dash.
    expect(screen.getAllByText("—").length).toBeGreaterThan(0);

    const { default: axe } = await import("axe-core");
    const results = await axe.run(baseElement, {
      rules: { "color-contrast": { enabled: false } },
    });
    expect(results.violations).toEqual([]);
  });

  it("selects a workflow from its row", async () => {
    mockApi(listHandler());
    const picked: string[] = [];
    renderList((id) => picked.push(id));

    await waitFor(() => expect(screen.getAllByRole("row")).toHaveLength(3));
    fireEvent.click(screen.getByText("Nightly"));
    expect(picked).toEqual(["nightly.json"]);
  });

  it("filters the rows from the search input", async () => {
    mockApi(listHandler());
    renderList();

    await waitFor(() => expect(screen.getAllByRole("row")).toHaveLength(3));

    // "night" matches the nightly workflow on its key, name and tag; the
    // smoke workflow drops out.
    fireEvent.change(screen.getByLabelText("Search workflows"), {
      target: { value: "night" },
    });
    await waitFor(() => expect(screen.getAllByRole("row")).toHaveLength(2));
    expect(screen.getByText("Nightly")).toBeInTheDocument();
    expect(screen.queryByText("Smoke")).not.toBeInTheDocument();
  });

  it("reports no match when nothing fits the search", async () => {
    mockApi(listHandler());
    renderList();

    await waitFor(() => expect(screen.getAllByRole("row")).toHaveLength(3));
    fireEvent.change(screen.getByLabelText("Search workflows"), {
      target: { value: "nope" },
    });
    expect(
      screen.getByText("No workflows match the search"),
    ).toBeInTheDocument();
  });

  it("shows the empty state with a create action when the project holds none", async () => {
    mockApi(
      listHandler({
        "GET /api/projects/checkout.json/workflows": () =>
          jsonResponse(200, []),
      }),
    );
    renderList();

    expect(await screen.findByText("No workflows yet")).toBeInTheDocument();
    // The toolbar and the empty state each offer a create action.
    expect(
      screen.getAllByRole("button", { name: "+ New Workflow" }),
    ).toHaveLength(2);
  });

  it("shows the API error envelope when the listing fails", async () => {
    // 503 is retried by apiFetch (#239); stub the backoff clock so the
    // retries stay instant while the test still asserts the final envelope.
    setRetrySleeper(async () => {});
    try {
      mockApi(
        listHandler({
          "GET /api/projects/checkout.json/workflows": () =>
            errorEnvelope(503, "unavailable", "the project store is down"),
        }),
      );
      renderList();

      const alert = await screen.findByRole("alert");
      expect(alert).toHaveTextContent("unavailable");
      expect(alert).toHaveTextContent("the project store is down");
    } finally {
      setRetrySleeper(null);
    }
  });

  it("shows a loading status while the reads are in flight", () => {
    mockApi(() => new Promise<Response>(() => {}));
    renderList();

    expect(screen.getByRole("status")).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("creates a workflow from the dialog and selects it", async () => {
    const requests = mockApi(
      listHandler({
        "POST /api/projects/checkout.json/workflows": () =>
          jsonResponse(200, {
            message: "Workflow created",
            id: "nightly.json",
          }),
      }),
    );
    const picked: string[] = [];
    renderList((id) => picked.push(id));

    await waitFor(() => expect(screen.getAllByRole("row")).toHaveLength(3));
    fireEvent.click(screen.getByRole("button", { name: "+ New Workflow" }));

    // The dialog reads the project's targets once it opens.
    const form = await screen.findByRole("form", {
      name: "Create workflow form",
    });
    expect(screen.getByLabelText("Workflow ID")).toBeInTheDocument();

    fireEvent.change(within(form).getByLabelText("Name"), {
      target: { value: "Nightly" },
    });
    fireEvent.click(within(form).getByRole("button", { name: "Add step" }));
    fireEvent.submit(form);

    await waitFor(() => {
      expect(
        screen.queryByRole("form", { name: "Create workflow form" }),
      ).not.toBeInTheDocument();
    });

    const posts = requests.filter((request) => request.method === "POST");
    expect(posts).toHaveLength(1);
    expect(posts[0]?.url).toBe("/api/projects/checkout.json/workflows");
    // Only the required fields ride: the blanks are left out.
    expect(posts[0]?.body).toEqual({
      name: "Nightly",
      steps: [{ suiteId: "smoke.checkout.json" }],
    });
    expect(picked).toEqual(["nightly.json"]);
    // The list reads again so the new workflow appears.
    expect(
      requests.filter(
        (request) =>
          request.method === "GET" &&
          request.url === "/api/projects/checkout.json/workflows",
      ),
    ).toHaveLength(2);
  });

  it("keeps the dialog open and shows the envelope when creation is refused", async () => {
    mockApi(
      listHandler({
        "POST /api/projects/checkout.json/workflows": () =>
          errorEnvelope(409, "conflict", "a workflow already holds that key"),
      }),
    );
    renderList();

    await waitFor(() => expect(screen.getAllByRole("row")).toHaveLength(3));
    fireEvent.click(screen.getByRole("button", { name: "+ New Workflow" }));
    const form = await screen.findByRole("form", {
      name: "Create workflow form",
    });

    fireEvent.change(within(form).getByLabelText("Name"), {
      target: { value: "Nightly" },
    });
    fireEvent.click(within(form).getByRole("button", { name: "Add step" }));
    fireEvent.submit(form);

    const alert = await within(form).findByRole("alert");
    expect(alert).toHaveTextContent("conflict");
    expect(alert).toHaveTextContent("a workflow already holds that key");
    expect(
      screen.getByRole("form", { name: "Create workflow form" }),
    ).toBeInTheDocument();
  });
});
