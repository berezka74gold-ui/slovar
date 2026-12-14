@echo off
cd /d "%~dp0"
start "" pyw tools\server.py
timeout /t 1 /nobreak >nul
start "" http://localhost:8770/
