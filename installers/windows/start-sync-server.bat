@echo off
title GO PoS — Multi-Device LAN Sync Server
setlocal

set "DATA_DIR=%ProgramData%\GOPoS\sync"
if not exist "%DATA_DIR%" mkdir "%DATA_DIR%"

set "GOPOS_SYNC_DB=%DATA_DIR%\sync_central.db"
set "GOPOS_SYNC_ADDR=0.0.0.0:8080"

set "TOKEN_FILE=%DATA_DIR%\sync-token.txt"
if not exist "%TOKEN_FILE%" (
  powershell -NoProfile -Command "$bytes = New-Object byte[] 24; [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes); [System.IO.File]::WriteAllText('%TOKEN_FILE%', [Convert]::ToBase64String($bytes))"
)
set /p GOPOS_SYNC_TOKEN=<"%TOKEN_FILE%"

echo ============================================================
echo   GO PoS LAN Sync Server
echo   Port     : 8080
echo   Database : %GOPOS_SYNC_DB%
echo   Token    : %GOPOS_SYNC_TOKEN%
echo   (Masukkan URL http://IP-PC-INI:8080 ^& Token di Pengaturan HP)
echo ============================================================

"%~dp0pos-sync-server.exe"
if /I not "%~1"=="--service" pause
