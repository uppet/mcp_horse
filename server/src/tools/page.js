import { z } from "zod";

/**
 * 注册页面交互 tools
 * @param {import("@modelcontextprotocol/sdk/server/mcp.js").McpServer} server
 * @param {import("../ws-bridge.js").WsBridge} bridge
 */
export function registerPageTools(server, bridge) {
  // horse_page_click - 点击元素
  server.tool(
    "horse_page_click",
    "Click an element on the page identified by CSS selector",
    {
      tabId: z.number().describe("ID of the target tab"),
      selector: z.string().describe("CSS selector of the element to click"),
    },
    async ({ tabId, selector }) => {
      try {
        const result = await bridge.sendRequest("page.click", { tabId, selector });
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

  // horse_page_type - 在元素中输入文本
  server.tool(
    "horse_page_type",
    "Type text into an input element identified by CSS selector",
    {
      tabId: z.number().describe("ID of the target tab"),
      selector: z.string().describe("CSS selector of the input element"),
      text: z.string().describe("Text to type into the element"),
    },
    async ({ tabId, selector, text }) => {
      try {
        const result = await bridge.sendRequest("page.type", { tabId, selector, text });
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

  // horse_page_scroll - 滚动页面
  server.tool(
    "horse_page_scroll",
    "Scroll the page up or down by a specified amount",
    {
      tabId: z.number().describe("ID of the target tab"),
      direction: z.enum(["up", "down"]).describe("Scroll direction"),
      amount: z.number().optional().describe("Scroll amount in pixels (default: 500)"),
    },
    async ({ tabId, direction, amount }) => {
      try {
        const result = await bridge.sendRequest("page.scroll", { tabId, direction, amount });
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
