@echo off
setlocal EnableExtensions

where node >nul 2>nul
if errorlevel 1 goto :no_node

rem Node.js 18 or newer is required (global fetch).
for /f "delims=" %%v in ('node -v 2^>nul') do set "NODE_VERSION=%%v"
set "NODE_MAJOR=%NODE_VERSION:v=%"
for /f "tokens=1 delims=." %%v in ("%NODE_MAJOR%") do set "NODE_MAJOR=%%v"
if "%NODE_MAJOR%"=="" goto :no_node
if %NODE_MAJOR% LSS 18 goto :old_node

rem Display through PowerShell: it decodes the UTF-8 output and writes it as Unicode,
rem so the console code page never has to change.
powershell -NoProfile -Command "[Console]::OutputEncoding=[Text.Encoding]::UTF8; & node '%~dp0query-quota.mjs' plan | Out-Host; exit $LASTEXITCODE"
set "EXIT_CODE=%ERRORLEVEL%"
goto :finish

:no_node
echo Node.js not found. Please install Node.js 18 or newer, then run this script again.
set "EXIT_CODE=1"
goto :finish

:old_node
echo Node.js 18 or newer is required, but version %NODE_VERSION% was found. Please upgrade and try again.
set "EXIT_CODE=1"

:finish
echo.
rem Pause when launched directly (double-click) so the result stays visible.
echo %cmdcmdline% | find /i "%~f0" >nul && pause
exit /b %EXIT_CODE%
