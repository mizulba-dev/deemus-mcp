import { describe, expect, it } from "vitest";
import cases from "./cases.json" with { type: "json" };
import { evaluateStatus, normalStatus, parseStatus } from "./parse.js";

describe("status.json", () => {
  it.each(cases)("$name", ({ raw, now, expected }) => {
    const status = parseStatus(raw);
    expect({
      valid: status !== null,
      ...evaluateStatus(status ?? normalStatus, Date.parse(now)),
    }).toEqual(expected);
  });
});
