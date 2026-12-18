import { describe, expect, it } from "vitest";
import type { Project, Workflow } from "../../api/generated/index.js";
import type { WorkflowFormValues } from "./WorkflowForm.js";
import {
  buildStepSelectData,
  buildWorkflowCreateRequest,
  buildWorkflowStepOptions,
  buildWorkflowUpdateRequest,
  firstStep,
  optionKey,
  stepKey,
  stepLabel,
} from "./workflowSelection.js";

const PROJECT: Project = {
  projectId: "checkout.json",
  name: "Checkout",
  testCases: [
    {
      testCaseId: "TC-LOGIN-1",
      title: "Log in",
      expectedResult: "The account page opens",
    },
  ],
  testSuites: [
    {
      suiteId: "smoke.checkout.json",
      name: "Checkout smoke",
      testCases: [
        {
          testCaseId: "TC-CART-1",
          title: "Add to cart",
          expectedResult: "The cart holds one item",
        },
        // A case the project also holds directly: offered once.
        {
          testCaseId: "TC-LOGIN-1",
          title: "Log in",
          expectedResult: "The account page opens",
        },
      ],
    },
    { suiteId: "empty.checkout.json", name: "Checkout empty" },
  ],
};

const WORKFLOW: Workflow = {
  workflowId: "nightly.json",
  name: "Nightly",
  description: "Everything, every night.",
  steps: [{ suiteId: "smoke.checkout.json" }, { testCaseId: "TC-LOGIN-1" }],
  tags: ["nightly", "smoke"],
};

/** The form as it opens on `WORKFLOW`, so an untouched field reads unchanged. */
const STORED_VALUES: WorkflowFormValues = {
  name: "Nightly",
  description: "Everything, every night.",
  workflowId: "nightly.json",
  tags: ["nightly", "smoke"],
  steps: [{ suiteId: "smoke.checkout.json" }, { testCaseId: "TC-LOGIN-1" }],
};

/** The create form as it opens: nothing typed and nothing selected. */
const EMPTY_VALUES: WorkflowFormValues = {
  name: "",
  description: "",
  workflowId: "",
  tags: [],
  steps: [],
};

function values(overrides: Partial<WorkflowFormValues> = {}) {
  return { ...STORED_VALUES, ...overrides };
}

function createValues(overrides: Partial<WorkflowFormValues> = {}) {
  return { ...EMPTY_VALUES, ...overrides };
}

describe("optionKey and stepKey", () => {
  it("names a target by kind and identifier", () => {
    expect(optionKey("case", "TC-1")).toBe("case:TC-1");
    expect(optionKey("suite", "s1")).toBe("suite:s1");
  });

  it("round-trips a stored step through the same key", () => {
    expect(stepKey({ testCaseId: "TC-1" })).toBe("case:TC-1");
    expect(stepKey({ suiteId: "s1" })).toBe("suite:s1");
  });

  it("reads a step that carries no reference as absent", () => {
    expect(stepKey({})).toBeNull();
  });
});

describe("buildWorkflowStepOptions", () => {
  it("offers every suite and every case the project holds, once each", () => {
    const options = buildWorkflowStepOptions(PROJECT);

    // Suites first, then the project's own cases, then each suite's cases.
    expect(options).toEqual([
      { kind: "suite", id: "smoke.checkout.json", name: "Checkout smoke" },
      { kind: "suite", id: "empty.checkout.json", name: "Checkout empty" },
      { kind: "case", id: "TC-LOGIN-1", name: "Log in" },
      { kind: "case", id: "TC-CART-1", name: "Add to cart" },
    ]);
  });

  it("tolerates a project that holds no suite and no case", () => {
    expect(
      buildWorkflowStepOptions({ projectId: "empty.json", name: "E" }),
    ).toEqual([]);
  });
});

describe("stepLabel", () => {
  it("names a resolved target with its identifier", () => {
    const options = buildWorkflowStepOptions(PROJECT);

    expect(stepLabel({ testCaseId: "TC-LOGIN-1" }, options)).toBe(
      "Log in (TC-LOGIN-1)",
    );
    expect(stepLabel({ suiteId: "smoke.checkout.json" }, options)).toBe(
      "Checkout smoke (smoke.checkout.json)",
    );
  });

  it("falls back to the bare key when the project no longer resolves it", () => {
    expect(stepLabel({ testCaseId: "TC-GONE" }, [])).toBe("case:TC-GONE");
  });

  it("reads a step with no reference as no label", () => {
    expect(stepLabel({}, [])).toBeNull();
  });
});

describe("buildStepSelectData", () => {
  it("groups the project's targets into suites and cases", () => {
    const options = buildWorkflowStepOptions(PROJECT);
    const data = buildStepSelectData(
      [{ suiteId: "smoke.checkout.json" }],
      0,
      options,
    );

    expect(data[0]).toEqual({
      group: "Suites",
      items: [
        {
          value: "suite:smoke.checkout.json",
          label: "Checkout smoke (smoke.checkout.json)",
        },
        {
          value: "suite:empty.checkout.json",
          label: "Checkout empty (empty.checkout.json)",
        },
      ],
    });
    expect(data[1]?.group).toBe("Cases");
    expect(data[1]?.items).toHaveLength(2);
  });

  it("keeps a dangling step's own target offered so its value never blanks", () => {
    const data = buildStepSelectData([{ testCaseId: "TC-GONE" }], 0, []);

    expect(data[1]?.items).toEqual([
      { value: "case:TC-GONE", label: "case:TC-GONE (not in this project)" },
    ]);
  });

  it("offers nothing extra when the stored target is still resolved", () => {
    const options = buildWorkflowStepOptions(PROJECT);
    const data = buildStepSelectData(
      [{ testCaseId: "TC-LOGIN-1" }],
      0,
      options,
    );

    expect(
      data[1]?.items.some((item) => item.value === "case:TC-LOGIN-1"),
    ).toBe(true);
    expect(
      data[1]?.items.some((item) => item.label.includes("not in this project")),
    ).toBe(false);
  });
});

describe("firstStep", () => {
  it("starts on the project's first target", () => {
    expect(firstStep(buildWorkflowStepOptions(PROJECT))).toEqual({
      suiteId: "smoke.checkout.json",
    });
  });

  it("yields an empty step when the project offers nothing", () => {
    expect(firstStep([])).toEqual({});
    expect(firstStep()).toEqual({});
  });
});

describe("buildWorkflowCreateRequest", () => {
  it("sends the name and steps the API requires, plus what was filled in", () => {
    const request = buildWorkflowCreateRequest(
      createValues({
        name: "Nightly",
        workflowId: "nightly",
        description: "Everything, every night.",
        tags: ["nightly"],
        steps: [{ suiteId: "smoke.checkout.json" }],
      }),
    );

    expect(JSON.parse(JSON.stringify(request))).toEqual({
      name: "Nightly",
      steps: [{ suiteId: "smoke.checkout.json" }],
      workflowId: "nightly",
      description: "Everything, every night.",
      tags: ["nightly"],
    });
  });

  it("omits the optional fields left blank instead of sending a placeholder", () => {
    const request = buildWorkflowCreateRequest(
      createValues({ name: "Ad hoc", steps: [{ testCaseId: "TC-1" }] }),
    );

    expect(JSON.parse(JSON.stringify(request))).toEqual({
      name: "Ad hoc",
      steps: [{ testCaseId: "TC-1" }],
    });
  });
});

describe("buildWorkflowUpdateRequest", () => {
  it("sends nothing when no field changed", () => {
    expect(buildWorkflowUpdateRequest(WORKFLOW, values())).toEqual({});
  });

  it("sends only the fields that differ", () => {
    expect(
      buildWorkflowUpdateRequest(WORKFLOW, values({ name: "Nightly v2" })),
    ).toEqual({ name: "Nightly v2" });
    expect(
      buildWorkflowUpdateRequest(WORKFLOW, values({ description: "Shorter." })),
    ).toEqual({ description: "Shorter." });
    expect(
      buildWorkflowUpdateRequest(WORKFLOW, values({ tags: ["nightly"] })),
    ).toEqual({ tags: ["nightly"] });
  });

  it("clears an emptied description with an empty string", () => {
    expect(
      buildWorkflowUpdateRequest(WORKFLOW, values({ description: "" })),
    ).toEqual({ description: "" });
  });

  it("treats a field the document does not carry as empty", () => {
    const bare: Workflow = {
      workflowId: "w2",
      name: "Bare",
      steps: [{ testCaseId: "TC-1" }],
    };

    expect(
      buildWorkflowUpdateRequest(
        bare,
        values({
          name: "Bare",
          description: "",
          tags: [],
          steps: [{ testCaseId: "TC-1" }],
        }),
      ),
    ).toEqual({});
  });

  it("treats a reordered step list as a change and sends it whole", () => {
    expect(
      buildWorkflowUpdateRequest(
        WORKFLOW,
        values({
          steps: [
            { testCaseId: "TC-LOGIN-1" },
            { suiteId: "smoke.checkout.json" },
          ],
        }),
      ),
    ).toEqual({
      steps: [{ testCaseId: "TC-LOGIN-1" }, { suiteId: "smoke.checkout.json" }],
    });
  });

  it("never sends the identifier, which would not move the workflow", () => {
    const request = buildWorkflowUpdateRequest(
      WORKFLOW,
      values({ workflowId: "another.json" }),
    );

    expect(request).toEqual({});
    expect("workflowId" in request).toBe(false);
  });
});
