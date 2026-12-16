@echo off
chcp 65001 >nul
rem Barn Terskol — запуск сайта
rem Порт подбирается автоматически: если 3000 занят (например, Grafana),
rem сайт поднимется на 3001 / 8080 и т.д. Браузер откроется сам.
rem Чтобы задать порт вручную — создайте файл .env со строкой PORT=3000
cd /d "%~dp0"
if not exist node_modules npm install
node server.js
pause
