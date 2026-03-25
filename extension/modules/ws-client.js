/**
 * WebSocket 客户端模块
 * 负责与 MCP Server 的 WebSocket 通信
 */

const WS_URL = "ws://127.0.0.1:3783";
const RECONNECT_INTERVAL = 1000;
const HANDSHAKE_VERSION = "0.1.0";

let ws = null;
let reconnectTimer = null;
let requestHandler = null;
let connected = false;

/**
 * 注册请求处理函数
 * @param {Function} handler - async (request) => response
 */
export function onRequest(handler) {
  requestHandler = handler;
}

/**
 * 获取当前连接状态
 * @returns {boolean}
 */
export function isConnected() {
  return connected;
}

/**
 * 发送数据到 MCP Server
 * @param {object} data - 要发送的数据对象
 */
export function send(data) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(data));
  } else {
    console.warn("[mcp-horse] WebSocket not connected, cannot send data");
  }
}

/**
 * 连接到 MCP Server 的 WebSocket
 */
export function connect() {
  // 清理之前的重连定时器
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }

  // 清理之前的连接
  if (ws) {
    try {
      ws.close();
    } catch (e) {
      // ignore
    }
    ws = null;
  }

  try {
    ws = new WebSocket(WS_URL);
  } catch (err) {
    console.error("[mcp-horse] Failed to create WebSocket:", err.message);
    scheduleReconnect();
    return;
  }

  ws.onopen = () => {
    console.log("[mcp-horse] Connected to MCP Server");
    connected = true;
    // 发送握手消息
    send({ type: "handshake", version: HANDSHAKE_VERSION });
  };

  ws.onmessage = async (event) => {
    let request;
    try {
      request = JSON.parse(event.data);
    } catch (err) {
      console.error("[mcp-horse] Failed to parse message:", err.message);
      return;
    }

    // 只处理包含 id 和 action 的请求消息
    if (request.id && request.action) {
      if (requestHandler) {
        try {
          const response = await requestHandler(request);
          send(response);
        } catch (err) {
          send({
            id: request.id,
            success: false,
            error: {
              code: "HANDLER_ERROR",
              message: err.message
            }
          });
        }
      } else {
        send({
          id: request.id,
          success: false,
          error: {
            code: "NO_HANDLER",
            message: "No request handler registered"
          }
        });
      }
    }
  };

  ws.onclose = () => {
    console.log("[mcp-horse] Disconnected from MCP Server");
    connected = false;
    ws = null;
    scheduleReconnect();
  };

  ws.onerror = (err) => {
    console.error("[mcp-horse] WebSocket error:", err);
    // onclose 会在 onerror 之后触发，所以重连逻辑在 onclose 中处理
  };
}

/**
 * 安排重连
 */
function scheduleReconnect() {
  if (reconnectTimer) return;
  console.log(`[mcp-horse] Reconnecting in ${RECONNECT_INTERVAL / 1000}s...`);
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connect();
  }, RECONNECT_INTERVAL);
}

/**
 * 断开连接
 */
export function disconnect() {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (ws) {
    try {
      ws.close();
    } catch (e) {
      // ignore
    }
    ws = null;
  }
  connected = false;
}
