import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createMcpServer } from "./server.js";
import { normalStatus, type ServiceStatus } from "./service-status/parse.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApiClient } from "./services/api/index.js";
import { getRegisteredTools, validateArgs } from "./tool.js";
import { InvalidInputError, requireId } from "./handlers/common.js";
import { startMockApi, type MockApi } from "./testing/mock-api.js";

const tools = getRegisteredTools();
const byName = (name: string) => {
  const tool = tools.find((t) => t.definition.name === name);
  if (!tool) throw new Error(`missing tool ${name}`);
  return tool;
};

const judgmentsBody = {
  source: { tool: "claude-code", session_id: "session-1" },
  judgments: [
    {
      title: "Retry failed payments",
      involvement: "self",
      detail: {
        situation: "Payments fail at random.",
        decision: "Retry up to three times.",
        reason: "",
      },
      workstream: {
        name: "Payment retry",
        summary: "Retries failed payments.",
      },
    },
  ],
};

const annotationCases = [
  { name: "skill_list", readOnly: true, idempotent: true, destructive: false },
  { name: "skill_add", readOnly: false, idempotent: true, destructive: false },
  {
    name: "skill_update",
    readOnly: false,
    idempotent: true,
    destructive: true,
  },
  {
    name: "skill_merge",
    readOnly: false,
    idempotent: false,
    destructive: true,
  },
  {
    name: "skill_suggestion_discard",
    readOnly: false,
    idempotent: true,
    destructive: true,
  },
  {
    name: "project_update",
    readOnly: false,
    idempotent: true,
    destructive: true,
  },
  {
    name: "project_delete",
    readOnly: false,
    idempotent: true,
    destructive: true,
  },
  {
    name: "workstream_update",
    readOnly: false,
    idempotent: true,
    destructive: true,
  },
  {
    name: "workstream_merge",
    readOnly: false,
    idempotent: false,
    destructive: true,
  },
  {
    name: "workstream_scope_set",
    readOnly: false,
    idempotent: true,
    destructive: true,
  },
  {
    name: "judgment_get",
    readOnly: true,
    idempotent: true,
    destructive: false,
  },
  {
    name: "project_list",
    readOnly: true,
    idempotent: true,
    destructive: false,
  },
  {
    name: "project_create",
    readOnly: false,
    idempotent: true,
    destructive: false,
  },
  {
    name: "project_context",
    readOnly: false,
    idempotent: true,
    destructive: false,
  },
  {
    name: "project_merge",
    readOnly: false,
    idempotent: false,
    destructive: true,
  },
  {
    name: "judgment_add",
    readOnly: false,
    idempotent: false,
    destructive: false,
  },
  {
    name: "judgment_search",
    readOnly: true,
    idempotent: true,
    destructive: false,
  },
  {
    name: "judgment_update",
    readOnly: false,
    idempotent: true,
    destructive: true,
  },
  {
    name: "judgment_discard",
    readOnly: false,
    idempotent: true,
    destructive: true,
  },
  {
    name: "judgment_scope_list",
    readOnly: true,
    idempotent: true,
    destructive: false,
  },
  {
    name: "judgment_scope_set",
    readOnly: false,
    idempotent: true,
    destructive: true,
  },
  {
    name: "work_principles_context",
    readOnly: true,
    idempotent: true,
    destructive: false,
  },
  {
    name: "work_principles_propose",
    readOnly: false,
    idempotent: false,
    destructive: false,
  },
  {
    name: "work_principles_update",
    readOnly: false,
    idempotent: true,
    destructive: true,
  },
  {
    name: "work_principles_adopt",
    readOnly: false,
    idempotent: false,
    destructive: true,
  },
  {
    name: "work_principles_discard",
    readOnly: false,
    idempotent: true,
    destructive: true,
  },
  {
    name: "publish_context",
    readOnly: true,
    idempotent: true,
    destructive: false,
  },
  {
    name: "publish_suggest",
    readOnly: false,
    idempotent: false,
    destructive: true,
  },
  {
    name: "publish_page_get",
    readOnly: true,
    idempotent: true,
    destructive: false,
  },
];

const BILLING_WORDS =
  /\bPro\b|\bplans?\b|upgrade|payment|billing|subscri|\bprices?\b|https?:|プラン|料金|支払い|アップグレード/i;

describe("tool definitions", () => {
  it("registers exactly the twenty-nine tools in order", () => {
    expect(tools.map((t) => t.definition.name)).toEqual([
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
  });

  it.each(annotationCases)(
    "annotates $name (readOnly=$readOnly, idempotent=$idempotent, destructive=$destructive)",
    ({ name, readOnly, idempotent, destructive }) => {
      const { annotations } = byName(name).definition;
      expect(annotations?.readOnlyHint).toBe(readOnly);
      expect(annotations?.idempotentHint).toBe(idempotent);
      expect(annotations?.destructiveHint).toBe(destructive);
      expect(annotations?.openWorldHint).toBe(false);
    },
  );

  it("describes the rules of judgment_add", () => {
    const { description } = byName("judgment_add").definition;
    for (const phrase of [
      "project_context first",
      "existing workstream",
      "needs_workstream_choice",
      "ask the user",
      "leave the reason empty",
      "secrets",
      "no candidates, or with reason similarity_unavailable",
      "sending the same request again usually returns the same result",
      "send only the first one with the new workstream.name",
      "the workstream.id returned for it",
      "Do not send create_new=true again with a reworded name",
      "the exact same name reuses the existing one",
      "one decision in a specific situation",
      "Skip trivial things",
      "self when the user rejected the AI's proposal",
      "adopted when the user accepted the AI's approach as it was",
      "one judgment for the whole task, with the AI's choices in ai_decisions",
      "never the AI's",
      "send only judgments made since the last call",
      "When the response has work_principles_hint, do not mention it unless the user asked about summing up their work principles",
      "maintenance_notice",
    ]) {
      expect(description).toContain(phrase);
    }
  });

  it("describes the rules of the editing tools", () => {
    const expectations: Record<string, string[]> = {
      project_delete: ["discarded ones included", "asked to delete it"],
      skill_add: [
        "only when the user asked to add that name",
        "linked_judgments",
      ],
      skill_merge: ["cannot be undone", "asked to merge"],
      skill_suggestion_discard: ["decided not to add that name"],
      workstream_merge: ["cannot be undone", "asked to merge"],
      project_create: [
        "do not invent one",
        "same name",
        "returned unchanged with created=false",
        "The supplied fields are not applied",
      ],
      project_update: ["do not invent one"],
      judgment_get: ["every field"],
      judgment_update: [
        "a kind you leave out keeps its names",
        "may belong to another project",
        "same shape as judgment_get",
      ],
      judgment_search: ["session_id narrows the results"],
      judgment_add: ["daily_remaining", "retry_at"],
    };
    for (const [name, phrases] of Object.entries(expectations)) {
      const { description } = byName(name).definition;
      for (const phrase of phrases) {
        expect(description, name).toContain(phrase);
      }
    }
  });

  it("describes the rules of judgment_discard", () => {
    const { description } = byName("judgment_discard").definition;
    for (const phrase of [
      "only when the user asked to discard it",
      "is not recorded again",
    ]) {
      expect(description).toContain(phrase);
    }
  });

  it("describes the rules of project_merge", () => {
    const { description } = byName("project_merge").definition;
    for (const phrase of [
      "cannot be undone",
      "get the user's confirmation",
      "exactly the same name",
    ]) {
      expect(description).toContain(phrase);
    }
  });

  it("describes the judgments work_principles_context returns", () => {
    const { description } = byName("work_principles_context").definition;
    for (const phrase of [
      "judgments that set a direction",
      "delegated judgments",
      "scope local",
      "neither options nor a reason",
      "decision (",
      "rejected_options (",
      "next_before_id",
      "up to 50 per call",
      "Only the first call (without before_id)",
      "project_kind (work or personal)",
      "later calls leave principles out",
      "area (the name of the domain skill it is grouped by, or null)",
    ]) {
      expect(description).toContain(phrase);
    }
  });

  it("describes the rules of work_principles_propose", () => {
    const { description } = byName("work_principles_propose").definition;
    for (const phrase of [
      "work_principles_context first",
      "0 to 5 candidates",
      "candidates empty",
      "2 to 10 judgment ids",
      "show adopted ones to other people",
      "the purpose it serves",
      "premise",
      "cutting corners",
      "same purpose as one candidate",
      "premise only from what the judgments show",
      "prioritize A over B",
      "when ..., choose ...",
      "how to operate or instruct the AI",
      "confirmation procedures and checklists",
      "at least 2 judgments from different situations",
      "never rephrase a single judgment",
      "general lesson",
      "already has",
      "duplicate",
      "invalid",
      "secrets",
      "Deemus sets the area of each saved candidate",
      "do not send one",
    ]) {
      expect(description).toContain(phrase);
    }
  });

  it("describes publish_context", () => {
    const { description } = byName("publish_context").definition;
    for (const phrase of [
      "only when the user asked you to suggest",
      "up to 50 per call",
      "needs_reason (",
      "previously (null, adopted or dismissed",
      "only the first call (without before_id)",
      "next_before_id",
      "delegated judgments are left out",
      "view set to projects",
      "candidate_count",
      "needs_reason_count",
      "workstreams scoped as minor",
      "outcome (",
    ]) {
      expect(description).toContain(phrase);
    }
  });

  it("describes publish_page_get", () => {
    const { description } = byName("publish_page_get").definition;
    for (const phrase of [
      "not the current marks",
      "when the user asks you to read or review",
      "changes nothing",
      "pending_changes (",
      "highlighted",
      "They are not judgment ids",
    ]) {
      expect(description).toContain(phrase);
    }
  });

  it("describes the rules of publish_suggest", () => {
    const { description, inputSchema } = byName("publish_suggest").definition;
    for (const phrase of [
      "only when the user asked you to suggest",
      "never after recording or on your own",
      "publish_context first",
      "read every page of the project",
      "Send one project per call",
      "replaced by this call",
      "suggestions for other projects stay",
      "at most 3 of them with needs_reason true",
      "project of kind work",
      "1 to 200 characters",
      "Do not guess a reason",
      "changes no mark and shows nothing",
      "skip_reason",
      "pending_count",
      "secrets",
      "unhighlight",
      "already_hidden",
      "even when the user's own reason is empty",
      "hide to one shown now",
      "send only hide for it",
    ]) {
      expect(description.toLowerCase()).toContain(phrase.toLowerCase());
    }
    expect(inputSchema.required).toEqual(["judgments", "projects"]);
    const item = (
      inputSchema.properties as Record<
        string,
        { items: { properties: Record<string, { enum?: string[] }> } }
      >
    ).judgments.items;
    expect(item.properties.action.enum).toEqual([
      "show",
      "highlight",
      "hide",
      "unhighlight",
    ]);
  });

  it("describes the rules of the work principle editing tools", () => {
    const expectations: Record<string, string[]> = {
      work_principles_update: [
        "only when the user asked to rewrite it",
        "never on your own judgment",
        "a field you leave out keeps its value",
        "cuts body at 300 characters",
        "first work_principles_context response",
        "only when the user asked to change the area",
        "only a domain skill name the user has",
        "nothing changes, so tell the user the error",
      ],
      work_principles_adopt: [
        "only when the user asked to adopt it",
        "never on your own judgment",
        "send title and body with this call",
        "a field you leave out keeps its value",
        "nothing changes, the wording included",
        "conflict",
        "first work_principles_context response",
      ],
      work_principles_discard: [
        "only when the user asked to drop or delete it",
        "never on your own judgment",
        "cannot be undone",
        "the next time the user updates that page",
        "first work_principles_context response",
      ],
    };
    for (const [name, phrases] of Object.entries(expectations)) {
      const { description, inputSchema } = byName(name).definition;
      expect(inputSchema.required, name).toEqual(["principle_id"]);
      for (const phrase of phrases) {
        expect(description, name).toContain(phrase);
      }
    }
  });

  it("describes judgment_search and judgment_update", () => {
    const search = byName("judgment_search").definition.description;
    for (const phrase of [
      "Use this when the user asks what they decided or rejected before, or asks you to design, plan or refactor something in a repository",
      "search the earlier decisions before you propose",
      "repo_names",
      "do not search",
      "do not ask the user",
      "do not create a project",
      "Without a repository, call it only when the user asked you",
      "ask which project they mean",
      "When the user asked you to search and none or several fit, ask which project they mean",
      "include_superseded",
    ]) {
      expect(search).toContain(phrase);
    }
    expect(search).not.toContain("automatically");
    const update = byName("judgment_update").definition.description;
    for (const phrase of [
      "never fill outcome or reason in by guessing",
      "title replaces the title",
      "keys you leave out keep their values",
      "reason and own_reason cannot be sent in detail",
      "send [] to remove them",
      "own_reason",
      "delegated",
      "send null to undo it",
    ]) {
      expect(update).toContain(phrase);
    }
    const { detail } = byName("judgment_update").definition.inputSchema
      .properties as {
      detail: { properties: Record<string, { description: string }> };
    };
    for (const key of ["reason", "own_reason"]) {
      expect(detail.properties[key].description, key).toContain(
        "Rejected here",
      );
    }
    expect(byName("judgment_add").definition.description).toContain(
      "judgment_search",
    );
  });

  it("exposes supersedes on each judgment of judgment_add", () => {
    const schema = byName("judgment_add").definition.inputSchema as {
      properties: {
        judgments: {
          items: { properties: { supersedes: { maxItems: number } } };
        };
      };
    };
    expect(
      schema.properties.judgments.items.properties.supersedes.maxItems,
    ).toBe(10);
  });

  it("exposes scope as direction or local on judgment_add and judgment_update", () => {
    const add = byName("judgment_add").definition.inputSchema as {
      properties: {
        judgments: {
          items: { properties: { scope: { enum: string[] } } };
        };
      };
    };
    expect(add.properties.judgments.items.properties.scope.enum).toEqual([
      "direction",
      "local",
    ]);
    const update = byName("judgment_update").definition.inputSchema
      .properties as {
      scope: { type: string; enum: string[] };
    };
    expect(update.scope).toMatchObject({
      type: "string",
      enum: ["direction", "local"],
    });
    expect(byName("judgment_add").definition.description).toContain(
      "if unsure, direction",
    );
    expect(byName("judgment_add").definition.description).toContain(
      "technical spikes or prototypes",
    );
    expect(
      (
        byName("judgment_add").definition.inputSchema.properties as {
          judgments: {
            items: {
              properties: { scope: { description: string } };
            };
          };
        }
      ).judgments.items.properties.scope.description,
    ).toContain("technical spikes or prototypes");
    expect(byName("judgment_update").definition.description).toContain(
      "judgment_scope_set never overwrites it",
    );
    for (const name of ["judgment_get", "judgment_search"]) {
      expect(byName(name).definition.description, name).toContain(
        "scope_by_user",
      );
    }
  });

  it("exposes major or minor scope on judgment_add workstream, workstream_update and workstream_scope_set", () => {
    const add = byName("judgment_add").definition.inputSchema as {
      properties: {
        judgments: {
          items: {
            properties: {
              workstream: {
                properties: { scope: { type: string; enum: string[] } };
              };
            };
          };
        };
      };
    };
    expect(
      add.properties.judgments.items.properties.workstream.properties.scope,
    ).toMatchObject({
      type: "string",
      enum: ["major", "minor"],
    });

    const update = byName("workstream_update").definition;
    expect(
      (
        update.inputSchema.properties as {
          scope: { type: string; enum: string[] };
        }
      ).scope,
    ).toMatchObject({
      type: "string",
      enum: ["major", "minor"],
    });
    expect(update.description).toContain(
      "workstream_scope_set never overwrites it",
    );

    const scopeSet = byName("workstream_scope_set").definition;
    expect(scopeSet.inputSchema.required).toEqual(["items"]);
    const itemsSchema = scopeSet.inputSchema.properties.items as {
      minItems: number;
      maxItems: number;
      items: {
        properties: { scope: { type: string; enum: string[] } };
        required: string[];
      };
    };
    expect(itemsSchema.minItems).toBe(1);
    expect(itemsSchema.maxItems).toBe(100);
    expect(itemsSchema.items.required).toEqual(["workstream_id", "scope"]);
    expect(itemsSchema.items.properties.scope).toMatchObject({
      type: "string",
      enum: ["major", "minor"],
    });
    expect(scopeSet.description).toContain("skipped_user_set");
    expect(scopeSet.description).toContain("only when the user asked");

    const projectContextDesc = byName("project_context").definition.description;
    for (const phrase of [
      "scope",
      "scope_by_user",
      "front_count",
      "workstream_scope_set",
    ]) {
      expect(projectContextDesc).toContain(phrase);
    }
    expect(byName("publish_context").definition.description).toContain(
      "workstream_scope",
    );
  });

  it("describes judgment_scope_list and judgment_scope_set", () => {
    const list = byName("judgment_scope_list").definition;
    expect(list.inputSchema.required).toEqual(["project_id"]);
    expect(list.description).toContain("next_before_id");
    expect(list.description).toContain("only when the user asked");
    const set = byName("judgment_scope_set").definition;
    expect(set.inputSchema.required).toEqual(["items"]);
    expect(
      (set.inputSchema.properties.items as { maxItems: number }).maxItems,
    ).toBe(100);
    expect(set.description).toContain("skipped_user_set");
    expect(set.description).toContain("only when the user asked");
  });

  it("does not expose a public mark on judgment_add", () => {
    expect(JSON.stringify(byName("judgment_add").definition)).not.toContain(
      "public",
    );
  });
});

describe("validateArgs", () => {
  it("accepts empty arguments for project_list", () => {
    const def = byName("project_list").definition;
    expect(validateArgs(def, undefined)).toBeNull();
    expect(validateArgs(def, {})).toBeNull();
  });

  it("requires name for project_create", () => {
    const def = byName("project_create").definition;
    expect(validateArgs(def, {})).toBe("name is required");
    expect(validateArgs(def, { name: "Example Project" })).toBeNull();
  });

  it.each(["project_create", "project_update"])(
    "%s accepts optional project details as strings",
    (name) => {
      const def = byName(name).definition;
      const required =
        name === "project_create" ? { name: "Example" } : { project_id: 12 };
      expect(validateArgs(def, required)).toBeNull();
      expect(def.inputSchema.properties.kind).toMatchObject({
        enum: ["work", "personal"],
      });
      for (const key of [
        "kind",
        "role",
        "scale",
        "start_period",
        "end_period",
      ]) {
        expect(validateArgs(def, { ...required, [key]: null })).toBe(
          `${key} must be of type string`,
        );
      }
    },
  );

  it("requires project_id as an integer for project_context", () => {
    const def = byName("project_context").definition;
    expect(validateArgs(def, {})).toBe("project_id is required");
    expect(validateArgs(def, { project_id: "1" })).toBe(
      "project_id must be of type integer",
    );
    expect(validateArgs(def, { project_id: 1 })).toBeNull();
  });

  it("exposes workstream as the required grouping of each judgment", () => {
    const schema = byName("judgment_add").definition.inputSchema as {
      properties: {
        judgments: {
          items: {
            properties: Record<string, { properties?: object }>;
            required: string[];
          };
        };
      };
    };
    const item = schema.properties.judgments.items;
    expect(item.required).toContain("workstream");
    expect(Object.keys(item.properties.workstream.properties ?? {})).toEqual([
      "id",
      "name",
      "summary",
      "create_new",
      "scope",
    ]);
  });

  it("does not mention public in any tool definition", () => {
    for (const tool of tools) {
      expect(JSON.stringify(tool.definition)).not.toMatch(/public/i);
    }
  });

  it("does not mention plans, prices, payments or URLs in any tool definition", () => {
    for (const tool of tools) {
      expect(
        JSON.stringify(tool.definition).replace(
          "asks you to design, plan or refactor something",
          "",
        ),
      ).not.toMatch(BILLING_WORDS);
    }
  });

  it("describes the failures of project_create and judgment_add", () => {
    const create = byName("project_create").definition.description;
    expect(create).toContain("project_limit");
    expect(create).toContain("read_only");
    expect(create).toContain("sending the request again does not solve either");
    const add = byName("judgment_add").definition.description;
    expect(add).toContain("fails with read_only");
    expect(byName("project_delete").definition.description).not.toMatch(
      /project_limit|read_only/,
    );
  });

  it("does not mention the old name feature in any tool definition", () => {
    for (const tool of tools) {
      expect(JSON.stringify(tool.definition)).not.toMatch(/feature/i);
    }
  });

  it("requires project_id, source and judgments for judgment_add", () => {
    const def = byName("judgment_add").definition;
    expect(validateArgs(def, { source: {}, judgments: [] })).toBe(
      "project_id is required",
    );
    expect(validateArgs(def, { project_id: 1, judgments: [] })).toBe(
      "source is required",
    );
    expect(validateArgs(def, { project_id: 1, source: {} })).toBe(
      "judgments is required",
    );
    expect(
      validateArgs(def, { project_id: 1, source: {}, judgments: {} }),
    ).toBe("judgments must be of type array");
  });
});

describe("requireId", () => {
  it("returns a positive integer as a string", () => {
    expect(requireId({ id: 42 }, "id")).toBe("42");
    expect(requireId({ id: "7" }, "id")).toBe("7");
  });

  it("rejects values that are not a positive integer", () => {
    for (const id of [0, -1, 1.5, "01", "1/2", "../x", "", undefined]) {
      expect(() => requireId({ id }, "id"), String(id)).toThrow(
        InvalidInputError,
      );
    }
  });
});

describe("tool to API mapping", () => {
  let api: MockApi;

  beforeEach(async () => {
    api = await startMockApi();
  });

  afterEach(async () => {
    await api.close();
  });

  it("project_list -> GET /api/v1/mcp/projects", async () => {
    const client = createApiClient(api.url, "oat_t");

    const result = await byName("project_list").handler({}, client);

    expect(result.isError).toBeFalsy();
    expect(api.requests).toHaveLength(1);
    expect(api.requests[0].method).toBe("GET");
    expect(api.requests[0].path).toBe("/api/v1/mcp/projects");
    expect(api.requests[0].headers.authorization).toBe("Bearer oat_t");
  });

  it("project_create -> POST /api/v1/mcp/projects with the given fields only", async () => {
    const client = createApiClient(api.url, "oat_t");

    const body = {
      name: "Example Project",
      repo_names: ["example-repo"],
      kind: "personal",
      role: "Designer",
      scale: "Solo",
      start_period: "2024-03",
      end_period: "2025-01",
    };
    const result = await byName("project_create").handler(
      { ...body, ignored: "x" },
      client,
    );

    expect(result.isError).toBeFalsy();
    expect(api.requests).toHaveLength(1);
    expect(api.requests[0].method).toBe("POST");
    expect(api.requests[0].path).toBe("/api/v1/mcp/projects");
    expect(api.requests[0].body).toEqual(body);
  });

  it("project_update -> PATCH /api/v1/mcp/projects/:id keeps empty strings", async () => {
    const client = createApiClient(api.url, "oat_t");
    const body = {
      kind: "work",
      role: "Developer",
      scale: "Team of five",
      start_period: "2024-08",
      end_period: "",
    };
    const result = await byName("project_update").handler(
      { project_id: 12, ...body, ignored: "x" },
      client,
    );

    expect(result.isError).toBeFalsy();
    expect(api.requests).toHaveLength(1);
    expect(api.requests[0].method).toBe("PATCH");
    expect(api.requests[0].path).toBe("/api/v1/mcp/projects/12");
    expect(api.requests[0].body).toEqual(body);
  });

  it("project_context -> GET /api/v1/mcp/projects/:id/context", async () => {
    const response = {
      project: { id: 12, name: "Example" },
      workstreams: [
        {
          id: 3,
          name: "Core setup",
          summary: "Initial setup",
          judgment_count: 4,
          front_count: 2,
          scope: null,
          scope_by_user: false,
        },
      ],
      skills: { tech: [], domain: [] },
      workstream_rule: "Group related judgments.",
    };
    api.respondWith(() => ({ body: response }));
    const client = createApiClient(api.url, "oat_t");

    const result = await byName("project_context").handler(
      { project_id: 12 },
      client,
    );

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual(response);
    expect(api.requests).toHaveLength(1);
    expect(api.requests[0].method).toBe("GET");
    expect(api.requests[0].path).toBe("/api/v1/mcp/projects/12/context");
  });

  it("judgment_add forwards workstream.scope for new workstreams", async () => {
    api.respondWith(() => ({
      body: { results: [{ status: "saved", judgment_id: 10 }] },
    }));
    const client = createApiClient(api.url, "oat_t");
    const payload = {
      source: judgmentsBody.source,
      judgments: [
        {
          ...judgmentsBody.judgments[0],
          workstream: {
            name: "Button alignment",
            summary: "Small UI alignment tweaks.",
            scope: "minor",
          },
        },
      ],
    };

    const result = await byName("judgment_add").handler(
      { project_id: 12, ...payload },
      client,
    );

    expect(result.isError).toBeFalsy();
    expect(api.requests[0].body).toEqual(payload);
  });

  it("workstream_update -> PATCH /api/v1/mcp/workstreams/:id forwards scope and rejects invalid scope", async () => {
    api.respondWith(() => ({
      body: { workstream: { id: 6, scope: "minor", scope_by_user: true } },
    }));
    const client = createApiClient(api.url, "oat_t");

    const okResult = await byName("workstream_update").handler(
      { workstream_id: 6, scope: "minor", ignored: "x" },
      client,
    );

    expect(okResult.isError).toBeFalsy();
    expect(api.requests).toHaveLength(1);
    expect(api.requests[0].method).toBe("PATCH");
    expect(api.requests[0].path).toBe("/api/v1/mcp/workstreams/6");
    expect(api.requests[0].body).toEqual({ scope: "minor" });

    for (const badScope of ["direction", "invalid", "", 123]) {
      const bad = await byName("workstream_update").handler(
        { workstream_id: 6, scope: badScope },
        client,
      );
      expect(bad.isError, String(badScope)).toBe(true);
      expect((bad.structuredContent?.error as { code: string }).code).toBe(
        "invalid_input",
      );
    }
    expect(api.requests).toHaveLength(1);
  });

  it("workstream_scope_set -> POST /api/v1/mcp/workstreams/scope with items only", async () => {
    api.respondWith(() => ({
      body: { updated: [1], skipped_user_set: [2], not_found: [3] },
    }));
    const client = createApiClient(api.url, "oat_t");
    const items = [
      { workstream_id: 1, scope: "major" },
      { workstream_id: 2, scope: "minor" },
      { workstream_id: 3, scope: "major" },
    ];

    const result = await byName("workstream_scope_set").handler(
      { items, ignored: "x" },
      client,
    );

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual({
      updated: [1],
      skipped_user_set: [2],
      not_found: [3],
    });
    expect(api.requests).toHaveLength(1);
    expect(api.requests[0].method).toBe("POST");
    expect(api.requests[0].path).toBe("/api/v1/mcp/workstreams/scope");
    expect(api.requests[0].body).toEqual({ items });
    expect(validateArgs(byName("workstream_scope_set").definition, {})).toBe(
      "items is required",
    );
  });

  it("workstream_scope_set rejects invalid scope, bad id, empty or over-100 items without calling API", async () => {
    const client = createApiClient(api.url, "oat_t");
    const overLimit = Array.from({ length: 101 }, (_, i) => ({
      workstream_id: i + 1,
      scope: "major",
    }));

    for (const args of [
      {},
      { items: [] },
      { items: overLimit },
      { items: [{ workstream_id: 0, scope: "major" }] },
      { items: [{ workstream_id: "1", scope: "major" }] },
      { items: [{ workstream_id: 1, scope: "direction" }] },
      { items: [{ workstream_id: 1, scope: "invalid" }] },
      { items: [{ workstream_id: 1, scope: "" }] },
    ]) {
      const result = await byName("workstream_scope_set").handler(args, client);
      expect(result.isError, JSON.stringify(args)).toBe(true);
      expect((result.structuredContent?.error as { code: string }).code).toBe(
        "invalid_input",
      );
    }
    expect(api.requests).toHaveLength(0);
  });

  it("judgment_add -> POST /api/v1/mcp/projects/:id/judgments and returns results as is", async () => {
    const response = {
      results: [
        {
          status: "needs_workstream_choice",
          reason: "similar_found",
          candidates: [
            { id: 3, name: "Payment retries", summary: "", score: 0.8 },
          ],
        },
      ],
    };
    api.respondWith(() => ({ body: response }));
    const client = createApiClient(api.url, "oat_t");

    const result = await byName("judgment_add").handler(
      { project_id: 12, ...judgmentsBody, ignored: "x" },
      client,
    );

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual(response);
    expect(api.requests).toHaveLength(1);
    expect(api.requests[0].method).toBe("POST");
    expect(api.requests[0].path).toBe("/api/v1/mcp/projects/12/judgments");
    expect(api.requests[0].body).toEqual(judgmentsBody);
  });

  it.each([
    ["project_context", {}],
    ["project_context", { project_id: "../session" }],
    ["project_context", { project_id: 0 }],
    ["judgment_add", { ...judgmentsBody }],
    ["judgment_add", { project_id: "1/../2", ...judgmentsBody }],
    ["judgment_search", { query: "a" }],
    ["judgment_update", { judgment_id: "../4", outcome: "x" }],
  ])("%s rejects a missing or malformed project_id %j", async (name, args) => {
    const client = createApiClient(api.url, "oat_t");

    const result = await byName(name).handler(args, client);

    expect(result.isError).toBe(true);
    expect(result.structuredContent?.error).toMatchObject({
      code: "invalid_input",
    });
    expect(api.requests).toHaveLength(0);
  });

  it("judgment_search -> POST /api/v1/mcp/projects/:id/judgments/search with the search fields only", async () => {
    const response = { mode: "keyword", results: [] };
    api.respondWith(() => ({ body: response }));
    const client = createApiClient(api.url, "oat_t");

    const result = await byName("judgment_search").handler(
      {
        project_id: 12,
        query: "retry",
        include_superseded: true,
        limit: 5,
        ignored: "x",
      },
      client,
    );

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual(response);
    expect(api.requests[0].method).toBe("POST");
    expect(api.requests[0].path).toBe(
      "/api/v1/mcp/projects/12/judgments/search",
    );
    expect(api.requests[0].body).toEqual({
      query: "retry",
      include_superseded: true,
      limit: 5,
    });
  });

  it("judgment_update -> PATCH /api/v1/mcp/judgments/:id and sends null as is", async () => {
    api.respondWith(() => ({ body: { judgment: { id: 4 } } }));
    const client = createApiClient(api.url, "oat_t");

    const result = await byName("judgment_update").handler(
      { judgment_id: 4, superseded_by_id: null, ignored: "x" },
      client,
    );

    expect(result.isError).toBeFalsy();
    expect(api.requests[0].method).toBe("PATCH");
    expect(api.requests[0].path).toBe("/api/v1/mcp/judgments/4");
    expect(api.requests[0].body).toEqual({ superseded_by_id: null });
  });

  it("judgment_update sends only the given fields", async () => {
    api.respondWith(() => ({ body: { judgment: { id: 4 } } }));
    const client = createApiClient(api.url, "oat_t");

    await byName("judgment_update").handler(
      { judgment_id: 4, outcome: "Shipped.", reason: "Fewer failures." },
      client,
    );

    expect(api.requests[0].body).toEqual({
      outcome: "Shipped.",
      reason: "Fewer failures.",
    });
  });

  it("validates the arguments of judgment_search and judgment_update", () => {
    const search = byName("judgment_search").definition;
    expect(validateArgs(search, {})).toBe("project_id is required");
    expect(validateArgs(search, { project_id: 1, query: "a" })).toBeNull();
    expect(validateArgs(search, { project_id: 1, session_id: "s" })).toBeNull();
    const update = byName("judgment_update").definition;
    expect(validateArgs(update, {})).toBe("judgment_id is required");
    expect(
      validateArgs(update, { judgment_id: 1, superseded_by_id: null }),
    ).toBeNull();
    expect(
      validateArgs(update, { judgment_id: 1, superseded_by_id: "2" }),
    ).toBe("superseded_by_id must be of type integer,null");
  });

  it("work_principles_context -> GET /api/v1/mcp/work-principles/context", async () => {
    const client = createApiClient(api.url, "oat_t");

    const result = await byName("work_principles_context").handler({}, client);

    expect(result.isError).toBeFalsy();
    expect(api.requests).toHaveLength(1);
    expect(api.requests[0].method).toBe("GET");
    expect(api.requests[0].path).toBe("/api/v1/mcp/work-principles/context");
  });

  it("work_principles_context with before_id -> GET ?before_id=", async () => {
    const client = createApiClient(api.url, "oat_t");

    const result = await byName("work_principles_context").handler(
      { before_id: 42 },
      client,
    );

    expect(result.isError).toBeFalsy();
    expect(api.requests[0].path).toBe(
      "/api/v1/mcp/work-principles/context?before_id=42",
    );
  });

  it("work_principles_context rejects a before_id that is not a positive integer", async () => {
    const client = createApiClient(api.url, "oat_t");

    for (const before_id of [0, -1, 1.5, "42"]) {
      const result = await byName("work_principles_context").handler(
        { before_id },
        client,
      );
      expect(result.isError).toBe(true);
    }
    expect(api.requests).toHaveLength(0);
  });

  it("publish_context -> GET /api/v1/mcp/publish/context", async () => {
    const response = {
      projects: [],
      judgments: [
        {
          id: 5,
          title: "Choose approach",
          workstream: "Core",
          workstream_scope: "major",
          scope: "direction",
        },
      ],
      next_before_id: null,
    };
    api.respondWith(() => ({ body: response }));
    const client = createApiClient(api.url, "oat_t");

    const result = await byName("publish_context").handler({}, client);

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual(response);
    expect(api.requests).toHaveLength(1);
    expect(api.requests[0].method).toBe("GET");
    expect(api.requests[0].path).toBe("/api/v1/mcp/publish/context");
  });

  it("publish_page_get -> GET /api/v1/mcp/publish/page", async () => {
    const response = {
      shown: true,
      url: "https://app.example.test/p/abc",
      updated_at: "2026-11-01T00:00:00Z",
      pending_changes: true,
      changed_parts: [{ part: "judgments", names: ["J"] }],
      page: {
        profile: { display_name: null },
        principles: [],
        projects: [
          {
            key: "p1",
            workstreams: [
              { name: "W", judgments: [{ key: "j1", highlighted: true }] },
            ],
          },
        ],
        skills: [],
      },
    };
    api.respondWith(() => ({ body: response }));
    const client = createApiClient(api.url, "oat_t");

    const result = await byName("publish_page_get").handler({}, client);

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual(response);
    expect(api.requests).toHaveLength(1);
    expect(api.requests[0].method).toBe("GET");
    expect(api.requests[0].path).toBe("/api/v1/mcp/publish/page");
  });

  it("publish_context with before_id -> GET ?before_id=", async () => {
    const client = createApiClient(api.url, "oat_t");

    const result = await byName("publish_context").handler(
      { before_id: 42 },
      client,
    );

    expect(result.isError).toBeFalsy();
    expect(api.requests[0].path).toBe(
      "/api/v1/mcp/publish/context?before_id=42",
    );
  });

  it("publish_context with project_id and view -> GET with all of them", async () => {
    const client = createApiClient(api.url, "oat_t");

    await byName("publish_context").handler(
      { project_id: 7, view: "needs_reason", before_id: 42 },
      client,
    );
    await byName("publish_context").handler({ view: "projects" }, client);

    expect(api.requests[0].path).toBe(
      "/api/v1/mcp/publish/context?project_id=7&view=needs_reason&before_id=42",
    );
    expect(api.requests[1].path).toBe(
      "/api/v1/mcp/publish/context?view=projects",
    );
  });

  it("publish_context rejects a project_id or view of the wrong form", async () => {
    const client = createApiClient(api.url, "oat_t");

    for (const args of [
      { project_id: 0 },
      { project_id: "7" },
      { view: "all" },
      { view: 1 },
    ]) {
      const result = await byName("publish_context").handler(args, client);
      expect(result.isError).toBe(true);
    }
    expect(api.requests).toHaveLength(0);
  });

  it("publish_suggest sends project_id when given", async () => {
    api.respondWith(() => ({
      body: { results: { judgments: [], projects: [] }, pending_count: 0 },
    }));
    const client = createApiClient(api.url, "oat_t");

    await byName("publish_suggest").handler(
      { project_id: 7, judgments: [], projects: [] },
      client,
    );

    expect(api.requests[0].body).toEqual({
      project_id: 7,
      judgments: [],
      projects: [],
    });
  });

  it("publish_context rejects a before_id that is not a positive integer", async () => {
    const client = createApiClient(api.url, "oat_t");

    for (const before_id of [0, -1, 1.5, "42"]) {
      const result = await byName("publish_context").handler(
        { before_id },
        client,
      );
      expect(result.isError).toBe(true);
    }
    expect(api.requests).toHaveLength(0);
  });

  it("publish_suggest -> POST /api/v1/mcp/publish/suggestions with judgments and projects only", async () => {
    const response = {
      results: { judgments: [{ id: 4, status: "saved" }], projects: [] },
      pending_count: 1,
    };
    api.respondWith(() => ({ body: response }));
    const client = createApiClient(api.url, "oat_t");
    const judgments = [{ id: 4, highlight: true, reason: "Chose X over Y." }];

    const result = await byName("publish_suggest").handler(
      { judgments, projects: [], ignored: "x" },
      client,
    );

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual(response);
    expect(api.requests).toHaveLength(1);
    expect(api.requests[0].method).toBe("POST");
    expect(api.requests[0].path).toBe("/api/v1/mcp/publish/suggestions");
    expect(api.requests[0].body).toEqual({ judgments, projects: [] });
  });

  it("publish_suggest forwards action of each judgment", async () => {
    api.respondWith(() => ({
      body: { results: { judgments: [], projects: [] }, pending_count: 0 },
    }));
    const client = createApiClient(api.url, "oat_t");
    const judgments = [
      { id: 1, action: "hide", reason: "Superseded by a later choice." },
      { id: 2, action: "unhighlight", reason: "Another one shows it better." },
      { id: 3, action: "highlight", reason: "Chose X over Y." },
    ];

    const result = await byName("publish_suggest").handler(
      { project_id: 7, judgments, projects: [] },
      client,
    );

    expect(result.isError).toBeFalsy();
    expect(api.requests[0].body).toEqual({
      project_id: 7,
      judgments,
      projects: [],
    });
  });

  it("publish_context accepts view shown with project_id", async () => {
    const client = createApiClient(api.url, "oat_t");

    const result = await byName("publish_context").handler(
      { project_id: 7, view: "shown" },
      client,
    );

    expect(result.isError).toBeFalsy();
    expect(api.requests[0].path).toBe(
      "/api/v1/mcp/publish/context?project_id=7&view=shown",
    );
  });

  it("publish_suggest requires judgments and projects", () => {
    const def = byName("publish_suggest").definition;
    expect(validateArgs(def, {})).toBe("judgments is required");
    expect(validateArgs(def, { judgments: [] })).toBe("projects is required");
  });

  it("judgment_update sends scope", async () => {
    api.respondWith(() => ({ body: { judgment: { id: 4 } } }));
    const client = createApiClient(api.url, "oat_t");

    await byName("judgment_update").handler(
      { judgment_id: 4, scope: "local" },
      client,
    );

    expect(api.requests[0].body).toEqual({ scope: "local" });
  });

  it("judgment_scope_list -> GET /api/v1/mcp/projects/:id/judgments/unscoped", async () => {
    api.respondWith(() => ({
      body: { judgments: [], next_before_id: null, remaining: 0 },
    }));
    const client = createApiClient(api.url, "oat_t");

    const first = await byName("judgment_scope_list").handler(
      { project_id: 3 },
      client,
    );
    const next = await byName("judgment_scope_list").handler(
      { project_id: 3, before_id: 42, limit: 100 },
      client,
    );

    expect(first.isError).toBeFalsy();
    expect(first.structuredContent).toEqual({
      judgments: [],
      next_before_id: null,
      remaining: 0,
    });
    expect(next.isError).toBeFalsy();
    expect(api.requests.map((r) => [r.method, r.path])).toEqual([
      ["GET", "/api/v1/mcp/projects/3/judgments/unscoped"],
      [
        "GET",
        "/api/v1/mcp/projects/3/judgments/unscoped?before_id=42&limit=100",
      ],
    ]);
  });

  it("judgment_scope_list rejects a bad project_id, before_id or limit without calling the API", async () => {
    const client = createApiClient(api.url, "oat_t");

    for (const args of [
      { project_id: "x" },
      { project_id: 0 },
      { project_id: 3, before_id: 0 },
      { project_id: 3, before_id: 1.5 },
      { project_id: 3, limit: -1 },
      { project_id: 3, limit: "50" },
    ]) {
      const result = await byName("judgment_scope_list").handler(args, client);
      expect(result.isError, JSON.stringify(args)).toBe(true);
      expect((result.structuredContent?.error as { code: string }).code).toBe(
        "invalid_input",
      );
    }
    expect(api.requests).toHaveLength(0);
  });

  it("judgment_scope_set -> POST /api/v1/mcp/judgments/scope with items only", async () => {
    api.respondWith(() => ({
      body: { updated: [1], skipped_user_set: [2], not_found: [] },
    }));
    const client = createApiClient(api.url, "oat_t");
    const items = [
      { judgment_id: 1, scope: "direction" },
      { judgment_id: 2, scope: "local" },
    ];

    const result = await byName("judgment_scope_set").handler(
      { items, ignored: "x" },
      client,
    );

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual({
      updated: [1],
      skipped_user_set: [2],
      not_found: [],
    });
    expect(api.requests[0].method).toBe("POST");
    expect(api.requests[0].path).toBe("/api/v1/mcp/judgments/scope");
    expect(api.requests[0].body).toEqual({ items });
    expect(validateArgs(byName("judgment_scope_set").definition, {})).toBe(
      "items is required",
    );
  });

  it("work_principles_propose -> POST /api/v1/mcp/work-principles with candidates only", async () => {
    const response = { results: [{ status: "saved", id: 4 }] };
    api.respondWith(() => ({ body: response }));
    const client = createApiClient(api.url, "oat_t");
    const candidates = [
      {
        title: "Check the failure path before choosing a library",
        body: "",
        evidence_ids: [1, 2],
      },
    ];

    const result = await byName("work_principles_propose").handler(
      { candidates, ignored: "x" },
      client,
    );

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual(response);
    expect(api.requests).toHaveLength(1);
    expect(api.requests[0].method).toBe("POST");
    expect(api.requests[0].path).toBe("/api/v1/mcp/work-principles");
    expect(api.requests[0].body).toEqual({ candidates });
  });

  it.each([
    [
      "work_principles_update",
      { principle_id: 7, title: "T", body: "", ignored: "x" },
      "PATCH",
      "/api/v1/mcp/work-principles/7",
      { title: "T", body: "" },
    ],
    [
      "work_principles_update",
      { principle_id: 7, body: "B" },
      "PATCH",
      "/api/v1/mcp/work-principles/7",
      { body: "B" },
    ],
    [
      "work_principles_update",
      { principle_id: 7, area: "Design" },
      "PATCH",
      "/api/v1/mcp/work-principles/7",
      { area: "Design" },
    ],
    [
      "work_principles_update",
      { principle_id: 7, area: null },
      "PATCH",
      "/api/v1/mcp/work-principles/7",
      { area: null },
    ],
    [
      "work_principles_adopt",
      { principle_id: 7, title: "T", body: "B", ignored: "x" },
      "POST",
      "/api/v1/mcp/work-principles/7/adopt",
      { title: "T", body: "B" },
    ],
    [
      "work_principles_adopt",
      { principle_id: 7 },
      "POST",
      "/api/v1/mcp/work-principles/7/adopt",
      {},
    ],
    [
      "work_principles_discard",
      { principle_id: 7 },
      "DELETE",
      "/api/v1/mcp/work-principles/7",
      undefined,
    ],
  ])("%s %j -> %s %s", async (name, args, method, path, body) => {
    const client = createApiClient(api.url, "oat_t");

    const result = await byName(name).handler(args, client);

    expect(result.isError).toBeFalsy();
    expect(api.requests).toHaveLength(1);
    expect(api.requests[0].method).toBe(method);
    expect(api.requests[0].path).toBe(path);
    expect(api.requests[0].body).toEqual(body);
  });

  it.each([
    "work_principles_update",
    "work_principles_adopt",
    "work_principles_discard",
  ])("%s rejects a missing or malformed principle_id", async (name) => {
    const client = createApiClient(api.url, "oat_t");

    for (const args of [
      {},
      { principle_id: 0 },
      { principle_id: "../7" },
      { principle_id: 1.5 },
    ]) {
      const result = await byName(name).handler(args, client);
      expect(result.isError, JSON.stringify(args)).toBe(true);
      expect((result.structuredContent?.error as { code: string }).code).toBe(
        "invalid_input",
      );
    }
    expect(api.requests).toHaveLength(0);
  });

  it("formats a conflict error from work_principles_adopt", async () => {
    api.respondWith(() => ({
      status: 409,
      body: { error: "not a candidate", code: "conflict" },
    }));
    const client = createApiClient(api.url, "oat_t");

    const result = await byName("work_principles_adopt").handler(
      { principle_id: 7 },
      client,
    );

    expect(result.isError).toBe(true);
    expect(result.structuredContent).toEqual({
      error: { code: "conflict", message: "not a candidate", status: 409 },
    });
  });

  it("requires candidates for work_principles_propose", () => {
    const def = byName("work_principles_propose").definition;
    expect(validateArgs(def, {})).toBe("candidates is required");
    expect(validateArgs(def, { candidates: [] })).toBeNull();
  });

  it("work_principles_propose sends an empty candidates array as is", async () => {
    api.respondWith(() => ({ body: { results: [] } }));
    const client = createApiClient(api.url, "oat_t");

    const result = await byName("work_principles_propose").handler(
      { candidates: [] },
      client,
    );

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual({ results: [] });
    expect(api.requests[0].path).toBe("/api/v1/mcp/work-principles");
    expect(api.requests[0].body).toEqual({ candidates: [] });
  });

  it("returns isError with the API error code and message", async () => {
    api.respondWith(() => ({
      status: 403,
      body: { error: "insufficient scope", code: "insufficient_scope" },
    }));
    const client = createApiClient(api.url, "oat_t");

    const result = await byName("project_list").handler({}, client);

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toBe(
      "[insufficient_scope] insufficient scope",
    );
    expect(result.structuredContent).toEqual({
      error: {
        code: "insufficient_scope",
        message: "insufficient scope",
        status: 403,
      },
    });
  });

  it("formats a not_found error from project_context", async () => {
    api.respondWith(() => ({
      status: 404,
      body: { error: "project not found", code: "not_found" },
    }));
    const client = createApiClient(api.url, "oat_t");

    const result = await byName("project_context").handler(
      { project_id: 99 },
      client,
    );

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toBe("[not_found] project not found");
    expect(result.structuredContent).toEqual({
      error: { code: "not_found", message: "project not found", status: 404 },
    });
  });

  it("formats an invalid_request error from judgment_add", async () => {
    api.respondWith(() => ({
      status: 400,
      body: {
        error: "judgments must have 1 to 20 items",
        code: "invalid_request",
      },
    }));
    const client = createApiClient(api.url, "oat_t");

    const result = await byName("judgment_add").handler(
      { project_id: 1, source: { tool: "claude-code" }, judgments: [] },
      client,
    );

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toBe(
      "[invalid_request] judgments must have 1 to 20 items",
    );
  });
});

describe("maintenance tool responses", () => {
  const active: ServiceStatus = {
    ...normalStatus,
    upcoming: {
      notice_from: "2000-01-01T00:00:00Z",
      starts_at: "2099-12-20T13:00:00Z",
      ends_at: "2099-12-20T14:00:00Z",
    },
    notice: {
      id: "example",
      from: "2000-01-01T00:00:00Z",
      until: "2099-12-20T14:00:00Z",
      text: { ja: "NOTICE_MARKER", en: "NOTICE_MARKER" },
      link: {
        url: "https://notice.example.test/",
        label: { ja: "NOTICE_MARKER", en: "NOTICE_MARKER" },
      },
    },
  };
  const stopped: ServiceStatus = {
    ...active,
    maintenance: { stopped: true, ends_at: "2001-12-20T14:00:00Z" },
  };
  const add = {
    name: "judgment_add",
    arguments: { project_id: 1, ...judgmentsBody },
  };
  const args: Record<string, Record<string, unknown>> = {
    project_list: {},
    project_create: { name: "Example" },
    project_context: { project_id: 1 },
    project_update: { project_id: 1, summary: "Example" },
    project_merge: { project_id: 1, into_project_id: 2 },
    project_delete: { project_id: 1 },
    workstream_update: { workstream_id: 1, summary: "Example" },
    workstream_merge: { workstream_id: 1, into_workstream_id: 2 },
    workstream_scope_set: { items: [{ workstream_id: 1, scope: "major" }] },
    judgment_add: add.arguments,
    judgment_search: { project_id: 1 },
    judgment_get: { judgment_id: 1 },
    judgment_update: { judgment_id: 1, title: "Example" },
    judgment_discard: { judgment_id: 1 },
    judgment_scope_list: { project_id: 1 },
    judgment_scope_set: { items: [{ judgment_id: 1, scope: "local" }] },
    skill_list: {},
    skill_add: { kind: "tech", name: "Example" },
    skill_update: { skill_id: 1, hidden: true },
    skill_merge: { skill_id: 1, into_skill_id: 2 },
    skill_suggestion_discard: { name: "Example" },
    work_principles_context: {},
    work_principles_propose: { candidates: [] },
    work_principles_update: { principle_id: 1, title: "Example" },
    work_principles_adopt: { principle_id: 1 },
    work_principles_discard: { principle_id: 1 },
    publish_context: {},
    publish_suggest: { judgments: [], projects: [] },
    publish_page_get: {},
  };
  let api: MockApi;
  let client: Client;

  beforeEach(async () => {
    api = await startMockApi();
    client = new Client({ name: "test", version: "0" });
  });
  afterEach(async () => {
    await client.close();
    await api.close();
  });

  async function connect(status: ServiceStatus) {
    const server = createMcpServer({
      apiUrl: api.url,
      accessToken: "oat_test",
      status,
    });
    const [local, remote] = InMemoryTransport.createLinkedPair();
    await server.connect(remote);
    await client.connect(local);
  }

  it("stops before argument validation and tool lookup", async () => {
    await connect(stopped);
    for (const name of ["judgment_add", "missing"]) {
      const result = await client.callTool({ name, arguments: {} });
      expect(result.isError).toBe(true);
      expect(result.structuredContent).toEqual({
        error: {
          code: "maintenance",
          status: 503,
          message:
            "現在メンテナンス中です。終了予定（12月20日 23:00 日本時間）より時間がかかっています。この操作は実行されていません。",
        },
      });
      expect(JSON.stringify(result)).not.toContain("NOTICE_MARKER");
    }
    expect(api.requests).toHaveLength(0);
  });

  it("uses only fixed text and Tokyo time for an upcoming stop", async () => {
    await connect(active);
    const result = await client.callTool(add);
    expect(JSON.stringify(result)).not.toContain("NOTICE_MARKER");
    expect(JSON.stringify(result)).not.toContain("notice.example.test");
    const expected = {
      ok: true,
      maintenance_notice:
        "予告: 12月20日 22:00〜23:00（日本時間）にメンテナンスがあり、その間は記録できません。",
    };
    expect(result.structuredContent).toEqual(expected);
    expect(result.content).toEqual([
      { type: "text", text: JSON.stringify(expected) },
    ]);
  });

  it("keeps a successful response unchanged without an upcoming stop", async () => {
    await connect({ ...active, upcoming: null });
    const result = await client.callTool(add);
    expect(result.structuredContent).toEqual({ ok: true });
    expect(result.content).toEqual([{ type: "text", text: '{"ok":true}' }]);
  });

  it("announces only on judgment_add across all tools", async () => {
    await connect(active);
    for (const {
      definition: { name },
    } of tools) {
      expect(args, name).toHaveProperty(name);
      const result = await client.callTool({ name, arguments: args[name] });
      expect(result.isError, name).toBeFalsy();
      if (name === "judgment_add")
        expect(result.structuredContent).toHaveProperty("maintenance_notice");
      else
        expect(JSON.stringify(result), name).not.toContain(
          "maintenance_notice",
        );
    }
    expect(api.requests).toHaveLength(tools.length);
  });

  it("omits announcements on failure", async () => {
    await connect(active);
    api.respondWith(() => ({
      status: 400,
      body: { code: "invalid_request", error: "invalid" },
    }));
    const result = await client.callTool(add);
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result)).not.toContain("maintenance_notice");
    expect(result.structuredContent).toMatchObject({
      error: { code: "invalid_request" },
    });
  });

  it("omits announcements on every stopped tool", async () => {
    await connect(stopped);
    for (const {
      definition: { name },
    } of tools) {
      const result = await client.callTool({ name, arguments: args[name] });
      expect(result.isError, name).toBe(true);
      expect(JSON.stringify(result), name).not.toContain("maintenance_notice");
      expect(JSON.stringify(result), name).not.toContain("NOTICE_MARKER");
      expect(result.structuredContent, name).toMatchObject({
        error: { code: "maintenance", status: 503 },
      });
    }
    expect(api.requests).toHaveLength(0);
  });
});
