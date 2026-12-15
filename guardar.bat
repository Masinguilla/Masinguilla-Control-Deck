
@echo off
title Masinguilla Control Deck - Guardar version

echo.
echo ==========================================
echo       MASINGUILLA CONTROL DECK
echo          GUARDAR VERSION
echo ==========================================
echo.

cd /d "%~dp0"

echo Escribe una descripcion de esta version:
set /p descripcion="Descripcion: "

if "%descripcion%"=="" set descripcion=Actualizacion del proyecto

echo.
echo Guardando archivos...

git add .

git commit -m "%descripcion%"

echo.
echo ==========================================
echo       PROCESO FINALIZADO
echo ==========================================
echo.

pause
