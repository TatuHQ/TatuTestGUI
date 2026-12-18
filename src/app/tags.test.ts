import { describe, expect, it } from "vitest";
import { parseTags } from "./tags.js";

describe("parseTags", () => {
  it("returns an empty list for an empty string", () => {
    expect(parseTags("")).toEqual([]);
  });

  it("returns a single tag unchanged", () => {
    expect(parseTags("forge")).toEqual(["forge"]);
  });

  it("trims whitespace around commas", () => {
    expect(parseTags(" forge , jo , tatu ")).toEqual(["forge", "jo", "tatu"]);
  });

  it("drops duplicate entries, keeping first occurrences", () => {
    expect(parseTags("jo, forge, jo")).toEqual(["jo", "forge"]);
    expect(parseTags("forge, forge")).toEqual(["forge"]);
  });

  it("drops blank entries rather than storing empty strings", () => {
    expect(parseTags("forge,,jo")).toEqual(["forge", "jo"]);
    expect(parseTags(" , ")).toEqual([]);
    expect(parseTags("   ,,   ")).toEqual([]);
  });
});
