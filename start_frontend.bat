@echo off
cd /d "%~dp0"
where py >nul 2>nul
if %errorlevel%==0 goto runpy
where python >nul 2>nul
if %errorlevel%==0 goto runpython
echo Khong tim thay Python. Cai Python truoc roi chay lai file nay.
pause
exit /b 1
:runpy
start "" http://127.0.0.1:5500/index_fixed_nolag.html
py -m http.server 5500
pause
exit /b 0
:runpython
start "" http://127.0.0.1:5500/index_fixed_nolag.html
python -m http.server 5500
pause
