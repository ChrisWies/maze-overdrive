@echo off
setlocal
chcp 65001 >nul
title MazeOverdrive Installer
cd /d "%~dp0"

echo ==================================================
echo   MazeOverdrive — Automatischer Installer
echo ==================================================
echo.
echo Hinweis: MazeOverdrive benoetigt KEIN Python — nur Node.js ^(inkl. npm^).
echo Es werden keine Administrator-Rechte benoetigt.
echo.

if not exist "package.json" (
    echo [FEHLER] package.json wurde in "%CD%" nicht gefunden.
    echo Bitte starte Install.bat direkt im MazeOverdrive-Projektordner.
    echo.
    pause
    exit /b 1
)

if exist "%~dp0.node\node.exe" goto check_local_node
goto check_path_node

:check_local_node
if not exist "%~dp0.node\npm.cmd" goto check_path_node
"%~dp0.node\node.exe" -e "process.exit(Math.min(0, parseInt(process.versions.node,10) - 20) ? 1 : 0)" >nul 2>&1
if errorlevel 1 goto check_path_node
echo [Install] Lokales portables Node.js gefunden ^(.node\^).
set "PATH=%~dp0.node;%PATH%"
goto node_ready

:check_path_node
where node >nul 2>&1
if errorlevel 1 goto check_progfiles_node
where npm >nul 2>&1
if errorlevel 1 goto check_progfiles_node
node -e "process.exit(Math.min(0, parseInt(process.versions.node,10) - 20) ? 1 : 0)" >nul 2>&1
if errorlevel 1 goto check_progfiles_node
echo [Install] Systemweites Node.js gefunden.
goto node_ready

:check_progfiles_node
if not exist "%ProgramFiles%\nodejs\node.exe" goto check_localappdata_node
if not exist "%ProgramFiles%\nodejs\npm.cmd" goto check_localappdata_node
"%ProgramFiles%\nodejs\node.exe" -e "process.exit(Math.min(0, parseInt(process.versions.node,10) - 20) ? 1 : 0)" >nul 2>&1
if errorlevel 1 goto check_localappdata_node
echo [Install] Node.js unter Program Files gefunden.
set "PATH=%ProgramFiles%\nodejs;%PATH%"
goto node_ready

:check_localappdata_node
if not exist "%LOCALAPPDATA%\Programs\nodejs\node.exe" goto install_portable_node
if not exist "%LOCALAPPDATA%\Programs\nodejs\npm.cmd" goto install_portable_node
"%LOCALAPPDATA%\Programs\nodejs\node.exe" -e "process.exit(Math.min(0, parseInt(process.versions.node,10) - 20) ? 1 : 0)" >nul 2>&1
if errorlevel 1 goto install_portable_node
echo [Install] Node.js unter AppData gefunden.
set "PATH=%LOCALAPPDATA%\Programs\nodejs;%PATH%"
goto node_ready

:install_portable_node
echo [Install] Kein geeignetes Node.js ^(>= 20^) gefunden.
echo [Install] Lade portables Node.js LTS lokal in ".node\" herunter...
echo.
if not exist "scripts\install-node.ps1" (
    echo [FEHLER] scripts\install-node.ps1 wurde nicht gefunden.
    echo Bitte lade das vollstaendige Repository neu herunter oder installiere Node.js LTS von https://nodejs.org
    echo.
    pause
    exit /b 1
)
where powershell >nul 2>&1
if errorlevel 1 (
    echo [FEHLER] Windows PowerShell wurde nicht gefunden.
    echo Bitte installiere Node.js ^(LTS-Version^) manuell von https://nodejs.org
    echo.
    pause
    exit /b 1
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\install-node.ps1" -TargetDir "%~dp0.node"
if errorlevel 1 (
    echo.
    echo [FEHLER] Portables Node.js konnte nicht automatisch installiert werden.
    echo Bitte pruefe deine Internetverbindung / Firewall oder installiere Node.js LTS
    echo manuell von https://nodejs.org und starte Install.bat erneut.
    echo.
    pause
    exit /b 1
)
if not exist "%~dp0.node\node.exe" (
    echo [FEHLER] .node\node.exe wurde nach der Installation nicht gefunden.
    echo.
    pause
    exit /b 1
)
set "PATH=%~dp0.node;%PATH%"
echo.

:node_ready
echo [Install] Aktive Laufzeitumgebung:
for /f "delims=" %%v in ('node -v') do echo   Node.js: %%v
for /f "delims=" %%v in ('call npm -v') do echo   npm:     %%v
echo.
echo [Install] Installiere benoetigte Bibliotheken ^(npm install^)...
echo Dies kann beim ersten Durchlauf einen kurzen Moment dauern.
echo.
call npm install --no-audit --no-fund
if errorlevel 1 (
    echo.
    echo [FEHLER] Bibliotheken konnten nicht installiert werden.
    echo Bitte pruefe deine Internetverbindung und starte Install.bat erneut.
    echo.
    pause
    exit /b 1
)

if not exist "node_modules\vite\bin\vite.js" goto install_incomplete
if not exist "node_modules\three\package.json" goto install_incomplete
goto install_ok

:install_incomplete
echo.
echo [FEHLER] Installation unvollstaendig ^(vite oder three fehlt in node_modules^).
echo Bitte starte Install.bat erneut.
echo.
pause
exit /b 1

:install_ok
echo.
echo ==================================================
echo   Installation abgeschlossen!
echo   Ab sofort kannst du MazeOverdrive per Doppelklick
echo   auf start.bat starten.
echo ==================================================
echo.
choice /C JN /N /M "MazeOverdrive jetzt direkt starten? [J/N]: "
if errorlevel 2 goto done
if errorlevel 1 call "%~dp0start.bat"

:done
endlocal
