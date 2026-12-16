@echo off
chcp 65001 >nul
rem ============================================================
rem  Barn Terskol — открыть порт для доступа с других ПК
rem  ЗАПУСКАТЬ ОТ ИМЕНИ АДМИНИСТРАТОРА (ПКМ -> Запуск от имени администратора)
rem  Добавляет правило брандмауэра Windows для портов сайта.
rem ============================================================

net session >nul 2>&1
if %errorlevel% neq 0 (
    echo [!] Запустите этот файл от имени администратора.
    echo     ПКМ по файлу - "Запуск от имени администратора".
    pause
    exit /b 1
)

echo Добавляю правило брандмауэра для Barn Terskol (порты 3000-3002, 8080-8081)...
netsh advfirewall firewall delete rule name="Barn Terskol site" >nul 2>&1
netsh advfirewall firewall add rule name="Barn Terskol site" dir=in action=allow protocol=TCP localport=3000-3002,8080-8081 profile=private,public >nul
if %errorlevel% equ 0 (
    echo [OK] Правило добавлено. Теперь сайт доступен с других устройств локальной сети.
    echo      Запустите start.bat и откройте на телефоне адрес, который он покажет.
) else (
    echo [!] Не удалось добавить правило. Проверьте, что брандмауэр Windows включён.
)
pause
