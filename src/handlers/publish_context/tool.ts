import type { ToolHandler } from "../../schemas/tool.js";
import { handlePublishContext } from "./handler.js";

export const publishContextTool: ToolHandler = {
  definition: {
    name: "publish_context",
    description:
      "Get what publish_suggest needs: the user's projects and the judgments that could be suggested to show on their page, newest first, up to 50 per call and fewer when the judgments are long. " +
      "Call it only when the user asked you to suggest what to show. " +
      "Read one project at a time. First call it with view set to projects: it returns only projects (id, name, kind work or personal, summary, shown, policy_count, candidate_count, needs_reason_count, shown_count, highlighted_count, previously). Then call it with project_id for each project you go through. " +
      "view chooses the judgments: candidates (the default) returns the judgments that set a direction, where the record has the user's own reason or the options they weighed; " +
      "needs_reason returns the judgments adopted from the AI whose own reason is empty, which cannot be shown until the user writes one; " +
      "shown (project_id required) returns the judgments of that project marked to show now (the page itself changes only when the user updates it, so it can differ until then), whatever their scope, workstream scope or involvement, so you can choose which to keep and suggest hide or unhighlight for the rest. " +
      "In candidates and needs_reason, discarded, superseded and local judgments, judgments of workstreams scoped as minor, and delegated judgments are left out. candidate_count and needs_reason_count are how many judgments each view returns for that project. " +
      "Each judgment has id, title, involvement (self or adopted), project_id, workstream, workstream_scope (major, or null when not set yet), decided_on, scope, situation, decision (what the user decided; for adopted, the AI's proposal they took), reason, rejected_options (the labels of the options the user did not take), outcome (what came of it), " +
      "needs_reason (true when the user's own reason is empty, so it cannot be shown until they write one), shown, highlighted and previously (null, adopted or dismissed: whether an earlier suggestion for the same content was taken or turned down by the user); strings cut at 300 characters. " +
      "Without project_id it returns the judgments of all projects, and only the first call (without before_id) also returns projects. " +
      "Also returns next_before_id. When it is not null, older judgments remain: call again with the same project_id and view and with before_id set to it, and repeat until it is null so you read every judgment of the project before you choose.",
    inputSchema: {
      type: "object",
      properties: {
        project_id: {
          type: "integer",
          minimum: 1,
          description:
            "Project id from the projects list. Returns only the judgments of that project. Leave it out for all projects.",
        },
        view: {
          type: "string",
          enum: ["candidates", "needs_reason", "shown", "projects"],
          description:
            "candidates (default): judgments that set a direction. needs_reason: adopted judgments whose own reason is empty. shown: judgments marked to show now, needs project_id. projects: the projects only, without judgments (do not combine with project_id or before_id).",
        },
        before_id: {
          type: "integer",
          minimum: 1,
          description:
            "next_before_id from the previous call. Returns the judgments older than that one. Leave it out for the newest.",
        },
      },
    },
  },
  handler: handlePublishContext,
};
