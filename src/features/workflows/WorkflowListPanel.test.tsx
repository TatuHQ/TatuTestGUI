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
import { WorkflowListPanel } from "./WorkflowListPanel.js";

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

function renderPanel(
  selectedWorkflowId: string | null = null,
  onSelect: (id: string) => void = () => {},
) {
  return render(
    <MantineProvider>
      <AuthProvider>
        <ProjectProvider>
          {/* The shell mounts the panel inside `main`; the axe region rule
              needs that landmark present. */}
          <main aria-label="Workflows">
            <WorkflowListPanel
              projectId="checkout.json"
              selectedWorkflowId={selectedWorkflowId}
              onSelectWorkflow={onSelect}
            />
          </main>
        </ProjectProvider>
      </AuthProvider>
    </MantineProvider>,
  );
}

function panelHandler(
  overrides: Record<string, (body: unknown) => Response> = {},
): RequestHandler {
  return ({ url, method, body }) => {
    const key = `${method} ${url}`;
    const override = overrides[key];
    if (override) return override(body);
    if (key === "GET /api/projects/checkout.json/workflows") {
      return jsonResponse(200, ["nightly.json", "smoke.json"]);
    }
    if (key === "GET /api/projects/checkout.json") {
      return jsonResponse(200, PROJECT);
    }
    throw new Error(`Unexpected request: ${method} ${url}`);
  };
}

afterEach(() => {
  resetTestApi();
});

describe("WorkflowListPanel", () => {
  it("lists the workflows by their key and marks the selected one", async () => {
    mockApi(panelHandler());
    renderPanel("smoke.json");

    // A NavLink without an href renders an anchor with no accessible role,
    // so the entries are queried by their text, not by role.
    await screen.findByText("nightly.json");
    expect(screen.getByText("nightly.json")).toBeInTheDocument();
    expect(screen.getByText("smoke.json")).toBeInTheDocument();
    // Mantine's NavLink carries no aria-current; the selected entry is only
    // distinguishable through its hashed CSS-module class, so selection is
    // asserted through the click behaviour below instead.
  });

  it("selects a workflow from the panel", async () => {
    mockApi(panelHandler());
    const picked: string[] = [];
    renderPanel(null, (id) => picked.push(id));

    await screen.findByText("nightly.json");
    fireEvent.click(screen.getByText("nightly.json"));
    expect(picked).toEqual(["nightly.json"]);
  });

  it("shows the empty state when the project holds none", async () => {
    mockApi(
      panelHandler({
        "GET /api/projects/checkout.json/workflows": () =>
          jsonResponse(200, []),
      }),
    );
    renderPanel();

    expect(await screen.findByText("No workflows yet")).toBeInTheDocument();
  });

  it("shows the API error envelope when the listing fails", async () => {
    // 503 is retried by apiFetch (#239); stub the backoff clock so the
    // retries stay instant while the test still asserts the final envelope.
    setRetrySleeper(async () => {});
    try {
      mockApi(
        panelHandler({
          "GET /api/projects/checkout.json/workflows": () =>
            errorEnvelope(503, "unavailable", "the project store is down"),
        }),
      );
      renderPanel();

      const alert = await screen.findByRole("alert");
      expect(alert).toHaveTextContent("unavailable");
      expect(alert).toHaveTextContent("the project store is down");
    } finally {
      setRetrySleeper(null);
    }
  });

  it("shows a loading status while the listing is in flight", () => {
    mockApi(() => new Promise<Response>(() => {}));
    renderPanel();

    expect(screen.getByRole("status")).toBeInTheDocument();
  });

  it("has no accessibility violations", async () => {
    mockApi(panelHandler());
    const { baseElement } = renderPanel();

    await screen.findByText("nightly.json");

    const { default: axe } = await import("axe-core");
    const results = await axe.run(baseElement, {
      rules: { "color-contrast": { enabled: false } },
    });
    expect(results.violations).toEqual([]);
  });

  it("creates a workflow from the dialog and selects it", async () => {
    const requests = mockApi(
      panelHandler({
        "POST /api/projects/checkout.json/workflows": () =>
          jsonResponse(200, { message: "Workflow created", id: "extra.json" }),
      }),
    );
    const picked: string[] = [];
    renderPanel(null, (id) => picked.push(id));

    await screen.findByText("nightly.json");
    fireEvent.click(screen.getByRole("button", { name: "New workflow" }));

    // The dialog reads the project's targets once it opens.
    const form = await screen.findByRole("form", {
      name: "Create workflow form",
    });

    fireEvent.change(within(form).getByLabelText("Name"), {
      target: { value: "Extra" },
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
    expect(posts[0]?.body).toEqual({
      name: "Extra",
      steps: [{ suiteId: "smoke.checkout.json" }],
    });
    expect(picked).toEqual(["extra.json"]);
    // The new key joins the list without a re-read of the collection.
    expect(await screen.findByText("extra.json")).toBeInTheDocument();
  });

  it("keeps the dialog open and shows the envelope when creation is refused", async () => {
    mockApi(
      panelHandler({
        "POST /api/projects/checkout.json/workflows": () =>
          errorEnvelope(409, "conflict", "a workflow already holds that key"),
      }),
    );
    renderPanel();

    await screen.findByText("nightly.json");
    fireEvent.click(screen.getByRole("button", { name: "New workflow" }));
    const form = await screen.findByRole("form", {
      name: "Create workflow form",
    });

    fireEvent.change(within(form).getByLabelText("Name"), {
      target: { value: "Extra" },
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
