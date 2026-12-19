import { useState } from "react";
import type { MilestoneProgress } from "../api/generated/index.js";
import { Button } from "../components/Button.js";
import { FolderIcon } from "../components/Icon.js";
import {
  EmptyState,
  ErrorState,
  LoadingSkeleton,
} from "../components/StateViews.js";
import { FileDropZone } from "../components/FileDropZone.js";
import { ProgressBar } from "../components/ProgressBar.js";
import stylesCss from "../styles.css?raw";
import { Dialog } from "./Dialog.js";
import { ThemeToggle } from "./ThemeToggle.js";
import { AA_TEXT_RATIO, contrastRatio, meetsAaText } from "./contrast.js";

/**
 * The design-system reference page (#232), mounted at `/design` above the
 * auth gate: it renders the live token layer and every shared component
 * state without a session, so a reviewer can check the design system without
 * signing in.
 *
 * There is exactly one token source — `src/styles.css` — and this page reads
 * it at runtime: the `:root` and dark blocks are parsed out of the raw CSS
 * with the same regexes `styles.test.ts` uses, the ratio math comes from
 * `contrast.ts` (the test suite's own copies), and every swatch background
 * is a value parsed at runtime. Nothing here is hard-coded, so the page can
 * never drift from the stylesheet it documents.
 *
 * The components are the real ones, painted by the shipped stylesheet in the
 * active theme — the header's ThemeToggle drives the same `data-theme` the
 * app uses, dark overrides (like the danger button's deepened fill) included.
 */

/* ------------------------------------------------------------------ */
/* Token parsing — the same regexes styles.test.ts applies             */
/* ------------------------------------------------------------------ */

function parseTokenBlock(block: string): Map<string, string> {
  const tokens = new Map<string, string>();
  for (const match of block.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    tokens.set(match[1]!, match[2]!.trim());
  }
  return tokens;
}

const ROOT_BLOCK = stylesCss.match(/:root\s*\{[^}]+\}/s)?.[0] ?? "";
const DARK_BLOCK =
  stylesCss.match(/:root\[data-theme="dark"\]\s*\{[^}]+\}/s)?.[0] ?? "";

const LIGHT_TOKENS = parseTokenBlock(ROOT_BLOCK);
const DARK_TOKENS = new Map(LIGHT_TOKENS);
for (const [name, value] of parseTokenBlock(DARK_BLOCK)) {
  DARK_TOKENS.set(name, value);
}

interface TokenGroup {
  title: string;
  matches: (name: string) => boolean;
}

const LAYOUT_TOKEN_NAMES = new Set([
  "--topbar-height",
  "--navrail-width",
  "--leftpane-width",
  "--rightpane-width",
]);

const TOKEN_GROUPS: TokenGroup[] = [
  { title: "Colour", matches: (n) => n.startsWith("--color-") },
  { title: "Spacing", matches: (n) => n.startsWith("--space-") },
  {
    title: "Typography",
    matches: (n) => n.startsWith("--font-") || n.startsWith("--line-height-"),
  },
  { title: "Radius", matches: (n) => n.startsWith("--radius-") },
  { title: "Shadow", matches: (n) => n.startsWith("--shadow-") },
  { title: "Layout", matches: (n) => LAYOUT_TOKEN_NAMES.has(n) },
  { title: "Transitions", matches: (n) => n.startsWith("--transition-") },
];

/* ------------------------------------------------------------------ */
/* Contrast pairings — mirrors the tables styles.test.ts enforces      */
/* ------------------------------------------------------------------ */

export const CONTRAST_TEXT_TOKENS = [
  "--color-text",
  "--color-text-secondary",
  "--color-text-muted",
];

export const CONTRAST_SURFACE_TOKENS = [
  "--color-bg",
  "--color-surface",
  "--color-surface-hover",
  "--color-surface-active",
  "--color-primary-light",
  "--color-success-light",
  "--color-danger-light",
  "--color-warning-light",
  "--color-info-light",
];

/** The semantic badge and control pairings, light theme (styles.test.ts). */
export const SEMANTIC_PAIRS_LIGHT: [string, string][] = [
  ["--color-text-success", "--color-success-light"],
  ["--color-text-danger", "--color-danger-light"],
  ["--color-text-warning", "--color-warning-light"],
  ["--color-text-info", "--color-info-light"],
  // error copy outside a tinted notice sits on plain surfaces
  ["--color-text-danger", "--color-surface"],
  ["--color-text-warning", "--color-surface"],
  ["--color-text-info", "--color-surface"],
  // buttons and chips: the inverted and the tinted pairs
  ["--color-primary-text", "--color-primary"],
  ["--color-primary", "--color-surface"],
  ["--color-primary-hover", "--color-primary-light"],
];

/** The same pairings, dark theme (no `--color-primary` on `--color-surface`:
 *  the dark table in styles.test.ts leaves that pair out). */
export const SEMANTIC_PAIRS_DARK: [string, string][] = [
  ["--color-text-success", "--color-success-light"],
  ["--color-text-danger", "--color-danger-light"],
  ["--color-text-warning", "--color-warning-light"],
  ["--color-text-info", "--color-info-light"],
  ["--color-text-danger", "--color-surface"],
  ["--color-text-warning", "--color-surface"],
  ["--color-text-info", "--color-surface"],
  ["--color-primary-text", "--color-primary"],
  ["--color-primary-hover", "--color-primary-light"],
];

export function contrastRows(
  theme: "light" | "dark",
): { fg: string; bg: string }[] {
  const rows: { fg: string; bg: string }[] = [];
  for (const text of CONTRAST_TEXT_TOKENS) {
    for (const surface of CONTRAST_SURFACE_TOKENS) {
      rows.push({ fg: text, bg: surface });
    }
  }
  const semantic =
    theme === "light" ? SEMANTIC_PAIRS_LIGHT : SEMANTIC_PAIRS_DARK;
  for (const [fg, bg] of semantic) {
    rows.push({ fg, bg });
  }
  return rows;
}

/* ------------------------------------------------------------------ */
/* Small presentational pieces                                         */
/* ------------------------------------------------------------------ */

function Swatch({ value }: { value: string | undefined }) {
  if (value === undefined) return null;
  // The background is the parsed stylesheet value — never a hard-coded hex.
  return (
    <span
      className="design-swatch"
      style={{ background: value }}
      aria-hidden="true"
    />
  );
}

function TokenGroupCard({ group }: { group: TokenGroup }) {
  const names = [...LIGHT_TOKENS.keys()].filter(group.matches);
  return (
    <div className="design-card">
      <h3 className="design-card__label">{group.title}</h3>
      <table className="design-table">
        <thead>
          <tr>
            <th scope="col">Token</th>
            <th scope="col">Light</th>
            <th scope="col">Dark</th>
          </tr>
        </thead>
        <tbody>
          {names.map((name) => (
            <tr key={name}>
              <td>
                <code>{name}</code>
              </td>
              <td>
                <Swatch value={LIGHT_TOKENS.get(name)} />
                <code>{LIGHT_TOKENS.get(name)}</code>
              </td>
              <td>
                <Swatch value={DARK_TOKENS.get(name)} />
                <code>{DARK_TOKENS.get(name)}</code>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ContrastPanel({ theme }: { theme: "light" | "dark" }) {
  const tokens = theme === "light" ? LIGHT_TOKENS : DARK_TOKENS;
  return (
    <div className="design-card">
      <h3 className="design-card__label">
        {theme === "light" ? "Light theme" : "Dark theme"}
      </h3>
      <table className="design-table">
        <thead>
          <tr>
            <th scope="col">Pairing</th>
            <th scope="col">Ratio</th>
            <th scope="col">WCAG AA ({AA_TEXT_RATIO}:1, ordinary text)</th>
          </tr>
        </thead>
        <tbody>
          {contrastRows(theme).map(({ fg, bg }) => {
            const fgValue = tokens.get(fg);
            const bgValue = tokens.get(bg);
            const ratio =
              fgValue !== undefined && bgValue !== undefined
                ? contrastRatio(fgValue, bgValue)
                : 0;
            const passes = meetsAaText(ratio);
            return (
              <tr key={`${fg}|${bg}`}>
                <td>
                  <Swatch value={fgValue} />
                  <code>{fg}</code>
                  {" on "}
                  <Swatch value={bgValue} />
                  <code>{bg}</code>
                </td>
                <td>{ratio.toFixed(2)}:1</td>
                <td>
                  <span
                    className={
                      passes
                        ? "design-badge design-badge--pass"
                        : "design-badge design-badge--fail"
                    }
                  >
                    {passes ? "Pass" : "Fail"}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* The page                                                            */
/* ------------------------------------------------------------------ */

/** Two demo progress payloads: a mixed run and a nearly finished one. */
const MIXED_PROGRESS: MilestoneProgress = {
  milestoneId: "demo-mixed",
  totalCases: 64,
  passed: 42,
  failed: 7,
  blocked: 3,
  untested: 10,
  retest: 2,
  passPercentage: 65.625,
};

const NEARLY_DONE_PROGRESS: MilestoneProgress = {
  milestoneId: "demo-done",
  totalCases: 125,
  passed: 120,
  failed: 2,
  blocked: 1,
  untested: 1,
  retest: 1,
  passPercentage: 96,
};

export function DesignSystem() {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [droppedFiles, setDroppedFiles] = useState<number | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  return (
    <div className="design-page">
      <header className="design-header">
        <div>
          <h1 className="design-title">Design system</h1>
          <p className="design-subtitle">
            The live token layer and every shared component state, rendered from
            the real stylesheet. This page reads <code>src/styles.css</code> at
            runtime — there is no second token source — and it needs no session,
            so it sits above the auth gate.
          </p>
        </div>
        <ThemeToggle />
      </header>

      <section className="design-section" aria-labelledby="design-tokens">
        <h2 id="design-tokens" className="design-section__title">
          Tokens
        </h2>
        <p className="design-section__note">
          Every token the stylesheet declares, grouped by family, with both
          themes side by side. Swatch backgrounds are the parsed values; the
          dark column shows the dark block's overrides merged over the light
          defaults.
        </p>
        {TOKEN_GROUPS.map((group) => (
          <TokenGroupCard key={group.title} group={group} />
        ))}
      </section>

      <section className="design-section" aria-labelledby="design-contrast">
        <h2 id="design-contrast" className="design-section__title">
          Contrast
        </h2>
        <p className="design-section__note">
          The pairings <code>src/styles.test.ts</code> enforces, with the same
          ratio math: every text token on every surface it is drawn on, plus the
          semantic badge and control pairings. Each row states its ratio and its
          pass/fail verdict against the {AA_TEXT_RATIO}:1 ordinary-text bar
          (WCAG 2.1 SC 1.4.3).
        </p>
        <div className="design-columns">
          <ContrastPanel theme="light" />
          <ContrastPanel theme="dark" />
        </div>
      </section>

      <section className="design-section" aria-labelledby="design-components">
        <h2 id="design-components" className="design-section__title">
          Components
        </h2>
        <p className="design-section__note">
          The real components, painted by the shipped stylesheet in the active
          theme — the toggle above switches it, dark overrides included.
        </p>

        <div className="design-card">
          <h3 className="design-card__label">Buttons</h3>
          <div className="design-component-row">
            <Button variant="primary">Primary</Button>
            <Button variant="secondary">Secondary</Button>
            <Button variant="ghost">Ghost</Button>
            <Button variant="danger">Danger</Button>
            <Button variant="primary" disabled>
              Disabled
            </Button>
            <Button variant="primary" size="sm">
              Small
            </Button>
          </div>
        </div>

        <div className="design-card">
          <h3 className="design-card__label">State views</h3>
          <EmptyState
            icon={<FolderIcon />}
            message="Nothing here yet."
            action={<Button variant="ghost">Refresh</Button>}
          />
          <LoadingSkeleton rows={3} columns={4} />
          <ErrorState
            code="ERR_DEMO"
            message="The request failed."
            onRetry={() => setRetryCount((count) => count + 1)}
          />
          {retryCount > 0 && (
            <p className="design-section__note">
              Retry pressed {retryCount} time{retryCount === 1 ? "" : "s"} — the
              demo has no API behind it, so this only counts presses.
            </p>
          )}
        </div>

        <div className="design-card">
          <h3 className="design-card__label">Dialog</h3>
          <Button variant="primary" onClick={() => setDialogOpen(true)}>
            Open dialog
          </Button>
          <p className="design-section__note">
            The real modal: portalled, labelled by its title, traps Tab, closes
            on Escape, restores focus to the opener.
          </p>
          {dialogOpen && (
            <Dialog title="Dialog title" onClose={() => setDialogOpen(false)}>
              <p>
                This is the shared Dialog component, open, over the page. Escape
                or the button below closes it.
              </p>
              <Button variant="ghost" onClick={() => setDialogOpen(false)}>
                Close dialog
              </Button>
            </Dialog>
          )}
        </div>

        <div className="design-card">
          <h3 className="design-card__label">File drop zone</h3>
          <FileDropZone
            hint="JSON or JUnit XML — the formats the importer accepts."
            onFiles={(files) => setDroppedFiles(files.length)}
          >
            <Button variant="secondary">Choose files…</Button>
          </FileDropZone>
          {droppedFiles !== null && (
            <p className="design-section__note">
              {droppedFiles} file{droppedFiles === 1 ? "" : "s"} received — the
              importer would post them.
            </p>
          )}
          <FileDropZone
            disabled
            // Disabled zones refuse drops, so this handler never runs; it is
            // here only because the component requires one.
            onFiles={() => {}}
            hint="A locked section refuses drops exactly as it disables its picker."
          >
            <Button variant="secondary" disabled>
              Choose files…
            </Button>
          </FileDropZone>
        </div>

        <div className="design-card">
          <h3 className="design-card__label">Progress bar</h3>
          <ProgressBar progress={MIXED_PROGRESS} withCounts />
          <ProgressBar progress={NEARLY_DONE_PROGRESS} />
        </div>
      </section>
    </div>
  );
}
