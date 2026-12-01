@echo off
setlocal
if "%~1"=="" goto usage
if not exist "%~1" goto usage
set "ELECTRON_RUN_AS_NODE=1"
"%~1" "%~dp0cli.cjs" %2 %3 %4 %5 %6 %7 %8 %9
exit /b %errorlevel%

:usage
echo Usage: %~nx0 "C:\path\to\Dev Workbench.exe" create^|pack^|bundle [arguments]
exit /b 2
