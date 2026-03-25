import { WebSocketServer } from "ws";
import crypto from "node:crypto";

/**
 * WebSocket 桥接模块
 * 管理 Chrome 扩展的 WebSocket 连接，提供请求/响应机制
 */
export class WsBridge {
  constructor() {
    this.wss = null;
    /** @type {import("ws").WebSocket | null} */
    this.client = null;
    /** @type {Map<string, { resolve: Function, reject: Function, timer: NodeJS.Timeout }>} */
    this.pendingRequests = new Map();
    this.extensionInfo = null;
  }

  /**
   * 启动 WebSocket Server
   * @param {number} port
   * @param {string} host
   */
  start(port = 3783, host = "127.0.0.1") {
    this.wss = new WebSocketServer({ port, host });

    this.wss.on("connection", (ws) => {
      console.log("[ws-bridge] Chrome extension connected");

      // 只允许一个扩展连接，新连接替换旧连接
      if (this.client) {
        console.log("[ws-bridge] Replacing existing extension connection");
        this.client.close(1000, "Replaced by new connection");
      }

      this.client = ws;

      ws.on("message", (data) => {
        this._handleMessage(data);
      });

      ws.on("close", () => {
        console.log("[ws-bridge] Chrome extension disconnected");
        if (this.client === ws) {
          this.client = null;
          this.extensionInfo = null;
          // 拒绝所有待处理请求
          for (const [id, pending] of this.pendingRequests) {
            clearTimeout(pending.timer);
            pending.reject(new Error("Chrome extension disconnected"));
            this.pendingRequests.delete(id);
          }
        }
      });

      ws.on("error", (err) => {
        console.error("[ws-bridge] WebSocket error:", err.message);
      });
    });

    console.log(`[ws-bridge] WebSocket bridge listening on ${host}:${port}`);
  }

  /**
   * 处理来自扩展的消息
   */
  _handleMessage(raw) {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch (e) {
      console.error("[ws-bridge] Invalid JSON from extension:", e.message);
      return;
    }

    // 握手消息
    if (msg.type === "handshake") {
      this.extensionInfo = { version: msg.version, timestamp: Date.now() };
      console.log("[ws-bridge] Extension handshake received, version:", msg.version);
      return;
    }

    // 事件推送（如 console.message）
    if (msg.type === "event") {
      // 暂时仅记录，后续可扩展为事件缓冲区
      return;
    }

    // 响应消息 (BridgeResponse)
    if (msg.id && this.pendingRequests.has(msg.id)) {
      const pending = this.pendingRequests.get(msg.id);
      this.pendingRequests.delete(msg.id);
      clearTimeout(pending.timer);

      if (msg.success) {
        pending.resolve(msg.data);
      } else {
        const err = new Error(msg.error?.message || "Extension returned error");
        err.code = msg.error?.code || "EXTENSION_ERROR";
        pending.reject(err);
      }
    }
  }

  /**
   * 扩展是否已连接
   */
  get isConnected() {
    return this.client !== null && this.client.readyState === 1; // WebSocket.OPEN
  }

  /**
   * 发送请求到 Chrome 扩展并等待响应
   * @param {string} action - 动作名，如 "tabs.list"
   * @param {Record<string, any>} params - 参数
   * @param {number} [timeout] - 超时毫秒数
   * @returns {Promise<any>}
   */
  sendRequest(action, params = {}, timeout) {
    if (!this.isConnected) {
      return Promise.reject(new Error("Chrome extension is not connected"));
    }

    // 根据 action 确定超时
    if (timeout === undefined) {
      timeout = this._getTimeout(action);
    }

    const id = crypto.randomUUID();

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingRequests.delete(id);
        reject(new Error("Operation timed out"));
      }, timeout);

      this.pendingRequests.set(id, { resolve, reject, timer });

      const request = { id, action, params };
      this.client.send(JSON.stringify(request));
    });
  }

  /**
   * 根据 action 返回默认超时时间
   */
  _getTimeout(action) {
    if (action === "tabs.navigate" || action === "tabs.create") {
      return 60000; // 导航 60s
    }
    if (action === "page.screenshot") {
      return 15000; // 截图 15s
    }
    return 30000; // 默认 30s
  }

  /**
   * 关闭 WebSocket Server
   */
  close() {
    if (this.wss) {
      this.wss.close();
    }
  }
}
