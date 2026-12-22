import { expect, it } from "vitest";
import { resumeKey, resumeCase } from "./ExecutionQueue.js";
it("restores a valid selection only for its own user, project and run", () => {
  const rows = [
    { testCaseId: "A", status: "Untested" },
    { testCaseId: "B", status: "Failed" },
  ];
  const key = resumeKey("sam", "p", "nightly")!;
  sessionStorage.setItem(key, "B");
  try {
    expect(resumeCase(key, rows)?.testCaseId).toBe("B");
    for (const other of [
      resumeKey("other", "p", "nightly"),
      resumeKey("sam", "q", "nightly"),
      resumeKey("sam", "p", "other"),
      null,
    ]) {
      expect(resumeCase(other, rows)?.testCaseId).toBe("A");
    }
    expect(resumeCase(key, rows.slice(0, 1))?.testCaseId).toBe("A");
    expect(resumeCase(null, rows.slice(1))?.testCaseId).toBe("B");
    expect(resumeCase(key, [])).toBeUndefined();
  } finally {
    sessionStorage.removeItem(key);
  }
});
