import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startMockApi, type MockApi } from "../../testing/mock-api.js";
import { ApiError, createApiClient } from "./client.js";

describe("api client", () => {
  let api: MockApi;

  beforeEach(async () => {
    api = await startMockApi();
  });

  afterEach(async () => {
    await api.close();
  });

  it("forwards the request Bearer token to the API", async () => {
    const client = createApiClient(api.url, "oat_secret");

    await client.get("/api/v1/mcp/examples");

    expect(api.requests).toHaveLength(1);
    expect(api.requests[0].headers.authorization).toBe("Bearer oat_secret");
  });

  it("sends JSON bodies with content-type for write methods", async () => {
    const client = createApiClient(api.url, "oat_secret");

    await client.post("/p", { a: 1 });
    await client.patch("/p", { b: 2 });

    expect(api.requests.map((r) => [r.method, r.body])).toEqual([
      ["POST", { a: 1 }],
      ["PATCH", { b: 2 }],
    ]);
    expect(api.requests[0].headers["content-type"]).toBe("application/json");
  });

  it("refuses to call without an access token", async () => {
    const client = createApiClient(api.url);

    await expect(client.get("/x")).rejects.toThrow(
      "Deemus authentication is not configured for this MCP request.",
    );
    expect(api.requests).toHaveLength(0);
  });

  it("refuses plain HTTP to non-local hosts", async () => {
    const client = createApiClient("http://api.example.test", "oat_secret");

    await expect(client.get("/x")).rejects.toThrow(/plain HTTP/);
  });

  it("refuses absolute URLs on a different origin", async () => {
    const client = createApiClient(api.url, "oat_secret");

    await expect(client.get("http://127.0.0.1:1/steal")).rejects.toThrow(
      /untrusted host/,
    );
    expect(api.requests).toHaveLength(0);
  });

  it("turns API error bodies into ApiError with code", async () => {
    api.respondWith(() => ({
      status: 400,
      body: { error: { code: "invalid_input", message: "no" } },
    }));
    const client = createApiClient(api.url, "oat_secret");

    const error = await client.post("/x", {}).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 400,
      code: "invalid_input",
      message: "no",
    });
  });

  it("reads the flat {error, code} body shape", async () => {
    api.respondWith(() => ({
      status: 404,
      body: { error: "example not found", code: "not_found" },
    }));
    const client = createApiClient(api.url, "oat_secret");

    const error = await client.get("/x").catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 404,
      code: "not_found",
      message: "example not found",
    });
  });

  it.each([
    ["project_limit", "プロジェクトは 2 件までです。"],
    [
      "read_only",
      "プロジェクトが 2 件を超えているため、いまは読み取りだけができます。プロジェクトを 2 件以下に整理すると、また書き込めます。",
    ],
  ])("keeps code and message of a 409 %s error", async (code, message) => {
    api.respondWith(() => ({ status: 409, body: { error: message, code } }));
    const client = createApiClient(api.url, "oat_secret");

    const error = await client.post("/x", {}).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 409, code, message });
  });

  it("uses http_<status> when the body has no code", async () => {
    api.respondWith(() => ({ status: 400, body: { error: "項目が不正です" } }));
    const client = createApiClient(api.url, "oat_secret");

    const error = await client.get("/x").catch((e: unknown) => e);

    expect(error).toMatchObject({
      code: "http_400",
      message: "項目が不正です",
    });
  });

  it("handles 204 as an empty object", async () => {
    const client = createApiClient(api.url, "oat_secret");
    api.respondWith(() => ({ status: 204 }));

    await expect(client.delete("/x")).resolves.toEqual({});
  });

  it("reads retry_at from a 429 body", async () => {
    api.respondWith(() => ({
      status: 429,
      body: {
        error: "too many",
        code: "rate_limited",
        retry_at: "2026-12-02T09:30:00Z",
      },
      headers: { "retry-after": "5" },
    }));
    const client = createApiClient(api.url, "oat_secret");

    const error = await client.post("/x", {}).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 429,
      code: "rate_limited",
      retryAt: "2026-12-02T09:30:00Z",
    });
  });

  it("derives retryAt from Retry-After seconds when the body has none", async () => {
    api.respondWith(() => ({
      status: 429,
      body: { error: "slow down", code: "rate_limited" },
      headers: { "retry-after": "30" },
    }));
    const client = createApiClient(api.url, "oat_secret");
    const before = Date.now();

    const error = (await client.get("/x").catch((e: unknown) => e)) as ApiError;

    const at = Date.parse(error.retryAt ?? "");
    expect(at).toBeGreaterThanOrEqual(before + 30_000 - 1000);
    expect(at).toBeLessThanOrEqual(Date.now() + 30_000);
  });

  it("derives retryAt from a Retry-After HTTP date", async () => {
    api.respondWith(() => ({
      status: 429,
      body: { error: "slow down", code: "rate_limited" },
      headers: { "retry-after": "Wed, 02 Dec 2026 09:30:00 GMT" },
    }));
    const client = createApiClient(api.url, "oat_secret");

    const error = await client.get("/x").catch((e: unknown) => e);

    expect(error).toMatchObject({ retryAt: "2026-12-02T09:30:00.000Z" });
  });

  it("keeps the 429 error when Retry-After is out of the Date range", async () => {
    api.respondWith(() => ({
      status: 429,
      body: { error: "slow down", code: "rate_limited" },
      headers: { "retry-after": "10000000000000" },
    }));
    const client = createApiClient(api.url, "oat_secret");

    const error = await client.get("/x").catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 429,
      code: "rate_limited",
      message: "slow down",
      retryAt: undefined,
    });
  });

  it.each([
    ["a date without time", "2026-12-02"],
    ["a time without offset", "2026-12-02T09:30:00"],
    ["a day out of range", "2026-02-30T09:30:00Z"],
    ["an hour out of range", "2026-12-02T24:30:00Z"],
    ["an offset hour out of range", "2026-12-02T09:30:00+24:00"],
    ["an offset minute out of range", "2026-12-02T09:30:00+09:60"],
    ["a leap second", "2016-12-31T23:59:60Z"],
    ["an offset that moves it past year 9999", "9999-12-31T23:00:00-05:00"],
    ["an offset that moves it before year 0000", "0000-01-01T00:00:00+01:00"],
    [
      "an offset minute that moves it past year 9999",
      "9999-12-31T23:59:00-00:01",
    ],
    [
      "an offset minute that moves it before year 0000",
      "0000-01-01T00:00:59+00:01",
    ],
  ])(
    "ignores a body retry_at that is not an RFC 3339 time within years 0000-9999 (%s) and falls back to Retry-After",
    async (_, retryAt) => {
      api.respondWith(() => ({
        status: 429,
        body: { error: "slow down", code: "rate_limited", retry_at: retryAt },
        headers: { "retry-after": "Wed, 02 Dec 2026 09:30:00 GMT" },
      }));
      const client = createApiClient(api.url, "oat_secret");

      const error = await client.get("/x").catch((e: unknown) => e);

      expect(error).toMatchObject({ retryAt: "2026-12-02T09:30:00.000Z" });
    },
  );

  it.each([
    ["a numeric offset", "2026-12-02T18:30:00+09:00"],
    ["fractional seconds", "2026-12-02T09:30:00.5Z"],
    ["lowercase separators", "2026-12-02t09:30:00z"],
    ["a leap day in year 0000", "0000-02-29T00:00:00Z"],
    ["an offset landing on the last UTC second", "9999-12-31T23:58:59-00:01"],
    ["an offset landing on the first UTC second", "0000-01-01T00:01:00+00:01"],
  ])("keeps an RFC 3339 body retry_at as given (%s)", async (_, retryAt) => {
    api.respondWith(() => ({
      status: 429,
      body: { error: "slow down", code: "rate_limited", retry_at: retryAt },
      headers: { "retry-after": "30" },
    }));
    const client = createApiClient(api.url, "oat_secret");

    const error = await client.get("/x").catch((e: unknown) => e);

    expect(error).toMatchObject({ retryAt });
  });

  it.each([
    [
      "an rfc850-date",
      "Wednesday, 02-Dec-26 09:30:00 GMT",
      "2026-12-02T09:30:00.000Z",
    ],
    ["an asctime-date", "Wed Dec  2 09:30:00 2026", "2026-12-02T09:30:00.000Z"],
    [
      "an IMF-fixdate before 1970",
      "Wed, 31 Dec 1969 23:59:59 GMT",
      "1969-12-31T23:59:59.000Z",
    ],
  ])(
    "derives retryAt from a Retry-After in %s",
    async (_, retryAfter, want) => {
      api.respondWith(() => ({
        status: 429,
        body: { error: "slow down", code: "rate_limited" },
        headers: { "retry-after": retryAfter },
      }));
      const client = createApiClient(api.url, "oat_secret");

      const error = await client.get("/x").catch((e: unknown) => e);

      expect(error).toMatchObject({ retryAt: want });
    },
  );

  it.each([
    ["a fractional delay", "1.5"],
    ["a negative delay", "-30"],
    ["an ISO date", "2026-12-02"],
    ["a day out of range", "Mon, 30 Feb 2026 09:30:00 GMT"],
    ["a non-GMT zone", "Wed, 02 Dec 2026 09:30:00 +0900"],
    ["a weekday that does not match the date", "Tue, 02 Dec 2026 09:30:00 GMT"],
    ["a leap second", "Sat, 31 Dec 2016 23:59:60 GMT"],
    ["seconds past year 9999", "300000000000"],
    ["a delay wrapped in no-break spaces", "\u00a030\u00a0"],
    ["a date led by a no-break space", "\u00a0Wed, 02 Dec 2026 09:30:00 GMT"],
  ])(
    "leaves retryAt empty for a Retry-After that is neither delay-seconds nor an HTTP date (%s)",
    async (_, retryAfter) => {
      api.respondWith(() => ({
        status: 429,
        body: { error: "slow down", code: "rate_limited" },
        headers: { "retry-after": retryAfter },
      }));
      const client = createApiClient(api.url, "oat_secret");

      const error = await client.get("/x").catch((e: unknown) => e);

      expect(error).toBeInstanceOf(ApiError);
      expect(error).toMatchObject({ status: 429, retryAt: undefined });
    },
  );

  describe("rfc850-date with a two-digit year", () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it.each([
      [
        "keeps the current century exactly 50 years ahead",
        "2026-12-07T00:00:00Z",
        "Monday, 07-Dec-76 00:00:00 GMT",
        "2076-12-07T00:00:00.000Z",
      ],
      [
        "keeps the current century when the 50th year's date is not yet past",
        "2026-12-07T00:00:00Z",
        "Wednesday, 01-Jan-76 00:00:00 GMT",
        "2076-01-01T00:00:00.000Z",
      ],
      [
        "moves to the previous century one second past 50 years ahead",
        "2026-12-07T00:00:00Z",
        "Tuesday, 07-Dec-76 00:00:01 GMT",
        "1976-12-07T00:00:01.000Z",
      ],
      [
        "moves to the previous century when the date is past 50 years ahead",
        "2026-12-07T00:00:00Z",
        "Friday, 31-Dec-76 00:00:00 GMT",
        "1976-12-31T00:00:00.000Z",
      ],
      [
        "keeps a leap day after moving to the previous century",
        "2026-02-28T23:59:59Z",
        "Sunday, 29-Feb-76 00:00:00 GMT",
        "1976-02-29T00:00:00.000Z",
      ],
    ])("%s", async (_, now, retryAfter, want) => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date(now));
      api.respondWith(() => ({
        status: 429,
        body: { error: "slow down", code: "rate_limited" },
        headers: { "retry-after": retryAfter },
      }));
      const client = createApiClient(api.url, "oat_secret");

      const error = await client.get("/x").catch((e: unknown) => e);

      expect(error).toMatchObject({ retryAt: want });
    });
  });

  it("leaves retryAt empty without a usable hint or outside 429", async () => {
    api.respondWith(() => ({
      status: 429,
      body: { error: "slow down", code: "rate_limited", retry_at: "soon" },
      headers: { "retry-after": "later" },
    }));
    const client = createApiClient(api.url, "oat_secret");
    const limited = (await client
      .get("/x")
      .catch((e: unknown) => e)) as ApiError;
    expect(limited.retryAt).toBeUndefined();

    api.respondWith(() => ({
      status: 503,
      body: { error: "down", retry_at: "2026-12-02T09:30:00Z" },
      headers: { "retry-after": "30" },
    }));
    const down = (await client.get("/x").catch((e: unknown) => e)) as ApiError;
    expect(down.retryAt).toBeUndefined();
  });
});
