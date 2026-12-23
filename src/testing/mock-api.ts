import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

export interface RecordedRequest {
  method: string;
  path: string;
  headers: Record<string, string | string[] | undefined>;
  body: unknown;
}

export interface MockApiResponse {
  delayMs?: number;
  status?: number;
  body?: unknown;
  headers?: Record<string, string>;
}

type Responder = (
  request: RecordedRequest,
) => MockApiResponse | undefined | Promise<MockApiResponse | undefined>;

export interface MockApi {
  url: string;
  requests: RecordedRequest[];
  respondWith: (handler: Responder) => void;
  close: () => Promise<void>;
}

export async function startMockApi(): Promise<MockApi> {
  const requests: RecordedRequest[] = [];
  let responder: Responder = () => undefined;

  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", async () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      const recorded: RecordedRequest = {
        method: req.method ?? "",
        path: req.url ?? "",
        headers: req.headers,
        body: raw ? JSON.parse(raw) : undefined,
      };
      requests.push(recorded);
      const response = (await responder(recorded)) ?? { body: { ok: true } };
      res.writeHead(response.status ?? 200, {
        "content-type": "application/json",
        ...response.headers,
      });
      const finish = () => res.end(JSON.stringify(response.body ?? {}));
      if (response.delayMs) {
        res.flushHeaders();
        const timer = setTimeout(finish, response.delayMs);
        res.once("close", () => clearTimeout(timer));
      } else {
        finish();
      }
    });
  });

  await new Promise<void>((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve()),
  );
  const port = (server.address() as AddressInfo).port;

  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    respondWith: (handler) => {
      responder = handler;
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
