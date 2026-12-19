// Lighthouse + bundle-size budget gate (#245).
//
// Serves the production bundle in dist/ with a Node-built-ins static server,
// audits the rendered page with Lighthouse, and compares the JS/CSS transfer
// size and the Lighthouse scores against scripts/perf-budgets.json. Prints a
// human-readable delta table, writes the run's reports to perf-report/, and
// exits non-zero on a breach.
//
// Accessibility is measured and reported but never gated (org decision:
// accessibility is not a release gate — AGENTS.md and PR #258; the category
// carries "enforce": false in the budget file). Performance and
// best-practices are gated.
//
// Usage (after `npm run build`):
//   npm run perf            # or: node scripts/perf-budget.mjs
//
// Chrome is resolved from CHROME_PATH, then the usual system paths, then the
// local Playwright cache (dev machines). CI installs Debian's Chromium into
// the job container — see .forgejo/workflows/perf.yml.
//
// Env:
//   PERF_PORT          static server port (default 4173)
//   PERF_CHROME_PORT   Chrome debugging port (default 9222)
//   CHROME_PATH        explicit Chrome/Chromium binary

import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import {
  createReadStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, extname, join, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import lighthouse from "lighthouse";

const DIST = resolve("dist");
const BUDGETS_FILE = resolve("scripts", "perf-budgets.json");
const REPORT_DIR = resolve("perf-report");
const PORT = Number(process.env.PERF_PORT ?? 4173);
const CHROME_PORT = Number(process.env.PERF_CHROME_PORT ?? 9222);
const TARGET = `http://127.0.0.1:${PORT}/`;
const CATEGORIES = ["performance", "accessibility", "best-practices"];
const LIGHTHOUSE_TIMEOUT_MS = 180_000;

const TYPES = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

function fail(message) {
  console.error(`::error::${message}`);
  // Set the exit code and throw instead of `process.exit(1)`: the throw
  // unwinds through `main`'s `finally`, which tears down Chrome, the temp
  // profile and the static server before the process exits.
  process.exitCode = 1;
  throw new Error(message);
}

function kb(bytes) {
  return bytes / 1000;
}

function fmtKb(bytes) {
  return `${kb(bytes).toFixed(2)} kB`;
}

function loadBudgets() {
  if (!existsSync(BUDGETS_FILE)) {
    fail(`budget file missing: ${BUDGETS_FILE}`);
  }
  try {
    return JSON.parse(readFileSync(BUDGETS_FILE, "utf8"));
  } catch (err) {
    fail(`budget file is not valid JSON: ${err.message}`);
  }
}

// --- bundle measurement ----------------------------------------------------

function measureBundle() {
  const assets = join(DIST, "assets");
  if (!existsSync(assets)) {
    fail("dist/assets is missing — run `npm run build` first");
  }
  // The initial load pulls only the entry chunk(s) index.html references.
  // Code-split (lazy) chunks are fetched on demand, so they are not part of
  // the transfer a user pays on first paint and must not count against the
  // budget (#232).
  const html = readFileSync(join(DIST, "index.html"), "utf8");
  const referenced = new Set();
  for (const match of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
    const url = match[1];
    if (url.endsWith(".js") || url.endsWith(".css")) {
      referenced.add(basename(url));
    }
  }
  const files = [];
  const totals = { js: { raw: 0, gzip: 0 }, css: { raw: 0, gzip: 0 } };
  for (const name of readdirSync(assets).sort()) {
    if (!referenced.has(name)) continue;
    const file = join(assets, name);
    if (!statSync(file).isFile()) continue;
    const bucket = name.endsWith(".js")
      ? totals.js
      : name.endsWith(".css")
        ? totals.css
        : null;
    if (!bucket) continue;
    const body = readFileSync(file);
    bucket.raw += body.length;
    bucket.gzip += gzipSync(body, { level: 9 }).length;
    files.push({
      name,
      rawBytes: body.length,
      gzipBytes: gzipSync(body, { level: 9 }).length,
    });
  }
  return { files, totals };
}

// --- Chrome ----------------------------------------------------------------

const SYSTEM_CHROMES = [
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
];

function findChrome() {
  if (process.env.CHROME_PATH) {
    if (!existsSync(process.env.CHROME_PATH)) {
      fail(`CHROME_PATH does not exist: ${process.env.CHROME_PATH}`);
    }
    return process.env.CHROME_PATH;
  }
  for (const candidate of SYSTEM_CHROMES) {
    if (existsSync(candidate)) return candidate;
  }
  // Dev fallback: the Playwright browser cache on the machine (CI never
  // reaches this path — it installs Chromium with apt instead).
  const cache = join(homedir(), ".cache", "ms-playwright");
  if (existsSync(cache)) {
    const builds = readdirSync(cache)
      .filter((name) => /^chromium-\d+$/.test(name))
      .sort((a, b) => Number(b.split("-")[1]) - Number(a.split("-")[1]));
    for (const build of builds) {
      for (const dir of ["chrome-linux64", "chrome-linux"]) {
        const bin = join(cache, build, dir, "chrome");
        if (existsSync(bin)) return bin;
      }
    }
  }
  return null;
}

function chromeVersion(binary) {
  const result = spawnSync(binary, ["--version"], { encoding: "utf8" });
  return result.status === 0 ? result.stdout.trim() : "unknown";
}

function launchChrome(binary, userDataDir) {
  const stderr = [];
  const child = spawn(
    binary,
    [
      "--headless=new",
      `--remote-debugging-port=${CHROME_PORT}`,
      "--no-sandbox",
      "--disable-gpu",
      "--disable-dev-shm-usage",
      `--user-data-dir=${userDataDir}`,
      "--window-size=1600,900",
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "pipe"] },
  );
  child.stderr.on("data", (chunk) => {
    stderr.push(chunk.toString());
    if (stderr.join("").length > 8192) stderr.shift();
  });
  return { child, stderr };
}

async function waitForCdp() {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(
        `http://127.0.0.1:${CHROME_PORT}/json/version`,
      );
      if (response.ok) return;
    } catch {
      // not up yet
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error("Chrome did not expose its debugging endpoint within 30 s");
}

// --- static server ---------------------------------------------------------

function serveDist() {
  const server = createServer((req, res) => {
    const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
    if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
      // The perf harness has no API: answer fast and let the app render its
      // error state, which is what the audit measures.
      res.writeHead(404, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          error: { code: "not_found", message: "no API in the perf harness" },
        }),
      );
      return;
    }
    const pathname = decodeURIComponent(url.pathname);
    const candidate = join(DIST, pathname === "/" ? "index.html" : pathname);
    const file =
      existsSync(candidate) && statSync(candidate).isFile()
        ? candidate
        : join(DIST, "index.html"); // SPA fallback
    res.writeHead(200, {
      "content-type": TYPES[extname(file)] ?? "application/octet-stream",
      "cache-control": "no-store",
    });
    createReadStream(file).pipe(res);
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(PORT, "127.0.0.1", () => resolve(server));
  });
}

// --- main ------------------------------------------------------------------

async function main() {
  const budgets = loadBudgets();
  const bundle = measureBundle();
  const chromePath = findChrome();
  if (!chromePath) {
    fail(
      "no Chrome/Chromium found — set CHROME_PATH, or install one (CI: apt-get install chromium)",
    );
  }

  mkdirSync(REPORT_DIR, { recursive: true });
  const userDataDir = mkdtempSync(join(tmpdir(), "perf-chrome-"));
  let server;
  let chrome;
  const lines = [];
  const errors = [];

  try {
    server = await serveDist();
    chrome = launchChrome(chromePath, userDataDir);
    await waitForCdp();

    let timeoutHandle;
    const timeout = new Promise((_, reject) => {
      timeoutHandle = setTimeout(
        () =>
          reject(
            new Error(`Lighthouse timed out after ${LIGHTHOUSE_TIMEOUT_MS} ms`),
          ),
        LIGHTHOUSE_TIMEOUT_MS,
      );
    });
    let lhr;
    let report;
    try {
      ({ lhr, report } = await Promise.race([
        lighthouse(TARGET, {
          port: CHROME_PORT,
          output: ["json", "html"],
          onlyCategories: CATEGORIES,
        }),
        timeout,
      ]));
    } finally {
      clearTimeout(timeoutHandle);
    }

    writeFileSync(
      join(REPORT_DIR, "lighthouse.json"),
      `${JSON.stringify(lhr, null, 2)}\n`,
    );
    writeFileSync(join(REPORT_DIR, "lighthouse.html"), report[1]);
    writeFileSync(
      join(REPORT_DIR, "bundle-measurement.json"),
      `${JSON.stringify(
        {
          measuredAt: new Date().toISOString(),
          url: TARGET,
          totals: bundle.totals,
          files: bundle.files,
        },
        null,
        2,
      )}\n`,
    );

    lines.push("TatuTest GUI — performance budget gate (#245)");
    lines.push(`Chrome: ${chromeVersion(chromePath)} (${chromePath})`);
    lines.push(
      `Lighthouse: ${lhr.lighthouseVersion} (${budgets.budgets.lighthouse.preset})`,
    );
    lines.push(`Target: ${TARGET}`);
    lines.push("");

    // Bundle transfer size.
    lines.push("Bundle transfer size (dist/assets/*.js|*.css, gzip level 9):");
    lines.push("  metric     measured      budget      delta       verdict");
    const bundleChecks = [
      ["JS raw", bundle.totals.js.raw, budgets.budgets.bundle.js.rawKb],
      ["JS gzip", bundle.totals.js.gzip, budgets.budgets.bundle.js.gzipKb],
      ["CSS raw", bundle.totals.css.raw, budgets.budgets.bundle.css.rawKb],
      ["CSS gzip", bundle.totals.css.gzip, budgets.budgets.bundle.css.gzipKb],
    ];
    for (const [label, measuredBytes, budgetKb] of bundleChecks) {
      const measuredKb = kb(measuredBytes);
      const delta = measuredKb - budgetKb;
      const ok = delta <= 0;
      lines.push(
        `  ${label.padEnd(10)} ${fmtKb(measuredBytes).padEnd(12)} ${budgetKb.toFixed(2).padStart(9)} kB  ${delta >= 0 ? "+" : ""}${delta.toFixed(2).padStart(9)} kB   ${ok ? "OK" : "BREACH"}`,
      );
      if (!ok) {
        errors.push(
          `bundle budget breached: ${label} is ${measuredKb.toFixed(2)} kB, budget ${budgetKb.toFixed(2)} kB, over by ${delta.toFixed(2)} kB`,
        );
      }
    }
    lines.push("");

    // Lighthouse scores. Accessibility is reported but never gated.
    lines.push("Lighthouse scores (0-100):");
    lines.push("  category        measured  budget  delta  verdict");
    for (const category of CATEGORIES) {
      const entry = budgets.budgets.lighthouse[category];
      if (!entry) fail(`budget file has no lighthouse entry for ${category}`);
      const score = Math.round(lhr.categories[category].score * 100);
      const delta = score - entry.minScore;
      const gated = entry.enforce !== false;
      const ok = delta >= 0;
      const verdict = gated
        ? ok
          ? "OK (gated)"
          : "BREACH (gated)"
        : ok
          ? "OK (reported only — not a release gate)"
          : "below budget (reported only — not a release gate)";
      lines.push(
        `  ${category.padEnd(15)} ${String(score).padEnd(9)} ${String(entry.minScore).padEnd(7)} ${delta >= 0 ? "+" : ""}${delta}      ${verdict}`,
      );
      if (gated && !ok) {
        errors.push(
          `${category} score ${score} is below budget ${entry.minScore} (delta ${delta})`,
        );
      }
    }
    lines.push("");

    if (errors.length === 0) {
      lines.push("Verdict: PASS — all gated budgets hold.");
    } else {
      lines.push(`Verdict: FAIL — ${errors.length} gated budget(s) breached.`);
      for (const message of errors) {
        lines.push(`::error::${message}`);
      }
    }
    const output = lines.join("\n");
    console.log(output);
    writeFileSync(join(REPORT_DIR, "budget-summary.txt"), `${output}\n`);

    if (errors.length > 0) process.exitCode = 1;
  } catch (err) {
    fail(`performance budget run failed: ${err.message}`);
  } finally {
    if (chrome) {
      chrome.child.kill("SIGTERM");
      // Wait for Chrome to release its profile directory before deleting it;
      // deleting while it still writes races into ENOTEMPTY.
      await new Promise((done) => {
        const timer = setTimeout(done, 5_000);
        chrome.child.once("exit", () => {
          clearTimeout(timer);
          done();
        });
      });
      const tail = chrome.stderr.join("").trim();
      if (tail)
        console.error(`[chrome] ${tail.split("\n").slice(-3).join("\n")}`);
    }
    try {
      rmSync(userDataDir, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 300,
      });
    } catch {
      // A leftover temp profile dir is harmless; never fail the run over it.
    }
    if (server) server.close();
  }
}

main().catch(() => {
  // `fail` already set process.exitCode and printed `::error::`; the rejection
  // only needs to stop the event loop, not print an unhandled-rejection trace.
});
