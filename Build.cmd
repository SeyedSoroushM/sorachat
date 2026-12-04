@echo off
cd /d "%~dp0"
node frontend/build-portable.mjs
pause
