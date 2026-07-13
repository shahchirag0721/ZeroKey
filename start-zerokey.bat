@echo off
setlocal

set "ROOT_DIR=%~dp0"

start "ZeroKey Backend" cmd /k "cd /d ""%ROOT_DIR%backend"" && npm.cmd run dev"
start "ZeroKey Frontend" cmd /k "cd /d ""%ROOT_DIR%frontend"" && npm.cmd run dev -- --host localhost --port 5173 --strictPort"

endlocal
