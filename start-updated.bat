@echo off
setlocal
call "%~dp0start.bat" "%~1"
exit /b %errorlevel%
