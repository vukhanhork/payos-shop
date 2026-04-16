@echo off
cd /d "%~dp0"
start "PAYOS_BACKEND" cmd /k "%~dp0start_backend.bat"
timeout /t 6 /nobreak >nul
start "PAYOS_FRONTEND" cmd /k "%~dp0start_frontend.bat"
