import type { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { instrument } from "@posthog/mcp";
import { PostHog } from "posthog-node";
import { getRegisteredTools } from "./tool.js";

const names = new Set(getRegisteredTools().map((tool) => tool.definition.name));

export function createAnalytics() {
  const token = process.env.POSTHOG_PROJECT_TOKEN?.trim();
  if (!token) return;
  const client = new PostHog(token, {
    host: process.env.POSTHOG_HOST?.trim() || "https://us.i.posthog.com",
    beforeSend({ event, distinctId, properties }) {
      if (event !== "$mcp_tool_call" || !properties || !distinctId) return null;
      const { $mcp_tool_name, $mcp_is_error, $mcp_duration_ms } = properties;
      if (
        !names.has($mcp_tool_name) ||
        typeof $mcp_is_error !== "boolean" ||
        !Number.isFinite($mcp_duration_ms)
      )
        return null;
      return {
        event,
        distinctId,
        properties: {
          $mcp_tool_name,
          $mcp_is_error,
          $mcp_duration_ms,
          $geoip_disable: true,
        },
      };
    },
  });
  return {
    instrument(server: Server, userId: string) {
      instrument(server, client, {
        identify: { distinctId: userId },
        captureParameters: false,
        captureResponses: false,
        captureErrorMessages: false,
        enableExceptionAutocapture: false,
        context: false,
        captureModel: false,
        enableConversationId: false,
        reportMissing: false,
        sendInitializeEvent: false,
        sendToolsListEvent: false,
      });
    },
    shutdown: () => client.shutdown(3_500),
  };
}
