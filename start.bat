@echo off
setlocal
chcp 65001 >nul
title MazeOverdrive Launcher
cd /d "%~dp0"

echo ==================================================
echo   MazeOverdrive — Automatischer Starter
echo ==================================================
echo.

if exist "%~dp0.node\node.exe" goto use_local_node
where node >nul 2>&1
if not errorlevel 1 goto check_npm
if exist "%ProgramFiles%\nodejs\node.exe" goto use_progfiles_node
if exist "%LOCALAPPDATA%\Programs\nodejs\node.exe" goto use_localappdata_node
goto node_missing

:use_local_node
set "PATH=%~dp0.node;%PATH%"
goto check_npm

:use_progfiles_node
set "PATH=%ProgramFiles%\nodejs;%PATH%"
goto check_npm

:use_localappdata_node
set "PATH=%LOCALAPPDATA%\Programs\nodejs;%PATH%"
goto check_npm

:node_missing
echo [FEHLER] Node.js wurde nicht gefunden!
echo Bitte starte zuerst Install.bat ^(richtet Node.js automatisch ohne Admin-Rechte ein^)
echo oder installiere Node.js ^(LTS-Version^) manuell von https://nodejs.org
echo und starte diese Datei danach erneut.
echo.
pause
exit /b 1

:check_npm
where npm >nul 2>&1
if errorlevel 1 (
    echo [FEHLER] npm wurde nicht gefunden!
    echo Bitte starte zuerst Install.bat ^(richtet Node.js inkl. npm automatisch ein^)
    echo oder installiere Node.js ^(LTS-Version^) manuell von https://nodejs.org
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
