#!/bin/bash
# detect-host.sh - Detect MCP Horse Server URL from WSL
# Tries localhost first (localhostForwarding), then falls back to Windows host IP

PORT=3782

if curl -s --connect-timeout 2 "http://localhost:${PORT}/health" > /dev/null 2>&1; then
  echo "http://localhost:${PORT}/mcp"
elif WIN_HOST=$(ip route show default | awk '{print $3}'); then
  if curl -s --connect-timeout 2 "http://${WIN_HOST}:${PORT}/health" > /dev/null 2>&1; then
    echo "http://${WIN_HOST}:${PORT}/mcp"
  else
    echo "MCP Horse Server not reachable at localhost:${PORT} or ${WIN_HOST}:${PORT}" >&2
    exit 1
  fi
else
  echo "Cannot determine Windows host IP" >&2
  exit 1
fi
