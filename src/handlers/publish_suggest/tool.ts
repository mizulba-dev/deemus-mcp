import type { ToolHandler } from "../../schemas/tool.js";
import { handlePublishSuggest } from "./handler.js";

export const publishSuggestTool: ToolHandler = {
  definition: {
    name: "publish_suggest",
    description:
      "Send suggestions of which judgments and projects to show on the user's page. The user adopts or turns down each one in Deemus; this call changes no mark and shows nothing. " +
      "Rules: " +
      "1) Call it only when the user asked you to suggest what to show, never after recording or on your own. " +
      "2) Call publish_context first, read every page of the project, and use only ids it returned. " +
      "3) Send one project per call: set project_id and send everything for that project in one call, up to 10 judgments to show or highlight (at most 3 of them with needs_reason true), up to 10 more to hide or unhighlight (20 judgments in all) and, in projects, the project itself when you suggest showing it. " +
      "Suggestions for that project from an earlier call that the user has not decided on are replaced by this call, so do not split a project across calls; suggestions for other projects stay. " +
      "Without project_id the call covers all projects at once (up to 50 judgments, hide and unhighlight included, and 20 projects) and replaces every suggestion the user has not decided on. " +
      "4) Each item needs an id and a reason of 1 to 200 characters, one sentence taken from what the record says. Do not guess a reason and do not write a reason for the user. " +
      "For a judgment, action is show (the default), highlight (also suggest it as a highlight of its project; at most 3 per project, counting those already highlighted), hide (suggest taking it off the page; a highlight goes with it) or unhighlight (suggest taking off only the highlight and keeping it shown). highlight: true still works and means action highlight; do not combine it with another action. " +
      "show applies to a judgment not shown yet, highlight to one not highlighted yet, hide to one shown now and unhighlight to one highlighted now. " +
      "A hide or unhighlight suggestion can be sent even when the user's own reason is empty, and it can replace a highlight in one call: send unhighlight for the old one and highlight for the new one; when the old one should also come off the page, send only hide for it (one item per judgment). Its reason says why it should come off, taken from the record. " +
      "5) Do not send a judgment or project whose previously is dismissed. Do not send show for a judgment already shown, highlight for one already highlighted, or a project already shown; the server skips them. " +
      "6) Results keep the order of the input: saved, skipped (skip_reason: superseded, local_or_delegated, already_shown, already_hidden, dismissed_before or project_already_shown) or invalid (see errors, for example not_found, other_project, too_many_highlights or too_many_needs_reason). " +
      "Also returns pending_count, the number of suggestions waiting for the user. " +
      "7) Do not write secrets (keys, tokens, passwords) or personal information, or names of people or customers. " +
      "8) Judgments of a project of kind work come from the user's job: leave out any that reveals an employer, a customer or an internal circumstance, and tell the user to check what you suggested from such a project.",
    inputSchema: {
      type: "object",
      properties: {
        project_id: {
          type: "integer",
          minimum: 1,
          description:
            "Project id from publish_context. Every judgment and project in this call must belong to it, and only its undecided suggestions are replaced.",
        },
        judgments: {
          type: "array",
          maxItems: 50,
          description:
            "Judgments to suggest. Send an empty array for none. With project_id: up to 10 to show or highlight and up to 10 to hide or unhighlight.",
          items: {
            type: "object",
            properties: {
              id: {
                type: "integer",
                minimum: 1,
                description: "Judgment id from publish_context.",
              },
              action: {
                type: "string",
                enum: ["show", "highlight", "hide", "unhighlight"],
                description:
                  "show (default): suggest showing it. highlight: also as a highlight of its project. hide: suggest taking it off the page (a highlight goes too). unhighlight: suggest taking off only the highlight.",
              },
              highlight: {
                type: "boolean",
                description:
                  "true is the same as action highlight. Do not combine it with another action.",
              },
              reason: {
                type: "string",
                minLength: 1,
                maxLength: 200,
                description:
                  "Why it is worth the action, 1-200 characters, from what the record says.",
              },
            },
            required: ["id", "reason"],
          },
        },
        projects: {
          type: "array",
          maxItems: 20,
          description: "Projects to suggest. Send an empty array for none.",
          items: {
            type: "object",
            properties: {
              id: {
                type: "integer",
                minimum: 1,
                description: "Project id from publish_context.",
              },
              reason: {
                type: "string",
                minLength: 1,
                maxLength: 200,
                description:
                  "Why it is worth showing, 1-200 characters, from what the record says.",
              },
            },
            required: ["id", "reason"],
          },
        },
      },
      required: ["judgments", "projects"],
    },
  },
  handler: handlePublishSuggest,
};
