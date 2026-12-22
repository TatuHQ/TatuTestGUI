import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { DesignSystem, contrastRows } from "./DesignSystem.js";
import { contrastRatio } from "./contrast.js";

/**
 * The design reference page (#232) is pinned on three fronts: it renders the
 * token layer and the component states, the ratios it displays are the ones
 * the styles.test.ts math produces from the parsed tokens (never hard-coded),
 * and it stays accessible — jsdom cannot compute contrast, so `color-contrast`
 * is skipped here and the real engine runs it in the e2e spec.
 */

const css = readFileSync("src/styles.css", "utf8");

/**
 * The page mounts under `MantineProvider` in the app (`main.tsx`), and its
 * `ThemeToggle` reads Mantine's colour scheme from that provider (#270) — so the
 * test tree has to carry one too. The provider renders no DOM of its own, so
 * nothing below changes but the wrapper.
 */
function renderPage() {
  return render(
    <MantineProvider>
      <DesignSystem />
    </MantineProvider>,
  );
}

function parseBlock(block: string): Map<string, string> {
  const tokens = new Map<string, string>();
  for (const match of block.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    tokens.set(match[1]!, match[2]!.trim());
  }
  return tokens;
}

const lightTokens = parseBlock(css.match(/:root\s*\{[^}]+\}/s)?.[0] ?? "");
const darkTokens = new Map(lightTokens);
for (const [name, value] of parseBlock(
  css.match(/:root\[data-theme="dark"\]\s*\{[^}]+\}/s)?.[0] ?? "",
)) {
  darkTokens.set(name, value);
}

/** The `dataTransfer` the browser would carry for a real drag. */
function transfer(files: File[] = [], types: string[] = ["Files"]) {
  return { files, types, dropEffect: "" };
}

beforeEach(() => {
  localStorage.clear();
});

describe("DesignSystem reference page (#232)", () => {
  it("renders the token layer in both themes", () => {
    renderPage();
    expect(
      screen.getByRole("heading", { name: "Design system" }),
    ).toBeInTheDocument();
    // Layout tokens appear exactly once — they sit in no contrast pair.
    expect(screen.getByText("--topbar-height")).toBeInTheDocument();
    // The parsed values are displayed, read from the stylesheet at runtime.
    expect(
      screen.getAllByText(lightTokens.get("--color-primary")!).length,
    ).toBeGreaterThan(0);
    expect(
      screen.getAllByText(darkTokens.get("--color-text")!).length,
    ).toBeGreaterThan(0);
  });

  it("displays ratios computed with the styles.test.ts math", () => {
    renderPage();
    // --color-text on --color-bg, the first enforced pairing: light and dark
    // differ, so both expected numbers must be on the page.
    const lightRatio = contrastRatio(
      lightTokens.get("--color-text")!,
      lightTokens.get("--color-bg")!,
    );
    const darkRatio = contrastRatio(
      darkTokens.get("--color-text")!,
      darkTokens.get("--color-bg")!,
    );
    expect(
      screen.getAllByText(`${lightRatio.toFixed(2)}:1`).length,
    ).toBeGreaterThan(0);
    expect(
      screen.getAllByText(`${darkRatio.toFixed(2)}:1`).length,
    ).toBeGreaterThan(0);
    expect(lightRatio).not.toBe(darkRatio);
  });

  it("marks every displayed pairing as passing AA", () => {
    const { container } = renderPage();
    const expectedRows =
      contrastRows("light").length + contrastRows("dark").length;
    // 3 text × 9 surfaces + semantic pairs, per theme — 73 rows in total.
    expect(expectedRows).toBe(73);
    expect(container.querySelectorAll(".design-badge--fail")).toHaveLength(0);
    expect(container.querySelectorAll(".design-badge--pass")).toHaveLength(
      expectedRows,
    );
  });

  // Give each axe scan its own normal test deadline on the shared runner (#320).
  it("is accessible in the light theme", async () => {
    const { default: axe } = await import("axe-core");
    const { container } = renderPage();
    const light = await axe.run(container, {
      rules: { "color-contrast": { enabled: false } },
    });
    expect(light.violations).toEqual([]);
  });

  it("is accessible in the dark theme", async () => {
    const { default: axe } = await import("axe-core");
    const { container } = renderPage();

    // The real toggle drives `data-theme` on <html>, the same attribute the
    // app uses; jsdom paints nothing, so this pins the switch, not pixels.
    fireEvent.click(
      screen.getByRole("button", { name: /switch to dark theme/i }),
    );
    expect(document.documentElement).toHaveAttribute("data-theme", "dark");
    const dark = await axe.run(container, {
      rules: { "color-contrast": { enabled: false } },
    });
    expect(dark.violations).toEqual([]);
  });

  it("opens and closes the shared dialog", () => {
    renderPage();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Open dialog" }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(
      screen.getByRole("heading", { name: "Dialog title" }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Close dialog" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("closes the open dialog on Escape", () => {
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Open dialog" }));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("hands dropped files to its demo handler", () => {
    renderPage();
    const zone = screen
      .getByText(/JSON or JUnit XML/)
      .closest(".file-dropzone")!;

    fireEvent.drop(zone, {
      dataTransfer: transfer([new File(["bytes"], "results.json")]),
    });
    expect(screen.getByText(/1 file received/)).toBeInTheDocument();
  });

  it("makes no API or auth calls — it needs no session", () => {
    const source = readFileSync("src/app/DesignSystem.tsx", "utf8");
    expect(source).not.toMatch(/useAuth|apiFetch|fetch\(/);
    expect(source).not.toMatch(/from "\.\.\/api\/(client|configure)/);
  });
});
