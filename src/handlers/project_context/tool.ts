import type { ToolHandler } from "../../schemas/tool.js";
import { handleProjectContext } from "./handler.js";

export const projectContextTool: ToolHandler = {
  definition: {
    name: "project_context",
    description:
      "Get what judgment_add and workstream_scope_set need for one project: the project, its existing workstreams (id, name, summary, judgment_count, front_count, scope, scope_by_user), " +
      "the user's skill names (tech, domain) and workstream_rule, the rule for how coarse a workstream should be. " +
      "scope is major, minor, or null when not set yet; front_count is the number of non-trail judgments that set a direction. " +
      "Call this before judgment_add and choose workstreams from the returned list.",
    inputSchema: {
      type: "object",
      properties: {
        project_id: {
          type: "integer",
          minimum: 1,
          description: "Project id from project_list or project_create.",
        },
      },
      required: ["project_id"],
    },
  },
  handler: handleProjectContext,
};
