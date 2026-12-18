import { describe, expect, it } from "vitest";
import spec from "../../api/openapi.json";
import { readApiError } from "./errors.js";

describe("readApiError", () => {
  it("reads code and message from the error envelope", () => {
    expect(
      readApiError(
        { body: { error: { code: "validation_error", message: "Name is required" } } },
        "fallback",
      ),
    ).toEqual({ code: "validation_error", message: "Name is required" });
  });

  it("falls back to a null code when the envelope has a message only", () => {
    expect(
      readApiError({ body: { error: { message: "Boom" } } }, "fallback"),
    ).toEqual({ code: null, message: "Boom" });
  });

  it("ignores an empty message string and returns the fallback", () => {
    expect(
      readApiError({ body: { error: { message: "" } } }, "fallback"),
    ).toEqual({ code: null, message: "fallback" });
  });

  it("ignores a non-string message and returns the fallback", () => {
    expect(
      readApiError({ body: { error: { message: 42 } } }, "fallback"),
    ).toEqual({ code: null, message: "fallback" });
  });

  it("uses a plain-text body as the message", () => {
    expect(
      readApiError({ body: "Request Entity Too Large" }, "fallback"),
    ).toEqual({ code: null, message: "Request Entity Too Large" });
  });

  it("ignores a whitespace-only plain-text body and returns the fallback", () => {
    expect(readApiError({ body: "   " }, "fallback")).toEqual({
      code: null,
      message: "fallback",
    });
  });

  it("returns the fallback when the error itself is null", () => {
    expect(readApiError(null, "fallback")).toEqual({
      code: null,
      message: "fallback",
    });
  });

  it("returns the fallback when the error carries no body", () => {
    expect(readApiError({}, "fallback")).toEqual({
      code: null,
      message: "fallback",
    });
  });

  it("returns the fallback when the body object has no error key", () => {
    expect(readApiError({ body: {} }, "fallback")).toEqual({
      code: null,
      message: "fallback",
    });
  });
});

/**
 * The documented error codes from the pinned OpenAPI `Error` schema
 * (`api/openapi.json`), each at the HTTP status it is conventionally returned
 * with. The spec references the generic `Error` schema, so it does not pin one
 * code to one status per endpoint; the status below is the conventional one.
 * This table drives the contract test: every documented code must be exercised.
 */
const DOCUMENTED_ERRORS: ReadonlyArray<{
  status: number;
  code: string;
  message: string;
}> = [
  { status: 400, code: "invalid_id", message: "No such project" },
  { status: 400, code: "invalid_request", message: "Body is not valid JSON" },
  { status: 400, code: "invalid_status", message: "Unknown status value" },
  { status: 400, code: "invalid_multipart", message: "Malformed multipart body" },
  { status: 400, code: "missing_file", message: "No file part in the request" },
  { status: 401, code: "missing_token", message: "Authorization header missing" },
  { status: 401, code: "invalid_token", message: "Access token is not valid" },
  { status: 401, code: "token_expired", message: "Token expired" },
  { status: 401, code: "invalid_credentials", message: "Wrong username or password" },
  { status: 401, code: "invalid_refresh_token", message: "Refresh token is not valid" },
  { status: 403, code: "forbidden", message: "Not allowed to act on this resource" },
  { status: 404, code: "not_found", message: "Resource does not exist" },
  { status: 409, code: "conflict", message: "Resource already exists" },
  { status: 412, code: "lock_timeout", message: "Could not acquire the lock" },
  { status: 503, code: "storage_error", message: "Storage backend failed" },
  { status: 503, code: "not_ready", message: "API is not ready yet" },
  { status: 503, code: "service_unavailable", message: "Service unavailable" },
  { status: 504, code: "request_timeout", message: "Upstream timed out" },
];

describe("error envelope contract", () => {
  it.each(DOCUMENTED_ERRORS)(
    "reads $code at HTTP $status",
    ({ status, code, message }) => {
      const info = readApiError(
        { body: { error: { code, message } }, status },
        "fallback",
      );
      expect(info).toEqual({ code, message });
    },
  );

  it("covers every documented error code", () => {
    // Derived from the pinned spec (api/openapi.json, the source of truth), so
    // this fails if the API adds or removes a documented `Error.code` and the
    // table above has not been updated — contract drift surfaces as a failure.
    const documented =
      spec.components.schemas.Error.properties.error.properties.code.enum;
    const covered = [...new Set(DOCUMENTED_ERRORS.map((row) => row.code))].sort();
    expect(covered).toEqual([...documented].sort());
  });

  it("treats the router's plain-text 413 as the message, not an envelope", () => {
    // The 413 is never an envelope (errors.ts), so readApiError falls back to
    // the plain-text body. 413 is documented but carries no error.code.
    const info = readApiError(
      { body: "Request Entity Too Large", status: 413 },
      "fallback",
    );
    expect(info).toEqual({ code: null, message: "Request Entity Too Large" });
  });
});