import { afterEach, beforeEach, describe, expect, it } from "vitest";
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
