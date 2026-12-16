#!/bin/bash
# Barn Terskol — запуск сайта
# Порт подбирается автоматически: если 3000 занят (например, Grafana),
# сайт поднимется на 3001 / 8080 и т.д. Браузер откроется сам.
cd "$(dirname "$0")"
[ -d node_modules ] || npm install
node server.js
