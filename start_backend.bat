@echo off
cd /d "%~dp0"
where npm >nul 2>nul
if errorlevel 1 (
  echo Khong tim thay Node.js/npm. Cai Node.js truoc roi chay lai file nay.
  pause
  exit /b 1
)
if not exist node_modules (
  echo Dang cai dependencies backend...
  call npm install
  if errorlevel 1 (
    echo Cai dependencies that bai.
    pause
    exit /b 1
  )
)
echo Dang chay backend payOS tai http://127.0.0.1:3000
call npm start
pause
