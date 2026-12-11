import { describe, expect, it } from "vitest";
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