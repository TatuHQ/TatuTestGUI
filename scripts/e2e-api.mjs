// The hermetic API behind the Playwright suite (#123, #243).
//
// It answers the routes the GUI reads on the pages the suite walks, from a
// fixture map recorded off a seeded live deployment
// (scripts/capture-e2e-fixtures.mjs), so the journeys exercise the real
// application shell against real-shaped data without a database, a network,
// or a second container in CI.
//
// Writes are answered with the API's message envelope. A few journeys need a
// write reflected in a later read, so the fixture API keeps a documented
// in-memory copy of exactly the resources those journeys touch:
//
//   - project documents (POST /projects/{id}/test_cases, PUT /test_cases/{id})
//   - run documents (POST /test_runs/{id}/results,
//     POST /test_runs/{id}/import/junit)
//   - defect links (GET/POST/DELETE /test_runs/{id}/results/{case}/defects)
//
// The stores are cloned from the fixtures at boot and live for the server
// session. `POST /__e2e/reset` re-clones them, scoped per project or run, so
// a journey starts from the recorded state on every repeat run. Journeys only
// reset the resources they exclusively mutate, which keeps parallel workers
// from wiping each other's state. Two deliberate fixture-API deviations keep
// repeat runs deterministic: creating a case whose id already exists replaces
// it in place, and linking a defect id the result already links answers
// success with the existing link instead of the live API's 409.

import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PORT = Number(process.env.E2E_API_PORT ?? 4174);
const fixtures = JSON.parse(
  readFileSync(
    fileURLToPath(new URL("../e2e/fixtures.json", import.meta.url)),
    "utf8",
  ),
);

const SESSION = {
  accessToken: "e2e-access-token",
  refreshToken: "e2e-refresh-token",
  tokenType: "Bearer",
  expiresIn: 3600,
};

// ---------------------------------------------------------------------------
// Mutable stores, cloned from the recorded fixtures.
// ---------------------------------------------------------------------------

const PROJECT_IDS = ["checkout.json", "payments.json"];
const RUN_IDS = ["nightly.json", "nightly-import.json"];

let projectDocs = {};
let runDocs = {};
let defectStore = {};

function cloneFixture(key) {
  return structuredClone(fixtures[key].body);
}

function seedProjectDocs() {
  projectDocs = Object.fromEntries(
    PROJECT_IDS.map((id) => [id, cloneFixture(`/projects/${id}`)]),
  );
}

function seedRunDocs() {
  runDocs = Object.fromEntries(
    RUN_IDS.map((id) => [id, cloneFixture(`/test_runs/${id}`)]),
  );
}

function seedDefectStoreFor(run) {
  // #460: the run document no longer carries defect links, but the recorded
  // nightly fixture still has them inline on the TC-LOGIN-2 result — the seed
  // for the defect route the run detail re-reads after every link. Scoped to
  // one run so resetting a run rebuilds only that run's key and never wipes
  // another run's store (which parallel workers may be mid-journey on).
  const legacy = (runDocs[run].results ?? []).find(
    (result) => result.testCaseId === "TC-LOGIN-2",
  );
  defectStore[`${run}/TC-LOGIN-2`] = structuredClone(legacy?.defectLinks ?? []);
}

seedProjectDocs();
seedRunDocs();
seedDefectStoreFor("nightly.json");

function resetScope({ project, run }) {
  if (project !== undefined) {
    if (!PROJECT_IDS.includes(project)) return `unknown project ${project}`;
    projectDocs[project] = cloneFixture(`/projects/${project}`);
  }
  if (run !== undefined) {
    if (!RUN_IDS.includes(run)) return `unknown run ${run}`;
    runDocs[run] = cloneFixture(`/test_runs/${run}`);
    for (const key of Object.keys(defectStore)) {
      if (key.startsWith(`${run}/`)) delete defectStore[key];
    }
    seedDefectStoreFor(run);
  }
  return null;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function json(res, status, body) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

function notFound(res, path) {
  json(res, 404, {
    error: { code: "not_found", message: `no fixture for ${path}` },
  });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function findCase(caseId) {
  for (const doc of Object.values(projectDocs)) {
    const found = (doc.testCases ?? []).find(
      (testCase) => testCase.testCaseId === caseId,
    );
    if (found) return found;
  }
  return undefined;
}

/** The JUnit `<testcase>` names and outcomes of a report body, in order. */
function parseJUnit(xml) {
  const entries = [];
  const pattern =
    /<testcase\b([^>]*?)(\/>)|<testcase\b([^>]*)>([\s\S]*?)<\/testcase>/g;
  let match;
  while ((match = pattern.exec(xml)) !== null) {
    const attrs = match[1] ?? match[3] ?? "";
    const inner = match[4] ?? "";
    const name = /(?:^|\s)name="([^"]*)"/.exec(attrs)?.[1] ?? "";
    const status = inner.includes("<failure")
      ? "Failed"
      : inner.includes("<skipped")
        ? "Blocked"
        : inner.includes("<error")
          ? "Failed"
          : "Passed";
    entries.push({ name, status });
  }
  return entries;
}

// ---------------------------------------------------------------------------
// Server
// ---------------------------------------------------------------------------

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const path = decodeURIComponent(url.pathname);
  const full = url.search ? `${path}${url.search}` : path;

  if (path === "/auth/login" && req.method === "POST") {
    return json(res, 200, SESSION);
  }
  if (path === "/auth/me" && req.method === "GET") {
    // The account the shell names in the top bar and the admin gate consult
    // for the New-project control (#160). The e2e admin sees everything.
    return json(res, 200, {
      id: "e2e-admin",
      username: "admin",
      systemAdmin: true,
      roles: {},
    });
  }
  if (path === "/auth/refresh" && req.method === "POST") {
    return json(res, 200, SESSION);
  }
  if (path === "/auth/logout" && req.method === "POST") {
    return json(res, 200, { message: "Signed out" });
  }
  if (path === "/diagnostics" && req.method === "GET") {
    // #236's storage probe: the shell polls it for system admins, so every
    // journey that mounts the shell would 404 here without a fixture. A
    // healthy store — the same deterministic payload the unit specs record.
    return json(res, 200, {
      storage: "filesystem",
      ready: true,
      exists: true,
      writable: true,
      lockable: true,
      lockHeld: false,
      lastWriteUnix: 1700000000,
    });
  }

  // Suite plumbing: re-clone the mutable stores so a journey starts from the
  // recorded state on every repeat run. Scoped per project or run.
  if (path === "/__e2e/reset" && req.method === "POST") {
    const scope = JSON.parse((await readBody(req)) || "{}");
    const problem = resetScope(scope);
    if (problem) {
      return json(res, 400, {
        error: { code: "invalid_request", message: problem },
      });
    }
    return json(res, 200, { message: "Fixture stores reset" });
  }

  // GET routes served from the mutable stores first, so a journey's write is
  // what a later read answers with.
  if (req.method === "GET") {
    const projectMatch = /^\/projects\/([^/]+)$/.exec(path);
    if (projectMatch && projectDocs[projectMatch[1]]) {
      return json(res, 200, projectDocs[projectMatch[1]]);
    }
    const casesMatch = /^\/projects\/([^/]+)\/test_cases$/.exec(path);
    if (casesMatch && projectDocs[casesMatch[1]]) {
      return json(
        res,
        200,
        (projectDocs[casesMatch[1]].testCases ?? []).map(
          (testCase) => testCase.testCaseId,
        ),
      );
    }
    const suitesMatch = /^\/projects\/([^/]+)\/test_suites$/.exec(path);
    if (suitesMatch && projectDocs[suitesMatch[1]]) {
      return json(
        res,
        200,
        (projectDocs[suitesMatch[1]].testSuites ?? []).map(
          (suite) => suite.suiteId,
        ),
      );
    }
    const runMatch = /^\/test_runs\/([^/]+)$/.exec(path);
    if (runMatch && runDocs[runMatch[1]]) {
      return json(res, 200, runDocs[runMatch[1]]);
    }
    const defectsMatch =
      /^\/test_runs\/([^/]+)\/results\/([^/]+)\/defects$/.exec(path);
    if (defectsMatch && runDocs[defectsMatch[1]]) {
      return json(res, 200, {
        defects: defectStore[`${defectsMatch[1]}/${defectsMatch[2]}`] ?? [],
      });
    }
    if (fixtures[full]) {
      const entry = fixtures[full];
      return json(res, entry.status, entry.body);
    }
    // A GET with no fixture is a 404 envelope, exactly as the API answers one.
    return notFound(res, full);
  }

  // POST /projects/{id}/test_cases — journey 1. The created case joins the
  // project document, so the list and the detail panel read it back.
  if (path.match(/^\/projects\/[^/]+\/test_cases$/) && req.method === "POST") {
    const projectId = /^\/projects\/([^/]+)/.exec(path)[1];
    const doc = projectDocs[projectId];
    if (!doc) return notFound(res, full);
    const body = JSON.parse((await readBody(req)) || "{}");
    if (body.allocateId === true && body.testCaseId === undefined) {
      // Deterministic for fixtures. Production allocates under lock.
      const taken = new Set(
        (doc.testCases ?? []).map((item) => item.testCaseId),
      );
      let index = 1;
      do {
        body.testCaseId = `TC-${String(index++).padStart(16, "0")}`;
      } while (taken.has(body.testCaseId));
    }
    if (
      typeof body.testCaseId !== "string" ||
      body.testCaseId.length === 0 ||
      typeof body.title !== "string" ||
      typeof body.expectedResult !== "string"
    ) {
      return json(res, 400, {
        error: {
          code: "invalid_request",
          message: "testCaseId, title and expectedResult are required",
        },
      });
    }
    const existing = (doc.testCases ?? []).find(
      (testCase) => testCase.testCaseId === body.testCaseId,
    );
    if (existing) {
      // Fixture-API deviation: repeat runs re-create in place instead of
      // stacking duplicates.
      Object.assign(existing, {
        title: body.title,
        expectedResult: body.expectedResult,
        ...(body.description !== undefined
          ? { description: body.description }
          : {}),
        ...(body.steps !== undefined ? { steps: body.steps } : { steps: [] }),
      });
      return json(res, 201, {
        message: `Case ${body.testCaseId} created`,
        id: body.testCaseId,
      });
    }
    const created = {
      testCaseId: body.testCaseId,
      title: body.title,
      expectedResult: body.expectedResult,
      ...(body.description !== undefined
        ? { description: body.description }
        : {}),
      ...(body.preconditions !== undefined
        ? { preconditions: body.preconditions }
        : {}),
      ...(body.priority !== undefined ? { priority: body.priority } : {}),
      ...(body.severity !== undefined ? { severity: body.severity } : {}),
      ...(body.tags !== undefined ? { tags: body.tags } : {}),
      steps: [],
    };
    doc.testCases = [...(doc.testCases ?? []), created];
    return json(res, 201, {
      message: `Case ${body.testCaseId} created`,
      id: body.testCaseId,
    });
  }

  // PUT /test_cases/{id} — journey 1's steps (and any field edit). The whole
  // request body is merged onto the case; `document` echoes it back so the
  // detail panel paints the update without a re-read.
  const caseMatch = /^\/test_cases\/([^/]+)$/.exec(path);
  if (caseMatch && req.method === "PUT") {
    const caseId = caseMatch[1];
    const found = findCase(caseId);
    if (!found) return notFound(res, full);
    const body = JSON.parse((await readBody(req)) || "{}");
    for (const field of [
      "title",
      "expectedResult",
      "description",
      "preconditions",
      "priority",
      "severity",
      "tags",
      "steps",
    ]) {
      if (body[field] !== undefined) found[field] = body[field];
    }
    if (typeof found.version === "number") found.version += 1;
    return json(res, 200, {
      message: `Case ${caseId} updated`,
      document: structuredClone(found),
    });
  }

  // POST /test_runs/{id}/results — journey 2. The record route replaces the
  // result for the case; `result` echoes it back so the row paints in place.
  const resultMatch = /^\/test_runs\/([^/]+)\/results$/.exec(path);
  if (resultMatch && req.method === "POST") {
    const runId = resultMatch[1];
    const run = runDocs[runId];
    if (!run) return notFound(res, full);
    const body = JSON.parse((await readBody(req)) || "{}");
    if (
      typeof body.testCaseId !== "string" ||
      typeof body.status !== "string"
    ) {
      return json(res, 400, {
        error: {
          code: "invalid_request",
          message: "testCaseId and status are required",
        },
      });
    }
    const stored = {
      testCaseId: body.testCaseId,
      status: body.status,
      ...(body.notes !== undefined ? { notes: body.notes } : {}),
      ...(body.durationMs !== undefined ? { durationMs: body.durationMs } : {}),
      timestamp:
        body.timestamp ??
        run.results?.find((result) => result.testCaseId === body.testCaseId)
          ?.timestamp ??
        String(Math.floor(Date.now() / 1000)),
    };
    run.results = (run.results ?? []).filter(
      (result) => result.testCaseId !== body.testCaseId,
    );
    run.results.push(stored);
    return json(res, 200, {
      message: `Recorded ${body.status} for ${body.testCaseId}`,
      result: structuredClone(stored),
    });
  }

  // Defect routes on a run result — journey 2. The store seeds from the
  // recorded fixture's inline links; a link re-posted with an id the result
  // already carries answers success with the existing link (fixture-API
  // deviation, see the header) so repeat runs stay deterministic.
  const defectRoute =
    /^\/test_runs\/([^/]+)\/results\/([^/]+)\/defects(?:\/([^/]+))?$/.exec(
      path,
    );
  if (defectRoute && runDocs[defectRoute[1]]) {
    const [, runId, caseId, linkId] = defectRoute;
    const storeKey = `${runId}/${caseId}`;
    const links = (defectStore[storeKey] ??= []);

    if (req.method === "POST") {
      const body = JSON.parse((await readBody(req)) || "{}");
      if (
        typeof body.trackerType !== "string" ||
        typeof body.defectId !== "string" ||
        typeof body.defectUrl !== "string"
      ) {
        return json(res, 400, {
          error: {
            code: "invalid_request",
            message: "trackerType, defectId and defectUrl are required",
          },
        });
      }
      const duplicate = links.find((link) => link.defectId === body.defectId);
      if (duplicate) {
        return json(res, 201, {
          message: `Defect ${body.defectId} already linked`,
          id: duplicate.linkId,
        });
      }
      const link = {
        defectId: body.defectId,
        defectUrl: body.defectUrl,
        linkId: `link-${Date.now()}`,
        linkedAt: String(Math.floor(Date.now() / 1000)),
        status: "Open",
        trackerType: body.trackerType,
      };
      links.push(link);
      return json(res, 201, {
        message: `Defect ${body.defectId} linked`,
        id: link.linkId,
      });
    }
    if (req.method === "DELETE" && linkId) {
      const index = links.findIndex((link) => link.linkId === linkId);
      if (index === -1) return notFound(res, full);
      const [removed] = links.splice(index, 1);
      return json(res, 200, { message: `Defect ${removed.defectId} unlinked` });
    }
  }

  // POST /test_runs/{id}/import/junit — journey 3. The body is the raw report;
  // each `<testcase name="…">` is the case identifier. A name the run already
  // recorded is a duplicate; an unknown name joins the run as a new case with
  // its result written. The summary is the ImportSummary the API answers.
  const importMatch = /^\/test_runs\/([^/]+)\/import\/junit$/.exec(path);
  if (importMatch && req.method === "POST") {
    const runId = importMatch[1];
    const run = runDocs[runId];
    if (!run) return notFound(res, full);
    const xml = await readBody(req);
    const summary = {
      passed: 0,
      failed: 0,
      blocked: 0,
    };
    let imported = 0;
    let duplicates = 0;
    let errors = 0;
    for (const entry of parseJUnit(xml)) {
      if (entry.name.length === 0) {
        errors += 1;
        continue;
      }
      const already = (run.results ?? []).some(
        (result) => result.testCaseId === entry.name,
      );
      if (already) {
        duplicates += 1;
        continue;
      }
      run.results = [
        ...(run.results ?? []),
        {
          testCaseId: entry.name,
          status: entry.status,
          timestamp: String(Math.floor(Date.now() / 1000)),
        },
      ];
      if (
        !(run.testCases ?? []).some(
          (testCase) => testCase.testCaseId === entry.name,
        )
      ) {
        run.testCases = [...(run.testCases ?? []), { testCaseId: entry.name }];
      }
      imported += 1;
      summary[entry.status.toLowerCase()] += 1;
    }
    return json(res, 200, {
      imported,
      skipped: duplicates + errors,
      errors,
      duplicates,
      summary,
    });
  }

  // Any other write: the API's message envelope. Nothing persists.
  return json(res, req.method === "POST" ? 201 : 200, {
    message: "Resource updated",
    id: "e2e-stub",
  });
});

server.listen(PORT, () => {
  console.log(`e2e fixture API on http://localhost:${PORT}`);
});
