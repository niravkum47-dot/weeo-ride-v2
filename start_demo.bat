@echo off
title WeeO RIDE V2 — Full-Stack Exhibition Launcher (Qwen3:4B + Bihar Offline Map)
echo =========================================================================
echo   WeeO RIDE V2: Uber x Ola Fair Rides ^& Local-AI Women's Safety Platform
echo   Hardware Profile: NVIDIA RTX 3050 6GB VRAM (Qwen3:4B ^<4.5GB Edge Cap)
echo   Map Pack: Whole-Patna Offline Map (Street + Satellite Installed)
echo =========================================================================
echo.

if exist "%LOCALAPPDATA%\Programs\Ollama\ollama.exe" (
    echo [0/2] Ensuring Local Ollama Server ^(qwen3:4b^) is running on port 11434...
    start "" /B "%LOCALAPPDATA%\Programs\Ollama\ollama.exe" serve
)

echo [1/2] Starting Python FastAPI + Socket.IO Backend on Port 8000...
start "WeeO Backend (Port 8000)" cmd /k "cd /d "%~dp0backend" && .\.venv\Scripts\python.exe -m uvicorn main:app --host 0.0.0.0 --port 8000 --reload"

timeout /t 2 /nobreak >nul

echo [2/2] Starting React + Vite PWA Frontend on Port 5173...
start "WeeO Frontend (Port 5173)" cmd /k "cd /d "%~dp0frontend" && npm run dev"

echo.
echo Both servers launching!
echo   - Laptop Admin Command Center: http://localhost:5173/admin
echo   - Consumer / Rider App:        http://localhost:5173/
echo   - Driver Partner App:          http://localhost:5173/driver
echo.
pause
