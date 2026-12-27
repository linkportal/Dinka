@echo off
cd /d "%~dp0"
echo Iniciando Dinka01 em http://localhost:3123 (site + API, banco Neon)
start "" http://localhost:3123
node api\servidor.cjs
