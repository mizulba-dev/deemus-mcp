import type { ApiClient } from "../../services/api/client.js";
import { InvalidInputError, run } from "../common.js";

interface WorkstreamScopeItem {
  workstream_id: number;
  scope: "major" | "minor";
}

function validateItems(raw: unknown): WorkstreamScopeItem[] {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > 100) {
    throw new InvalidInputError("items must contain 1 to 100 items");
  }
  return raw.map((entry, index) => {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
      throw new InvalidInputError(`items[${index}] must be an object`);
    }
    const item = entry as Record<string, unknown>;
    const id = item.workstream_id;
    if (typeof id !== "number" || !Number.isSafeInteger(id) || id < 1) {
      throw new InvalidInputError(
        `items[${index}].workstream_id must be a positive integer`,
      );
    }
    const scope = item.scope;
    if (scope !== "major" && scope !== "minor") {
      throw new InvalidInputError(
        `items[${index}].scope must be major or minor`,
      );
    }
    return { workstream_id: id, scope };
  });
}

export async function handleWorkstreamScopeSet(
  args: Record<string, unknown> | undefined,
  apiClient: ApiClient,
) {
  return run(async () => {
    const items = validateItems(args?.items);
    return apiClient.post("/api/v1/mcp/workstreams/scope", { items });
  });
}
