import type { ToolHandler } from "../../schemas/tool.js";
import { handleProjectUpdate } from "./handler.js";

export const projectUpdateTool: ToolHandler = {
  definition: {
    name: "project_update",
    description:
      "Change a project's name, summary, repository names, kind, role, scale or dates. Send only the fields to change. " +
      "Use only what the user said or what the repository shows. If a value is unknown, do not invent one. " +
      'repo_names replaces the whole list. Send "" to clear summary, role, scale, start_period or end_period. ' +
      "If you change either month, the request fails if start_period is later than end_period.",
    inputSchema: {
      type: "object",
      properties: {
        project_id: {
          type: "integer",
          minimum: 1,
          description: "Project id from project_list.",
        },
        name: {
          type: "string",
          minLength: 1,
          maxLength: 100,
          description: "New name, 1-100 characters.",
        },
        summary: {
          type: "string",
          maxLength: 1000,
          description:
            "One or two sentences about the project, up to 1000 characters.",
        },
        repo_names: {
          type: "array",
          maxItems: 10,
          items: { type: "string", minLength: 1, maxLength: 100 },
          description: "Repository names (up to 10, each 1-100 characters).",
        },
        kind: {
          type: "string",
          enum: ["work", "personal"],
          description: "work or personal.",
        },
        role: {
          type: "string",
          maxLength: 100,
          description: "The user's role in the project, up to 100 characters.",
        },
        scale: {
          type: "string",
          maxLength: 100,
          description:
            "Project scale, such as team size, up to 100 characters.",
        },
        start_period: {
          type: "string",
          pattern: "^$|^[0-9]{4}-(0[1-9]|1[0-2])$",
          description: "Start month (YYYY-MM). An empty string clears it.",
        },
        end_period: {
          type: "string",
          pattern: "^$|^[0-9]{4}-(0[1-9]|1[0-2])$",
          description: "End month (YYYY-MM). An empty string clears it.",
        },
      },
      required: ["project_id"],
    },
  },
  handler: handleProjectUpdate,
};
