import type { ToolHandler } from "../../schemas/tool.js";
import { WORKSTREAM_SCOPE_PROPERTY } from "../judgment_add/tool.js";
import { handleWorkstreamScopeSet } from "./handler.js";

export const workstreamScopeSetTool: ToolHandler = {
  definition: {
    name: "workstream_scope_set",
    description:
      "Set the scope of existing workstreams, 1-100 per call, each item {workstream_id, scope}. Use it only when the user asked to set or review the scope of workstreams. " +
      "Get workstream ids and current scope / scope_by_user from project_context. " +
      "A workstream whose scope the user set themselves (scope_by_user=true) is never changed: it comes back in skipped_user_set. Workstreams that are not found come back in not_found; the others in updated. " +
      "The same workstream_id twice in one call, or a scope other than major or minor, rejects the whole call. " +
      "To change a scope because the user said so, use workstream_update instead.",
    inputSchema: {
      type: "object",
      properties: {
        items: {
          type: "array",
          minItems: 1,
          maxItems: 100,
          description: "1 to 100 workstreams with their scope.",
          items: {
            type: "object",
            properties: {
              workstream_id: {
                type: "integer",
                minimum: 1,
                description: "Id from project_context.",
              },
              scope: WORKSTREAM_SCOPE_PROPERTY,
            },
            required: ["workstream_id", "scope"],
          },
        },
      },
      required: ["items"],
    },
  },
  handler: handleWorkstreamScopeSet,
};
