import type { AddressInfo } from "node:net";
import { beforeAll, describe, expect, it } from "vitest";
import { startHttpMcpServer } from "./http.js";
import { startMockApi } from "./testing/mock-api.js";

type Schema = Record<string, unknown> & {
  properties?: Record<string, Schema>;
  items?: Schema;
};

interface ListedTool {
  name: string;
  inputSchema: Schema;
  securitySchemes?: unknown;
  _meta?: { securitySchemes?: unknown };
}

const id = { minimum: 1 };
const text = (maxLength: number) => ({ maxLength });
const required = (maxLength: number) => ({ minLength: 1, maxLength });
const month = { pattern: "^$|^[0-9]{4}-(0[1-9]|1[0-2])$" };

const project = {
  name: required(100),
  summary: text(1000),
  repo_names: { maxItems: 10 },
  "repo_names[]": required(100),
  role: text(100),
  scale: text(100),
  start_period: month,
  end_period: month,
};

const detail = (prefix: string) => ({
  ...Object.fromEntries(
    [
      "situation",
      "decision",
      "reason",
      "hard_part",
      "ai_proposal",
      "ai_reason",
      "own_reason",
      "request",
      "why_needed",
      "conditions",
      "verified",
    ].map((key) => [`${prefix}.${key}`, text(2000)]),
  ),
  [`${prefix}.options`]: { maxItems: 6 },
  [`${prefix}.options[].label`]: required(300),
  [`${prefix}.ai_decisions`]: { maxItems: 10 },
  [`${prefix}.ai_decisions[]`]: required(300),
});

const LIMITS: Record<string, Record<string, object>> = {
  project_list: {},
  project_create: project,
  project_context: { project_id: id },
  project_update: { project_id: id, ...project },
  project_merge: { project_id: id, into_project_id: id },
  project_delete: { project_id: id },
  workstream_update: {
    workstream_id: id,
    name: required(80),
    summary: text(200),
  },
  workstream_merge: { workstream_id: id, into_workstream_id: id },
  workstream_scope_set: {
    items: { minItems: 1, maxItems: 100 },
    "items[].workstream_id": id,
  },
  judgment_add: {
    project_id: id,
    "source.tool": text(40),
    "source.session_id": text(100),
    judgments: { minItems: 1, maxItems: 20 },
    "judgments[].title": required(80),
    ...detail("judgments[].detail"),
    "judgments[].outcome": text(2000),
    "judgments[].evidence": { maxItems: 3 },
    "judgments[].evidence[]": required(200),
    "judgments[].decided_on": {
      pattern: "^$|^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$",
    },
    "judgments[].supersedes": { maxItems: 10 },
    "judgments[].supersedes[]": id,
    "judgments[].workstream.id": { minimum: 0 },
    "judgments[].workstream.name": text(80),
    "judgments[].workstream.summary": text(200),
  },
  judgment_search: {
    project_id: id,
    query: text(200),
    session_id: text(100),
    limit: { minimum: 1, maximum: 20, default: 10 },
  },
  judgment_get: { judgment_id: id },
  judgment_update: {
    judgment_id: id,
    title: required(80),
    ...detail("detail"),
    evidence: { maxItems: 3 },
    "evidence[]": required(200),
    "workstream.id": { minimum: 0 },
    "workstream.project_id": { minimum: 0 },
    "workstream.name": text(80),
    "workstream.summary": text(200),
    outcome: required(2000),
    reason: required(2000),
    superseded_by_id: id,
  },
  judgment_discard: { judgment_id: id },
  judgment_scope_list: {
    project_id: id,
    before_id: id,
    limit: { minimum: 1, maximum: 100, default: 50 },
  },
  judgment_scope_set: {
    items: { minItems: 1, maxItems: 100 },
    "items[].judgment_id": id,
  },
  skill_list: {},
  skill_add: { name: required(40) },
  skill_update: { skill_id: id, name: required(40) },
  skill_merge: { skill_id: id, into_skill_id: id },
  skill_suggestion_discard: { name: { minLength: 1 } },
  work_principles_context: { before_id: id },
  work_principles_propose: {
    candidates: { maxItems: 5 },
    "candidates[].title": required(80),
    "candidates[].body": text(600),
    "candidates[].evidence_ids": { minItems: 2, maxItems: 10 },
    "candidates[].evidence_ids[]": id,
  },
  work_principles_update: {
    principle_id: id,
    title: required(80),
    body: text(600),
  },
  work_principles_adopt: {
    principle_id: id,
    title: required(80),
    body: text(600),
  },
  work_principles_discard: { principle_id: id },
  publish_context: { project_id: id, before_id: id },
  publish_suggest: {
    project_id: id,
    judgments: { maxItems: 50 },
    "judgments[].id": id,
    "judgments[].reason": required(200),
    projects: { maxItems: 20 },
    "projects[].id": id,
    "projects[].reason": required(200),
  },
  publish_page_get: {},
};

const SCOPES: Record<string, string> = {
  project_list: "deemus.read",
  project_create: "deemus.write",
  project_context: "deemus.read",
  project_update: "deemus.write",
  project_merge: "deemus.write",
  project_delete: "deemus.write",
  workstream_update: "deemus.write",
  workstream_merge: "deemus.write",
  workstream_scope_set: "deemus.write",
  judgment_add: "deemus.write",
  judgment_search: "deemus.read",
  judgment_get: "deemus.read",
  judgment_update: "deemus.write",
  judgment_discard: "deemus.write",
  judgment_scope_list: "deemus.read",
  judgment_scope_set: "deemus.write",
  skill_list: "deemus.read",
  skill_add: "deemus.write",
  skill_update: "deemus.write",
  skill_merge: "deemus.write",
  skill_suggestion_discard: "deemus.write",
  work_principles_context: "deemus.read",
  work_principles_propose: "deemus.write",
  work_principles_update: "deemus.write",
  work_principles_adopt: "deemus.write",
  work_principles_discard: "deemus.write",
  publish_context: "deemus.read",
  publish_suggest: "deemus.write",
  publish_page_get: "deemus.read",
};

const NOT_LIMITS = new Set([
  "type",
  "description",
  "enum",
  "properties",
  "required",
  "items",
]);

function limitsOf(schema: Schema, path = ""): Record<string, object> {
  const own = Object.fromEntries(
    Object.entries(schema).filter(([key]) => !NOT_LIMITS.has(key)),
  );
  return {
    ...(Object.keys(own).length > 0 ? { [path]: own } : {}),
    ...Object.assign(
      {},
      ...Object.entries(schema.properties ?? {}).map(([key, child]) =>
        limitsOf(child, path ? `${path}.${key}` : key),
      ),
    ),
    ...(schema.items ? limitsOf(schema.items, `${path}[]`) : {}),
  };
}

describe("tools/list", () => {
  let tools: ListedTool[];

  // SDK の Client は知らない項目を落としうるので、HTTP の応答をそのまま読む。
  beforeAll(async () => {
    const api = await startMockApi();
    const server = await startHttpMcpServer({
      apiUrl: api.url,
      serviceStatusUrl: "",
      host: "127.0.0.1",
      port: 0,
    });
    const { port } = server.address() as AddressInfo;
    const response = await fetch(`http://127.0.0.1:${port}/mcp`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        authorization: "Bearer oat_x",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    tools = (await response.json()).result.tools;
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await api.close();
  });

  it("annotates the arguments with the limits the API checks", () => {
    expect(
      Object.fromEntries(
        tools.map((tool) => [tool.name, limitsOf(tool.inputSchema)]),
      ),
    ).toEqual(LIMITS);
  });

  it("declares the OAuth scope the API requires on every tool, at the top level and in _meta", () => {
    expect(
      Object.fromEntries(
        tools.map((tool) => [
          tool.name,
          { top: tool.securitySchemes, meta: tool._meta?.securitySchemes },
        ]),
      ),
    ).toEqual(
      Object.fromEntries(
        Object.entries(SCOPES).map(([name, scope]) => {
          const schemes = [{ type: "oauth2", scopes: [scope] }];
          return [name, { top: schemes, meta: schemes }];
        }),
      ),
    );
  });
});
