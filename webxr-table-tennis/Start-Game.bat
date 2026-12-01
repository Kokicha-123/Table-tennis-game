@echo off
title WebXR Table Tennis Server
cd /d "%~dp0"
start "" /min cmd /c "timeout /t 2 /nobreak >nul & start "" http://localhost:8080/"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0serve.ps1" -Port 8080
