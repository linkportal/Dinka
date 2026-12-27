@echo off
cd /d "%~dp0"
echo ========================================
echo   Dinka01 - Gerenciador PM2 (porta 3123)
echo ========================================
echo.
echo   1. Iniciar servidor
echo   2. Parar servidor
echo   3. Status
echo   4. Logs
echo   5. Reiniciar
echo   6. Abrir no navegador
echo.
set /p choice="Escolha (1-6): "

if "%choice%"=="1" goto start
if "%choice%"=="2" goto stop
if "%choice%"=="3" goto status
if "%choice%"=="4" goto logs
if "%choice%"=="5" goto restart
if "%choice%"=="6" goto open
goto end

:start
echo.
echo Iniciando Dinka01 com PM2...
pm2 start ecosystem.config.js
pm2 save
echo Servidor em http://localhost:3123
goto end

:stop
echo.
pm2 stop dinka01
echo Servidor parado.
goto end

:status
echo.
pm2 describe dinka01
goto end

:logs
echo.
pm2 logs dinka01 --lines 50
goto end

:restart
echo.
pm2 restart dinka01
pm2 save
echo Servidor reiniciado.
goto end

:open
start http://localhost:3123
goto end

:end
echo.
pause
