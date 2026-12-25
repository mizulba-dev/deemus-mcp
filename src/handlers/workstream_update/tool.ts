import type { ToolHandler } from "../../schemas/tool.js";
import { WORKSTREAM_SCOPE_PROPERTY } from "../judgment_add/tool.js";
import { handleWorkstreamUpdate } from "./handler.js";

export const workstreamUpdateTool: ToolHandler = {
  definition: {
    name: "workstream_update",
    description:
      "Rename a workstream, rewrite its summary, or change its scope. Send only the fields to change. " +
      "scope sets major or minor as the user's own change (scope_by_user becomes true); workstream_scope_set never overwrites it, and it cannot be cleared. Send it only when the user asked. " +
      "A name already used by another workstream of the same project is rejected; to combine the two, use workstream_merge. " +
      "Get workstream ids from project_context or from judgment results.",
    inputSchema: {
      type: "object",
      properties: {
        workstream_id: {
          type: "integer",
          minimum: 1,
          description: "Id of the workstream.",
        },
        name: {
          type: "string",
          minLength: 1,
          maxLength: 80,
          description: "New name, 1-80 characters.",
        },
        summary: {
          type: "string",
          maxLength: 200,
          description: "New one-sentence summary, up to 200 characters.",
        },
        scope: WORKSTREAM_SCOPE_PROPERTY,
      },
      required: ["workstream_id"],
    },
  },
  handler: handleWorkstreamUpdate,
};
