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

async function start(token = "test-project", fail = false, preload?: string) {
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
  const args = ["--import", "tsx"];
  if (preload)
    args.push(
      "--import",
      "data:text/javascript," + encodeURIComponent(preload),
    );
  const child = spawn(process.execPath, [...args, "src/http.ts"], {
    stdio: ["pipe", "pipe", "pipe", "ipc"],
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
    if (child.exitCode === null && child.signalCode === null) {
      child.kill("SIGKILL");
      await exited;
    }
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
    headers: Record<string, string> = {},
  ) {
    const res = await fetch(base + "/mcp", {
      method: "POST",
      headers: {
        accept: "application/json, text/event-stream",
        "content-type": "application/json",
        authorization: "Bearer " + user,
        "x-forwarded-for": "192.0.2.1",
        ...headers,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
    expect(res.status).toBe(200);
    return (await res.json()).result;
  }
  async function waitForExit() {
    expect(await exited).toEqual([0, null]);
    return events;
  }
  function stop() {
    child.kill("SIGTERM");
    return waitForExit();
  }
  return {
    waitForExit,
    api,
    child,
    exited,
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

const fastShutdown = `
  process.once("SIGTERM", () => {
    const timer = globalThis.setTimeout;
    globalThis.setTimeout = (fn, ms, ...args) =>
      timer(fn, ms === 5000 ? 250 : ms / 4, ...args);
  });
`;

it("exits on SIGTERM even when the API and analytics never respond", async () => {
  const { api, child, exited, request, waitForExit, received } = await start(
    "test-project",
    true,
    fastShutdown + 'process.once("message", () => process.send("alive"));',
  );
  await request("first");
  const pending = Promise.withResolvers<void>();
  api.respondWith(() => {
    pending.resolve();
    return new Promise<never>(() => {});
  });
  const blocked = request("blocked").catch((error) => error);
  await pending.promise;

  const started = performance.now();
  child.kill("SIGTERM");
  expect(await blocked).toMatchObject({ name: "TypeError" });
  expect(child.exitCode).toBeNull();
  const reply = once(child, "message");
  child.send("ping", () => {});
  expect((await Promise.race([reply, exited]))[0]).toBe("alive");
  await received;
  expect((await waitForExit()).map((e) => e.distinct_id)).toEqual(["first"]);
  expect(performance.now() - started).toBeLessThan(2_000);
});

it("flushes the result of an in-flight tool call after SIGTERM", async () => {
  const { api, child, request, stop } = await start(
    "test-project",
    false,
    'process.once("SIGTERM", () => setImmediate(() => process.send("stopping")));',
  );
  const pending = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  api.respondWith(async ({ path }) => {
    if (path === "/api/v1/mcp/session")
      return { body: { scopes: ["deemus.read"], user_id: "last" } };
    pending.resolve();
    await release.promise;
    return { body: { name: "result-marker" } };
  });
  const result = request("last", "tools/call", undefined, {
    connection: "close",
  });
  await pending.promise;

  const stopping = once(child, "message");
  const stopped = stop();
  expect((await stopping)[0]).toBe("stopping");
  release.resolve();
  expect((await result).structuredContent).toEqual({ name: "result-marker" });
  expect((await stopped).map((e) => e.distinct_id)).toEqual(["last"]);
});

it("exits on SIGTERM even when analytics shutdown never resolves", async () => {
  const { child, stop } = await start(
    "test-project",
    false,
    fastShutdown +
      `
    import { PostHog } from "${import.meta.resolve("posthog-node")}";
    PostHog.prototype.shutdown = () => {
      process.send("shutdown");
      setInterval(() => {}, 1000);
      return new Promise(() => {});
    };
  `,
  );
  const shuttingDown = once(child, "message");
  const started = performance.now();
  const [message] = await Promise.all([shuttingDown, stop()]);
  expect(message[0]).toBe("shutdown");
  expect(performance.now() - started).toBeLessThan(2_000);
  // 起動の遅れを含む上限。終了までの速さは上の 2 秒で確かめる。
}, 30_000);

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
