@echo off
title TRUE Gym - Crear APK
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0frontend\scripts\build-release-apk.ps1" -SinPruebas
echo.
pause
