/**
 * Console 监控模块
 * 通过 chrome.debugger API 捕获页面控制台日志
 */

const MAX_BUFFER_SIZE = 1000;

// per-tab 日志缓冲区: Map<tabId, Array<{level, text, timestamp}>>
const logBuffers = new Map();

// 已 attach debugger 的 tab 集合
const attachedTabs = new Set();

/**
 * 初始化模块，注册全局事件监听
 * 必须在模块加载时调用
 */
export function init() {
  // 监听 debugger 事件
  chrome.debugger.onEvent.addListener((source, method, params) => {
    if (method === "Console.messageAdded" && source.tabId) {
      const tabId = source.tabId;
      const message = params.message;
      const entry = {
        level: message.level,     // "log", "warning", "error", "debug", "info"
        text: message.text,
        url: message.url,
        line: message.line,
        timestamp: Date.now()
      };

      if (!logBuffers.has(tabId)) {
        logBuffers.set(tabId, []);
      }

      const buffer = logBuffers.get(tabId);
      buffer.push(entry);

      // 超出上限时移除最旧的条目
      while (buffer.length > MAX_BUFFER_SIZE) {
        buffer.shift();
      }
    }
  });

  // 监听 debugger detach 事件
  chrome.debugger.onDetach.addListener((source, reason) => {
    if (source.tabId) {
      attachedTabs.delete(source.tabId);
      console.log(`[mcp-horse] Debugger detached from tab ${source.tabId}: ${reason}`);
    }
  });

  // 监听标签页关闭，清理资源
  chrome.tabs.onRemoved.addListener((tabId) => {
    cleanup(tabId);
  });
}

/**
 * 为指定 tab attach debugger 并启用 Console
 * @param {number} tabId
 */
async function ensureAttached(tabId) {
  if (attachedTabs.has(tabId)) {
    return;
  }

  try {
    await chrome.debugger.attach({ tabId }, "1.3");
    await chrome.debugger.sendCommand({ tabId }, "Console.enable");
    attachedTabs.add(tabId);
    console.log(`[mcp-horse] Debugger attached to tab ${tabId}`);
  } catch (err) {
    // 如果已经被其他调试器占用
    if (err.message && err.message.includes("Another debugger")) {
      const error = new Error(`Tab ${tabId} already has a debugger attached`);
      error.code = "DEBUGGER_ALREADY_ATTACHED";
      throw error;
    }
    throw err;
  }
}

/**
 * 读取指定 tab 的控制台日志
 * @param {number} tabId - 标签页 ID
 * @param {string} [level] - 可选的日志级别过滤 ("log", "warning", "error", "debug", "info")
 * @returns {Promise<object>} 日志数据
 */
export async function read(tabId, level) {
  // 确保已 attach debugger
  await ensureAttached(tabId);

  const buffer = logBuffers.get(tabId) || [];

  // 按 level 过滤
  let logs;
  if (level) {
    logs = buffer.filter(entry => entry.level === level);
  } else {
    logs = [...buffer];
  }

  // 读取后清空缓冲区
  logBuffers.set(tabId, []);

  return {
    tabId,
    count: logs.length,
    logs
  };
}

/**
 * 清理指定 tab 的资源
 * @param {number} tabId
 */
function cleanup(tabId) {
  logBuffers.delete(tabId);
  if (attachedTabs.has(tabId)) {
    try {
      chrome.debugger.detach({ tabId });
    } catch (e) {
      // tab 可能已经关闭，忽略错误
    }
    attachedTabs.delete(tabId);
  }
}
