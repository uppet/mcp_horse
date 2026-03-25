# MCP-Horse 设计文档

> Chrome Extension + MCP Server，让 WSL2 内的 Claude Code 控制 Windows 宿主 Chrome 浏览器

## 1. 项目概述

### 1.1 目标

在 WSL2 环境内运行的 Claude Code 通过自定义 MCP Server 连接到 Windows 宿主机上的 Chrome 扩展（mcp-horse），实现接近官方 `claude --chrome` 的浏览器自动化体验。

### 1.2 核心设计决策

- **传输协议**：HTTP Streamable MCP（与你之前 WSL↔Windows 的项目构建经验一致）
- **MCP Server 运行位置**：Windows 宿主（和 Chrome 同侧，扩展通过 Native Messaging 本地通信）
- **Claude Code 连接方式**：WSL 内通过 HTTP Streamable 连接到 Windows 侧 MCP Server

### 1.3 为什么 MCP Server 放在 Windows 侧

```
方案 A（MCP Server 在 WSL，需要 WebSocket 桥接）：
  Claude Code (WSL) → stdio → MCP Server (WSL) → WebSocket → Chrome Extension (Win)

方案 B（MCP Server 在 Windows，HTTP Streamable 直连）★ 推荐：
  Claude Code (WSL) → HTTP Streamable → MCP Server (Win) ← Native Messaging → Chrome Extension (Win)
```

方案 B 的优势：
- MCP Server 和 Chrome 在同一个 OS 内，可以用 Native Messaging（与官方方案架构一致）
- 你已有 HTTP Streamable 跨 WSL 的经验，网络层是验证过的
- 扩展不需要自己维护 WebSocket 服务端，复杂度更低
- 只有一个跨界通信层（HTTP），而非两个（stdio + WebSocket）

---

## 2. 系统架构

```
┌─────────────────────────────────┐     ┌──────────────────────────────────────────┐
│           WSL2                  │     │              Windows Host                │
│                                 │     │                                          │
│  ┌───────────┐                  │     │  ┌─────────────┐    ┌─────────────────┐  │
│  │Claude Code│                  │     │  │ MCP Server  │    │  Chrome Browser  │  │
│  │           │  HTTP Streamable │     │  │ (Node.js)   │    │                 │  │
│  │  MCP      │──────────────────┼─────┼──│             │    │  ┌───────────┐  │  │
│  │  Client   │  Port 3782      │     │  │ Port 3782   │    │  │mcp-horse  │  │  │
│  │           │                  │     │  │             │◄───┼──│extension  │  │  │
│  └───────────┘                  │     │  └─────────────┘    │  └───────────┘  │  │
│                                 │     │    Native Messaging │                 │  │
│                                 │     │    (stdio)          └─────────────────┘  │
└─────────────────────────────────┘     └──────────────────────────────────────────┘
```

### 2.1 组件清单

| 组件 | 位置 | 技术栈 | 职责 |
|------|------|--------|------|
| mcp-horse extension | Windows Chrome | Chrome Extension (Manifest V3) | 浏览器操作执行器 |
| mcp-horse server | Windows | Node.js + @modelcontextprotocol/sdk | MCP 协议端点，转发命令给扩展 |
| Native Messaging Host | Windows | Node.js 脚本 | 扩展 ↔ MCP Server 的本地通信桥 |

---

## 3. Chrome 扩展设计（mcp-horse extension）

### 3.1 Manifest V3 权限

```json
{
  "manifest_version": 3,
  "name": "MCP Horse",
  "version": "0.1.0",
  "description": "Bridge Chrome browser to MCP for Claude Code in WSL",
  "permissions": [
    "tabs",
    "activeTab",
    "scripting",
    "debugger",
    "downloads",
    "notifications"
  ],
  "host_permissions": [
    "<all_urls>"
  ],
  "background": {
    "service_worker": "background.js",
    "type": "module"
  },
  "externally_connectable": {
    "ids": ["*"]
  },
  "nativeMessaging": {
    "com.mcp_horse.bridge": {}
  },
  "icons": {
    "16": "icons/icon16.png",
    "48": "icons/icon48.png",
    "128": "icons/icon128.png"
  }
}
```

### 3.2 扩展核心模块

```
mcp-horse-extension/
├── manifest.json
├── background.js          # Service Worker 主入口
├── modules/
│   ├── native-bridge.js   # Native Messaging 通信层
│   ├── tab-manager.js     # 标签页 CRUD
│   ├── page-actions.js    # 页面交互（点击/输入/滚动）
│   ├── page-reader.js     # DOM/内容读取 + 截图
│   ├── console-monitor.js # Console 日志捕获（通过 debugger API）
│   ├── network-monitor.js # 网络请求监控（通过 debugger API）
│   └── recorder.js        # GIF 录制（可选，Phase 2）
└── icons/
```

### 3.3 Service Worker 生命周期管理

Manifest V3 的 Service Worker 会在空闲时休眠。关键策略：

- Native Messaging port 连接本身会保持 Service Worker 活跃
- 对长时间运行的操作（如网络监控），使用 `chrome.alarms` 做心跳保活
- 所有状态存储在内存中，Service Worker 重启时通过 Native Messaging 重新握手

### 3.4 chrome.debugger API 使用

Console 和 Network 监控需要 attach debugger：

```javascript
// 核心流程
chrome.debugger.attach({ tabId }, "1.3");
chrome.debugger.sendCommand({ tabId }, "Console.enable");
chrome.debugger.sendCommand({ tabId }, "Network.enable");
chrome.debugger.onEvent.addListener((source, method, params) => {
  if (method === "Console.messageAdded") { /* 收集日志 */ }
  if (method === "Network.responseReceived") { /* 收集请求 */ }
});
```

注意：attach debugger 时浏览器顶部会出现提示条，这是预期行为。

---

## 4. Native Messaging Host 设计

### 4.1 Host 注册

安装脚本需要在 Windows 注册表写入：

```
HKCU\Software\Google\Chrome\NativeMessagingHosts\com.mcp_horse.bridge
  (默认值) = C:\Users\<USER>\.mcp-horse\native-host-manifest.json
```

native-host-manifest.json:
```json
{
  "name": "com.mcp_horse.bridge",
  "description": "MCP Horse Native Messaging Host",
  "path": "C:\\Users\\<USER>\\.mcp-horse\\native-host.cmd",
  "type": "stdio",
  "allowed_origins": [
    "chrome-extension://<EXTENSION_ID>/"
  ]
}
```

native-host.cmd（启动器）:
```cmd
@echo off
node "%~dp0native-host.js"
```

### 4.2 Native Host 通信协议

Chrome Native Messaging 协议：每条消息前有 4 字节小端序长度头。

native-host.js 的职责：
- 解析 Chrome 发来的 stdio 消息
- 通过进程内通信（或 IPC）与同进程的 MCP Server 交互
- 将结果编码后写回 stdout

### 4.3 简化方案：合并 Native Host 和 MCP Server

为减少进程间通信，推荐将 Native Host 和 MCP Server 合并为同一个 Node.js 进程：

```
native-host.cmd 启动 → server.js
  ├── Native Messaging 编解码层（stdin/stdout ↔ Chrome 扩展）
  └── HTTP Streamable MCP Server（端口 3782 ↔ Claude Code in WSL）
```

但这有个问题：Native Messaging 占用了 stdin/stdout，MCP Server 不能再用 stdio 传输。
所以 MCP Server 必须用 HTTP Streamable（这正好符合需求）。

**进一步考虑：启动时机**

Native Host 由 Chrome 在扩展请求 `connectNative()` 时启动，生命周期与 port 连接绑定。
但 MCP Server 需要持续运行等待 Claude Code 的连接。

**最终推荐架构：独立进程 + 本地 IPC**

```
进程 1: mcp-horse-server.js（常驻，用户手动启动或注册为服务）
  ├── HTTP Streamable MCP Server (0.0.0.0:3782)
  └── 本地 TCP/Named Pipe 客户端 → 连接 Chrome 扩展
  
进程 2: native-host.js（由 Chrome 按需启动）
  ├── Native Messaging 编解码 (stdin/stdout ↔ Chrome)
  └── 本地 TCP/Named Pipe 服务端 → 接受 MCP Server 连接
```

或者更简单地：

**推荐最终方案：MCP Server 独立进程 + 扩展走 WebSocket**

```
mcp-horse-server.js（常驻进程）
  ├── HTTP Streamable MCP Server (0.0.0.0:3782) ← Claude Code 连接
  └── WebSocket Server (localhost:3783)          ← Chrome 扩展连接
  
Chrome 扩展 background.js
  └── WebSocket Client → 连接 localhost:3783
```

这样做的好处：
- 不依赖 Native Messaging，省去注册表操作和 native-host 配置
- MCP Server 是常驻进程，启停独立于 Chrome
- 扩展的 Service Worker 重启后只需重连 WebSocket
- 部署更简单，一条 `node mcp-horse-server.js` 就启动

代价是放弃了 Native Messaging，但对于我们的场景（MCP Server 和 Chrome 在同一台机器），WebSocket localhost 完全够用。

---

## 5. MCP Server 设计（mcp-horse-server）

### 5.1 项目结构

```
mcp-horse-server/
├── package.json
├── src/
│   ├── index.js              # 入口，启动 MCP + WebSocket
│   ├── mcp-server.js         # MCP 协议处理 + Tool 定义
│   ├── ws-bridge.js          # WebSocket Server，管理扩展连接
│   ├── tools/
│   │   ├── tabs.js           # 标签页管理 tools
│   │   ├── page.js           # 页面交互 tools
│   │   ├── content.js        # 内容读取 tools
│   │   ├── console.js        # Console 监控 tools
│   │   ├── network.js        # Network 监控 tools
│   │   └── screenshot.js     # 截图 tools
│   └── utils/
│       ├── timeout.js        # 操作超时管理
│       └── errors.js         # 错误码定义
├── install.ps1               # Windows 安装脚本
└── README.md
```

### 5.2 依赖

```json
{
  "name": "mcp-horse-server",
  "version": "0.1.0",
  "dependencies": {
    "@modelcontextprotocol/sdk": "latest",
    "ws": "^8.0.0",
    "express": "^4.18.0"
  }
}
```

### 5.3 启动流程

```javascript
// src/index.js 伪代码
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { WebSocketServer } from "ws";
import express from "express";

// 1. 启动 WebSocket Server，等待 Chrome 扩展连接
const wss = new WebSocketServer({ port: 3783, host: "127.0.0.1" });
const bridge = new ExtensionBridge(wss);

// 2. 启动 HTTP Streamable MCP Server
const app = express();
const mcpServer = new McpServer({ name: "mcp-horse", version: "0.1.0" });

// 注册所有 tools（见 5.4）
registerAllTools(mcpServer, bridge);

// 3. 挂载 MCP 端点
app.post("/mcp", async (req, res) => {
  const transport = new StreamableHTTPServerTransport("/mcp", res);
  await mcpServer.connect(transport);
  // ...
});

app.listen(3782, "0.0.0.0", () => {
  console.log("MCP Horse Server listening on :3782");
  console.log("WebSocket bridge listening on 127.0.0.1:3783");
});
```

### 5.4 MCP Tools 定义

#### Phase 1 — 核心功能（MVP）

| Tool 名称 | 参数 | 说明 |
|-----------|------|------|
| `horse_tabs_list` | — | 列出所有标签页（id, url, title, active） |
| `horse_tabs_create` | `url: string` | 新建标签页并导航 |
| `horse_tabs_close` | `tabId: number` | 关闭指定标签页 |
| `horse_tabs_navigate` | `tabId: number, url: string` | 导航到指定 URL |
| `horse_page_content` | `tabId: number, selector?: string` | 获取页面 HTML/文本内容 |
| `horse_page_click` | `tabId: number, selector: string` | 点击元素 |
| `horse_page_type` | `tabId: number, selector: string, text: string` | 在元素中输入文本 |
| `horse_page_scroll` | `tabId: number, direction: "up"/"down", amount?: number` | 滚动页面 |
| `horse_page_screenshot` | `tabId: number, fullPage?: boolean` | 截图，返回 base64 PNG |
| `horse_console_read` | `tabId: number, level?: string` | 读取控制台日志 |
| `horse_page_evaluate` | `tabId: number, expression: string` | 在页面执行 JS 表达式并返回结果 |

#### Phase 2 — 增强功能

| Tool 名称 | 参数 | 说明 |
|-----------|------|------|
| `horse_network_monitor_start` | `tabId: number, filter?: string` | 开始监控网络请求 |
| `horse_network_monitor_read` | `tabId: number` | 读取已捕获的网络请求 |
| `horse_network_monitor_stop` | `tabId: number` | 停止监控 |
| `horse_page_wait_for` | `tabId: number, selector: string, timeout?: number` | 等待元素出现 |
| `horse_page_select` | `tabId: number, selector: string, value: string` | 下拉选择 |
| `horse_page_check` | `tabId: number, selector: string` | 勾选/取消勾选 checkbox |
| `horse_page_hover` | `tabId: number, selector: string` | 鼠标悬停 |
| `horse_page_keyboard` | `tabId: number, key: string, modifiers?: string[]` | 发送键盘事件 |
| `horse_record_start` | `tabId: number` | 开始录制（截图序列） |
| `horse_record_stop` | `outputPath?: string` | 停止录制，生成 GIF |

### 5.5 Tool 实现模式

每个 tool 调用遵循统一流程：

```
Claude Code → HTTP Streamable → MCP Server
  → 生成 requestId
  → 通过 WebSocket 发送命令给扩展
  → 等待扩展返回结果（带超时）
  → 将结果格式化为 MCP Tool Result 返回
```

请求/响应消息格式（MCP Server ↔ Chrome Extension）：

```typescript
// MCP Server → Extension
interface BridgeRequest {
  id: string;           // 唯一请求 ID
  action: string;       // e.g. "tabs.list", "page.click"
  params: Record<string, any>;
}

// Extension → MCP Server
interface BridgeResponse {
  id: string;           // 对应请求 ID
  success: boolean;
  data?: any;
  error?: { code: string; message: string };
}

// Extension → MCP Server（主动推送，如 Console 事件）
interface BridgeEvent {
  type: "event";
  event: string;        // e.g. "console.message", "network.request"
  tabId: number;
  data: any;
}
```

### 5.6 超时与错误处理

- 默认操作超时：30 秒
- 导航操作超时：60 秒
- 截图操作超时：15 秒
- 扩展未连接时：返回明确错误 `EXTENSION_NOT_CONNECTED`
- 标签页不存在时：返回 `TAB_NOT_FOUND`
- 选择器未找到时：返回 `SELECTOR_NOT_FOUND`

---

## 6. Chrome 扩展实现细节

### 6.1 WebSocket 客户端（background.js）

```javascript
// 扩展启动时连接 MCP Server
let ws = null;
let reconnectTimer = null;

function connect() {
  ws = new WebSocket("ws://127.0.0.1:3783");

  ws.onopen = () => {
    console.log("[mcp-horse] Connected to MCP Server");
    // 发送握手，告知扩展版本等信息
    ws.send(JSON.stringify({ type: "handshake", version: "0.1.0" }));
  };

  ws.onmessage = async (event) => {
    const request = JSON.parse(event.data);
    if (request.id && request.action) {
      const response = await handleRequest(request);
      ws.send(JSON.stringify(response));
    }
  };

  ws.onclose = () => {
    console.log("[mcp-horse] Disconnected, retrying in 3s...");
    reconnectTimer = setTimeout(connect, 3000);
  };
}

// Service Worker 启动时自动连接
connect();
```

### 6.2 请求路由

```javascript
async function handleRequest(request) {
  const { id, action, params } = request;
  try {
    let data;
    switch (action) {
      case "tabs.list":
        data = await tabManager.list(); break;
      case "tabs.create":
        data = await tabManager.create(params.url); break;
      case "tabs.close":
        data = await tabManager.close(params.tabId); break;
      case "tabs.navigate":
        data = await tabManager.navigate(params.tabId, params.url); break;
      case "page.content":
        data = await pageReader.getContent(params.tabId, params.selector); break;
      case "page.click":
        data = await pageActions.click(params.tabId, params.selector); break;
      case "page.type":
        data = await pageActions.type(params.tabId, params.selector, params.text); break;
      case "page.scroll":
        data = await pageActions.scroll(params.tabId, params.direction, params.amount); break;
      case "page.screenshot":
        data = await pageReader.screenshot(params.tabId, params.fullPage); break;
      case "page.evaluate":
        data = await pageReader.evaluate(params.tabId, params.expression); break;
      case "console.read":
        data = await consoleMonitor.read(params.tabId, params.level); break;
      default:
        return { id, success: false, error: { code: "UNKNOWN_ACTION", message: `Unknown: ${action}` }};
    }
    return { id, success: true, data };
  } catch (err) {
    return { id, success: false, error: { code: "EXECUTION_ERROR", message: err.message }};
  }
}
```

### 6.3 Console 监控实现要点

Console 需要 debugger attach，而 debugger 每个 tab 只能有一个调试器。策略：

- 第一次对某个 tab 调用 `console.read` 时，自动 attach debugger 并开始收集
- 维护一个 per-tab 的日志缓冲区（最多保留 1000 条）
- `console.read` 返回缓冲区内容并可选清空
- tab 关闭时自动 detach 并清理

### 6.4 截图实现

```javascript
// 使用 chrome.tabs.captureVisibleTab（不需要 debugger）
async function screenshot(tabId, fullPage = false) {
  // 先激活目标 tab
  await chrome.tabs.update(tabId, { active: true });
  // 等待渲染
  await new Promise(r => setTimeout(r, 300));
  
  if (fullPage) {
    // 全页截图需要 debugger API
    // chrome.debugger.sendCommand → Page.captureScreenshot
  } else {
    // 可见区域截图
    const dataUrl = await chrome.tabs.captureVisibleTab(null, { format: "png" });
    return dataUrl; // data:image/png;base64,...
  }
}
```

---

## 7. 连接场景与网络配置

### 7.1 WSL2 → Windows 的网络访问

WSL2 访问 Windows 宿主的方式（按优先级排列）：

**方式 1：localhost 直连（推荐，需要确认系统支持）**

较新版本的 Windows 10/11 + WSL2 默认启用了 `localhostForwarding`，WSL 内访问 `localhost:3782` 等同于访问宿主的对应端口。

验证方法：
```bash
# 在 WSL 内执行
curl http://localhost:3782/health
```

**方式 2：通过宿主 IP 访问（通用兜底方案）**

```bash
# 获取 Windows 宿主 IP
WIN_HOST=$(ip route show default | awk '{print $3}')
echo $WIN_HOST  # 例如 172.28.16.1

# 连接
curl http://${WIN_HOST}:3782/health
```

**方式 3：配置 .wslconfig（确保 localhost 转发）**

在 Windows 的 `%USERPROFILE%\.wslconfig` 中：
```ini
[wsl2]
localhostForwarding=true
```

### 7.2 防火墙配置

MCP Server 监听 `0.0.0.0:3782`，可能需要允许 WSL 的网络访问：

```powershell
# PowerShell (管理员)
New-NetFirewallRule -DisplayName "MCP Horse Server" `
  -Direction Inbound -Protocol TCP -LocalPort 3782 -Action Allow
```

WebSocket 端口 3783 只监听 `127.0.0.1`，不需要防火墙规则。

### 7.3 Claude Code 的 MCP 配置

在 WSL 内的 `~/.claude.json`（或项目级 `.mcp.json`）中添加：

```json
{
  "mcpServers": {
    "mcp-horse": {
      "type": "streamable-http",
      "url": "http://localhost:3782/mcp"
    }
  }
}
```

如果 localhost 不通，替换为宿主 IP：

```json
{
  "mcpServers": {
    "mcp-horse": {
      "type": "streamable-http",
      "url": "http://172.28.16.1:3782/mcp"
    }
  }
}
```

可以写一个辅助脚本自动检测：

```bash
#!/bin/bash
# detect-host.sh - 放在 WSL 里
WIN_HOST=$(ip route show default | awk '{print $3}')
if curl -s --connect-timeout 2 http://localhost:3782/health > /dev/null 2>&1; then
  echo "http://localhost:3782/mcp"
elif curl -s --connect-timeout 2 http://${WIN_HOST}:3782/health > /dev/null 2>&1; then
  echo "http://${WIN_HOST}:3782/mcp"
else
  echo "MCP Horse Server not reachable" >&2
  exit 1
fi
```

---

## 8. 安装与启动流程

### 8.1 一键安装脚本（Windows PowerShell）

```
install.ps1 做以下事情：
1. 检查 Node.js 是否可用
2. npm install 依赖
3. 将 mcp-horse-server 注册为 Windows 服务（可选）或创建启动快捷方式
4. 输出 Chrome 扩展的加载指引
```

### 8.2 开发模式启动

```powershell
# 终端 1（Windows PowerShell）：启动 MCP Server
cd mcp-horse-server
node src/index.js

# Chrome 浏览器：加载扩展
# 1. 打开 chrome://extensions
# 2. 打开"开发者模式"
# 3. "加载已解压的扩展程序" → 选择 mcp-horse-extension 目录

# 终端 2（WSL）：验证连接
curl http://localhost:3782/health
# 预期返回: {"status":"ok","extension":"connected"}

# 终端 2（WSL）：启动 Claude Code
claude
# 在 Claude Code 内验证
> /mcp  # 应该能看到 mcp-horse 服务器和它的 tools
```

### 8.3 日常使用流程

```
1. 打开 Chrome（扩展自动加载，自动连接 WebSocket）
2. 启动 MCP Server:  node path/to/mcp-horse-server/src/index.js
   （或者设置为开机自启/Windows 服务）
3. 在 WSL 内使用 Claude Code，自然语言调用浏览器功能
```

---

## 9. 安全考虑

### 9.1 端口访问限制

- MCP HTTP Server (3782): 监听 `0.0.0.0` 仅为了让 WSL 能访问。生产使用建议加一个简单的 token 验证。
- WebSocket (3783): 监听 `127.0.0.1`，仅本机扩展可连接。

### 9.2 认证（可选）

MCP Server 可以支持一个启动时生成的 Bearer Token：

```
// 启动时输出
MCP Horse Server started
  MCP endpoint: http://0.0.0.0:3782/mcp
  Auth token: mcp-horse-xxxxxxxxxxxx
  
// Claude Code 配置
{
  "mcpServers": {
    "mcp-horse": {
      "type": "streamable-http",
      "url": "http://localhost:3782/mcp",
      "headers": {
        "Authorization": "Bearer mcp-horse-xxxxxxxxxxxx"
      }
    }
  }
}
```

### 9.3 扩展安全

- 扩展的 `host_permissions` 设为 `<all_urls>` 是必要的（需要在任意页面执行脚本）
- WebSocket 只连 localhost，不暴露到外部网络
- 所有从 MCP Server 传来的 JS 表达式都在目标页面上下文执行，注意不要在不信任的页面上执行敏感操作

---

## 10. 开发路线

### Phase 1 — MVP（预计 2-3 天）

目标：Claude Code 能通过自然语言控制 Chrome 的基本操作。

- [ ] MCP Server 骨架（HTTP Streamable + WebSocket bridge）
- [ ] Chrome 扩展骨架（WebSocket 客户端 + 消息路由）
- [ ] 实现核心 tools：tabs_list, tabs_create, tabs_close, tabs_navigate
- [ ] 实现 page_content, page_click, page_type
- [ ] 实现 page_screenshot（可见区域）
- [ ] WSL 连接验证 + Claude Code MCP 配置
- [ ] 端到端测试：Claude Code 内说"打开百度搜索xxx"能执行

### Phase 2 — 调试增强（预计 2 天）

- [ ] Console 监控（debugger API）
- [ ] Network 监控
- [ ] page_evaluate（执行任意 JS）
- [ ] page_wait_for（等待元素出现）
- [ ] 全页截图
- [ ] page_scroll, page_hover, page_select, page_check

### Phase 3 — 体验优化（预计 1-2 天）

- [ ] 连接状态管理（自动重连、状态通知）
- [ ] Token 认证
- [ ] 辅助脚本（detect-host.sh, 一键安装）
- [ ] 扩展 popup UI（显示连接状态、已连接的 tab）
- [ ] 错误信息优化（让 Claude 能理解并自行排错）

### Phase 4 — 高级功能（可选）

- [ ] GIF 录制
- [ ] 表单批量填充
- [ ] Cookie/Storage 读写
- [ ] 文件下载管理

---

## 11. 项目文件组织

```
mcp-horse/
├── README.md
├── extension/                    # Chrome 扩展
│   ├── manifest.json
│   ├── background.js
│   ├── modules/
│   │   ├── ws-client.js
│   │   ├── tab-manager.js
│   │   ├── page-actions.js
│   │   ├── page-reader.js
│   │   ├── console-monitor.js
│   │   └── network-monitor.js
│   ├── popup/
│   │   ├── popup.html
│   │   └── popup.js
│   └── icons/
├── server/                       # MCP Server (Node.js)
│   ├── package.json
│   ├── src/
│   │   ├── index.js
│   │   ├── mcp-server.js
│   │   ├── ws-bridge.js
│   │   └── tools/
│   │       ├── tabs.js
│   │       ├── page.js
│   │       ├── content.js
│   │       ├── console.js
│   │       ├── network.js
│   │       └── screenshot.js
│   └── README.md
├── scripts/
│   ├── install.ps1               # Windows 安装脚本
│   └── detect-host.sh            # WSL 主机检测脚本
└── docs/
    └── DESIGN.md                 # 本文档
```

---

## 12. 与官方 claude --chrome 的功能对照

| 功能 | 官方 --chrome | mcp-horse | 备注 |
|------|:---:|:---:|------|
| 标签页管理 | ✅ | ✅ Phase 1 | |
| 页面导航 | ✅ | ✅ Phase 1 | |
| 点击/输入/滚动 | ✅ | ✅ Phase 1 | |
| 页面内容读取 | ✅ | ✅ Phase 1 | |
| 截图 | ✅ | ✅ Phase 1 | |
| Console 日志 | ✅ | ✅ Phase 2 | |
| 网络请求监控 | ✅ | ✅ Phase 2 | |
| JS 执行 | ✅ | ✅ Phase 2 | |
| GIF 录制 | ✅ | 📋 Phase 4 | |
| 登录状态复用 | ✅ | ✅ 天然支持 | 使用用户的 Chrome 会话 |
| /chrome 命令 | ✅ | ❌ | 官方深度集成，我们通过 /mcp 管理 |
| System prompt 注入 | ✅ 自动 | 需手动 | 可通过 CLAUDE.md 补充浏览器使用指南 |
| CAPTCHA 暂停 | ✅ 自动 | 需手动 | 扩展 popup 可提示用户 |

---

## 13. CLAUDE.md 补充建议

在你的项目 CLAUDE.md 中添加以下内容，帮助 Claude Code 理解如何使用 mcp-horse tools：

```markdown
## 浏览器操作

本项目通过 mcp-horse MCP 连接到 Windows 宿主的 Chrome 浏览器。
可用的浏览器操作 tools 以 `horse_` 开头。

使用模式：
1. 先用 horse_tabs_list 查看当前标签页
2. 用 horse_tabs_create 打开新标签页，或 horse_tabs_navigate 导航已有标签页
3. 用 horse_page_content 获取页面内容，horse_page_screenshot 截图查看
4. 用 horse_page_click / horse_page_type 进行页面交互
5. 用 horse_console_read 查看控制台日志进行调试
6. 用 horse_page_evaluate 在页面执行 JS 表达式

注意：
- 操作前确保目标标签页存在，用 tabId 指定
- 选择器使用 CSS 选择器语法
- 截图返回 base64 PNG
- Console 监控会在首次读取时自动启动
```
