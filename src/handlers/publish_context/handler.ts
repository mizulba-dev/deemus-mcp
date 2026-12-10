import type { ApiClient } from "../../services/api/client.js";
import { InvalidInputError, run } from "../common.js";

const VIEWS = ["candidates", "needs_reason", "shown", "projects"];

function positiveInteger(
  args: Record<string, unknown> | undefined,
  key: string,
): number | undefined {
  const value = args?.[key];
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1) {
    throw new InvalidInputError(`${key} must be a positive integer`);
  }
  return value;
}

export async function handlePublishContext(
  args: Record<string, unknown> | undefined,
  apiClient: ApiClient,
) {
  return run(async () => {
    const query = new URLSearchParams();
    const projectId = positiveInteger(args, "project_id");
    if (projectId !== undefined) {
      query.set("project_id", String(projectId));
    }
    const view = args?.view;
    if (view !== undefined && view !== null) {
      if (typeof view !== "string" || !VIEWS.includes(view)) {
        throw new InvalidInputError(`view must be one of ${VIEWS.join(", ")}`);
      }
      query.set("view", view);
    }
    const beforeId = positiveInteger(args, "before_id");
    if (beforeId !== undefined) {
      query.set("before_id", String(beforeId));
    }
    const suffix = query.size > 0 ? `?${query.toString()}` : "";
    return apiClient.get(`/api/v1/mcp/publish/context${suffix}`);
  });
}
