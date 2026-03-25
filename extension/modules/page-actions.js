/**
 * 页面交互模块
 * 通过 chrome.scripting.executeScript 在目标页面执行点击、输入、滚动等操作
 */

/**
 * 点击页面元素
 * @param {number} tabId - 标签页 ID
 * @param {string} selector - CSS 选择器
 */
export async function click(tabId, selector) {
  const results = await chrome.scripting.executeScript({
    target: { tabId },
    args: [selector],
    func: (sel) => {
      const el = document.querySelector(sel);
      if (!el) {
        throw new Error(`SELECTOR_NOT_FOUND: Element not found for selector "${sel}"`);
      }
      el.click();
      return { clicked: true, tagName: el.tagName, text: el.textContent?.slice(0, 100) };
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
}

/**
 * 在页面元素中输入文本
 * @param {number} tabId - 标签页 ID
 * @param {string} selector - CSS 选择器
 * @param {string} text - 要输入的文本
 */
export async function type(tabId, selector, text) {
  const results = await chrome.scripting.executeScript({
    target: { tabId },
    args: [selector, text],
    func: (sel, txt) => {
      const el = document.querySelector(sel);
      if (!el) {
        throw new Error(`SELECTOR_NOT_FOUND: Element not found for selector "${sel}"`);
      }
      el.focus();

      const isContentEditable = el.isContentEditable;
      const isInput = el.tagName === "INPUT" || el.tagName === "TEXTAREA";

      if (isContentEditable) {
        // contenteditable 元素：用 execCommand 或直接设置 + InputEvent
        // 先选中全部内容
        const range = document.createRange();
        range.selectNodeContents(el);
        const selection = window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);

        // 用 insertText 命令插入（会触发框架的事件监听）
        if (!document.execCommand("insertText", false, txt)) {
          // execCommand 失败时 fallback
          el.textContent = txt;
        }
        el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: txt }));
      } else if (isInput) {
        // 标准表单元素
        el.value = "";
        // 用 insertText 尝试触发原生输入事件链
        if (!document.execCommand("insertText", false, txt)) {
          el.value = txt;
        }
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
      } else {
        // 其他元素 fallback
        el.textContent = txt;
        el.dispatchEvent(new Event("input", { bubbles: true }));
      }
      return { typed: true, selector: sel, length: txt.length, contentEditable: isContentEditable };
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
}

/**
 * 滚动页面
 * @param {number} tabId - 标签页 ID
 * @param {string} direction - 滚动方向: "up" | "down"
 * @param {number} [amount=500] - 滚动像素数
 */
export async function scroll(tabId, direction, amount) {
  const scrollAmount = amount || 500;
  const results = await chrome.scripting.executeScript({
    target: { tabId },
    args: [direction, scrollAmount],
    func: (dir, amt) => {
      const y = dir === "up" ? -amt : amt;
      window.scrollBy(0, y);
      return {
        scrolled: true,
        direction: dir,
        amount: amt,
        currentScrollY: window.scrollY,
        pageHeight: document.documentElement.scrollHeight
      };
    }
  });

  const result = results[0];
  if (result.error) {
    throw new Error(result.error.message);
  }
  return result.result;
}
