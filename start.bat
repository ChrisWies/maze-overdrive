@echo off
setlocal
chcp 65001 >nul
title MazeOverdrive Launcher
cd /d "%~dp0"

echo ==================================================
echo   MazeOverdrive — Automatischer Starter
echo ==================================================
echo.

where node >nul 2>&1
if errorlevel 1 (
    echo [FEHLER] Node.js wurde nicht gefunden!
    echo Bitte installiere Node.js ^(LTS-Version^) von https://nodejs.org
    echo und starte diese Datei danach erneut.
    echo.
    pause
    exit /b 1
)

where npm >nul 2>&1
if errorlevel 1 (
    echo [FEHLER] npm wurde nicht gefunden!
    echo Bitte installiere Node.js ^(inkl. npm^) von https://nodejs.org
    echo und starte diese Datei danach erneut.
    echo.
    pause
    exit /b 1
)

if not exist "package.json" (
    echo [FEHLER] package.json wurde in "%CD%" nicht gefunden.
    echo Bitte starte start.bat direkt im MazeOverdrive-Projektordner.
    echo.
    pause
    exit /b 1
)

if not exist "node_modules\vite\bin\vite.js" goto install_deps
if not exist "node_modules\three\package.json" goto install_deps
goto start_app

:install_deps
echo [MazeOverdrive] Installiere benoetigte Bibliotheken ^(npm install^)...
echo Dies kann beim ersten Start einen kurzen Moment dauern.
echo.
call npm install --no-audit --no-fund
if errorlevel 1 (
    echo.
    echo [FEHLER] Bibliotheken konnten nicht installiert werden.
    echo Bitte pruefe deine Internetverbindung und starte erneut.
    echo.
    pause
    exit /b 1
)
echo.

:start_app
node scripts\start-dev.mjs %*
if errorlevel 1 (
    echo.
    echo [FEHLER] MazeOverdrive wurde mit einem Fehler beendet.
    echo.
    pause
    exit /b 1
)
endlocal
