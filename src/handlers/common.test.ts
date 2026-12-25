import { describe, expect, it } from "vitest";
import { ApiError } from "../services/api/client.js";
import { failure, InvalidInputError } from "./common.js";

describe("failure", () => {
  it("carries retry_at of a rate-limited API error", () => {
    const result = failure(
      new ApiError("too many", 429, "rate_limited", "2026-12-02T09:30:00Z"),
    );

    expect(result.isError).toBe(true);
    expect(result.structuredContent).toEqual({
      error: {
        code: "rate_limited",
        message: "too many Please wait and try again.",
        status: 429,
        retry_at: "2026-12-02T09:30:00Z",
      },
    });
    expect(result.content).toEqual([
      {
        type: "text",
        text: "[rate_limited] too many Please wait and try again. (retry_at: 2026-12-02T09:30:00Z)",
      },
    ]);
  });

  it("omits retry_at when the error has none", () => {
    expect(failure(new ApiError("no", 404, "not_found"))).toMatchObject({
      structuredContent: {
        error: { code: "not_found", message: "no", status: 404 },
      },
      content: [{ type: "text", text: "[not_found] no" }],
    });
    expect(failure(new InvalidInputError("bad"))).toMatchObject({
      structuredContent: { error: { code: "invalid_input", message: "bad" } },
    });
    expect(
      JSON.stringify(failure(new ApiError("no", 404, "not_found"))),
    ).not.toContain("retry_at");
  });

  it.each(["project_limit", "read_only"])(
    "passes a 409 %s API error through as the tool error",
    (code) => {
      const result = failure(new ApiError("上限の文", 409, code));

      expect(result.isError).toBe(true);
      expect(result.structuredContent).toEqual({
        error: { code, message: "上限の文", status: 409 },
      });
      expect(result.content).toEqual([
        { type: "text", text: `[${code}] 上限の文` },
      ]);
    },
  );
});
