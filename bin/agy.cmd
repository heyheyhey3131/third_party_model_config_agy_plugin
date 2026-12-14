@echo off
setlocal
set "AGY_MODEL_PATCH_PORT=51099"
set "CLOUD_CODE_URL=http://127.0.0.1:51099"
node "%~dp0..\scripts\ensure-cli-proxy.cjs" --ensure
if errorlevel 1 exit /b 1
"%LOCALAPPDATA%\agy\bin\agy.exe" %*
exit /b %ERRORLEVEL%
