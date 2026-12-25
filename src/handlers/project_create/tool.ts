import type { ToolHandler } from "../../schemas/tool.js";
import { handleProjectCreate } from "./handler.js";

export const projectCreateTool: ToolHandler = {
  definition: {
    name: "project_create",
    description:
      "Create a project. Call project_list first and create one only when no existing project matches. " +
      "Use only what the user said or what the repository shows. If a value is unknown, do not invent one. " +
      "The request fails if start_period is later than end_period. " +
      "If a project with the same name already exists, it is returned unchanged with created=false. The supplied fields are not applied. " +
      "Fails with project_limit when the number of projects has reached its limit, or with read_only when only reading is allowed; sending the request again does not solve either.",
    inputSchema: {
      type: "object",
      properties: {
        name: {
          type: "string",
          minLength: 1,
          maxLength: 100,
          description: "Project name, 1-100 characters.",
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
          description:
            "Repository names that belong to this project (up to 10, each 1-100 characters). Used to match the project later.",
        },
        kind: {
          type: "string",
          enum: ["work", "personal"],
          description: "work or personal. Defaults to work.",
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
          description: "Start month (YYYY-MM).",
        },
        end_period: {
          type: "string",
          pattern: "^$|^[0-9]{4}-(0[1-9]|1[0-2])$",
          description: "End month (YYYY-MM).",
        },
      },
      required: ["name"],
    },
  },
  handler: handleProjectCreate,
};
