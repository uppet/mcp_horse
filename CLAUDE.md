# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 项目概述

MCP-Horse：Chrome Extension + MCP Server，让 WSL2 内的 Claude Code 通过 MCP 协议控制 Windows 宿主 Chrome 浏览器。

## 架构

```
Claude Code (WSL2) --HTTP Streamable:3782--> MCP Server (Windows, Node.js)
                                              |
                                              WebSocket:3783 (localhost only)
                                              |
                                              Chrome Extension (Manifest V3)
```

三个核心组件：
- **server/** — Node.js MCP Server，对外提供 HTTP Streamable MCP 端点（端口 3782），对内通过 WebSocket（端口 3783）与 Chrome 扩展通信
- **extension/** — Chrome Manifest V3 扩展，Service Worker 作为主入口，通过 WebSocket 客户端连接 MCP Server，执行实际的浏览器操作（标签页管理、DOM 操作、截图、console/network 监控等）
- **scripts/** — 安装脚本（install.ps1）和 WSL 主机检测脚本（detect-host.sh）

## 关键技术决策

- MCP Server 放在 Windows 侧（与 Chrome 同侧），避免跨 OS 的 Native Messaging 问题
- 扩展与 MCP Server 之间用 WebSocket（非 Native Messaging），简化部署
- MCP Server 和 Native Host 是独立进程，MCP Server 常驻运行
- Console/Network 监控依赖 chrome.debugger API（会触发浏览器顶部调试提示条）

## 开发启动

```powershell
# Windows: 启动 MCP Server
cd server && npm install && node src/index.js

# Chrome: 加载扩展
# chrome://extensions → 开发者模式 → 加载已解压扩展 → 选择 extension/ 目录

# WSL: 验证连接
curl http://localhost:3782/health
```

## MCP Server 依赖

- `@modelcontextprotocol/sdk` — MCP 协议 SDK
- `ws` — WebSocket 服务端
- `express` — HTTP 服务端

## 通信协议

MCP Server ↔ Extension 的消息格式：
- **BridgeRequest**: `{ id, action, params }` — action 格式如 `"tabs.list"`, `"page.click"`
- **BridgeResponse**: `{ id, success, data?, error? }` — error 含 code 和 message
- **BridgeEvent**: `{ type: "event", event, tabId, data }` — 扩展主动推送（console/network 事件）

## Tool 命名规范

所有 MCP tool 以 `horse_` 为前缀，按功能分组：`horse_tabs_*`, `horse_page_*`, `horse_console_*`, `horse_network_*`。

## 超时配置

- 默认操作：30s
- 导航操作：60s
- 截图操作：15s

## 设计文档

完整设计见 `mcp-horse-design.md`，包含详细的 API 定义、分 Phase 的开发路线和安全考虑。
