@echo off
cd /d "%~dp0"
echo Iniciando Dinka01 com PM2 (reinicio automatico)...
pm2 start ecosystem.config.js
pm2 save
echo Acesse: http://localhost:3123
echo Para gerenciar, execute gerenciar.bat
