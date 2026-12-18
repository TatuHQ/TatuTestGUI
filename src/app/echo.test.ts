import { describe, expect, it } from "vitest";
import type {
  MessageResponse,
  TestCaseResult,
} from "../api/generated/index.js";
import { echoedDocument, echoedResult } from "./echo.js";

const result: TestCaseResult = {
  testCaseId: "case-1",
  status: "Passed",
  timestamp: "1757800000",
};

describe("echoedDocument", () => {
  it("returns the document when a document PUT carries one", () => {
    const document = {
      id: "case-1",
      version: 3,
      lastModified: "2026-09-17T10:00:00Z",
    };
    const response: MessageResponse = { message: "Resource updated", document };
    expect(echoedDocument(response)).toEqual(document);
  });

  it("returns null when the deployment predates the echo and carries no document", () => {
    const response: MessageResponse = { message: "Resource updated" };
    expect(echoedDocument(response)).toBeNull();
  });
});

describe("echoedResult", () => {
  it("returns the result when a record or replace carries one", () => {
    const response: MessageResponse = { message: "Result recorded", result };
    expect(echoedResult(response)).toEqual(result);
  });

  it("returns null when the response carries no result", () => {
    const response: MessageResponse = { message: "Resource updated" };
    expect(echoedResult(response)).toBeNull();
  });
});
