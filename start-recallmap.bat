@echo off
setlocal
cd /d "%~dp0"

if not exist node_modules (
  echo Installing dependencies...
  call npm install --no-audit --no-fund
)

if not exist dist\index.html (
  echo Building the React frontend...
  call npm run build
)

rem Start the embedded Relate API in the background (port 3002) if it is not up.
netstat -ano | findstr /r /c:":3002 .*LISTENING" >nul
if errorlevel 1 start "RecallMap API" /min cmd /c "node server/xampp.js >> data\server.log 2>&1"

rem Start XAMPP Apache if it is not already listening.
tasklist /fi "imagename eq httpd.exe" | find /i "httpd.exe" >nul
if errorlevel 1 (
  start "" "C:\xampp\apache\bin\httpd.exe"
  timeout /t 2 /nobreak >nul
)

start "" "http://localhost/Recall_Map/"
endlocal
