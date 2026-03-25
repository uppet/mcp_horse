import { z } from "zod";

/**
 * 注册标签页管理 tools
 * @param {import("@modelcontextprotocol/sdk/server/mcp.js").McpServer} server
 * @param {import("../ws-bridge.js").WsBridge} bridge
 */
export function registerTabTools(server, bridge) {
  // horse_tabs_list - 列出所有标签页
  server.tool(
    "horse_tabs_list",
    "List all open Chrome tabs with their id, url, title, and active status",
    {},
    async () => {
      try {
        const result = await bridge.sendRequest("tabs.list");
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

  // horse_tabs_create - 新建标签页
  server.tool(
    "horse_tabs_create",
    "Create a new Chrome tab and navigate to the specified URL",
    { url: z.string().describe("URL to open in the new tab") },
    async ({ url }) => {
      try {
        const result = await bridge.sendRequest("tabs.create", { url });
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

  // horse_tabs_close - 关闭标签页
  server.tool(
    "horse_tabs_close",
    "Close a Chrome tab by its tab ID",
    { tabId: z.number().describe("ID of the tab to close") },
    async ({ tabId }) => {
      try {
        const result = await bridge.sendRequest("tabs.close", { tabId });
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

  // horse_tabs_navigate - 导航到指定 URL
  server.tool(
    "horse_tabs_navigate",
    "Navigate an existing Chrome tab to a new URL",
    {
      tabId: z.number().describe("ID of the tab to navigate"),
      url: z.string().describe("URL to navigate to"),
    },
    async ({ tabId, url }) => {
      try {
        const result = await bridge.sendRequest("tabs.navigate", { tabId, url });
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
