import { writeFileSync } from "node:fs";
import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { AuthProvider } from "../../app/AuthProvider.js";
import { ProjectProvider } from "../../app/ProjectContext.js";
import { jsonResponse, mockApi, resetTestApi } from "../../test-utils.js";
import { SuiteTree } from "./SuiteTree.js";

/**
 * Performance + semantics guard for #238 (replaces the scratch benchmark).
 * 5,000 cases across 50 suites. Collapsed the tree is 52 rows (below
 * VIRTUALIZE_AT) so it renders whole; expanding past the threshold windowed
 * the DOM to a scroll slice. This test proves the window holds AND the tree
 * stays operable: one roving tabindex, arrow keys, aria-level, clean axe.
 * jsdom budgets are deliberately generous — CI runners are slower than
 * browsers — the point is the ceiling, not the browser's real number.
 */
const SUITES = 50;
const CASES_PER_SUITE = 100;
/** Expanding this many suites pushes visible rows past VIRTUALIZE_AT (1000). */
const EXPAND_TO_CROSS = 10;

function bigProject(): Record<string, unknown> {
  const testSuites = Array.from({ length: SUITES }, (_, s) => ({
    suiteId: `suite-bulk-${String(s).padStart(2, "0")}`,
    name: `Bulk suite ${String(s).padStart(2, "0")}`,
    testCases: Array.from({ length: CASES_PER_SUITE }, (_, c) => ({
      testCaseId: `TC-BULK-${String(s * CASES_PER_SUITE + c).padStart(5, "0")}`,
      title: `Bulk case ${s}-${c}`,
    })),
  }));
  return {
    projectId: "bulk",
    name: "Bulk",
    testCases: [{ testCaseId: "TC-DIRECT-1", title: "Health check" }],
    testSuites,
  };
}

function renderTree() {
  return render(
    <MantineProvider>
      <AuthProvider>
        <ProjectProvider>
          {/* The shell mounts the tree inside its left pane; the landmark is
              part of the pane, not of the tree (#238 axe parity with the
              existing SuiteTree specs). */}
          <aside aria-label="Suite tree">
            <SuiteTree
              projectId="bulk"
              selectedSuiteId={null}
              onSelectSuite={() => {}}
              onSelectCase={() => {}}
            />
          </aside>
        </ProjectProvider>
      </AuthProvider>
    </MantineProvider>,
  );
}

function tree(container: HTMLElement): HTMLUListElement {
  return container.querySelector('ul[role="tree"]')!;
}

function treeButtons(container: HTMLElement): number {
  return tree(container).querySelectorAll("button").length;
}

/** Spacer rows that hold the elided head/tail open (hidden from AT). */
function spacers(container: HTMLElement): number {
  return tree(container).querySelectorAll(':scope > li[aria-hidden="true"]')
    .length;
}

function expandSuites(container: HTMLElement, count: number) {
  const ul = tree(container);
  for (let s = 0; s < count; s++) {
    const name = `Bulk suite ${String(s).padStart(2, "0")}`;
    const label = [...ul.querySelectorAll(".suite-tree__label")].find(
      (el) => el.textContent === name,
    );
    const button = label?.closest("button");
    if (!button) throw new Error(`no button for ${name}`);
    fireEvent.click(button);
  }
}

afterEach(() => {
  resetTestApi();
});

describe("SuiteTree at scale (#238)", () => {
  it("windows the DOM and keeps the tree operable", async () => {
    mockApi(({ url, method }) => {
      if (url === "/api/projects/bulk" && method === "GET") {
        return jsonResponse(200, bigProject());
      }
      throw new Error(`Unexpected request: ${method} ${url}`);
    });

    const started = performance.now();
    const { container } = renderTree();
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: /Bulk suite 00/ }),
      ).toBeInTheDocument(),
    );
    const mounted = performance.now() - started;
    expect(mounted).toBeLessThan(10_000);

    // Collapsed: 2 pinned + 50 suites = 52 rows, below the threshold, so the
    // whole tree is in the DOM and every header is clickable.
    const collapsedButtons = treeButtons(container);
    expect(collapsedButtons).toBe(2 + SUITES);

    // Expand past the threshold. While collapsed each header is in the DOM,
    // so the first EXPAND_TO_CROSS clicks land; past the threshold the window
    // takes over and elides the rest.
    const expandStart = performance.now();
    expandSuites(container, EXPAND_TO_CROSS);
    const expandMs = performance.now() - expandStart;
    await waitFor(() => expect(spacers(container)).toBeGreaterThan(0));

    // The window holds, not the 1,052-row tree: a bounded slice plus the
    // spacer(s) that keep the scroll bar meaningful.
    const windowedButtons = treeButtons(container);
    expect(windowedButtons).toBeLessThan(200);

    // Roving tabindex (APG tree): exactly one row is in the tab order.
    const tabbable = [...tree(container).querySelectorAll("button")].filter(
      (b) => b.tabIndex === 0,
    );
    expect(tabbable).toHaveLength(1);

    // Arrow keys walk the flat visible list and move focus.
    const first = tree(container).querySelector<HTMLButtonElement>(
      'button[data-tree-index="0"]',
    )!;
    first.focus();
    fireEvent.keyDown(first, { key: "ArrowDown" });
    await waitFor(() =>
      expect(
        tree(container).querySelector('button[data-tree-index="1"]'),
      ).toHaveFocus(),
    );

    // Levels and roles survive windowing.
    expect(
      tree(container).querySelector('[aria-level="1"]'),
    ).toBeInTheDocument();
    expect(
      tree(container).querySelector('[aria-level="2"]'),
    ).toBeInTheDocument();

    // A new filter is a new question: the view returns to its top.
    tree(container).scrollTop = 360;
    fireEvent.scroll(tree(container));
    const search = screen.getByRole("searchbox", { name: "Filter suites" });
    const searchStart = performance.now();
    fireEvent.change(search, { target: { value: "bulk suite 04" } });
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: /Bulk suite 04/ }),
      ).toBeInTheDocument(),
    );
    const searched = performance.now() - searchStart;
    expect(searched).toBeLessThan(2000);
    expect(tree(container).scrollTop).toBe(0);
    const filteredButtons = treeButtons(container);
    expect(filteredButtons).toBeLessThan(200);

    // Measurement for the issue report, written only when BENCH_OUT is set
    // (opt-in). CI never sets it, and a hard-coded /tmp/opencode path would
    // not exist in the job container.
    if (process.env.BENCH_OUT) {
      writeFileSync(
        process.env.BENCH_OUT,
        JSON.stringify(
          {
            cases: SUITES * CASES_PER_SUITE,
            suites: SUITES,
            mountedMs: Math.round(mounted),
            collapsedButtons,
            expandToCrossMs: Math.round(expandMs),
            windowedButtons,
            searchMs: Math.round(searched),
            filteredButtons,
          },
          null,
          2,
        ),
      );
    }
  }, 180_000);

  it("has no accessibility violations once windowed", async () => {
    mockApi(({ url, method }) => {
      if (url === "/api/projects/bulk" && method === "GET") {
        return jsonResponse(200, bigProject());
      }
      throw new Error(`Unexpected request: ${method} ${url}`);
    });

    const { container, baseElement } = renderTree();
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: /Bulk suite 00/ }),
      ).toBeInTheDocument(),
    );
    expandSuites(container, EXPAND_TO_CROSS);
    await waitFor(() => expect(spacers(container)).toBeGreaterThan(0));

    const { default: axe } = await import("axe-core");
    const results = await axe.run(baseElement, {
      rules: { "color-contrast": { enabled: false } },
    });
    expect(results.violations).toEqual([]);
  }, 180_000);
});
