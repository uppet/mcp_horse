import { z } from "zod";

/**
 * 注册 Console tools
 * @param {import("@modelcontextprotocol/sdk/server/mcp.js").McpServer} server
 * @param {import("../ws-bridge.js").WsBridge} bridge
 */
export function registerConsoleTools(server, bridge) {
  // horse_console_read - 读取控制台日志
  server.tool(
    "horse_console_read",
    "Read console log messages from a tab. Automatically starts console monitoring on first call.",
    {
      tabId: z.number().describe("ID of the target tab"),
      level: z
        .string()
        .optional()
        .describe("Filter by log level: 'log', 'warn', 'error', 'info', 'debug' (default: all levels)"),
    },
    async ({ tabId, level }) => {
      try {
        const result = await bridge.sendRequest("console.read", { tabId, level });
        return {
          content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        };
      } catch (err) {
        return {
          content: [{ type: "text", text: err.message }],
          isError: true,
        };
      }
    }
  );
}
