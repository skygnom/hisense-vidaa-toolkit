@echo off
rem run-collect.cmd - Lampa telemetry collector launcher for the PC (Windows).
rem Double-click to run. Stop: Ctrl+C or close the window.
rem collect.ps1 prints the plugin URL for Lampa at startup.
rem ASCII only: cmd.exe parses bat files in OEM codepage, Cyrillic breaks.
setlocal
cd /d "%~dp0"
echo Starting Lampa telemetry collector (collect.ps1). Stop: Ctrl+C.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0collect.ps1" %*
echo.
echo Collector stopped. diag.jsonl saved next to this file.
pause
