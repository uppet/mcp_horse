import { z } from "zod";

/**
 * 注册内容读取 tools
 * @param {import("@modelcontextprotocol/sdk/server/mcp.js").McpServer} server
 * @param {import("../ws-bridge.js").WsBridge} bridge
 */
export function registerContentTools(server, bridge) {
  // horse_page_content - 获取页面文本内容
  server.tool(
    "horse_page_content",
    "Get the text content of a page or a specific element identified by CSS selector",
    {
      tabId: z.number().describe("ID of the target tab"),
      selector: z.string().optional().describe("CSS selector to get content from (defaults to entire page)"),
    },
    async ({ tabId, selector }) => {
      try {
        const result = await bridge.sendRequest("page.content", { tabId, selector });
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

  // horse_page_evaluate - 执行 JS 表达式
  server.tool(
    "horse_page_evaluate",
    "Execute a JavaScript expression in the context of the page and return the result",
    {
      tabId: z.number().describe("ID of the target tab"),
      expression: z.string().describe("JavaScript expression to evaluate"),
    },
    async ({ tabId, expression }) => {
      try {
        const result = await bridge.sendRequest("page.evaluate", { tabId, expression });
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
