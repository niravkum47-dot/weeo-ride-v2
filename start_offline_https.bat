@echo off
title WeeO RIDE V2 — 100%% OFFLINE HTTPS Exhibition Server (Qwen3:4B + Bihar Map)
echo =========================================================================
echo   WeeO RIDE V2: ZERO-WIFI / OFFLINE HTTPS EXHIBITION LAUNCHER (Port 8443)
echo   Includes Local Qwen3:4B + Whole-Patna Street ^& Satellite Offline Map!
echo =========================================================================
echo.
if exist "%LOCALAPPDATA%\Programs\Ollama\ollama.exe" (
    echo Starting Local Ollama ^(qwen3:4b^) offline server...
    start "" /B "%LOCALAPPDATA%\Programs\Ollama\ollama.exe" serve
)

for /f "tokens=2 delims=:" %%a in ('ipconfig ^| findstr /c:"IPv4"') do (
    echo   Detected Local / Hotspot IP: https:%%a:8443
)
echo.
echo   - Laptop Admin Center: https://localhost:8443/admin
echo   - Phone Rider App:     https://192.168.137.1:8443
echo   - Phone Driver App:    https://192.168.137.1:8443/driver
echo =========================================================================
echo.
cd /d "%~dp0backend"
.\.venv\Scripts\python.exe -m uvicorn main:app --host 0.0.0.0 --port 8443 --ssl-keyfile certs\key.pem --ssl-certfile certs\cert.pem
pause
