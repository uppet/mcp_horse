/**
 * 标签页管理模块
 * 提供标签页的增删改查操作
 */

const NAVIGATE_TIMEOUT = 30000;

/**
 * 列出所有标签页
 * @returns {Promise<Array>} 标签页信息数组
 */
export async function list() {
  const tabs = await chrome.tabs.query({});
  return tabs.map(tab => ({
    id: tab.id,
    url: tab.url,
    title: tab.title,
    active: tab.active,
    windowId: tab.windowId
  }));
}

/**
 * 创建新标签页
 * @param {string} url - 要打开的 URL
 * @returns {Promise<object>} 新标签页信息
 */
export async function create(url) {
  const tab = await chrome.tabs.create({ url });
  return {
    id: tab.id,
    url: tab.url,
    title: tab.title,
    active: tab.active,
    windowId: tab.windowId
  };
}

/**
 * 关闭标签页
 * @param {number} tabId - 标签页 ID
 */
export async function close(tabId) {
  try {
    await chrome.tabs.remove(tabId);
  } catch (err) {
    if (err.message && err.message.includes("No tab with id")) {
      const error = new Error(`Tab ${tabId} not found`);
      error.code = "TAB_NOT_FOUND";
      throw error;
    }
    throw err;
  }
  return { closed: true };
}

/**
 * 导航到指定 URL，等待页面加载完成
 * @param {number} tabId - 标签页 ID
 * @param {string} url - 目标 URL
 * @returns {Promise<object>} 更新后的标签页信息
 */
export async function navigate(tabId, url) {
  // 先确认 tab 存在
  let tab;
  try {
    tab = await chrome.tabs.get(tabId);
  } catch (err) {
    const error = new Error(`Tab ${tabId} not found`);
    error.code = "TAB_NOT_FOUND";
    throw error;
  }

  // 开始导航
  await chrome.tabs.update(tabId, { url });

  // 等待页面加载完成
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(listener);
      reject(Object.assign(
        new Error(`Navigation to ${url} timed out after ${NAVIGATE_TIMEOUT / 1000}s`),
        { code: "NAVIGATE_TIMEOUT" }
      ));
    }, NAVIGATE_TIMEOUT);

    function listener(updatedTabId, changeInfo, updatedTab) {
      if (updatedTabId === tabId && changeInfo.status === "complete") {
        clearTimeout(timeout);
        chrome.tabs.onUpdated.removeListener(listener);
        resolve({
          id: updatedTab.id,
          url: updatedTab.url,
          title: updatedTab.title,
          active: updatedTab.active,
          windowId: updatedTab.windowId
        });
      }
    }

    chrome.tabs.onUpdated.addListener(listener);
  });
}
