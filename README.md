<div align="center">

# 🚖 WeeO RIDE V2
### AI-Powered Women's Safety Ride-Hailing Platform

[![React](https://img.shields.io/badge/React_18-000000?style=for-the-badge&logo=react&logoColor=C6E000)](https://react.dev/)
[![FastAPI](https://img.shields.io/badge/FastAPI-000000?style=for-the-badge&logo=fastapi&logoColor=C6E000)](https://fastapi.tiangolo.com/)
[![OpenCV](https://img.shields.io/badge/OpenCV_YuNet_+_SFace-000000?style=for-the-badge&logo=opencv&logoColor=C6E000)](https://opencv.org/)
[![Ollama](https://img.shields.io/badge/Ollama_Qwen3:4B-000000?style=for-the-badge&logo=ollama&logoColor=C6E000)](https://ollama.com/)
[![Socket.IO](https://img.shields.io/badge/Socket.IO-000000?style=for-the-badge&logo=socketdotio&logoColor=C6E000)](https://socket.io/)
[![License: MIT](https://img.shields.io/badge/License-MIT-C6E000?style=for-the-badge&labelColor=000000)](./LICENSE)

**Server-First Cloud Architecture • Offline Workshop Demo Mode (< 4.5 GB VRAM) • ₹0 Surge Guarantee**

[System Architecture](#-system-architecture) • [Key Safety Innovations](#-key-safety-innovations) • [Market Proof](#-why-weeo-ride-real-india-data) • [Quick Start](#-quick-start) • [Workshop Deck](#-workshop-presentation--docs)

</div>

---

## 🌟 Overview

**WeeO RIDE V2** is a full-stack, multi-model AI ride-hailing platform engineered specifically to close the real-world safety gaps women face in daily commuting across India.

Designed with an **Uber × Ola** visual experience (**Black `#000000`**, **White `#FFFFFF`**, **Ola Lime `#C6E000`**, **SOS Red `#E11D48`**), the platform connects three specialized real-time applications:

| App | Route | Purpose |
| :--- | :--- | :--- |
| **📱 Passenger App** | `/` | Real-time GPS (`YOU • LIVE`), Street ↔ Satellite maps, per-vehicle passenger limits, all-passenger face enrollment, mandatory passenger-scans-driver phone check, Stealth SOS & AI Support |
| **🚗 Driver Partner App** | `/driver` | Pre-ride strict 1:1 driver face re-check, driver-scans-passenger camera check, 4-digit Ride PIN, mandatory Women-Shield In-Car Camera with live YuNet bounding boxes & person counter (enclosed vehicles only; Bike/2-wheeler mode excluded), PaddleOCR document & ANPR plate scanner |
| **🛡️ Admin Command Center** | `/admin` | AI Operations Autopilot (`Start AI` + live RTX 3050 VRAM HUD), Encrypted SOS Incident Viewer (AES-256 cabin bursts + 7-day auto-delete), Human Document Review Queue, Full Admin Simulation Lab & Immutable Audit Trail |
| **💬 AI Chatbot Studio** | `/chatbot` | Clean JSON-structured `weeo-qwen3:4b` local LLM testing console with persistent SQLite conversation memory (`chat_memory`) and zero chain-of-thought leaks |

<div align="center">
  <img src="./cabin_real_yunet_detected.jpg" alt="WeeO RIDE V2 Real OpenCV YuNet In-Car Detection" width="760" />
  <p><em>Real OpenCV YuNet + CLAHE In-Car Detection (<code>face_detection_yunet_2023mar.onnx</code>) — Driver 93.7% • Pass 1 93.4% • Pass 2 93.6%</em></p>
</div>

> **Recent Upgrades (v2.1):**
> - **Improved Driver Face Re-Enrollment:** CLAHE adaptive lighting normalization, thread-safe `_vision_lock`, stale-template replacement on re-enroll, calibrated real-webcam SFace thresholds (`0.42` mean / `0.34` min-frame / `1.08` L2), and a gentler 3-step `480 ms` burst cadence while keeping static-photo spoofs strictly blocked.
> - **AI Chatbot Studio (`/chatbot`):** Persistent SQLite chat memory + strict JSON output schema for `weeo-qwen3:4b`.
> - **Offline Interactive Deck:** [Terminators_Sahil_Kumar_Gautam.html](./Terminators_Sahil_Kumar_Gautam.html) (`Team TERMINATORS • Leader: Sahil Kumar Gautam`).

> **Cloud-First + Offline-Resilient Demo Mode:** In production, the entire backend, database, AI pipeline, and live maps deploy on scalable cloud servers. For exhibitions, school AI workshops, and dead-signal zones, WeeO RIDE also runs 100% locally offline on a single laptop GPU (NVIDIA RTX 3050 6GB, strictly under **4.5 GB VRAM**).

---

## 📊 Why WeeO RIDE? (Real India Data)

| Verified Metric | Impact & Source |
| :--- | :--- |
| **4.48 Lakh+ crimes/year** (~51/hour) | Official registered crimes against women in India, including **85,310 abductions** and **83,344 assaults** (*NCRB 2022–2023*) |
| **80%–90% transit harassment** | Women commuters in major Indian cities reporting harassment during daily travel; **only 1%–6% ever reported** due to lack of proof & fear of retaliation (*World Bank / Urban Transit Studies*) |
| **Only 9% feel public transit is "very safe"** | While **75% of working women** who use cabs cite **safety as the #1 reason** (*Ola Mobility Institute / Oxford Economics*) |
| **$31–36 Billion by 2031–32** | Projected Indian taxi & ride-hailing market (~18% CAGR), with Autos, Bikes & Tier-2/3 cities growing fastest (*Mordor Intelligence / Redseer*) |
| **500,000+ women unlocked** | Safe ride-hailing can expand India's urban female workforce by **3.7%–6.9%** and lift city GDP by **>1%** (*Oxford Economics*) |

---

## 🔐 Key Safety Innovations

### 1. Per-Vehicle Passenger Limits & All-Passenger Face Verification
- Enforces realistic vehicle seating caps at booking time: **Auto (Max 3)**, **Bike (Max 1)**, **Mini (Max 4)**, **Sedan (Max 4)**, **SUV (Max 6)**, **Women-Only (Max 4)**.
- Every passenger travelling must scan their face before booking; local OpenCV **SFace 128-D** embeddings are stored **AES-256 encrypted**.

### 2. Three-Lock Pre-Trip Verification Handshake
Before any ride can start (`POST /api/rides/{id}/start-trip`), the backend strictly enforces:
1. **Lock 1 — Passenger Verifies Driver on Phone**: Rider points their phone camera at the driver (`POST /api/rides/{id}/rider-verify-driver`).
2. **Lock 2 — Driver Verifies Passenger(s) via Camera**: Driver scans boarding passengers at pickup (`POST /api/rides/{id}/verify-passengers`) against booked face embeddings.
3. **Lock 3 — 4-Digit Ride PIN**: Classic Uber/Ola PIN handshake.

### 3. Mandatory Women-Shield In-Car Camera + Live Person Bounding Boxes
- **Practical Vehicle Policy**: Active for enclosed vehicles (**Auto, Mini, Sedan, SUV, Women-Only**); automatically disabled for **Bikes / 2-wheelers** (which are protected via live GPS SafePulse, two-way phone face verification, and Stealth SOS).
- **100% RAM-Only Privacy**: Normal frames are analysed in volatile memory and immediately discarded — zero continuous video recording.
- **Real-Time YuNet Bounding Boxes & Counter**: Draws live glowing boxes around every person in the cabin (`Driver ✓`, `Passenger #1 ✓`, `EXTRA Person #N`, `WRONG DRIVER`) with a live **`COUNT: N / Expected`** HUD.

### 4. Women-Shield 2-Minute Anti-Poaching Guard
- Solves the off-app solicitation loophole (*"Ma'am, please cancel the ride, I'll take you myself cheaper"*).
- When an enclosed Women-Shield ride is cancelled, a **20-minute Anti-Poaching Watch** automatically arms. Every **2 minutes**, the in-car camera verifies cabin occupancy. If **≥ 2 people** remain inside the cancelled cab, it immediately fires a **CRITICAL `OFF_APP_POACHING_ALERT`** SOS with encrypted cabin snapshots to the Admin Console & AI Autopilot to inform authorities.

### 5. Real-Time Passenger GPS, Live Pickup Approach & Satellite/Offline Maps
- Pulsing blue **`YOU • LIVE`** GPS marker, accuracy ring, movement trail, and **`Follow Live`** mode synced across Passenger, Driver, and Admin maps.
- One-tap **Street ↔ Satellite** toggle directly on the Passenger map HUD + live cab-coming-to-pickup street animation.
- Pre-cached whole-Patna offline tile fallback for zero-Wi-Fi environments.

### 6. Disguised Stealth SOS, SafePulse ML & AI Operations Autopilot
- **Stealth SOS**: 3 rapid taps on the ETA shield or offline Vosk secret voice code-phrase dispatches an encrypted SOS burst while keeping the rider's screen calm.
- **SafePulse ML**: Real-time 0–100 safety scoring for route deviations (>150m), unscheduled stops, speeding, and night risk.
- **AI Operations Autopilot**: Local **Qwen3-4B (Ollama)** + deterministic ML fallback for smart dispatch, transparent ₹0-surge fare explanations, SOS triage, fraud scans, and daily reports.

---

## 🏗️ System Architecture

```mermaid
flowchart LR
    R[Passenger PWA /] <-->|REST + Socket.IO| API[FastAPI Backend]
    D[Driver Partner PWA /driver] <-->|REST + Socket.IO| API
    A[Admin Command Center /admin] <-->|REST + Socket.IO| API

    API --> CV[OpenCV YuNet + SFace 128-D\nLive Person Boxes & Liveness]
    API --> OCR[PaddleOCR-ONNX\nDL / RC / ANPR Plate]
    API --> ML[SafePulse ML\nscikit-learn Anomaly & Risk]
    API --> LLM[Ollama Qwen3:4B\nAutopilot & SOS Triage]
    API --> VOSK[Vosk Offline Voice\nCode-Phrase SOS]
    API --> DB[(SQLite + AES-256\nAudit Log & Snapshots)]
```

---

## 🚀 Quick Start

### Prerequisites
- **Python 3.11+** (tested on Python 3.13)
- **Node.js 18+** & `npm`
- **Ollama** with `qwen3:4b` (optional — platform falls back gracefully to local ML/rules if offline)

### 1. Clone & Configure Environment
```bash
git clone https://github.com/niravkum47-dot/weeo-ride-v2.git
cd weeo-ride-v2
cp .env.example backend/.env
```

### 2. Start the Backend (FastAPI + Socket.IO)
```bash
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate  |  macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
python train_offline_ai.py
uvicorn main:app --host 0.0.0.0 --port 8000
```

### 3. Start the Frontend (React + Vite + Tailwind)
```bash
cd frontend
npm install
npm run dev -- --host 0.0.0.0 --port 5173
```

### 4. Start Local LLM (Optional)
```bash
ollama pull qwen3:4b
ollama serve
```

> **Windows One-Click Launch:** Run `start_demo.bat` (HTTP) or `start_offline_https.bat` (local HTTPS for mobile camera access on LAN).

---

## 🎓 Workshop Presentation & Docs

Included directly in this repository:
- 📊 **[WeeO_RIDE_AI_Workshop_Presentation.pptx](./WeeO_RIDE_AI_Workshop_Presentation.pptx)** — 13-slide widescreen deck with embedded speaker notes
- 📄 **[WeeO_RIDE_AI_Workshop_Presentation.pdf](./WeeO_RIDE_AI_Workshop_Presentation.pdf)** — Exported PDF version of the deck
- 🎤 **[WeeO_RIDE_Workshop_Speech.txt](./WeeO_RIDE_Workshop_Speech.txt)** — Full slide-by-slide speech, 2-minute live demo script & Judge Q&A
- 📘 **[WEEO_RIDE_SYSTEM_MANUAL.txt](./WEEO_RIDE_SYSTEM_MANUAL.txt)** — Complete system & technical manual

---

<div align="center">
Built with ❤️ for safer, fairer, AI-protected mobility for women.
</div>
