import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";
import express from "express";
import crypto from "node:crypto";
import { WsBridge } from "./ws-bridge.js";
import { registerTabTools } from "./tools/tabs.js";
import { registerPageTools } from "./tools/page.js";
import { registerContentTools } from "./tools/content.js";
import { registerScreenshotTools } from "./tools/screenshot.js";
import { registerConsoleTools } from "./tools/console.js";

const MCP_PORT = 3782;
const WS_PORT = 3783;

// ── 1. 启动 WebSocket Bridge ──────────────────────────────
const bridge = new WsBridge();
bridge.start(WS_PORT, "127.0.0.1");

// ── 2. 创建 MCP Server 并注册 tools ──────────────────────
function createMcpServer() {
  const mcpServer = new McpServer({
    name: "mcp-horse",
    version: "0.1.0",
  });

  registerTabTools(mcpServer, bridge);
  registerPageTools(mcpServer, bridge);
  registerContentTools(mcpServer, bridge);
  registerScreenshotTools(mcpServer, bridge);
  registerConsoleTools(mcpServer, bridge);

  return mcpServer;
}

// ── 3. HTTP Streamable MCP 端点 ───────────────────────────
const app = express();
app.use(express.json());

// 按 sessionId 管理 transport
/** @type {Object<string, StreamableHTTPServerTransport>} */
const transports = {};

// POST /mcp - 处理 JSON-RPC 请求
app.post("/mcp", async (req, res) => {
  try {
    const sessionId = req.headers["mcp-session-id"];

    // 已有 session，复用 transport
    if (sessionId && transports[sessionId]) {
      await transports[sessionId].handleRequest(req, res, req.body);
      return;
    }

    // 新 session 只在 initialize 请求时创建
    if (!sessionId && isInitializeRequest(req.body)) {
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: () => crypto.randomUUID(),
        onsessioninitialized: (sid) => {
          transports[sid] = transport;
          console.log(`[mcp] Session initialized: ${sid}`);
        },
      });

      transport.onclose = () => {
        const sid = transport.sessionId;
        if (sid && transports[sid]) {
          delete transports[sid];
          console.log(`[mcp] Session closed: ${sid}`);
        }
      };

      const mcpServer = createMcpServer();
      await mcpServer.connect(transport);
      await transport.handleRequest(req, res, req.body);
      return;
    }

    // 无效请求
    res.status(400).json({
      jsonrpc: "2.0",
      error: { code: -32000, message: "Bad Request: No valid session ID provided" },
      id: null,
    });
  } catch (err) {
    console.error("[mcp] Error handling POST /mcp:", err);
    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: "2.0",
        error: { code: -32603, message: "Internal server error" },
        id: null,
      });
    }
  }
});

// GET /mcp - SSE 流
app.get("/mcp", async (req, res) => {
  const sessionId = req.headers["mcp-session-id"];
  if (!sessionId || !transports[sessionId]) {
    res.status(400).send("Invalid or missing session ID");
    return;
  }
  await transports[sessionId].handleRequest(req, res);
});

// DELETE /mcp - 关闭 session
app.delete("/mcp", async (req, res) => {
  const sessionId = req.headers["mcp-session-id"];
  if (!sessionId || !transports[sessionId]) {
    res.status(400).send("Invalid or missing session ID");
    return;
  }
  const transport = transports[sessionId];
  await transport.handleRequest(req, res);
});

// ── 4. Health 端点 ────────────────────────────────────────
app.get("/health", (_req, res) => {
  res.json({
    status: "ok",
    extension: bridge.isConnected ? "connected" : "disconnected",
    extensionInfo: bridge.extensionInfo,
    activeSessions: Object.keys(transports).length,
  });
});

// ── 5. 启动 HTTP Server ──────────────────────────────────
app.listen(MCP_PORT, "0.0.0.0", () => {
  console.log(`MCP Horse Server listening on 0.0.0.0:${MCP_PORT}`);
  console.log(`  MCP endpoint: http://localhost:${MCP_PORT}/mcp`);
  console.log(`  Health check: http://localhost:${MCP_PORT}/health`);
  console.log(`WebSocket bridge listening on 127.0.0.1:${WS_PORT}`);
});
