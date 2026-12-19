import { writeFileSync } from "node:fs";
import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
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

/** jsdom has no layout, so clientHeight is always 0; stub it so the window
 * geometry a scroll would produce in a browser is testable (#279). */
function stubViewHeight(ul: HTMLUListElement, height: number) {
  Object.defineProperty(ul, "clientHeight", {
    configurable: true,
    value: height,
  });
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

/**
 * #279: in windowed mode the focused row carries the roving tabindex. A mouse
 * scroll that elides it unmounts the row and focus would fall to <body>,
 * killing the arrow keys. The scroll handler must reassign focus to the
 * nearest rendered row, keeping exactly one tabbable row and the tree
 * operable. jsdom has no real layout/scroll, so clientHeight is stubbed and
 * the scroll is dispatched manually; the geometry the handler computes is the
 * same one the browser produces.
 */
describe("SuiteTree keeps focus when the focused row scrolls out (#279)", () => {
  beforeEach(() => {
    mockApi(({ url, method }) => {
      if (url === "/api/projects/bulk" && method === "GET") {
        return jsonResponse(200, bigProject());
      }
      throw new Error(`Unexpected request: ${method} ${url}`);
    });
  });

  it("moves focus to the nearest rendered row when the focused row is elided", async () => {
    const { container } = renderTree();
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: /Bulk suite 00/ }),
      ).toBeInTheDocument(),
    );
    expandSuites(container, EXPAND_TO_CROSS);
    await waitFor(() => expect(spacers(container)).toBeGreaterThan(0));

    const ul = tree(container);
    stubViewHeight(ul, 360);
    const first = ul.querySelector<HTMLButtonElement>(
      'button[data-tree-index="0"]',
    )!;
    expect(first.tabIndex).toBe(0);
    first.focus();

    // Scroll past row 0: the new window starts at row 2 (floor(360/36) - 8),
    // so the focused row is elided and focus must land on the nearest
    // rendered row, index 2.
    ul.scrollTop = 360;
    fireEvent.scroll(ul);

    await waitFor(() =>
      expect(ul.querySelector('button[data-tree-index="2"]')).toHaveFocus(),
    );
    // The elided row is gone from the DOM...
    expect(ul.querySelector('button[data-tree-index="0"]')).toBeNull();
    // ...and the roving tabindex invariant holds on the new home row.
    const tabbable = [...ul.querySelectorAll("button")].filter(
      (b) => b.tabIndex === 0,
    );
    expect(tabbable).toHaveLength(1);
    expect(tabbable[0]).toHaveAttribute("data-tree-index", "2");

    // Arrow keys still work from the reassigned row.
    fireEvent.keyDown(ul.querySelector('button[data-tree-index="2"]')!, {
      key: "ArrowDown",
    });
    await waitFor(() =>
      expect(ul.querySelector('button[data-tree-index="3"]')).toHaveFocus(),
    );
  }, 180_000);

  it("does not steal focus when the tree does not hold it", async () => {
    const { container } = renderTree();
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: /Bulk suite 00/ }),
      ).toBeInTheDocument(),
    );
    expandSuites(container, EXPAND_TO_CROSS);
    await waitFor(() => expect(spacers(container)).toBeGreaterThan(0));

    const search = screen.getByRole("searchbox", { name: "Filter suites" });
    search.focus();
    const ul = tree(container);
    ul.scrollTop = 360;
    fireEvent.scroll(ul);
    // Focus stays on the search box; the scroll must not pull it into the tree.
    expect(document.activeElement).toBe(search);
  }, 180_000);

  it("leaves focus alone when the focused row stays in the window", async () => {
    const { container } = renderTree();
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: /Bulk suite 00/ }),
      ).toBeInTheDocument(),
    );
    expandSuites(container, EXPAND_TO_CROSS);
    await waitFor(() => expect(spacers(container)).toBeGreaterThan(0));

    const ul = tree(container);
    stubViewHeight(ul, 360);
    const fifth = ul.querySelector<HTMLButtonElement>(
      'button[data-tree-index="5"]',
    )!;
    fifth.focus();
    // A small scroll keeps row 5 inside the window (start 0, end 10).
    ul.scrollTop = 36;
    fireEvent.scroll(ul);
    await waitFor(() => expect(document.activeElement).toBe(fifth));
    expect(fifth).toHaveFocus();
  }, 180_000);
});
