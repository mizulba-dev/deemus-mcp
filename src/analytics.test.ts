import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { gunzipSync } from "node:zlib";
import { expect, it, onTestFinished } from "vitest";
import { startMockApi } from "./testing/mock-api.js";
import { getRegisteredTools } from "./tool.js";

type Event = {
  uuid: string;
  event: string;
  distinct_id: string;
  properties: Record<string, unknown>;
};

async function start(token = "test-project", fail = false) {
  const api = await startMockApi();
  api.respondWith(({ path, headers }) => {
    const user = headers.authorization?.split(" ")[1];
    if (path === "/api/v1/mcp/session") {
      return {
        body: {
          scopes: ["deemus.read"],
          user_id: user === "old" ? undefined : user,
        },
      };
    }
    return user === "second"
      ? { status: 400, body: { error: "error-marker" } }
      : { body: { name: "result-marker" } };
  });
  const events: Event[] = [];
  const received = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const sink = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const raw = Buffer.concat(chunks);
    const body =
      req.headers["content-encoding"] === "gzip" ? gunzipSync(raw) : raw;
    const { batch } = JSON.parse(body.toString()) as { batch: Event[] };
    events.push(...batch);
    received.resolve();
    if (fail) await release.promise;
    res.writeHead(fail ? 400 : 200, { "content-type": "application/json" });
    res.end(
      JSON.stringify({
        results: Object.fromEntries(
          batch.map((e) => [e.uuid, { result: "ok" }]),
        ),
      }),
    );
  });
  sink.listen(0, "127.0.0.1");
  await once(sink, "listening");
  const child = spawn(process.execPath, ["--import", "tsx", "src/http.ts"], {
    env: {
      ...process.env,
      PORT: "0",
      HOST: "127.0.0.1",
      MCP_API_URL: api.url,
      SERVICE_STATUS_URL: "",
      POSTHOG_PROJECT_TOKEN: token,
      POSTHOG_HOST: `http://127.0.0.1:${(sink.address() as AddressInfo).port}`,
    },
  });
  const exited = once(child, "exit");
  onTestFinished(async () => {
    if (child.exitCode === null) child.kill("SIGKILL");
    release.resolve();
    sink.closeAllConnections();
    sink.close();
    await api.close();
  });
  let base = "";
  for await (const line of child.stderr.iterator({ destroyOnReturn: false })) {
    const address = line.toString().match(/listening on (127\.0\.0\.1:\d+)/);
    if (address) {
      base = "http://" + address[1];
      break;
    }
  }
  expect(base).not.toBe("");
  async function request(
    user: string,
    method = "tools/call",
    params: unknown = {
      name: "project_create",
      arguments: {
        name: "argument-marker",
        summary: "person@example.test 192.0.2.1",
        context: "intent-marker",
      },
    },
  ) {
    const res = await fetch(base + "/mcp", {
      method: "POST",
      headers: {
        accept: "application/json, text/event-stream",
        "content-type": "application/json",
        authorization: "Bearer " + user,
        "x-forwarded-for": "192.0.2.1",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
    return (await res.json()).result;
  }
  async function stop() {
    child.kill("SIGTERM");
    expect(await exited).toEqual([0, null]);
    return events;
  }
  return {
    request,
    stop,
    received: received.promise,
    release: release.resolve,
  };
}

it("sends only registered tool names, outcomes and durations for each user on SIGTERM", async () => {
  const { request, stop } = await start();
  await request("first", "initialize", {
    protocolVersion: "2025-03-26",
    capabilities: {},
    clientInfo: { name: "client-marker", version: "0" },
  });
  expect((await request("first", "tools/list", {})).tools).toEqual(
    getRegisteredTools().map((t) => t.definition),
  );
  const [success, failure] = await Promise.all([
    request("first"),
    request("second"),
  ]);
  expect(success.structuredContent).toEqual({ name: "result-marker" });
  expect(failure.isError).toBe(true);
  await request("first", "tools/call", { name: "unknown-marker" });
  const events = await stop();
  expect(JSON.stringify(events)).not.toMatch(
    /marker|person@example|192\.0\.2\.1|\$ip|email/,
  );
  expect(events).toHaveLength(2);
  for (const user of ["first", "second"]) {
    const e = events.find((e) => e.distinct_id === user);
    expect(e?.event).toBe("$mcp_tool_call");
    expect(e?.properties).toEqual({
      $mcp_tool_name: "project_create",
      $mcp_is_error: user === "second",
      $mcp_duration_ms: expect.any(Number),
      $geoip_disable: true,
    });
  }
});

it.each([
  ["old API", "old", "test-project"],
  ["empty token", "first", ""],
])(
  "%s: still returns the tool result without sending events",
  async (_, user, token) => {
    const { request, stop } = await start(token);
    expect((await request(user)).structuredContent).toEqual({
      name: "result-marker",
    });
    expect(await stop()).toEqual([]);
  },
);

it("does not wait for a slow delivery or change the result on failure", async () => {
  const { request, stop, received, release } = await start(
    "test-project",
    true,
  );
  await Promise.all(Array.from({ length: 20 }, () => request("first")));
  await received;
  expect((await request("first")).structuredContent).toEqual({
    name: "result-marker",
  });
  release();
  expect(await stop()).toHaveLength(21);
});
