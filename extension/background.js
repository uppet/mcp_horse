/**
 * MCP Horse - Service Worker 主入口
 * 初始化 WebSocket 连接，路由来自 MCP Server 的请求到对应模块
 */

import * as wsClient from "./modules/ws-client.js";
import * as tabManager from "./modules/tab-manager.js";
import * as pageActions from "./modules/page-actions.js";
import * as pageReader from "./modules/page-reader.js";
import * as consoleMonitor from "./modules/console-monitor.js";

// 初始化 console 监控模块（注册全局事件监听）
consoleMonitor.init();

/**
 * 请求路由处理
 * @param {object} request - { id, action, params }
 * @returns {Promise<object>} - { id, success, data?, error? }
 */
async function handleRequest(request) {
  const { id, action, params } = request;

  try {
    let data;

    switch (action) {
      // 标签页管理
      case "tabs.list":
        data = await tabManager.list();
        break;
      case "tabs.create":
        data = await tabManager.create(params.url);
        break;
      case "tabs.close":
        data = await tabManager.close(params.tabId);
        break;
      case "tabs.navigate":
        data = await tabManager.navigate(params.tabId, params.url);
        break;

      // 页面交互
      case "page.click":
        data = await pageActions.click(params.tabId, params.selector);
        break;
      case "page.type":
        data = await pageActions.type(params.tabId, params.selector, params.text);
        break;
      case "page.scroll":
        data = await pageActions.scroll(params.tabId, params.direction, params.amount);
        break;

      // 页面内容读取
      case "page.content":
        data = await pageReader.getContent(params.tabId, params.selector);
        break;
      case "page.screenshot":
        data = await pageReader.screenshot(params.tabId, params.fullPage);
        break;
      case "page.evaluate":
        data = await pageReader.evaluate(params.tabId, params.expression);
        break;

      // Console 监控
      case "console.read":
        data = await consoleMonitor.read(params.tabId, params.level);
        break;

      default:
        return {
          id,
          success: false,
          error: {
            code: "UNKNOWN_ACTION",
            message: `Unknown action: ${action}`
          }
        };
    }

    return { id, success: true, data };
  } catch (err) {
    // 提取有意义的错误码
    const code = err.code || "EXECUTION_ERROR";
    return {
      id,
      success: false,
      error: {
        code,
        message: err.message
      }
    };
  }
}

// 注册请求处理函数
wsClient.onRequest(handleRequest);

// 监听来自 popup 的状态查询消息
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "getStatus") {
    sendResponse({ connected: wsClient.isConnected() });
  }
  return false;
});

// ── Service Worker 保活 ──────────────────────────────────
// Manifest V3 的 SW 空闲 ~30s 会被杀，用 alarms 心跳保活
const KEEPALIVE_ALARM = "mcp-horse-keepalive";

chrome.alarms.create(KEEPALIVE_ALARM, { periodInMinutes: 0.4 }); // 每 24 秒触发

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === KEEPALIVE_ALARM) {
    // alarm 触发本身就会唤醒 SW，这里检查 WS 连接状态
    if (!wsClient.isConnected()) {
      console.log("[mcp-horse] Keepalive: WebSocket disconnected, reconnecting...");
      wsClient.connect();
    }
  }
});

// ── 启动 WebSocket 连接 ─────────────────────────────────
wsClient.connect();

console.log("[mcp-horse] Service Worker started");
