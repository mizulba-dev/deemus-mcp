import type { ApiClient } from "../../services/api/client.js";
import { InvalidInputError, pick, requireId, run } from "../common.js";

export async function handleWorkstreamUpdate(
  args: Record<string, unknown> | undefined,
  apiClient: ApiClient,
) {
  return run(async () => {
    if (
      args?.scope !== undefined &&
      args.scope !== "major" &&
      args.scope !== "minor"
    ) {
      throw new InvalidInputError("scope must be major or minor");
    }
    return apiClient.patch(
      `/api/v1/mcp/workstreams/${requireId(args, "workstream_id")}`,
      pick(args, ["name", "summary", "scope"]),
    );
  });
}
