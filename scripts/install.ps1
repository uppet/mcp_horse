# install.ps1 - MCP Horse Server installer for Windows
# Run in PowerShell: .\scripts\install.ps1

$ErrorActionPreference = "Stop"

Write-Host "=== MCP Horse Installer ===" -ForegroundColor Cyan

# Check Node.js
try {
    $nodeVersion = node --version
    Write-Host "[OK] Node.js $nodeVersion found" -ForegroundColor Green
} catch {
    Write-Host "[ERROR] Node.js not found. Please install Node.js 18+ from https://nodejs.org" -ForegroundColor Red
    exit 1
}

# Install server dependencies
$serverDir = Join-Path $PSScriptRoot "..\server"
Write-Host "`nInstalling server dependencies..." -ForegroundColor Yellow
Push-Location $serverDir
npm install
Pop-Location
Write-Host "[OK] Server dependencies installed" -ForegroundColor Green

# Add firewall rule (optional, requires admin)
$ruleName = "MCP Horse Server"
$existingRule = Get-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue
if (-not $existingRule) {
    Write-Host "`nAdding firewall rule for port 3782 (requires admin)..." -ForegroundColor Yellow
    try {
        New-NetFirewallRule -DisplayName $ruleName `
            -Direction Inbound -Protocol TCP -LocalPort 3782 -Action Allow | Out-Null
        Write-Host "[OK] Firewall rule added" -ForegroundColor Green
    } catch {
        Write-Host "[WARN] Could not add firewall rule. Run as admin or add manually:" -ForegroundColor Yellow
        Write-Host "  New-NetFirewallRule -DisplayName '$ruleName' -Direction Inbound -Protocol TCP -LocalPort 3782 -Action Allow" -ForegroundColor Gray
    }
} else {
    Write-Host "[OK] Firewall rule already exists" -ForegroundColor Green
}

Write-Host "`n=== Installation Complete ===" -ForegroundColor Cyan
Write-Host "`nNext steps:" -ForegroundColor White
Write-Host "  1. Start the server:  cd server && node src/index.js" -ForegroundColor Gray
Write-Host "  2. Load Chrome extension:" -ForegroundColor Gray
Write-Host "     - Open chrome://extensions" -ForegroundColor Gray
Write-Host "     - Enable Developer Mode" -ForegroundColor Gray
Write-Host "     - Click 'Load unpacked' -> select the 'extension' directory" -ForegroundColor Gray
Write-Host "  3. In WSL, verify:  curl http://localhost:3782/health" -ForegroundColor Gray
Write-Host "  4. Add to Claude Code MCP config:" -ForegroundColor Gray
Write-Host '     { "mcpServers": { "mcp-horse": { "type": "streamable-http", "url": "http://localhost:3782/mcp" } } }' -ForegroundColor Gray
