import { z } from "zod";
import sharp from "sharp";

const DEFAULT_MAX_DIM = 1600;

/**
 * 注册截图 tools
 * @param {import("@modelcontextprotocol/sdk/server/mcp.js").McpServer} server
 * @param {import("../ws-bridge.js").WsBridge} bridge
 */
export function registerScreenshotTools(server, bridge) {
  server.tool(
    "horse_page_screenshot",
    "Take a screenshot of the page, returns a PNG image",
    {
      tabId: z.number().describe("ID of the target tab"),
      fullPage: z.boolean().optional().describe("Whether to capture the full page (default: false, captures visible area only)"),
      maxDimension: z.number().optional().describe(`Max width/height in pixels for the returned image (default: ${DEFAULT_MAX_DIM}). Images exceeding this will be scaled down proportionally.`),
    },
    async ({ tabId, fullPage, maxDimension }) => {
      try {
        const result = await bridge.sendRequest("page.screenshot", { tabId, fullPage });
        let base64Data = typeof result === "object" && result.base64
          ? result.base64
          : typeof result === "string"
            ? result.replace(/^data:image\/png;base64,/, "")
            : result;

        const maxDim = maxDimension || DEFAULT_MAX_DIM;
        base64Data = await resizeIfNeeded(base64Data, maxDim);

        return {
          content: [
            {
              type: "image",
              data: base64Data,
              mimeType: "image/png",
            },
          ],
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

async function resizeIfNeeded(base64, maxDim) {
  try {
    const buf = Buffer.from(base64, "base64");
    const meta = await sharp(buf).metadata();

    if (meta.width <= maxDim && meta.height <= maxDim) {
      return base64;
    }

    const resized = await sharp(buf)
      .resize({ width: maxDim, height: maxDim, fit: "inside" })
      .png()
      .toBuffer();

    return resized.toString("base64");
  } catch (e) {
    console.warn("[screenshot] Resize failed, returning original:", e.message);
    return base64;
  }
}
