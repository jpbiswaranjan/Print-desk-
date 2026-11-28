@echo off
setlocal
title PrintDesk — Windows x64 Desktop Builder

echo ============================================================
echo   PrintDesk — Standalone Windows Desktop Build (.EXE)
echo ============================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js 20+ is required. Download from https://nodejs.org/
  pause
  exit /b 1
)

echo [1/3] Installing dependencies...
call npm install
if errorlevel 1 (
  echo [ERROR] npm install failed.
  pause
  exit /b 1
)

echo.
echo [2/3] Building PrintDesk frontend and Windows x64 installer + portable EXE...
call npm run electron:build:win
if errorlevel 1 (
  echo [ERROR] Electron Windows build failed.
  pause
  exit /b 1
)

echo.
echo [3/3] Build completed successfully!
echo Deliverables generated in the "release" folder:
echo   - release\PrintDesk-Setup.exe     (Windows Installer)
echo   - release\PrintDesk-Portable.exe  (Standalone Portable App)
echo.
if exist release explorer release
pause
