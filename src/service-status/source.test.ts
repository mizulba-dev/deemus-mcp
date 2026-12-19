import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { startMockApi, type MockApi } from "../testing/mock-api.js";
import { normalStatus } from "./parse.js";
import { StatusSource } from "./source.js";

const stopped = { version: 1, maintenance: { stopped: true, ends_at: null } };

describe("status source", () => {
  let origin: MockApi;
  let source: StatusSource;
  beforeEach(async () => {
    origin = await startMockApi();
    origin.respondWith(() => ({ body: stopped }));
    source = new StatusSource(origin.url);
  });
  afterEach(async () => {
    await origin.close();
  });

  it("rejects unsafe status URLs at startup", () => {
    for (const url of [
      "http://example.test",
      "https://user@example.test",
      "file:///status",
      "/relative",
    ]) {
      expect(() => new StatusSource(url)).toThrow("SERVICE_STATUS_URL");
    }
    expect(() => new StatusSource("https://example.test/status")).not.toThrow();
  });

  it("clears a stop on 404", async () => {
    await source.start();
    expect(source.snapshot()).toEqual(stopped);
    origin.respondWith(() => ({ status: 404 }));
    await source.maintenanceFromApi();
    expect(source.snapshot()).toEqual(normalStatus);
  });

  it("keeps the previous stop on fetch or validation failure", async () => {
    await source.start();
    for (const response of [
      { status: 500 },
      { status: 302, headers: { location: origin.url + "/other" } },
      { body: { version: 2 } },
      { body: { ...normalStatus, extra: "x".repeat(8192) } },
    ]) {
      origin.respondWith(() => response);
      await source.maintenanceFromApi();
      expect(source.snapshot()).toEqual(stopped);
    }
    expect(origin.requests).toHaveLength(5);
  });

  it("retries once before serving and defaults to normal after two failures", async () => {
    origin.respondWith(() => ({ status: 503 }));
    await source.start();
    expect(source.snapshot()).toEqual(normalStatus);
    expect(origin.requests).toHaveLength(2);
  });

  it("uses the cached status without fetching per request", async () => {
    await source.start();
    origin.respondWith(() => ({ delayMs: 3000, body: normalStatus }));
    for (let i = 0; i < 5; i++) expect(source.snapshot()).toEqual(stopped);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(origin.requests).toHaveLength(1);
  });

  it("times out while reading a delayed body", async () => {
    origin.respondWith(() =>
      origin.requests.length === 1
        ? { status: 500 }
        : { body: stopped, delayMs: 3000 },
    );
    const begin = performance.now();
    await source.start();
    const elapsed = performance.now() - begin;
    expect(elapsed).toBeGreaterThanOrEqual(1300);
    expect(elapsed).toBeLessThan(2500);
    expect(origin.requests).toHaveLength(2);
    expect(source.snapshot()).toEqual(normalStatus);
  });
});
