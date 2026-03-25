/**
 * 页面内容读取模块
 * 提供页面内容获取、截图、JS 表达式执行功能
 */

const MAX_CONTENT_LENGTH = 50000;

/**
 * 获取页面内容
 * @param {number} tabId - 标签页 ID
 * @param {string} [selector] - 可选的 CSS 选择器
 * @returns {Promise<object>} 页面内容
 */
export async function getContent(tabId, selector) {
  if (selector) {
    // 获取指定元素的内容
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      args: [selector],
      func: (sel) => {
        const el = document.querySelector(sel);
        if (!el) {
          throw new Error(`SELECTOR_NOT_FOUND: Element not found for selector "${sel}"`);
        }
        return {
          outerHTML: el.outerHTML,
          textContent: el.textContent
        };
      }
    });

    const result = results[0];
    if (result.error) {
      const err = new Error(result.error.message);
      if (result.error.message.startsWith("SELECTOR_NOT_FOUND")) {
        err.code = "SELECTOR_NOT_FOUND";
      }
      throw err;
    }
    return result.result;
  } else {
    // 获取整个页面的内容
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      args: [MAX_CONTENT_LENGTH],
      func: (maxLen) => {
        const text = document.body ? document.body.innerText : "";
        return {
          title: document.title,
          url: location.href,
          textContent: text.length > maxLen ? text.slice(0, maxLen) + "\n...[truncated]" : text
        };
      }
    });

    const result = results[0];
    if (result.error) {
      throw new Error(result.error.message);
    }
    return result.result;
  }
}

/**
 * 截取页面截图
 * @param {number} tabId - 标签页 ID
 * @param {boolean} [fullPage=false] - 是否全页截图（Phase 1 暂不支持）
 * @returns {Promise<object>} 包含 base64 图片数据
 */
export async function screenshot(tabId, fullPage) {
  // 先激活目标 tab
  await chrome.tabs.update(tabId, { active: true });

  // 等待渲染完成
  await new Promise(r => setTimeout(r, 300));

  if (fullPage) {
    // Phase 1 暂不实现全页截图
    return {
      warning: "fullPage screenshot not yet supported in Phase 1, returning visible area only",
      ...(await captureVisible())
    };
  }

  return await captureVisible();
}

/**
 * 截取当前可见区域
 * @returns {Promise<object>} 包含 base64 图片数据
 */
async function captureVisible() {
  const dataUrl = await chrome.tabs.captureVisibleTab(null, { format: "png" });
  const base64 = dataUrl.replace(/^data:image\/png;base64,/, "");
  return {
    format: "png",
    base64
  };
}

/**
 * 在页面中执行 JavaScript 表达式
 * @param {number} tabId - 标签页 ID
 * @param {string} expression - 要执行的 JS 表达式
 * @returns {Promise<object>} 执行结果
 */
export async function evaluate(tabId, expression) {
  const results = await chrome.scripting.executeScript({
    target: { tabId },
    world: "MAIN",  // 在页面主世界执行，可访问页面 JS 变量（如 angular/React 等）
    args: [expression],
    func: (expr) => {
      try {
        // 用 indirect eval 在全局作用域执行
        const result = (0, eval)(expr);
        // 尝试序列化结果
        try {
          JSON.stringify(result);
          return { value: result };
        } catch (e) {
          return { value: String(result) };
        }
      } catch (e) {
        return { error: e.message };
      }
    }
  });

  const result = results[0];
  // chrome.scripting 层面的错误（如权限问题）
  if (result.error) {
    const err = new Error(result.error.message);
    err.code = "EVALUATE_ERROR";
    throw err;
  }
  // eval 执行层面的错误（在 func 内捕获并返回）
  if (result.result && result.result.error) {
    const err = new Error(result.result.error);
    err.code = "EVALUATE_ERROR";
    throw err;
  }
  return result.result;
}
