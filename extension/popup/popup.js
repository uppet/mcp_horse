/**
 * Popup 脚本
 * 显示 WebSocket 连接状态
 */

const statusDot = document.getElementById("statusDot");
const statusText = document.getElementById("statusText");

/**
 * 更新连接状态显示
 */
async function updateStatus() {
  try {
    // 向 background service worker 发送消息查询连接状态
    const response = await chrome.runtime.sendMessage({ type: "getStatus" });
    if (response && response.connected) {
      statusDot.className = "status-dot connected";
      statusText.textContent = "Connected";
    } else {
      statusDot.className = "status-dot disconnected";
      statusText.textContent = "Disconnected";
    }
  } catch (err) {
    statusDot.className = "status-dot disconnected";
    statusText.textContent = "Disconnected";
  }
}

// 初始加载时更新状态
updateStatus();

// 每 2 秒刷新一次状态
setInterval(updateStatus, 2000);
