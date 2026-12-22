import { MantineProvider } from "@mantine/core";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TestCase } from "../../api/generated/index.js";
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
} from "../../test-utils.js";
import { CaseList } from "./CaseList.js";

const CART: TestCase = {
  testCaseId: "TC-CART-1",
  title: "Add an item to the cart",
  expectedResult: "The cart shows the item",
  tags: ["smoke"],
  priority: "Medium",
  version: 3,
  lastModified: "2026-09-10T08:00:00Z",
};

const DIRECT: TestCase = {
  testCaseId: "TC-PROJECT-1",
  title: "Reach the checkout page",
  expectedResult: "The page loads",
};

const PROJECT = {
  projectId: "checkout",
  name: "Checkout",
  testCases: [DIRECT],
  testSuites: [{ suiteId: "smoke.checkout", name: "Smoke", testCases: [CART] }],
};

function Harness({
  suiteFilter,
  onSelectCase,
  onCreateRun,
}: {
  suiteFilter: string | null;
  onSelectCase: (id: string) => void;
  onCreateRun: () => void;
}) {
  const { selection, announcement } = useProjectContext();
  return (
    <>
      <span data-testid="announcement">{announcement?.message ?? ""}</span>
      <CaseList
        projectId="checkout"
        suiteFilter={suiteFilter}
        selectedCaseId={selection?.type === "case" ? selection.id : null}
        onSelectCase={onSelectCase}
        onCreateRun={onCreateRun}
      />
    </>
  );
}

function renderList(
  props: {
    suiteFilter?: string | null;
    onSelectCase?: (id: string) => void;
    onCreateRun?: () => void;
  } = {},
) {
  const onSelectCase = props.onSelectCase ?? (() => {});
  const onCreateRun = props.onCreateRun ?? (() => {});
  return render(
    <MantineProvider>
      <AuthProvider>
        <ProjectProvider>
          <Harness
            suiteFilter={props.suiteFilter ?? null}
            onSelectCase={onSelectCase}
            onCreateRun={onCreateRun}
          />
        </ProjectProvider>
      </AuthProvider>
    </MantineProvider>,
  );
}

/** The project document behind the list, with the state the test mutates. */
function mockListApi() {
  const state = {
    cases: [CART, DIRECT].map((testCase) => ({ ...testCase })),
    resultPosts: [] as unknown[],
    /** When set, the update for this case id fails with a 500 envelope. */
    updateFail: null as string | null,
    run: {
      testRunId: "nightly.json",
      timestamp: "1750000000",
      testCases: [CART],
      results: [
        {
          testCaseId: "TC-CART-1",
          status: "Failed",
          notes: "keep me",
          durationMs: 800,
          timestamp: "1750000001",
          defectLinks: [],
          attachments: [],
        },
      ],
    },
  };

  const requests = mockApi(({ url, method, body }) => {
    // #181: the placement dialog's own reads.
    if (url === "/api/projects" && method === "GET") {
      return jsonResponse(200, ["checkout"]);
    }
    if (url === "/api/projects/checkout/test_suites" && method === "GET") {
      return jsonResponse(200, ["smoke.checkout"]);
    }
    if (url === "/api/projects/checkout" && method === "GET") {
      const direct = state.cases.filter(
        (testCase) => testCase.testCaseId === "TC-PROJECT-1",
      );
      const inSuite = state.cases.filter(
        (testCase) => testCase.testCaseId === "TC-CART-1",
      );
      return jsonResponse(200, {
        ...PROJECT,
        testCases: direct,
        testSuites: [{ ...PROJECT.testSuites[0], testCases: inSuite }],
      });
    }
    if (url === "/api/projects/checkout/test_runs" && method === "GET") {
      return jsonResponse(200, ["nightly.json"]);
    }
    if (
      url === "/api/reports/last-results?projectId=checkout" &&
      method === "GET"
    ) {
      return jsonResponse(200, {
        projectId: "checkout",
        cases: [
          {
            testCaseId: "TC-CART-1",
            // The bulk-status test reads this route again after recording;
            // answer from the run store so the column reflects the new status.
            status: state.run.results[0]!.status,
            runId: "nightly.json",
            timestamp: "1757800000",
          },
        ],
      });
    }
    if (url === "/api/test_runs/nightly.json" && method === "GET") {
      return jsonResponse(200, state.run);
    }
    if (url === "/api/test_runs/nightly.json/results" && method === "POST") {
      state.resultPosts.push(body);
      const result = state.run.results[0]!;
      const request = body as Record<string, unknown>;
      Object.assign(result, {
        status: request.status,
        notes: request.notes ?? "",
        durationMs: request.durationMs,
      });
      return jsonResponse(200, { message: "Test result recorded in run" });
    }
    if (
      (url === "/api/projects/checkout/test_cases" ||
        url === "/api/test_suites/smoke.checkout/test_cases") &&
      method === "POST"
    ) {
      // #274: the composition route creates the case; the response carries the
      // new id, which the batched step update then addresses.
      const request = body as Record<string, unknown>;
      return jsonResponse(200, {
        message: "Test case created",
        id: request.allocateId ? "TC-AUTO" : String(request.testCaseId),
      });
    }
    if (url.startsWith("/api/test_cases/") && method === "PUT") {
      const id = url.slice("/api/test_cases/".length);
      if (state.updateFail === id) {
        return errorEnvelope(500, "internal", "update rejected");
      }
      state.cases = state.cases.map((testCase) =>
        testCase.testCaseId === id
          ? ({ ...testCase, ...(body as Partial<TestCase>) } as TestCase)
          : testCase,
      );
      return jsonResponse(200, { message: "Test case updated" });
    }
    throw new Error(`Unexpected request: ${method} ${url}`);
  });

  return { requests, state };
}

const rows = () => screen.getAllByRole("row");

/** Wait for the populated table (mirrors the assertions every test starts from). */
async function openDetailWait() {
  await waitFor(() => expect(rows()).toHaveLength(3));
}

let objectUrlCount = 0;
/** The object URL an export hands the browser; jsdom navigates nowhere. */
const createObjectURL = vi.fn(
  (_blob: Blob) => `blob:case-export-${++objectUrlCount}`,
);
const revokeObjectURL = vi.fn((_url: string) => {});
/** The anchors the export path clicked; jsdom has nowhere to navigate to. */
const anchorClicks: Array<{ href: string; download: string }> = [];

beforeEach(() => {
  objectUrlCount = 0;
  createObjectURL.mockClear();
  revokeObjectURL.mockClear();
  anchorClicks.length = 0;
  Object.assign(URL, { createObjectURL, revokeObjectURL });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    anchorClicks.push({ href: this.href, download: this.download });
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  resetTestApi();
});

/** Read the bytes an export handed createObjectURL back as JSON. */
async function exportedPayload(): Promise<unknown> {
  const [blob] = createObjectURL.mock.calls[0] ?? [];
  if (!blob || typeof blob.text !== "function") {
    throw new Error("the export handed createObjectURL something else");
  }
  return JSON.parse(await blob.text());
}

describe("CaseList", () => {
  it("renders the breadcrumb, action rows and one row per case", async () => {
    mockListApi();
    renderList();

    await waitFor(() => expect(rows()).toHaveLength(3));

    // Breadcrumb: the project, and the suite node once one is scoped.
    const nav = screen.getByRole("navigation", { name: "Breadcrumb" });
    expect(within(nav).getByText("Checkout")).toBeInTheDocument();

    // Action rows: the run hand-off, the export, and the create control.
    expect(
      screen.getByRole("button", { name: "Create test run" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "+ New Case" }),
    ).toBeInTheDocument();

    // The ID column carries the identifier and the parent path; the version
    // rides beside the title so the revision a run pins is visible (#162).
    expect(screen.getByText("TC-CART-1")).toBeInTheDocument();
    expect(screen.getByText("Smoke")).toBeInTheDocument();
    expect(screen.getByText("(v3)")).toBeInTheDocument();
    // A project-level case shows just the project name in the breadcrumb.
    expect(screen.getAllByText("Checkout").length).toBeGreaterThan(0);
    // The Last Results column reads the report: TC-CART-1 failed in the
    // nightly run, and the case no run covered is absent — an em dash, never
    // a fabricated Untested.
    expect(screen.getByText("Failed")).toBeInTheDocument();
    expect(
      within(screen.getByRole("grid", { name: "Test cases" })).getAllByText("—")
        .length,
    ).toBeGreaterThanOrEqual(1);

    // Selecting a row reports the case to the shell.
    fireEvent.click(screen.getByText("Add an item to the cart"));
  });

  it("the row action opens the placement dialog for that case (#181)", async () => {
    mockListApi();
    renderList();
    await waitFor(() => expect(rows()).toHaveLength(3));

    fireEvent.click(
      screen.getByRole("button", { name: "Move/Copy TC-CART-1" }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Move or copy TC-CART-1",
    });
    // Copy is the offered default, and the row click did NOT also select.
    expect(
      within(dialog).getByLabelText(/Copy — leave the original in place/),
    ).toBeChecked();

    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Move or copy TC-CART-1" }),
      ).not.toBeInTheDocument(),
    );
  });

  it("names the suite node in the breadcrumb when scoped", async () => {
    mockListApi();
    renderList({ suiteFilter: "smoke.checkout" });

    const nav = await screen.findByRole("navigation", { name: "Breadcrumb" });
    expect(within(nav).getByText("Smoke")).toHaveClass(
      "case-list__crumb--current",
    );
    await waitFor(() => expect(rows()).toHaveLength(2));
    expect(
      screen.queryByText("Reach the checkout page"),
    ).not.toBeInTheDocument();
  });

  it("shows only project-level cases for the direct scope", async () => {
    mockListApi();
    renderList({ suiteFilter: "__direct__" });

    const nav = await screen.findByRole("navigation", { name: "Breadcrumb" });
    expect(within(nav).getByText("Directly in project")).toBeInTheDocument();
    await waitFor(() => expect(rows()).toHaveLength(2));
    expect(screen.getByText("Reach the checkout page")).toBeInTheDocument();
  });

  it("filters the table from the search input without a request", async () => {
    const { requests } = mockListApi();
    renderList();
    await waitFor(() => expect(rows()).toHaveLength(3));

    fireEvent.change(screen.getByLabelText("Search cases"), {
      target: { value: "cart" },
    });
    expect(rows()).toHaveLength(2);
    expect(screen.getByText("Add an item to the cart")).toBeInTheDocument();
    expect(
      screen.queryByText("Reach the checkout page"),
    ).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Search cases"), {
      target: { value: "nothing matches" },
    });
    expect(
      screen.getByText("No test cases match the search"),
    ).toBeInTheDocument();
    expect(requests.filter((request) => request.method !== "GET")).toHaveLength(
      0,
    );
  });

  it("search matches tags, case-insensitively, without a request (#272)", async () => {
    const { requests } = mockListApi();
    renderList();
    await waitFor(() => expect(rows()).toHaveLength(3));

    // "smoke" lives only on TC-CART-1's tag list — neither its ID nor its
    // title carries the word, so the match can only come from the tag.
    fireEvent.change(screen.getByLabelText("Search cases"), {
      target: { value: "smoke" },
    });
    expect(rows()).toHaveLength(2);
    expect(screen.getByText("TC-CART-1")).toBeInTheDocument();
    expect(
      screen.queryByText("Reach the checkout page"),
    ).not.toBeInTheDocument();

    // Case-insensitive, like the rest of the predicate.
    fireEvent.change(screen.getByLabelText("Search cases"), {
      target: { value: "SMOKE" },
    });
    expect(rows()).toHaveLength(2);

    // Partial tags match too — the same substring predicate WorkflowList
    // uses for its tag column.
    fireEvent.change(screen.getByLabelText("Search cases"), {
      target: { value: "sm" },
    });
    expect(rows()).toHaveLength(2);

    expect(requests.filter((request) => request.method !== "GET")).toHaveLength(
      0,
    );
  });

  it("surfaces each case's tags on the row so a tag match can be confirmed (#272)", async () => {
    mockListApi();
    renderList();
    await waitFor(() => expect(rows()).toHaveLength(3));

    expect(screen.getByText("Tags")).toBeInTheDocument();
    // The cart case wears its tag chip on the row; the untagged project
    // case reads as an em dash, never a fabricated tag.
    const cartRow = screen.getByText("TC-CART-1").closest("tr")!;
    expect(within(cartRow).getByText("smoke")).toBeInTheDocument();
    const projectRow = screen.getByText("TC-PROJECT-1").closest("tr")!;
    expect(within(projectRow).getAllByText("—").length).toBeGreaterThanOrEqual(
      2,
    );
  });

  it("offers clickable tag chips that drive the search (#272)", async () => {
    mockListApi();
    renderList();
    await waitFor(() => expect(rows()).toHaveLength(3));

    const facet = screen.getByRole("group", { name: "Filter cases by tag" });
    const chip = within(facet).getByRole("button", { name: "smoke" });
    expect(chip).toHaveAttribute("title", "1 case tagged smoke");

    fireEvent.click(chip);
    expect(screen.getByLabelText("Search cases")).toHaveValue("smoke");
    expect(rows()).toHaveLength(2);
    expect(screen.getByText("TC-CART-1")).toBeInTheDocument();
    expect(chip).toHaveAttribute("aria-pressed", "true");
  });

  it("shows no tag facet when the scoped cases carry no tags", async () => {
    mockListApi();
    renderList({ suiteFilter: "__direct__" });
    await waitFor(() => expect(rows()).toHaveLength(2));

    expect(
      screen.queryByRole("group", { name: "Filter cases by tag" }),
    ).not.toBeInTheDocument();
  });

  it("states the count of the full filtered set, not the window (#272)", async () => {
    mockListApi();
    renderList();
    await waitFor(() => expect(rows()).toHaveLength(3));

    expect(screen.getByText("2 cases")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Search cases"), {
      target: { value: "cart" },
    });
    expect(screen.getByText("1 of 2 cases")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Search cases"), {
      target: { value: "smoke" },
    });
    expect(screen.getByText("1 of 2 cases")).toBeInTheDocument();
  });

  it("exports every case under the plain project name when unfiltered (#273)", async () => {
    mockListApi();
    renderList();
    await waitFor(() => expect(rows()).toHaveLength(3));

    expect(screen.getByRole("button", { name: "Export" })).toHaveAttribute(
      "title",
      "Download every case in the project as JSON",
    );

    fireEvent.click(screen.getByRole("button", { name: "Export" }));

    expect(anchorClicks).toEqual([
      {
        href: createObjectURL.mock.results[0]?.value,
        download: "checkout-cases.json",
      },
    ]);
    // The payload is the whole project: both the project-level case and the
    // suite case, project rows first, as the table carries them.
    expect(await exportedPayload()).toEqual([DIRECT, CART]);
    expect(screen.getByTestId("announcement")).toHaveTextContent(
      "Exported all 2 cases",
    );
  });

  it("names a search-filtered export and announces the filter (#273)", async () => {
    mockListApi();
    renderList();
    await waitFor(() => expect(rows()).toHaveLength(3));

    fireEvent.change(screen.getByLabelText("Search cases"), {
      target: { value: "cart" },
    });
    expect(screen.getByRole("button", { name: "Export" })).toHaveAttribute(
      "title",
      "Download the filtered cases shown as JSON",
    );

    fireEvent.click(screen.getByRole("button", { name: "Export" }));

    // The file never silently wears the unfiltered name: the marker keeps a
    // narrowed export apart from the whole-project dump.
    expect(anchorClicks[0]?.download).toBe("checkout-cases-filtered.json");
    expect(await exportedPayload()).toEqual([CART]);
    expect(screen.getByTestId("announcement")).toHaveTextContent(
      "Exported 1 filtered cases (search “cart”)",
    );
  });

  it("marks a suite-scoped export as filtered too (#273)", async () => {
    mockListApi();
    renderList({ suiteFilter: "smoke.checkout" });
    await waitFor(() => expect(rows()).toHaveLength(2));

    fireEvent.click(screen.getByRole("button", { name: "Export" }));

    expect(anchorClicks[0]?.download).toBe("checkout-cases-filtered.json");
    expect(await exportedPayload()).toEqual([CART]);
    expect(screen.getByTestId("announcement")).toHaveTextContent(
      "Exported 1 filtered cases (suite “Smoke”)",
    );
  });

  it("keeps the suite and focuses a blank title after automatic creation", async () => {
    const { requests } = mockListApi();
    const onSelectCase = vi.fn();
    renderList({ suiteFilter: "smoke.checkout", onSelectCase });
    await screen.findByRole("button", { name: "+ New Case" });
    fireEvent.click(screen.getAllByRole("button", { name: "+ New Case" })[0]!);
    const form = await screen.findByRole("form", { name: "Create case form" });
    fireEvent.change(within(form).getByLabelText("Title"), {
      target: { value: " " },
    });
    fireEvent.submit(form);
    expect(within(form).getByText("Enter a title.")).toBeVisible();
    expect(
      requests.filter((request) => request.method === "POST"),
    ).toHaveLength(0);
    fireEvent.change(within(form).getByLabelText("Title"), {
      target: { value: "A new case" },
    });
    fireEvent.change(within(form).getByLabelText("Expected result"), {
      target: { value: "It works" },
    });
    fireEvent.click(
      within(form).getByRole("button", { name: "Save and create another" }),
    );
    await waitFor(() => expect(form).not.toBeInTheDocument());
    const next = screen.getByRole("form", { name: "Create case form" });
    expect(within(next).getByLabelText("Title")).toHaveValue("");
    expect(within(next).getByLabelText("Title")).toHaveFocus();
    expect(onSelectCase).not.toHaveBeenCalled();
    const posts = requests.filter((request) => request.method === "POST");
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({
      url: "/api/test_suites/smoke.checkout/test_cases",
      body: { allocateId: true, title: "A new case" },
    });
    expect(posts[0]?.body).not.toHaveProperty("testCaseId");
  });

  it("creates a case through the project composition route", async () => {
    const { requests } = mockListApi();
    const onSelectCase = vi.fn();
    renderList({ onSelectCase });
    await waitFor(() => expect(rows()).toHaveLength(3));

    fireEvent.click(screen.getAllByRole("button", { name: "+ New Case" })[0]!);
    const form = await screen.findByRole("form", { name: "Create case form" });
    fireEvent.change(within(form).getByLabelText("Case ID"), {
      target: { value: "TC-NEW-1" },
    });
    fireEvent.change(within(form).getByLabelText("Title"), {
      target: { value: "A new case" },
    });
    fireEvent.change(within(form).getByLabelText("Expected result"), {
      target: { value: "It works" },
    });
    fireEvent.submit(form);

    await waitFor(() => {
      expect(
        requests.filter(
          (request) =>
            request.url === "/api/projects/checkout/test_cases" &&
            request.method === "POST",
        ),
      ).toHaveLength(1);
    });

    // #274: no steps were typed, so no update is sent at all — the case is
    // created bare, and the dialog closes with the selection and the echo.
    expect(requests.filter((request) => request.method === "PUT")).toHaveLength(
      0,
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("form", { name: "Create case form" }),
      ).not.toBeInTheDocument(),
    );
    expect(onSelectCase).toHaveBeenCalledWith("TC-NEW-1");
    expect(screen.getByTestId("announcement")).toHaveTextContent(
      "Test case created",
    );
  });

  it("batches typed steps into ONE update after the create (#274)", async () => {
    const { requests } = mockListApi();
    renderList();
    await waitFor(() => expect(rows()).toHaveLength(3));

    fireEvent.click(screen.getAllByRole("button", { name: "+ New Case" })[0]!);
    const form = await screen.findByRole("form", { name: "Create case form" });
    fireEvent.change(within(form).getByLabelText("Case ID"), {
      target: { value: "TC-NEW-1" },
    });
    fireEvent.change(within(form).getByLabelText("Title"), {
      target: { value: "A new case" },
    });
    fireEvent.change(within(form).getByLabelText("Expected result"), {
      target: { value: "It works" },
    });

    // Two steps typed inline, in the create dialog itself.
    fireEvent.click(within(form).getByRole("button", { name: "Add step" }));
    fireEvent.change(within(form).getByLabelText("Step 1 action"), {
      target: { value: "Open the page" },
    });
    fireEvent.change(within(form).getByLabelText("Step 1 expected result"), {
      target: { value: "The page loads" },
    });
    fireEvent.click(within(form).getByRole("button", { name: "Add step" }));
    fireEvent.change(within(form).getByLabelText("Step 2 action"), {
      target: { value: "Click checkout" },
    });

    fireEvent.submit(form);

    await waitFor(() => {
      expect(
        requests.filter(
          (request) =>
            request.url === "/api/projects/checkout/test_cases" &&
            request.method === "POST",
        ),
      ).toHaveLength(1);
    });

    // Exactly ONE update carries both steps — never one PUT per step.
    const updates = requests.filter(
      (request) =>
        request.url.startsWith("/api/test_cases/") && request.method === "PUT",
    );
    expect(updates).toHaveLength(1);
    expect(updates[0]!.url).toBe("/api/test_cases/TC-NEW-1");
    expect(updates[0]!.body).toEqual({
      steps: [
        { action: "Open the page", expectedResult: "The page loads" },
        { action: "Click checkout" },
      ],
    });

    // The create precedes the update: the case must exist before its steps
    // can be addressed.
    const createIndex = requests.findIndex(
      (request) =>
        request.url === "/api/projects/checkout/test_cases" &&
        request.method === "POST",
    );
    const updateIndex = requests.findIndex(
      (request) => request.method === "PUT",
    );
    expect(createIndex).toBeLessThan(updateIndex);
  });

  it("closes the dialog and reports a failed step update after the create (#274)", async () => {
    const { requests, state } = mockListApi();
    state.updateFail = "TC-NEW-1";
    const onSelectCase = vi.fn();
    renderList({ onSelectCase });
    await waitFor(() => expect(rows()).toHaveLength(3));

    fireEvent.click(screen.getAllByRole("button", { name: "+ New Case" })[0]!);
    const form = await screen.findByRole("form", { name: "Create case form" });
    fireEvent.change(within(form).getByLabelText("Case ID"), {
      target: { value: "TC-NEW-1" },
    });
    fireEvent.change(within(form).getByLabelText("Title"), {
      target: { value: "A new case" },
    });
    fireEvent.change(within(form).getByLabelText("Expected result"), {
      target: { value: "It works" },
    });
    fireEvent.click(within(form).getByRole("button", { name: "Add step" }));
    fireEvent.change(within(form).getByLabelText("Step 1 action"), {
      target: { value: "Open the page" },
    });
    fireEvent.submit(form);

    await waitFor(() => {
      expect(
        requests.filter(
          (request) =>
            request.url === "/api/test_cases/TC-NEW-1" &&
            request.method === "PUT",
        ),
      ).toHaveLength(1);
    });

    // The case exists; only its steps were lost. The dialog closes anyway —
    // resubmitting would clash with the case just created — and the
    // announcement says what did not land.
    await waitFor(() =>
      expect(
        screen.queryByRole("form", { name: "Create case form" }),
      ).not.toBeInTheDocument(),
    );
    expect(onSelectCase).toHaveBeenCalledWith("TC-NEW-1");
    expect(screen.getByTestId("announcement")).toHaveTextContent(
      "Test case created; the steps were not saved (update rejected)",
    );
  });

  it("selects rows with checkboxes and runs a bulk tag update", async () => {
    const { requests, state } = mockListApi();
    renderList();
    await waitFor(() => expect(rows()).toHaveLength(3));

    fireEvent.click(screen.getByLabelText("Select TC-CART-1"));
    expect(
      await screen.findByRole("toolbar", { name: "Bulk case operations" }),
    ).toBeInTheDocument();
    expect(screen.getByText("1 selected")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Tags for bulk operations"), {
      target: { value: "regression" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add tags" }));

    await waitFor(() => {
      expect(
        requests.filter(
          (request) =>
            request.url === "/api/test_cases/TC-CART-1" &&
            request.method === "PUT",
        ),
      ).toHaveLength(1);
    });
    expect(state.cases[0]?.tags).toEqual(["smoke", "regression"]);
    // Scoped to the toolbar's result line: the harness probe echoes the
    // announcement text too, so a document-wide text query would match both.
    expect(
      await screen.findByText(/Tagged 1 of 1 cases/, {
        selector: ".bulk-toolbar__result",
      }),
    ).toBeInTheDocument();
  });

  it("select all checks every visible row and clear empties the toolbar", async () => {
    mockListApi();
    renderList();
    await waitFor(() => expect(rows()).toHaveLength(3));

    fireEvent.click(screen.getByLabelText("Select all"));
    expect(screen.getByLabelText("Select TC-CART-1")).toBeChecked();
    expect(screen.getByLabelText("Select TC-PROJECT-1")).toBeChecked();
    expect(screen.getByText("2 selected")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Clear selection" }));
    expect(
      screen.queryByRole("toolbar", { name: "Bulk case operations" }),
    ).not.toBeInTheDocument();
  });

  it("records a bulk status against a chosen run, preserving the stored fields", async () => {
    const { state } = mockListApi();
    renderList();
    await waitFor(() => expect(rows()).toHaveLength(3));

    fireEvent.click(screen.getByLabelText("Select TC-CART-1"));
    await screen.findByRole("toolbar", { name: "Bulk case operations" });

    fireEvent.change(screen.getByLabelText("Run to record against"), {
      target: { value: "nightly.json" },
    });
    fireEvent.change(screen.getByLabelText("Status to record"), {
      target: { value: "Passed" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Record status" }));

    await waitFor(() => expect(state.resultPosts).toHaveLength(1));
    // The record route replaces the whole result: comment, duration and
    // timestamp travel back with the new status.
    expect(state.resultPosts[0]).toEqual({
      testCaseId: "TC-CART-1",
      status: "Passed",
      notes: "keep me",
      durationMs: 800,
      timestamp: "1750000001",
    });
  });

  it("skips a selected case the chosen run does not hold", async () => {
    const { state } = mockListApi();
    renderList();
    await waitFor(() => expect(rows()).toHaveLength(3));

    fireEvent.click(screen.getByLabelText("Select all"));
    await screen.findByRole("toolbar", { name: "Bulk case operations" });
    fireEvent.change(screen.getByLabelText("Run to record against"), {
      target: { value: "nightly.json" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Record status" }));

    await waitFor(() => expect(state.resultPosts).toHaveLength(1));
    expect(
      await screen.findByText(/1 skipped \(TC-PROJECT-1\)/),
    ).toBeInTheDocument();
  });

  it("hands off to the runs module from the action row", async () => {
    mockListApi();
    const onCreateRun = vi.fn();
    renderList({ onCreateRun });
    await waitFor(() => expect(rows()).toHaveLength(3));

    fireEvent.click(screen.getByRole("button", { name: "Create test run" }));
    expect(onCreateRun).toHaveBeenCalledTimes(1);
  });

  it("shows the skeleton while the project is read and the error state on failure", async () => {
    mockApi(() => new Promise<Response>(() => {}));
    renderList();
    expect(
      await screen.findByRole("status", { name: "Loading" }),
    ).toBeInTheDocument();
    resetTestApi();

    mockApi(() =>
      jsonResponse(404, {
        error: { code: "not_found", message: "no project" },
      }),
    );
    renderList();
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("not_found");
    expect(alert).toHaveTextContent("no project");
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });

  it("names the run and moment behind each badge in the tooltip", async () => {
    mockListApi();
    renderList();
    await openDetailWait();

    const badge = screen.getByTitle(/^Last recorded in nightly\.json at /);
    expect(badge).toHaveTextContent("Failed");
  });

  it("falls back to priority when the report fails, never painting cases as untested", async () => {
    mockApi(({ url, method }) => {
      if (url === "/api/projects/checkout" && method === "GET") {
        return jsonResponse(200, {
          ...PROJECT,
          testSuites: [
            {
              suiteId: "smoke.checkout",
              name: "Smoke",
              testCases: [{ ...CART, priority: "Critical" }],
            },
          ],
        });
      }
      if (
        url === "/api/reports/last-results?projectId=checkout" &&
        method === "GET"
      ) {
        return jsonResponse(500, {
          error: { code: "internal", message: "report offline" },
        });
      }
      throw new Error(`Unexpected request: ${method} ${url}`);
    });
    const { baseElement } = renderList();
    await waitFor(() => expect(rows()).toHaveLength(3));

    // The row degrades to the priority badge with an honest title; no case is
    // shown as if nothing had ever been recorded.
    const fallback = screen.getByText("Critical");
    expect(fallback).toHaveAttribute(
      "title",
      "Priority — last results could not be loaded",
    );
    void baseElement;
  });

  it("re-reads the report after a bulk status change", async () => {
    const { state } = mockListApi();
    renderList();
    await waitFor(() => expect(rows()).toHaveLength(3));

    fireEvent.click(screen.getByLabelText("Select TC-CART-1"));
    await screen.findByRole("toolbar", { name: "Bulk case operations" });
    fireEvent.change(screen.getByLabelText("Run to record against"), {
      target: { value: "nightly.json" },
    });
    fireEvent.change(screen.getByLabelText("Status to record"), {
      target: { value: "Passed" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Record status" }));

    await waitFor(() => expect(state.resultPosts).toHaveLength(1));
    // The second report read picks up the recorded status: the store flips
    // TC-CART-1 to Passed when the record POST lands, and the report answers
    // from the same store.
    await waitFor(() => expect(screen.getByText("Passed")).toBeInTheDocument());
  });

  it("has no accessibility violations on the populated table", async () => {
    mockListApi();
    // The shell mounts the list inside `main`; the region rule needs that.
    const { baseElement } = render(
      <MantineProvider>
        <AuthProvider>
          <ProjectProvider>
            <main aria-label="Test Cases">
              <Harness
                suiteFilter={null}
                onSelectCase={() => {}}
                onCreateRun={() => {}}
              />
            </main>
          </ProjectProvider>
        </AuthProvider>
      </MantineProvider>,
    );
    await waitFor(() => expect(rows()).toHaveLength(3));

    const { default: axe } = await import("axe-core");
    const results = await axe.run(baseElement, {
      rules: { "color-contrast": { enabled: false } },
    });
    expect(results.violations).toEqual([]);
  });
});
