import { once } from "node:events";
import { request } from "node:http";
import { type AddressInfo } from "node:net";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Server as HttpServer } from "node:http";
import { startHttpMcpServer } from "./http.js";
import { startMockApi, type MockApi } from "./testing/mock-api.js";

const initializeBody = JSON.stringify({
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: {
    protocolVersion: "2025-03-26",
    capabilities: {},
    clientInfo: { name: "test", version: "0" },
  },
});

function entries(count: number): Record<string, object> {
  return Object.fromEntries(
    Array.from({ length: count }, (_, i) => [`k${i}`, {}]),
  );
}

function initializeWithIcons(
  iconCount: number,
  sizeCount: number,
  capabilityCount = 0,
): string {
  return JSON.stringify({
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: "2025-03-26",
      capabilities: {
        experimental: entries(capabilityCount),
        extensions: entries(capabilityCount),
      },
      clientInfo: {
        name: "test",
        version: "0",
        icons: Array.from({ length: iconCount }, (_, i) => ({
          src: `https://client.deemus.test/icon-${i}.png`,
          sizes: Array.from(
            { length: sizeCount },
            (_, j) => `${j + 1}x${j + 1}`,
          ),
        })),
      },
    },
  });
}

const postHeaders = {
  "content-type": "application/json",
  accept: "application/json, text/event-stream",
};

describe("HTTP MCP server", () => {
  let api: MockApi;
  let server: HttpServer;
  let base: string;
  const originalPublicOrigin = process.env.MCP_PUBLIC_ORIGIN;

  beforeEach(async () => {
    process.env.MCP_PUBLIC_ORIGIN = "https://mcp.deemus.test";
    api = await startMockApi();
    server = await startHttpMcpServer({
      apiUrl: api.url,
      serviceStatusUrl: "",
      host: "127.0.0.1",
      port: 0,
    });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    if (originalPublicOrigin === undefined) {
      delete process.env.MCP_PUBLIC_ORIGIN;
    } else {
      process.env.MCP_PUBLIC_ORIGIN = originalPublicOrigin;
    }
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await api.close();
  });

  it.each([
    ["abc123", "abc123"],
    ["", "dev"],
  ])("serves the health check with APP_VERSION=%s", async (value, version) => {
    vi.stubEnv("APP_VERSION", value);
    const response = await fetch(`${base}/healthz`);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      ok: true,
      maintenance: false,
      version,
    });
  });

  it("returns 404 for unknown paths", async () => {
    const response = await fetch(`${base}/unknown`);

    expect(response.status).toBe(404);
  });

  it("serves protected resource metadata pointing at the API", async () => {
    const response = await fetch(
      `${base}/.well-known/oauth-protected-resource`,
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      resource: "https://mcp.deemus.test/mcp",
      authorization_servers: [api.url],
      scopes_supported: ["deemus.read", "deemus.write"],
    });
  });

  it("redirects authorization server metadata to the API with 307", async () => {
    const response = await fetch(
      `${base}/.well-known/oauth-authorization-server`,
      {
        redirect: "manual",
      },
    );

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      `${api.url}/.well-known/oauth-authorization-server`,
    );
  });

  it("answers 401 with a resource_metadata challenge when no Bearer is sent", async () => {
    const response = await fetch(`${base}/mcp`, {
      method: "POST",
      headers: postHeaders,
      body: initializeBody,
    });

    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toContain(
      'Bearer resource_metadata="https://mcp.deemus.test/.well-known/oauth-protected-resource"',
    );
    expect(api.requests).toHaveLength(0);
  });

  it("answers 401 for a non-Bearer Authorization header", async () => {
    const response = await fetch(`${base}/mcp`, {
      method: "POST",
      headers: { ...postHeaders, authorization: "Basic abc" },
      body: initializeBody,
    });

    expect(response.status).toBe(401);
  });

  it("rejects origins that are not on the allow list with 403", async () => {
    const response = await fetch(`${base}/mcp`, {
      method: "POST",
      headers: {
        ...postHeaders,
        authorization: "Bearer oat_x",
        origin: "https://evil.example",
      },
      body: initializeBody,
    });

    expect(response.status).toBe(403);
  });

  it("accepts allow-listed origins", async () => {
    for (const origin of [
      "https://claude.ai",
      "https://claude.com",
      "https://chatgpt.com",
      "https://chat.openai.com",
      "https://mcp.deemus.test",
      api.url,
    ]) {
      const response = await fetch(`${base}/mcp`, {
        method: "POST",
        headers: { ...postHeaders, authorization: "Bearer oat_x", origin },
        body: initializeBody,
      });
      expect(response.status, origin).toBe(200);
    }
  });

  it("rejects non-POST methods on the endpoint with 405", async () => {
    const response = await fetch(`${base}/mcp`, {
      method: "GET",
      headers: { authorization: "Bearer oat_x", accept: "text/event-stream" },
    });

    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("POST");
  });

  it("rejects bodies over 5MB with 413", async () => {
    const response = await fetch(`${base}/mcp`, {
      method: "POST",
      headers: { ...postHeaders, authorization: "Bearer oat_x" },
      body: JSON.stringify({ pad: "x".repeat(5 * 1024 * 1024 + 1) }),
    });

    expect(response.status).toBe(413);
  });

  it("accepts initialize with client icons", async () => {
    const response = await fetch(`${base}/mcp`, {
      method: "POST",
      headers: { ...postHeaders, authorization: "Bearer oat_x" },
      body: initializeWithIcons(2, 2),
    });

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.result.serverInfo).toBeDefined();
  });

  it("accepts initialize with icons, sizes and capabilities exactly at the limit", async () => {
    const response = await fetch(`${base}/mcp`, {
      method: "POST",
      headers: { ...postHeaders, authorization: "Bearer oat_x" },
      body: initializeWithIcons(32, 32, 32),
    });

    expect(response.status).toBe(200);
  });

  it("rejects icons, sizes or capabilities over the limit as an invalid request", async () => {
    const toolsList = (params: object) => ({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/list",
      params,
    });
    for (const body of [
      initializeWithIcons(33, 1),
      initializeWithIcons(1, 33),
      initializeWithIcons(1, 1, 33),
      `[${initializeWithIcons(33, 1)}]`,
      JSON.stringify(
        toolsList({ clientInfo: { icons: Array(33).fill({ sizes: 1 }) } }),
      ),
      JSON.stringify(
        toolsList({ capabilities: { experimental: entries(33) } }),
      ),
      JSON.stringify(toolsList({ capabilities: { extensions: entries(33) } })),
      JSON.stringify([
        toolsList({}),
        toolsList({ clientInfo: { icons: Array(33).fill({ sizes: 1 }) } }),
      ]),
    ]) {
      const response = await fetch(`${base}/mcp`, {
        method: "POST",
        headers: { ...postHeaders, authorization: "Bearer oat_x" },
        body,
      });

      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toMatchObject({
        jsonrpc: "2.0",
        error: { code: -32600 },
        id: null,
      });
    }
  });

  it("rejects an own __proto__ key so inherited fields cannot bypass the limit", async () => {
    const icons = JSON.stringify(
      Array.from({ length: 33 }, (_, i) => ({
        src: `https://client.example.test/${i}.png`,
      })),
    );
    const single = `{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"__proto__":{"clientInfo":{"name":"t","version":"0","icons":${icons}}},"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"t","version":"0"}}}`;
    for (const body of [single, `[${single}]`]) {
      const response = await fetch(`${base}/mcp`, {
        method: "POST",
        headers: { ...postHeaders, authorization: "Bearer oat_x" },
        body,
      });

      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toMatchObject({
        jsonrpc: "2.0",
        error: { code: -32600 },
        id: null,
      });
    }
  });

  it("rejects an own __proto__ key nested deep inside objects and arrays", async () => {
    const icons = JSON.stringify(
      Array.from({ length: 33 }, (_, i) => ({
        src: `https://client.example.test/${i}.png`,
      })),
    );
    const inClientInfo = `{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"__proto__":{"icons":${icons}},"name":"t","version":"0"}}}`;
    const inNestedArray = `{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{"experimental":{"x":{"list":[{"y":{"__proto__":{}}}]}}},"clientInfo":{"name":"t","version":"0"}}}`;
    for (const single of [inClientInfo, inNestedArray]) {
      for (const body of [single, `[${single}]`]) {
        const response = await fetch(`${base}/mcp`, {
          method: "POST",
          headers: { ...postHeaders, authorization: "Bearer oat_x" },
          body,
        });

        expect(response.status).toBe(400);
        await expect(response.json()).resolves.toMatchObject({
          jsonrpc: "2.0",
          error: { code: -32600 },
          id: null,
        });
      }
    }
  });

  it("answers 415 to a non-JSON Content-Type and accepts JSON with parameters", async () => {
    for (const [contentType, status] of [
      ["text/plain", 415],
      ["application/x-www-form-urlencoded", 415],
      ['text/plain; charset="application/json"', 415],
      ["application/json; charset=utf-8", 200],
    ] as const) {
      const response = await fetch(`${base}/mcp`, {
        method: "POST",
        headers: {
          ...postHeaders,
          "content-type": contentType,
          authorization: "Bearer oat_x",
        },
        body: initializeBody,
      });

      expect(response.status, contentType).toBe(status);
      if (status === 415) {
        await expect(response.json()).resolves.toMatchObject({
          jsonrpc: "2.0",
          error: { code: -32000 },
          id: null,
        });
      }
    }
  });

  it("accepts a batch of exactly 100 messages and rejects 101", async () => {
    const batch = (count: number) =>
      JSON.stringify(
        Array.from({ length: count }, (_, i) => ({
          jsonrpc: "2.0",
          id: i + 1,
          method: "ping",
        })),
      );

    const atLimit = await fetch(`${base}/mcp`, {
      method: "POST",
      headers: { ...postHeaders, authorization: "Bearer oat_x" },
      body: batch(100),
    });
    expect(atLimit.status).toBe(200);
    await expect(atLimit.json()).resolves.toHaveLength(100);

    const overLimit = await fetch(`${base}/mcp`, {
      method: "POST",
      headers: { ...postHeaders, authorization: "Bearer oat_x" },
      body: batch(101),
    });
    expect(overLimit.status).toBe(400);
    await expect(overLimit.json()).resolves.toMatchObject({
      jsonrpc: "2.0",
      error: { code: -32600 },
      id: null,
    });
  });

  it("answers 401 invalid_token when the API rejects the Bearer", async () => {
    api.respondWith((r) =>
      r.path === "/api/v1/mcp/session"
        ? { status: 401, body: { error: "unauthorized", code: "unauthorized" } }
        : undefined,
    );

    const response = await fetch(`${base}/mcp`, {
      method: "POST",
      headers: { ...postHeaders, authorization: "Bearer oat_expired" },
      body: initializeBody,
    });

    expect(response.status).toBe(401);
    const challenge = response.headers.get("www-authenticate") ?? "";
    expect(challenge).toContain('error="invalid_token"');
    expect(challenge).toContain(
      'resource_metadata="https://mcp.deemus.test/.well-known/oauth-protected-resource"',
    );
    expect(api.requests.map((r) => r.path)).toEqual(["/api/v1/mcp/session"]);
    expect(api.requests[0].headers.authorization).toBe("Bearer oat_expired");
  });

  it.each([
    ["17", 17, "17 seconds"],
    ["0", 1, "1 second"],
    ["invalid", 60, "60 seconds"],
  ] as const)(
    "answers 429 before parsing the body for Retry-After %s",
    async (hint, seconds, duration) => {
      api.respondWith(() => ({
        status: 429,
        headers: { "retry-after": hint },
        body: { code: "rate_limited", error: "slow down" },
      }));

      const response = await fetch(`${base}/mcp`, {
        method: "POST",
        headers: { ...postHeaders, authorization: "Bearer oat_x" },
        body: "invalid JSON",
      });

      expect(response.status).toBe(429);
      expect(response.headers.get("www-authenticate")).toBeNull();
      expect(response.headers.get("retry-after")).toBe(String(seconds));
      await expect(response.json()).resolves.toEqual({
        jsonrpc: "2.0",
        error: {
          code: -32000,
          message: `[rate_limited] ${seconds}秒待ってから再度お試しください。 Please wait ${duration} and try again.`,
        },
      });
      expect(api.requests.map((r) => r.path)).toEqual(["/api/v1/mcp/session"]);
    },
  );

  it("rounds the session retry time up for a rejected notification", async () => {
    api.respondWith(() => ({
      status: 429,
      body: { code: "rate_limited", retry_at: "2030-01-02T03:04:05.100Z" },
    }));
    const now = vi
      .spyOn(Date, "now")
      .mockReturnValue(Date.parse("2030-01-02T03:04:00Z"));
    try {
      const response = await fetch(`${base}/mcp`, {
        method: "POST",
        headers: { ...postHeaders, authorization: "Bearer oat_x" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          method: "notifications/initialized",
        }),
      });
      expect(response.status).toBe(429);
      expect(response.headers.get("retry-after")).toBe("6");
      await expect(response.json()).resolves.not.toHaveProperty("id");
    } finally {
      now.mockRestore();
    }
  });

  it("answers 502 when the API session check fails with 5xx", async () => {
    api.respondWith(() => ({ status: 503, body: { error: "down" } }));

    const response = await fetch(`${base}/mcp`, {
      method: "POST",
      headers: { ...postHeaders, authorization: "Bearer oat_x" },
      body: initializeBody,
    });

    expect(response.status).toBe(502);
  });

  it("answers 401 when the API returns 401 during a tool call", async () => {
    let calls = 0;
    api.respondWith((r) => {
      if (r.path === "/api/v1/mcp/session") return undefined;
      calls += 1;
      return {
        status: 401,
        body: { error: "unauthorized", code: "unauthorized" },
      };
    });

    const response = await fetch(`${base}/mcp`, {
      method: "POST",
      headers: { ...postHeaders, authorization: "Bearer oat_x" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "project_list", arguments: {} },
      }),
    });

    expect(calls).toBe(1);
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toContain(
      'error="invalid_token"',
    );
  });

  it("lists tools and forwards the Bearer token on tool calls (stateless)", async () => {
    api.respondWith(() => ({ body: { items: [] } }));
    const client = new Client({ name: "test", version: "0" });
    const transport = new StreamableHTTPClientTransport(
      new URL(`${base}/mcp`),
      {
        requestInit: { headers: { authorization: "Bearer oat_flow" } },
      },
    );
    await client.connect(transport);

    const tools = await client.listTools();
    expect(tools.tools.map((t) => t.name)).toEqual([
      "project_list",
      "project_create",
      "project_context",
      "project_update",
      "project_merge",
      "project_delete",
      "workstream_update",
      "workstream_merge",
      "workstream_scope_set",
      "judgment_add",
      "judgment_search",
      "judgment_get",
      "judgment_update",
      "judgment_discard",
      "judgment_scope_list",
      "judgment_scope_set",
      "skill_list",
      "skill_add",
      "skill_update",
      "skill_merge",
      "skill_suggestion_discard",
      "work_principles_context",
      "work_principles_propose",
      "work_principles_update",
      "work_principles_adopt",
      "work_principles_discard",
      "publish_context",
      "publish_suggest",
      "publish_page_get",
    ]);

    const result = await client.callTool({
      name: "project_list",
      arguments: {},
    });
    await client.close();

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual({ items: [] });
    const toolRequests = api.requests.filter(
      (r) => r.path !== "/api/v1/mcp/session",
    );
    expect(toolRequests).toHaveLength(1);
    expect(toolRequests[0].path).toBe("/api/v1/mcp/projects");
    expect(toolRequests[0].headers.authorization).toBe("Bearer oat_flow");
  });

  it("calls judgment_add through the HTTP transport", async () => {
    api.respondWith(() => ({
      body: { results: [{ status: "saved", judgment_id: 5 }] },
    }));
    const client = new Client({ name: "test", version: "0" });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
        requestInit: { headers: { authorization: "Bearer oat_flow" } },
      }),
    );

    const result = await client.callTool({
      name: "judgment_add",
      arguments: {
        project_id: 7,
        source: { tool: "claude-code" },
        judgments: [],
      },
    });
    await client.close();

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual({
      results: [{ status: "saved", judgment_id: 5 }],
    });
    const toolRequests = api.requests.filter(
      (r) => r.path !== "/api/v1/mcp/session",
    );
    expect(toolRequests).toHaveLength(1);
    expect(toolRequests[0].method).toBe("POST");
    expect(toolRequests[0].path).toBe("/api/v1/mcp/projects/7/judgments");
  });

  it("returns a tool error with retry guidance when skill_update is rate limited", async () => {
    const reason =
      "リクエストが集中しています。少し時間をおいて再度お試しください。";
    api.respondWith((r) =>
      r.path === "/api/v1/mcp/session"
        ? undefined
        : {
            status: 429,
            headers: { "retry-after": "Wed, 02 Jan 2030 03:04:05 GMT" },
            body: { error: reason, code: "rate_limited" },
          },
    );

    const response = await fetch(`${base}/mcp`, {
      method: "POST",
      headers: { ...postHeaders, authorization: "Bearer oat_x" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: {
          name: "skill_update",
          arguments: { skill_id: 1, hidden: true },
        },
      }),
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("www-authenticate")).toBeNull();
    const message = `${reason} Please wait and try again.`;
    await expect(response.json()).resolves.toMatchObject({
      id: 2,
      result: {
        isError: true,
        structuredContent: {
          error: {
            code: "rate_limited",
            status: 429,
            message,
            retry_at: "2030-01-02T03:04:05.000Z",
          },
        },
        content: [
          {
            type: "text",
            text: `[rate_limited] ${message} (retry_at: 2030-01-02T03:04:05.000Z)`,
          },
        ],
      },
    });
  });

  it("forwards retry_at when the judgment limit is reached", async () => {
    api.respondWith((r) =>
      r.path === "/api/v1/mcp/session"
        ? undefined
        : {
            status: 429,
            body: {
              error: "limit reached",
              code: "rate_limited",
              retry_at: "2030-01-02T03:04:05Z",
            },
          },
    );
    const client = new Client({ name: "test", version: "0" });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
        requestInit: { headers: { authorization: "Bearer oat_flow" } },
      }),
    );

    const result = await client.callTool({
      name: "judgment_add",
      arguments: {
        project_id: 7,
        source: { tool: "claude-code" },
        judgments: [],
      },
    });
    await client.close();

    expect(result.isError).toBe(true);
    expect(result.structuredContent).toEqual({
      error: {
        code: "rate_limited",
        message: "limit reached Please wait and try again.",
        status: 429,
        retry_at: "2030-01-02T03:04:05Z",
      },
    });
    expect(result.content).toEqual([
      {
        type: "text",
        text: "[rate_limited] limit reached Please wait and try again. (retry_at: 2030-01-02T03:04:05Z)",
      },
    ]);
  });

  it("calls the editing tools with the right method and path", async () => {
    api.respondWith(() => ({ body: { ok: true } }));
    const client = new Client({ name: "test", version: "0" });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
        requestInit: { headers: { authorization: "Bearer oat_flow" } },
      }),
    );
    const calls: [string, Record<string, unknown>][] = [
      ["judgment_get", { judgment_id: 5 }],
      [
        "judgment_update",
        {
          judgment_id: 5,
          skills: { tech: ["Go"] },
          workstream: { project_id: 2, name: "W" },
        },
      ],
      ["judgment_search", { project_id: 2, session_id: "s-1" }],
      ["judgment_scope_list", { project_id: 2, before_id: 9 }],
      ["judgment_scope_set", { items: [{ judgment_id: 5, scope: "local" }] }],
      [
        "workstream_update",
        { workstream_id: 6, summary: "S", scope: "minor", position: 1 },
      ],
      ["workstream_merge", { workstream_id: 6, into_workstream_id: 7 }],
      [
        "workstream_scope_set",
        { items: [{ workstream_id: 6, scope: "major" }] },
      ],
      ["project_update", { project_id: 8, summary: "S" }],
      ["project_delete", { project_id: 8 }],
      ["skill_list", {}],
      ["skill_add", { kind: "tech", name: "Elixir", extra: 1 }],
      ["skill_update", { skill_id: 3, hidden: true }],
      ["skill_merge", { skill_id: 3, into_skill_id: 4 }],
      ["skill_suggestion_discard", { name: "X" }],
      ["work_principles_update", { principle_id: 9, title: "T" }],
      ["work_principles_adopt", { principle_id: 9 }],
      ["work_principles_discard", { principle_id: 9 }],
      ["publish_context", { before_id: 3 }],
      [
        "publish_suggest",
        { judgments: [{ id: 5, reason: "R" }], projects: [], extra: 1 },
      ],
    ];
    for (const [name, args] of calls) {
      const result = await client.callTool({ name, arguments: args });
      expect(result.isError, name).toBeFalsy();
    }
    await client.close();

    const toolRequests = api.requests
      .filter((r) => r.path !== "/api/v1/mcp/session")
      .map((r) => [r.method, r.path, r.body]);
    expect(toolRequests).toEqual([
      ["GET", "/api/v1/mcp/judgments/5", undefined],
      [
        "PATCH",
        "/api/v1/mcp/judgments/5",
        { skills: { tech: ["Go"] }, workstream: { project_id: 2, name: "W" } },
      ],
      [
        "POST",
        "/api/v1/mcp/projects/2/judgments/search",
        { session_id: "s-1" },
      ],
      [
        "GET",
        "/api/v1/mcp/projects/2/judgments/unscoped?before_id=9",
        undefined,
      ],
      [
        "POST",
        "/api/v1/mcp/judgments/scope",
        { items: [{ judgment_id: 5, scope: "local" }] },
      ],
      ["PATCH", "/api/v1/mcp/workstreams/6", { summary: "S", scope: "minor" }],
      ["POST", "/api/v1/mcp/workstreams/6/merge", { into_workstream_id: 7 }],
      [
        "POST",
        "/api/v1/mcp/workstreams/scope",
        { items: [{ workstream_id: 6, scope: "major" }] },
      ],
      ["PATCH", "/api/v1/mcp/projects/8", { summary: "S" }],
      ["DELETE", "/api/v1/mcp/projects/8", undefined],
      ["GET", "/api/v1/mcp/skills", undefined],
      ["POST", "/api/v1/mcp/skills", { kind: "tech", name: "Elixir" }],
      ["PATCH", "/api/v1/mcp/skills/3", { hidden: true }],
      ["POST", "/api/v1/mcp/skills/3/merge", { into_skill_id: 4 }],
      ["POST", "/api/v1/mcp/skills/suggestions/discard", { name: "X" }],
      ["PATCH", "/api/v1/mcp/work-principles/9", { title: "T" }],
      ["POST", "/api/v1/mcp/work-principles/9/adopt", {}],
      ["DELETE", "/api/v1/mcp/work-principles/9", undefined],
      ["GET", "/api/v1/mcp/publish/context?before_id=3", undefined],
      [
        "POST",
        "/api/v1/mcp/publish/suggestions",
        { judgments: [{ id: 5, reason: "R" }], projects: [] },
      ],
    ]);
  });

  it("calls judgment_discard with DELETE", async () => {
    api.respondWith(() => ({ body: { judgment_id: 4, discarded: true } }));
    const client = new Client({ name: "test", version: "0" });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
        requestInit: { headers: { authorization: "Bearer oat_flow" } },
      }),
    );

    const result = await client.callTool({
      name: "judgment_discard",
      arguments: { judgment_id: 4 },
    });
    await client.close();

    expect(result.isError).toBeFalsy();
    const toolRequests = api.requests.filter(
      (r) => r.path !== "/api/v1/mcp/session",
    );
    expect(toolRequests).toHaveLength(1);
    expect(toolRequests[0].method).toBe("DELETE");
    expect(toolRequests[0].path).toBe("/api/v1/mcp/judgments/4");
  });

  it("calls project_merge with both project ids", async () => {
    api.respondWith(() => ({ body: { project: { id: 3 } } }));
    const client = new Client({ name: "test", version: "0" });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
        requestInit: { headers: { authorization: "Bearer oat_flow" } },
      }),
    );

    const result = await client.callTool({
      name: "project_merge",
      arguments: { project_id: 2, into_project_id: 3 },
    });
    const invalid = await client.callTool({
      name: "project_merge",
      arguments: { project_id: 2, into_project_id: 0 },
    });
    await client.close();

    expect(result.isError).toBeFalsy();
    expect(invalid.isError).toBe(true);
    const toolRequests = api.requests.filter(
      (r) => r.path !== "/api/v1/mcp/session",
    );
    expect(toolRequests).toHaveLength(1);
    expect(toolRequests[0].method).toBe("POST");
    expect(toolRequests[0].path).toBe("/api/v1/mcp/projects/2/merge");
    expect(toolRequests[0].body).toEqual({ into_project_id: 3 });
  });

  it("forwards the fields judgment_update can fix", async () => {
    api.respondWith(() => ({ body: { judgment: { id: 9 } } }));
    const client = new Client({ name: "test", version: "0" });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
        requestInit: { headers: { authorization: "Bearer oat_flow" } },
      }),
    );

    const result = await client.callTool({
      name: "judgment_update",
      arguments: {
        judgment_id: 9,
        title: "New title",
        detail: { situation: "New situation" },
        evidence: [],
        unknown: "dropped",
      },
    });
    await client.close();

    expect(result.isError).toBeFalsy();
    const toolRequests = api.requests.filter(
      (r) => r.path !== "/api/v1/mcp/session",
    );
    expect(toolRequests).toHaveLength(1);
    expect(toolRequests[0].method).toBe("PATCH");
    expect(toolRequests[0].path).toBe("/api/v1/mcp/judgments/9");
    expect(toolRequests[0].body).toEqual({
      title: "New title",
      detail: { situation: "New situation" },
      evidence: [],
    });
  });
});

describe("OpenAI domain verification", () => {
  const path = "/.well-known/openai-apps-challenge";
  const stopped = { version: 1, maintenance: { stopped: true, ends_at: null } };
  let api: MockApi;
  let status: MockApi;
  let server: HttpServer | undefined;

  beforeEach(async () => {
    vi.stubEnv("OPENAI_APPS_CHALLENGE_TOKEN", undefined);
    api = await startMockApi();
    status = await startMockApi();
    status.respondWith(() => ({ body: stopped }));
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    const running = server;
    server = undefined;
    running?.closeAllConnections();
    if (running)
      await new Promise<void>((resolve) => running.close(() => resolve()));
    await status.close();
    await api.close();
  });

  async function start(serviceStatusUrl = "") {
    server = await startHttpMcpServer({
      apiUrl: api.url,
      serviceStatusUrl,
      host: "127.0.0.1",
      port: 0,
    });
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }

  it("returns only the token as plain text", async () => {
    vi.stubEnv("OPENAI_APPS_CHALLENGE_TOKEN", "example-token\n");
    const response = await fetch(`${await start()}${path}`);

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/plain");
    expect(await response.text()).toBe("example-token");
  });

  it("answers without authentication, from any origin and during a stop", async () => {
    vi.stubEnv("OPENAI_APPS_CHALLENGE_TOKEN", "example-token");
    const base = await start(status.url);
    const health = await (await fetch(`${base}/healthz`)).json();
    expect(health.maintenance).toBe(true);

    const response = await fetch(`${base}${path}`, {
      headers: { origin: "https://other.example.test" },
    });

    expect(response.status).toBe(200);
    expect(await response.text()).toBe("example-token");
    expect(api.requests).toHaveLength(0);
  });

  it("returns 404 when the token is unset or blank", async () => {
    for (const token of [undefined, "", " \n"]) {
      vi.stubEnv("OPENAI_APPS_CHALLENGE_TOKEN", token);
      const base = await start();
      expect((await fetch(`${base}${path}`)).status).toBe(404);
      server?.closeAllConnections();
      await new Promise<void>((resolve) => server?.close(() => resolve()));
      server = undefined;
    }
  });

  it("returns 404 for other methods and nearby paths", async () => {
    vi.stubEnv("OPENAI_APPS_CHALLENGE_TOKEN", "example-token");
    const base = await start();

    expect((await fetch(`${base}${path}`, { method: "POST" })).status).toBe(
      404,
    );
    expect((await fetch(`${base}${path}/x`)).status).toBe(404);
  });
});

describe("maintenance over HTTP", () => {
  const stopped = { version: 1, maintenance: { stopped: true, ends_at: null } };
  const message =
    "現在メンテナンス中です。この操作は実行されていません。終了後にもう一度実行してください。";
  const headers = { ...postHeaders, authorization: "Bearer oat_unverified" };
  const call = JSON.stringify({
    jsonrpc: "2.0",
    id: 2,
    method: "tools/call",
    params: { name: "project_list", arguments: {} },
  });

  let api: MockApi;
  let origin: MockApi;
  let server: HttpServer;
  let base: string;

  beforeEach(async () => {
    api = await startMockApi();
    origin = await startMockApi();
    origin.respondWith(() => ({ body: stopped }));
  });

  async function start() {
    server = await startHttpMcpServer({
      apiUrl: api.url,
      serviceStatusUrl: origin.url,
      host: "127.0.0.1",
      port: 0,
    });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }

  afterEach(async () => {
    server?.closeAllConnections();
    if (server?.listening)
      await new Promise<void>((resolve) => server.close(() => resolve()));
    vi.useRealTimers();
    vi.unstubAllEnvs();
    await origin.close();
    await api.close();
  });

  it("returns 503 without an OAuth challenge during a stop", async () => {
    await start();
    const response = await fetch(`${base}/mcp`, {
      method: "POST",
      headers: postHeaders,
      body: initializeBody,
    });
    expect(response.status).toBe(503);
    expect(response.headers.has("www-authenticate")).toBe(false);
    expect(response.headers.get("retry-after")).toBe("300");
    expect(await response.json()).toEqual({
      jsonrpc: "2.0",
      id: null,
      error: { code: -32000, message },
    });
    expect(api.requests).toHaveLength(0);
  });

  it("checks the route and origin before maintenance and serves metadata and health", async () => {
    await start();
    expect((await fetch(`${base}/bad`)).status).toBe(404);
    expect((await fetch(`${base}/mcp`)).status).toBe(405);
    expect(
      (
        await fetch(`${base}/mcp`, {
          method: "POST",
          headers: { origin: "https://other.example.test" },
        })
      ).status,
    ).toBe(403);
    expect(
      (await fetch(`${base}/.well-known/oauth-protected-resource`)).status,
    ).toBe(200);
    vi.stubEnv("APP_VERSION", "abc123");
    const health = await fetch(`${base}/healthz`);
    expect(health.status).toBe(200);
    expect(await health.json()).toEqual({
      ok: true,
      maintenance: true,
      version: "abc123",
    });
    expect(api.requests).toHaveLength(0);
  });

  it("skips the session and all tool requests during a stop", async () => {
    await start();
    for (const body of [
      initializeBody,
      JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      call,
    ]) {
      const response = await fetch(`${base}/mcp`, {
        method: "POST",
        headers,
        body,
      });
      expect(response.status).toBe(200);
      const { result } = await response.json();
      if (body === initializeBody)
        expect(result.serverInfo.name).toBe("deemus-mcp");
      else if (body === call)
        expect(result).toMatchObject({
          isError: true,
          structuredContent: {
            error: { code: "maintenance", status: 503, message },
          },
        });
      else expect(result.tools.length).toBeGreaterThan(0);
    }
    expect(api.requests).toHaveLength(0);
    expect(origin.requests).toHaveLength(1);
  });

  it("keeps an unverified call stopped while a poll resumes service", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    await start();
    const received = once(server, "request");
    const req = request(`${base}/mcp`, { method: "POST", headers });
    const reply = once(req, "response");
    req.write(call.slice(0, 1));
    await received;
    origin.respondWith(() => ({ status: 404 }));
    await vi.advanceTimersByTimeAsync(10_000);
    await expect
      .poll(
        async () => (await (await fetch(`${base}/healthz`)).json()).maintenance,
      )
      .toBe(false);
    req.end(call.slice(1));
    const [response] = await reply;
    let raw = "";
    for await (const chunk of response) raw += chunk;
    expect(JSON.parse(raw).result.structuredContent.error.code).toBe(
      "maintenance",
    );
    expect(api.requests).toHaveLength(0);
    expect(
      (await fetch(`${base}/mcp`, { method: "POST", body: call })).status,
    ).toBe(401);
  });

  it.each(["session", "tool"])(
    "refreshes on a maintenance response from the %s",
    async (stage) => {
      origin.respondWith(() => ({ status: 404 }));
      await start();
      origin.respondWith(() => ({
        body: {
          version: 1,
          maintenance: { stopped: true, ends_at: "2099-12-20T14:00:00Z" },
        },
      }));
      api.respondWith((req) =>
        stage === "tool" && req.path.endsWith("/session")
          ? undefined
          : { status: 503, body: { code: "maintenance", error: "API_MARKER" } },
      );
      const response = await fetch(`${base}/mcp`, {
        method: "POST",
        headers,
        body: call,
      });
      expect(response.status).toBe(200);
      expect(response.headers.has("www-authenticate")).toBe(false);
      const { result } = await response.json();
      expect(result.structuredContent.error).toEqual({
        code: "maintenance",
        status: 503,
        message:
          "現在メンテナンス中です（終了予定: 12月20日 23:00 日本時間）。この操作は実行されていません。終了後にもう一度実行してください。",
      });
      expect(JSON.stringify(result)).not.toContain("API_MARKER");
      expect(api.requests.map((r) => r.path)).toEqual(
        stage === "session"
          ? ["/api/v1/mcp/session"]
          : ["/api/v1/mcp/session", "/api/v1/mcp/projects"],
      );
      expect(origin.requests).toHaveLength(2);
    },
  );

  it("blocks the tool even if the status still looks normal after the session reports maintenance", async () => {
    origin.respondWith(() => ({ status: 404 }));
    await start();
    api.respondWith(() => ({ status: 503, body: { code: "maintenance" } }));
    const response = await fetch(`${base}/mcp`, {
      method: "POST",
      headers,
      body: call,
    });
    expect(response.status).toBe(200);
    expect((await response.json()).result.structuredContent.error).toEqual({
      code: "maintenance",
      status: 503,
      message,
    });
    expect(api.requests.map((r) => r.path)).toEqual(["/api/v1/mcp/session"]);
    expect(origin.requests).toHaveLength(2);
  });
});
