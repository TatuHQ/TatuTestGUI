// Re-records e2e/fixtures.json from a live seeded deployment
// (#123, #243). Point it at an authenticated, seeded API and it walks the
// route set the Playwright suite's pages read: project documents, the case
// list's last-results report, the project's case and suite listings, run
// documents with the defect route of every recorded result, run/milestone/
// configuration documents and progress, a seeded case's history, and the
// reports in both scopes. A second milestone is derived locally so the
// milestone journey always has a pair to filter between.
//
//   TATU_E2E_BASE=http://localhost:3100 \
//   TATU_E2E_USER=admin TATU_E2E_PASSWORD=... \
//   node scripts/capture-e2e-fixtures.mjs

import { writeFileSync } from "node:fs";

const BASE = process.env.TATU_E2E_BASE ?? "http://localhost:3100";
const USER = process.env.TATU_E2E_USER ?? "admin";
const PASSWORD = process.env.TATU_E2E_PASSWORD ?? "demo-admin-password";

const session = await (
  await fetch(`${BASE}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ username: USER, password: PASSWORD }),
  })
).json();
const headers = { authorization: `Bearer ${session.accessToken}` };

const out = {};
async function get(path) {
  const res = await fetch(`${BASE}${path}`, { headers });
  let body = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  out[path] = { status: res.status, body };
  return body;
}

await get("/projects");
for (const pid of out["/projects"].body) {
  const doc = await get(`/projects/${pid}`);
  await get(`/reports/last-results?projectId=${pid}`);
  // The run detail reads the home project's linkable inventory on mount.
  await get(`/projects/${pid}/test_cases`);
  await get(`/projects/${pid}/test_suites`);
  for (const rid of await get(`/projects/${pid}/test_runs`)) {
    const run = await get(`/test_runs/${rid}`);
    // #460: defect links live on the defect route, re-read after every link.
    for (const result of run.body?.results ?? []) {
      await get(`/test_runs/${rid}/results/${result.testCaseId}/defects`);
    }
  }
  for (const mid of await get(`/projects/${pid}/milestones`)) {
    await get(`/milestones/${mid}`);
    await get(`/milestones/${mid}/progress`);
  }
  for (const cid of await get(`/projects/${pid}/configurations`)) {
    await get(`/configurations/${cid}`);
  }
  // The History tab of the first suite's first case, and a suite document
  // for the tree click.
  const firstCase = doc.testSuites?.find((s) => (s.testCases ?? []).length)
    ?.testCases?.[0];
  if (firstCase) {
    await get(`/test_cases/${firstCase.testCaseId}/history`);
  }
  if (doc.testSuites?.[0]) {
    await get(`/test_suites/${doc.testSuites[0].suiteId}`);
  }
  await get(`/reports/coverage?projectId=${pid}`);
  await get(`/reports/summary?projectId=${pid}`);
}
await get("/reports/coverage");
await get("/reports/summary");

// Journey 4 (#243) filters between two milestones. The seeded deployment
// carries one per project; derive the second locally so the suite always has
// a pair to filter, whatever the deployment happens to seed.
const milestoneKey = Object.keys(out).find((key) =>
  /^\/milestones\/[^/]+$/.test(key),
);
if (milestoneKey) {
  const base = out[milestoneKey].body;
  const derivedId = base.milestoneId.replace(/^v\d+\.\d+/, "v2.0");
  out[`/milestones/${derivedId}`] = {
    status: 200,
    body: {
      ...structuredClone(base),
      milestoneId: derivedId,
      name: "v2.0",
    },
  };
  const progressKey = `/milestones/${base.milestoneId}/progress`;
  if (out[progressKey]) {
    const progress = structuredClone(out[progressKey].body);
    progress.milestoneId = derivedId;
    progress.passed = Math.min(progress.totalCases, progress.passed + 1);
    progress.passPercentage = Math.round(
      (progress.passed / progress.totalCases) * 100,
    );
    out[`/milestones/${derivedId}/progress`] = { status: 200, body: progress };
  }
  for (const key of Object.keys(out)) {
    if (
      /^\/projects\/[^/]+\/milestones$/.test(key) &&
      Array.isArray(out[key].body) &&
      out[key].body.includes(base.milestoneId)
    ) {
      out[key].body = [...out[key].body, derivedId];
    }
  }
}

writeFileSync("e2e/fixtures.json", `${JSON.stringify(out, null, 1)}\n`);
console.log(`captured ${Object.keys(out).length} routes`);
