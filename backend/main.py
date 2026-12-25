import asyncio
import json
import math
import os
import random
import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any, Dict, List, Optional

import httpx
import socketio
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from ai_engine import ai_engine, get_recent_ai_logs, log_ai_event
from auto_world import auto_world
from autopilot import (
    autopilot_evaluate_document,
    autopilot_fraud_scan,
    autopilot_select_best_driver,
    autopilot_triage_sos,
    generate_daily_executive_report,
    get_autopilot_decisions,
    record_autopilot_decision,
)
from patna_offline_map import (
    CARTO_API_KEY,
    PATNA_GAZETTEER,
    get_cached_tile_stats,
    has_exact_tile,
    init_patna_tiles_db,
    lookup_or_overzoom_patna_tile,
    render_fallback_tile,
    save_patna_tile,
    search_patna_gazetteer,
)
from database import db_cursor, init_db, row_to_dict, rows_to_list
from pricing import calculate_all_fares, calculate_open_formula_fare, estimate_road_metrics, haversine_km
from security_ocr import (
    append_audit_log,
    compute_driver_trust_score,
    decrypt_payload,
    encrypt_payload,
    generate_sample_document_b64,
    generate_simulated_incar_burst,
    hash_password,
    issue_jwt,
    ocr_engine,
    purge_expired_sos_snapshots,
    rate_limiter,
    verify_audit_chain_integrity,
    verify_password,
)
from seed import seed_database
from simulator import distance_to_polyline_meters, fetch_or_build_route_polyline, resample_polyline, sim_manager
from passenger_verification import (
    MAX_PASSENGERS_BY_TYPE,
    api_book_with_passengers,
    api_monitor_occupancy,
    api_scan_passenger_face,
    api_verify_passengers,
    get_max_passengers,
    parse_passenger_profiles,
)

BASE_DIR = Path(__file__).resolve().parent
FRONTEND_DIST = BASE_DIR.parent / "frontend" / "dist"

sio = socketio.AsyncServer(
    async_mode="asgi",
    cors_allowed_origins="*",
    ping_timeout=30,
    ping_interval=15,
)

_failed_face_attempts: Dict[str, int] = {}
_latest_incar_frames: Dict[str, List[str]] = {}
_anti_poaching_watches: Dict[str, Dict[str, Any]] = {}
_wrong_face_timers: Dict[str, Dict[str, Any]] = {}
_post_ride_watches: Dict[str, Dict[str, Any]] = {}

WRONG_FACE_GRACE_SEC = 10.0
POST_RIDE_ALERT_DIST_M = 100.0


def supports_incar_camera(vehicle_type: Optional[str]) -> bool:
    """In-car cabin camera applies to enclosed vehicles (Auto/Mini/Sedan/SUV/Women-Only), not Bikes/2-wheelers."""
    vt = (vehicle_type or "").strip().lower()
    return vt not in ("bike", "two-wheeler", "two wheeler", "scooter", "moto")


async def broadcast_event(event: str, payload: Dict[str, Any]) -> None:
    await sio.emit(event, payload)


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    init_patna_tiles_db()
    seed_database(force_reset=False)
    purge_expired_sos_snapshots()

    with db_cursor() as cur:
        cur.execute("SELECT key, value FROM app_settings;")
        s_map = {r["key"]: r["value"] for r in cur.fetchall()}
        ai_engine.offline_mode = s_map.get("offline_mode", "false") == "true"
        sim_manager.speed_multiplier = int(s_map.get("sim_speed_multiplier", "1") or 1)

        cur.execute(
            "SELECT * FROM rides WHERE status NOT IN ('completed', 'cancelled') ORDER BY created_at DESC LIMIT 1;"
        )
        active = row_to_dict(cur.fetchone())
        if active:
            sim_manager.load_ride(active)

    sim_manager.attach_broadcaster(broadcast_event)
    sim_manager.start_background_loop()

    async def _aw_book_random_ride(
        rider_name: str,
        pickup_name: str,
        pickup_lat: float,
        pickup_lng: float,
        drop_name: str,
        drop_lat: float,
        drop_lng: float,
        vehicle_type: str,
        women_only: bool,
    ):
        res = await api_book_ride(
            BookRideRequest(
                rider_name=rider_name,
                pickup_name=pickup_name,
                pickup_lat=pickup_lat,
                pickup_lng=pickup_lng,
                drop_name=drop_name,
                drop_lat=drop_lat,
                drop_lng=drop_lng,
                vehicle_type=vehicle_type,
                women_only=women_only,
                skip_face_check=True,
            )
        )
        ride = res["ride"]
        with db_cursor() as cur:
            cur.execute(
                "UPDATE rides SET pin_verified = 1, face_verified = 1, passengers_verified = 1, rider_verified_driver = 1, face_confidence = 98.4, face_verified_name = ?, status = 'in_progress', lifecycle_stage = 'trip_start' WHERE id = ?;",
                (ride["driver"]["name"], ride["id"]),
            )
            cur.execute("SELECT * FROM rides WHERE id = ?;", (ride["id"],))
            updated = enrich_ride(row_to_dict(cur.fetchone()))
        sim_manager.start_trip_phase()
        await broadcast_event("ride:updated", {"ride": updated})
        await broadcast_event("sim:state", sim_manager.get_sim_state())
        return updated

    async def _aw_trigger_safety(ev_type: str):
        return await api_sim_trigger_event(SimEventRequest(event_type=ev_type))

    async def _aw_toggle_env(is_night: bool, rain: bool, demand_spike: bool, traffic: bool):
        return await api_sim_environment(
            SimEnvironmentRequest(is_night=is_night, rain=rain, demand_spike=demand_spike, traffic=traffic)
        )

    async def _aw_complete_and_pay(ride_id: str, fare_inr: float, method: str, rating: int, tip_inr: float):
        await api_sim_payment(SimPaymentRequest(method=method, outcome="success", amount_inr=fare_inr, ride_id=ride_id))
        await api_rate_ride(ride_id, RideRatingRequest(rating=rating, tip_inr=tip_inr))
        await api_complete_ride(ride_id)

    async def _aw_sim_payment(method: str, outcome: str, amount_inr: float, ride_id: str):
        return await api_sim_payment(SimPaymentRequest(method=method, outcome=outcome, amount_inr=amount_inr, ride_id=ride_id))

    async def _aw_spawn_fleet(vtype: str):
        return await api_sim_spawn_fleet(FleetSpawnRequest(vehicle_type=vtype, count=1, verified_female=True))

    async def _aw_fraud_scan():
        res = await api_run_fraud_scan()
        return res.get("findings", [])

    auto_world.attach_callbacks(
        {
            "book_random_ride": _aw_book_random_ride,
            "trigger_safety_event": _aw_trigger_safety,
            "toggle_environment": _aw_toggle_env,
            "complete_and_pay": _aw_complete_and_pay,
            "sim_payment": _aw_sim_payment,
            "spawn_fleet": _aw_spawn_fleet,
            "fraud_scan": _aw_fraud_scan,
            "broadcast": broadcast_event,
        }
    )

    log_ai_event(
        "system",
        "WeeO RIDE V2 Edge Node Ready",
        "AES-256 Biometrics, PaddleOCR-ONNX, In-Car RAM Camera Guard, Auto-World AI & Autopilot online.",
        level="info",
    )
    yield
    await auto_world.stop()


fastapi_app = FastAPI(
    title="WeeO RIDE V2 — Uber×Ola Style Local-AI Women's Safety Platform",
    version="2.0.0",
    lifespan=lifespan,
)

fastapi_app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@fastapi_app.middleware("http")
async def security_rate_limit_middleware(request: Request, call_next):
    path = request.url.path
    if path.startswith("/api/auth") or path.startswith("/api/face") or path.startswith("/api/safety"):
        client_ip = request.client.host if request.client else "local"
        if not rate_limiter.allow(f"{client_ip}:{path[:12]}"):
            return JSONResponse(status_code=429, content={"detail": "Rate limit exceeded. Try again shortly."})
    return await call_next(request)


# ---------------------------------------------------------------------------
# PYDANTIC SCHEMAS
# ---------------------------------------------------------------------------
class OTPRequest(BaseModel):
    phone: str
    role: str = "rider"


class OTPVerifyRequest(BaseModel):
    phone: str
    otp_code: str
    role: str = "rider"


class LoginRequest(BaseModel):
    identifier: str  # username or phone
    password: str
    role: Optional[str] = None  # 'rider' | 'driver' | None


class RegisterAccountRequest(BaseModel):
    username: str
    phone: str
    full_name: str
    password: str
    role: str = "rider"  # 'rider' | 'driver'
    gender: str = "female"
    vehicle_type: str = "Mini"


class RandomAccountRequest(BaseModel):
    role: str = "rider"  # 'rider' | 'driver'


class AutoWorldToggleRequest(BaseModel):
    running: bool
    interval_sec: Optional[float] = None


class FareRequest(BaseModel):
    pickup_lat: float
    pickup_lng: float
    drop_lat: float
    drop_lng: float
    distance_km: float = 0.0
    duration_min: float = 0.0
    is_night: Optional[bool] = None


class BookRideRequest(BaseModel):
    rider_name: str = "Priya Sharma"
    pickup_name: str
    pickup_lat: float
    pickup_lng: float
    drop_name: str
    drop_lat: float
    drop_lng: float
    vehicle_type: str = "Mini"
    women_only: bool = True
    distance_km: float = 0.0
    duration_min: float = 0.0
    payment_method: str = "UPI"
    route_polyline: Optional[List[List[float]]] = None
    # Multi-passenger booking & face verification fields
    passenger_count: int = 1
    passenger_names: List[str] = Field(default_factory=list)
    passenger_faces_b64: List[str] = Field(default_factory=list)
    skip_face_check: bool = False


class VerifyPassengersRequest(BaseModel):
    frames_b64: List[str] = Field(default_factory=list)
    frame_b64: Optional[str] = None


class PinVerifyRequest(BaseModel):
    pin: str


class RideRatingRequest(BaseModel):
    rating: int = 5
    tip_inr: float = 0.0


class FaceVerifyRequest(BaseModel):
    ride_id: Optional[str] = None
    driver_id: Optional[str] = None
    frames_b64: List[str] = Field(default_factory=list)
    women_only_required: bool = True
    verified_by: str = "driver"  # 'driver' | 'rider_phone'


class FaceRegisterRequest(BaseModel):
    person_name: str
    role: str = "driver"
    gender: str = "female"
    linked_driver_id: Optional[str] = None
    frames_b64: List[str] = Field(default_factory=list)


class RiderVerifyRequest(BaseModel):
    rider_name: str = "Priya Sharma"
    frames_b64: List[str] = Field(default_factory=list)


class DocumentScanRequest(BaseModel):
    driver_id: str = "drv_sunita"
    doc_type: str = "driving_licence"
    image_b64: Optional[str] = None
    generate_sample: bool = False
    sample_expired: bool = False
    sample_mismatch: bool = False


class DocumentReviewRequest(BaseModel):
    decision: str  # 'approved' | 'rejected'


class InCarHeartbeatRequest(BaseModel):
    ride_id: Optional[str] = None
    driver_id: str = "drv_sunita"
    frame_b64: str


class SOSAlertRequest(BaseModel):
    ride_id: Optional[str] = None
    rider_name: str = "Priya Sharma"
    alert_type: str = "EMERGENCY_SOS"
    trigger_source: str = "One-Tap SOS Button"
    stealth: bool = False
    lat: float = 28.6315
    lng: float = 77.2167
    speed_kmh: float = 0.0
    transcript: Optional[str] = None
    snapshot_b64: Optional[str] = None
    incar_frames_b64: List[str] = Field(default_factory=list)


class CheckinAckRequest(BaseModel):
    ride_id: str
    safe: bool = True


class AIChatRequest(BaseModel):
    message: str
    ride_id: Optional[str] = None
    lat: float = 28.6315
    lng: float = 77.2167
    snapshot_b64: Optional[str] = None
    fare_context: Optional[Dict[str, Any]] = None


class OfflineVoiceRequest(BaseModel):
    wav_b64: str
    ride_id: Optional[str] = None
    lat: float = 28.6315
    lng: float = 77.2167
    snapshot_b64: Optional[str] = None
    fare_context: Optional[Dict[str, Any]] = None


class AIStartRequest(BaseModel):
    model: Optional[str] = None


class OfflineModeRequest(BaseModel):
    offline_mode: bool


class CodePhraseUpdate(BaseModel):
    phrase: str


class LocationSyncRequest(BaseModel):
    lat: float
    lng: float


class DriverGpsUpdateRequest(BaseModel):
    driver_id: str
    ride_id: Optional[str] = None
    lat: float
    lng: float
    heading: float = 0.0
    speed_kmh: float = 24.0


class NightModeRequest(BaseModel):
    is_night: bool


class SimControlRequest(BaseModel):
    moving: Optional[bool] = None
    deviating: Optional[bool] = None


class FleetSpawnRequest(BaseModel):
    count: int = 3
    vehicle_type: str = "Mini"
    verified_female: bool = True
    speed_kmh: float = 30.0
    battery_pct: int = 90


class FleetRemoveRequest(BaseModel):
    count: int = 2


class LifecycleStageRequest(BaseModel):
    stage: str


class SimEventRequest(BaseModel):
    event_type: str


class SimEnvironmentRequest(BaseModel):
    is_night: Optional[bool] = None
    traffic: Optional[bool] = None
    rain: Optional[bool] = None
    poor_internet: Optional[bool] = None
    demand_spike: Optional[bool] = None


class SimPaymentRequest(BaseModel):
    method: str = "UPI"
    outcome: str = "success"  # 'success' | 'failed' | 'refund' | 'topup'
    amount_inr: float = 175.0
    ride_id: Optional[str] = None


class SimClockRequest(BaseModel):
    playing: Optional[bool] = None
    speed_multiplier: Optional[int] = None


class ScenarioRunRequest(BaseModel):
    scenario_id: Optional[str] = None
    steps: Optional[List[str]] = None


class ScenarioSaveRequest(BaseModel):
    name: str
    description: str = "Custom Admin Simulation Scenario"
    steps: List[str]


class AutopilotConfigRequest(BaseModel):
    enabled: Optional[bool] = None
    mode: Optional[str] = None  # 'Manual' | 'Assisted' | 'Full Auto'


class SupportDraftRequest(BaseModel):
    query: str
    sender_role: str = "rider"


class RateUpdateRequest(BaseModel):
    vehicle_type: str
    base_fare: float
    fuel_rate_per_km: float
    time_rate_per_min: float
    night_driver_bonus: float = 20.0


class DriverVerifyPatch(BaseModel):
    verified_female: bool
    is_online: bool = True


# ---------------------------------------------------------------------------
# HELPERS
# ---------------------------------------------------------------------------
def get_settings_dict() -> Dict[str, str]:
    with db_cursor() as cur:
        cur.execute("SELECT key, value FROM app_settings;")
        return {r["key"]: r["value"] for r in cur.fetchall()}


def is_night_active() -> bool:
    return get_settings_dict().get("is_night_mode", "false").lower() == "true"


def get_autopilot_mode() -> str:
    s = get_settings_dict()
    if s.get("autopilot_enabled", "true") != "true":
        return "Manual"
    return s.get("autopilot_mode", "Full Auto")


def sanitize_sos_row(row: Dict[str, Any]) -> Dict[str, Any]:
    out = dict(row)
    has_incar = bool(out.get("incar_snapshots_enc"))
    incar_count = 0
    if has_incar:
        try:
            dec = decrypt_payload(out["incar_snapshots_enc"])
            incar_count = len(dec) if isinstance(dec, list) else 0
        except Exception:
            incar_count = 0
    out["incar_frame_count"] = incar_count
    out.pop("incar_snapshots_enc", None)
    out.pop("snapshot_enc", None)
    return out


def enrich_ride(ride: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    if not ride:
        return None
    settings = get_settings_dict()
    demand_spike = settings.get("env_demand_spike", "false") == "true"
    rain = settings.get("env_rain", "false") == "true"

    with db_cursor() as cur:
        cur.execute("SELECT * FROM drivers WHERE id = ?;", (ride["driver_id"],))
        drv = row_to_dict(cur.fetchone())
        if drv:
            drv.pop("embedding_json", None)
        cur.execute("SELECT * FROM vehicle_rates WHERE vehicle_type = ?;", (ride["vehicle_type"],))
        rate = row_to_dict(cur.fetchone())

    ride["driver"] = drv
    if rate:
        fb = calculate_open_formula_fare(
            rate,
            float(ride["distance_km"]),
            float(ride["duration_min"]),
            is_night=bool(ride["is_night"]),
        )
        if demand_spike or rain:
            mult = 2.85 if (demand_spike and bool(ride["is_night"])) else 2.45
            agg_fare = round((fb["base_fare"] + fb["distance_cost"] + fb["duration_cost"]) * mult)
            fb["comparison"]["aggregator_surge_multiplier"] = mult
            fb["comparison"]["aggregator_estimated_fare"] = agg_fare
            fb["comparison"]["rider_saves_inr"] = max(0, agg_fare - fb["total_fare"])
        ride["fare_breakdown"] = fb
    ride["sim"] = sim_manager.get_sim_state()
    ride["passenger_count"] = max(1, int(ride.get("passenger_count") or 1))
    ride["passengers_verified"] = int(ride.get("passengers_verified") or 0)
    ride["rider_verified_driver"] = int(ride.get("rider_verified_driver") or 0)
    ride["incar_camera_supported"] = supports_incar_camera(ride.get("vehicle_type"))
    ride["max_passengers"] = get_max_passengers(ride.get("vehicle_type") or "Mini")
    raw_profiles = parse_passenger_profiles(ride.get("passenger_faces_b64"))
    ride["passenger_profiles"] = [
        {
            "index": p.get("index", idx + 1),
            "name": p.get("name", f"Passenger {idx + 1}"),
            "face_detected": bool(p.get("face_detected", True)),
            "thumb_b64": p.get("thumb_b64"),
            "verified_at_pickup": bool(p.get("verified_at_pickup", False)),
        }
        for idx, p in enumerate(raw_profiles)
    ]
    return ride


def refresh_driver_trust(driver_id: str) -> int:
    with db_cursor() as cur:
        cur.execute("SELECT * FROM drivers WHERE id = ?;", (driver_id,))
        drv = row_to_dict(cur.fetchone())
        if not drv:
            return 90
        cur.execute("SELECT * FROM driver_documents WHERE driver_id = ?;", (driver_id,))
        docs = rows_to_list(cur.fetchall())
        new_trust = compute_driver_trust_score(drv, docs)
        has_flag = any(d.get("status") in ("pending_review", "rejected") or d.get("is_expired") or d.get("is_mismatch") for d in docs)
        doc_status = "flagged" if has_flag else "verified"
        cur.execute(
            "UPDATE drivers SET trust_score = ?, doc_status = ? WHERE id = ?;",
            (new_trust, doc_status, driver_id),
        )
    return new_trust


# ---------------------------------------------------------------------------
# SOCKET.IO EVENTS
# ---------------------------------------------------------------------------
@sio.event
async def connect(sid, environ):
    status = await ai_engine.get_status()
    await sio.emit("ai:status", status, to=sid)
    await sio.emit("sim:state", sim_manager.get_sim_state(), to=sid)
    await sio.emit("autoworld:state", auto_world.get_state(), to=sid)


@sio.event
async def rider_gps_ping(sid, data):
    if isinstance(data, dict):
        await sio.emit("rider:gps", data)


@sio.event
async def incar_frame_buffer(sid, data):
    """Buffers latest 4 frames in RAM per ride for instant SOS burst encryption (no continuous disk write!)."""
    if isinstance(data, dict) and data.get("ride_id") and data.get("frame_b64"):
        rid = str(data["ride_id"])
        buf = _latest_incar_frames.get(rid, [])
        buf.append(str(data["frame_b64"]))
        _latest_incar_frames[rid] = buf[-4:]


# ---------------------------------------------------------------------------
# CORE BOOTSTRAP & PRICING
# ---------------------------------------------------------------------------
@fastapi_app.get("/api/bootstrap")
async def api_bootstrap():
    settings = get_settings_dict()
    night = settings.get("is_night_mode", "false") == "true"
    traffic = settings.get("env_traffic", "false") == "true"
    rain = settings.get("env_rain", "false") == "true"
    demand_spike = settings.get("env_demand_spike", "false") == "true"

    with db_cursor() as cur:
        cur.execute("SELECT * FROM vehicle_rates ORDER BY sort_order ASC;")
        rates = rows_to_list(cur.fetchall())

        cur.execute("SELECT * FROM drivers ORDER BY verified_female DESC, trust_score DESC;")
        drivers = rows_to_list(cur.fetchall())
        for d in drivers:
            d.pop("embedding_json", None)

        cur.execute("SELECT * FROM saved_places;")
        places = rows_to_list(cur.fetchall())

        cur.execute("SELECT * FROM recent_rides ORDER BY rowid DESC LIMIT 6;")
        recents = rows_to_list(cur.fetchall())

        cur.execute(
            "SELECT * FROM rides WHERE status NOT IN ('completed', 'cancelled') ORDER BY created_at DESC LIMIT 1;"
        )
        active_ride = enrich_ride(row_to_dict(cur.fetchone()))

        cur.execute(
            "SELECT id, person_name, role, gender, linked_driver_id, snapshot_b64, created_at FROM face_profiles ORDER BY created_at DESC;"
        )
        enrolled_faces = rows_to_list(cur.fetchall())

        cur.execute("SELECT * FROM driver_documents ORDER BY created_at DESC LIMIT 30;")
        driver_docs = rows_to_list(cur.fetchall())

        cur.execute("SELECT * FROM otp_sessions ORDER BY created_at DESC LIMIT 10;")
        otps = rows_to_list(cur.fetchall())

        cur.execute("SELECT * FROM sos_alerts ORDER BY created_at DESC LIMIT 20;")
        sos_alerts = [sanitize_sos_row(r) for r in rows_to_list(cur.fetchall())]

        cur.execute("SELECT * FROM audit_logs ORDER BY id DESC LIMIT 40;")
        audits = rows_to_list(cur.fetchall())

        cur.execute("SELECT * FROM payments ORDER BY created_at DESC LIMIT 20;")
        payments = rows_to_list(cur.fetchall())

        cur.execute("SELECT * FROM sim_scenarios ORDER BY is_preset DESC, created_at DESC;")
        scenarios = rows_to_list(cur.fetchall())

        cur.execute(
            "SELECT id, username, phone, full_name, role, demo_password, linked_driver_id, gender, created_at FROM user_accounts ORDER BY role DESC, id ASC;"
        )
        user_accounts = rows_to_list(cur.fetchall())

    ai_status = await ai_engine.get_status()
    dur_base = 15.0 * (1.3 if traffic else 1.0) * (1.15 if rain else 1.0)
    default_fares = calculate_all_fares(rates, distance_km=5.4, duration_min=round(dur_base, 1), is_night=night)
    if demand_spike:
        for f in default_fares:
            agg = round((f["base_fare"] + f["distance_cost"] + f["duration_cost"]) * 2.8)
            f["comparison"]["aggregator_surge_multiplier"] = 2.8
            f["comparison"]["aggregator_estimated_fare"] = agg
            f["comparison"]["rider_saves_inr"] = max(0, agg - f["total_fare"])

    return {
        "settings": {
            "is_night_mode": night,
            "offline_mode": settings.get("offline_mode", "false") == "true",
            "simulated_clock": settings.get("simulated_clock", "11:30 PM" if night else "06:45 PM"),
            "stealth_code_phrase": settings.get("stealth_code_phrase", "can we stop at the medical store"),
            "autopilot_enabled": settings.get("autopilot_enabled", "true") == "true",
            "autopilot_mode": settings.get("autopilot_mode", "Full Auto"),
            "env_traffic": traffic,
            "env_rain": rain,
            "env_poor_internet": settings.get("env_poor_internet", "false") == "true",
            "env_demand_spike": demand_spike,
            "sim_speed_multiplier": int(settings.get("sim_speed_multiplier", "1") or 1),
            "rider_wallet_inr": float(settings.get("rider_wallet_inr", "850") or 850.0),
        },
        "rates": rates,
        "default_fares": default_fares,
        "drivers": drivers,
        "saved_places": places,
        "recent_rides": recents,
        "active_ride": active_ride,
        "enrolled_faces": enrolled_faces,
        "driver_documents": driver_docs,
        "otp_sessions": otps,
        "sos_alerts": sos_alerts,
        "audit_logs": audits,
        "autopilot_decisions": get_autopilot_decisions(35),
        "payments": payments,
        "sim_scenarios": scenarios,
        "ai_status": ai_status,
        "ai_logs": get_recent_ai_logs(35),
        "sim_state": sim_manager.get_sim_state(),
        "user_accounts": user_accounts,
        "auto_world": auto_world.get_state(),
        "patna_map_pack": {
            "installed": True,
            "city": "Patna, Bihar",
            "layers": ["street", "satellite"],
            "stats": get_cached_tile_stats(),
            "hubs": [p for p in PATNA_GAZETTEER if p.get("hub")],
        },
    }


@fastapi_app.post("/api/pricing/calculate")
async def api_calculate_pricing(req: FareRequest):
    settings = get_settings_dict()
    night = (settings.get("is_night_mode", "false") == "true") if req.is_night is None else req.is_night
    traffic = settings.get("env_traffic", "false") == "true"
    rain = settings.get("env_rain", "false") == "true"
    demand_spike = settings.get("env_demand_spike", "false") == "true"

    metrics = estimate_road_metrics(
        req.pickup_lat,
        req.pickup_lng,
        req.drop_lat,
        req.drop_lng,
        override_distance_km=req.distance_km,
        override_duration_min=req.duration_min,
    )
    adj_duration = round(
        metrics["duration_min"] * (1.28 if traffic else 1.0) * (1.12 if rain else 1.0), 1
    )

    with db_cursor() as cur:
        cur.execute("SELECT * FROM vehicle_rates ORDER BY sort_order ASC;")
        rates = rows_to_list(cur.fetchall())

    fares = calculate_all_fares(rates, distance_km=metrics["distance_km"], duration_min=adj_duration, is_night=night)
    if demand_spike or rain:
        mult = 2.85 if (demand_spike and night) else 2.5
        for f in fares:
            agg = round((f["base_fare"] + f["distance_cost"] + f["duration_cost"]) * mult)
            f["comparison"]["aggregator_surge_multiplier"] = mult
            f["comparison"]["aggregator_estimated_fare"] = agg
            f["comparison"]["rider_saves_inr"] = max(0, agg - f["total_fare"])

    return {
        "distance_km": metrics["distance_km"],
        "duration_min": adj_duration,
        "is_night": night,
        "fares": fares,
    }


# ---------------------------------------------------------------------------
# PHONE OTP & JWT ROLE-BASED AUTHENTICATION
# ---------------------------------------------------------------------------
@fastapi_app.post("/api/auth/request-otp")
async def api_request_otp(req: OTPRequest):
    phone = req.phone.strip()
    if len(phone) < 6:
        raise HTTPException(status_code=400, detail="Enter a valid phone number.")
    otp_code = str(random.randint(100000, 999999))
    sess_id = f"otp_{uuid.uuid4().hex[:7]}"
    now_str = datetime.now().strftime("%H:%M:%S")

    with db_cursor() as cur:
        cur.execute(
            "INSERT INTO otp_sessions (id, phone, role, otp_code, verified, created_at) VALUES (?, ?, ?, ?, 0, ?);",
            (sess_id, phone, req.role, otp_code, now_str),
        )
        cur.execute("SELECT * FROM otp_sessions ORDER BY created_at DESC LIMIT 10;")
        otps = rows_to_list(cur.fetchall())

    append_audit_log(req.role, "OTP_REQUESTED", phone, f"Generated 6-digit login OTP (visible in Admin Demo Console).")
    await broadcast_event("auth:otps_updated", {"otp_sessions": otps})
    return {
        "ok": True,
        "phone": phone,
        "demo_otp_hint": otp_code,
        "message": "OTP sent! (Also displayed live in Admin Verification Console)",
    }


@fastapi_app.post("/api/auth/verify-otp")
async def api_verify_otp(req: OTPVerifyRequest):
    otp_invalid = False
    with db_cursor() as cur:
        cur.execute(
            "SELECT * FROM otp_sessions WHERE phone = ? ORDER BY rowid DESC LIMIT 1;",
            (req.phone.strip(),),
        )
        row = cur.fetchone()
        if not row or row["otp_code"] != req.otp_code.strip():
            otp_invalid = True
        else:
            cur.execute("UPDATE otp_sessions SET verified = 1 WHERE id = ?;", (row["id"],))
            cur.execute("SELECT * FROM otp_sessions ORDER BY created_at DESC LIMIT 10;")
            otps = rows_to_list(cur.fetchall())

    if otp_invalid:
        append_audit_log(req.role, "OTP_FAILED", req.phone, "Invalid OTP entered.")
        raise HTTPException(status_code=400, detail="Invalid OTP code. Check the 6-digit OTP.")

    token = issue_jwt(subject=req.phone.strip(), role=req.role, phone=req.phone.strip())
    append_audit_log(req.role, "JWT_ISSUED", req.phone, f"Phone OTP verified; signed HS256 JWT issued for role={req.role}.")
    await broadcast_event("auth:otps_updated", {"otp_sessions": otps})
    return {"ok": True, "token": token, "role": req.role, "phone": req.phone.strip()}


def _list_sanitized_accounts() -> List[Dict[str, Any]]:
    with db_cursor() as cur:
        cur.execute(
            "SELECT id, username, phone, full_name, role, demo_password, linked_driver_id, gender, created_at FROM user_accounts ORDER BY role DESC, created_at DESC;"
        )
        return rows_to_list(cur.fetchall())


@fastapi_app.get("/api/auth/accounts")
async def api_list_auth_accounts():
    return {"ok": True, "accounts": _list_sanitized_accounts()}


@fastapi_app.post("/api/auth/login")
async def api_password_login(req: LoginRequest):
    ident = req.identifier.strip().lower()
    if not ident or not req.password:
        raise HTTPException(status_code=400, detail="Enter both username/phone and password.")

    with db_cursor() as cur:
        cur.execute(
            "SELECT * FROM user_accounts WHERE LOWER(username) = ? OR REPLACE(phone, ' ', '') = REPLACE(?, ' ', '') LIMIT 1;",
            (ident, req.identifier.strip()),
        )
        acct = row_to_dict(cur.fetchone())

    if not acct or not verify_password(req.password, acct["password_hash"]):
        append_audit_log(req.role or "user", "LOGIN_FAILED", ident, "Invalid username/phone or password.")
        raise HTTPException(status_code=401, detail="Invalid username/phone or password.")

    if req.role and acct["role"] != req.role:
        raise HTTPException(
            status_code=403,
            detail=f"This account is registered as a {acct['role'].title()}. Please use a {req.role.title()} login.",
        )

    token = issue_jwt(subject=acct["username"], role=acct["role"], phone=acct["phone"])
    append_audit_log(acct["role"], "PASSWORD_LOGIN", acct["username"], f"Logged in as {acct['full_name']} ({acct['role']}).")
    user_payload = {
        "id": acct["id"],
        "username": acct["username"],
        "phone": acct["phone"],
        "full_name": acct["full_name"],
        "role": acct["role"],
        "linked_driver_id": acct.get("linked_driver_id"),
        "gender": acct.get("gender", "female"),
    }
    return {"ok": True, "token": token, "user": user_payload}


@fastapi_app.post("/api/auth/register")
async def api_register_account(req: RegisterAccountRequest):
    uname = req.username.strip().lower().replace(" ", "")
    if len(uname) < 3 or len(req.password) < 4:
        raise HTTPException(status_code=400, detail="Username (min 3 chars) and password (min 4 chars) are required.")
    role = "driver" if req.role == "driver" else "rider"
    gender = "male" if req.gender.lower() == "male" else "female"
    now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    acct_id = f"usr_{uuid.uuid4().hex[:7]}"
    linked_driver_id = None

    with db_cursor() as cur:
        cur.execute("SELECT id FROM user_accounts WHERE LOWER(username) = ?;", (uname,))
        if cur.fetchone():
            raise HTTPException(status_code=409, detail="Username already exists. Choose another.")

        if role == "driver":
            linked_driver_id = f"drv_{uuid.uuid4().hex[:6]}"
            plate = f"BR 01 CW {random.randint(1000, 9999)}"
            lat = round(sim_manager.fleet_anchor_lat + random.uniform(-0.012, 0.012), 6)
            lng = round(sim_manager.fleet_anchor_lng + random.uniform(-0.012, 0.012), 6)
            models_map = {
                "Auto": "Bajaj RE EV Rickshaw",
                "Bike": "Honda Activa 6G",
                "Mini": "Maruti Swift ZXi",
                "Sedan": "Hyundai Aura SX",
                "SUV": "Kia Carens Luxury",
            }
            vtype = req.vehicle_type if req.vehicle_type in models_map else "Mini"
            cur.execute(
                """
                INSERT INTO drivers (
                    id, name, gender, verified_female, vehicle_type, vehicle_model,
                    plate_number, rating, trips_count, phone, avatar_color,
                    lat, lng, heading, is_online, languages, badge_note,
                    face_registered, trust_score, battery_pct, speed_kmh,
                    doc_status, anpr_verified, camera_policy_accepted,
                    route_compliance_pct, complaints_count, is_virtual
                ) VALUES (?, ?, ?, ?, ?, ?, ?, 4.95, 1, ?, '#000000', ?, ?, ?, 1, 'Hindi, English', 'Newly Registered Chauffeur', 0, 92, 95, 24.0, 'verified', 1, 1, 100.0, 0, 0);
                """,
                (
                    linked_driver_id,
                    req.full_name.strip(),
                    gender,
                    1 if gender == "female" else 0,
                    vtype,
                    models_map[vtype],
                    plate,
                    req.phone.strip(),
                    lat,
                    lng,
                    round(random.uniform(0, 359), 1),
                ),
            )

        cur.execute(
            """
            INSERT INTO user_accounts (
                id, username, phone, full_name, role, password_hash, demo_password, linked_driver_id, gender, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
            """,
            (
                acct_id,
                uname,
                req.phone.strip(),
                req.full_name.strip(),
                role,
                hash_password(req.password),
                req.password,
                linked_driver_id,
                gender,
                now_str,
            ),
        )

        cur.execute("SELECT * FROM drivers ORDER BY verified_female DESC, trust_score DESC;")
        drivers = rows_to_list(cur.fetchall())
        for d in drivers:
            d.pop("embedding_json", None)

    append_audit_log(role, "ACCOUNT_REGISTERED", uname, f"Registered new {role} account for {req.full_name.strip()}.")
    accounts = _list_sanitized_accounts()
    await broadcast_event("auth:accounts_updated", {"user_accounts": accounts})
    if role == "driver":
        await broadcast_event("fleet:update", {"drivers": drivers})

    token = issue_jwt(subject=uname, role=role, phone=req.phone.strip())
    return {
        "ok": True,
        "token": token,
        "user": {
            "id": acct_id,
            "username": uname,
            "phone": req.phone.strip(),
            "full_name": req.full_name.strip(),
            "role": role,
            "linked_driver_id": linked_driver_id,
            "gender": gender,
        },
        "demo_password": req.password,
        "accounts": accounts,
    }


@fastapi_app.post("/api/auth/random-account")
async def api_generate_random_account(req: RandomAccountRequest):
    role = "driver" if req.role == "driver" else "rider"
    first_names = ["Aarohi", "Sanya", "Divya", "Kriti", "Pallavi", "Roshni", "Tanya", "Shruti", "Nandini", "Ishita", "Mansi", "Sakshi"]
    last_names = ["Sinha", "Verma", "Mishra", "Kumari", "Jha", "Thakur", "Roy", "Prasad", "Tiwari", "Singh"]
    fn = random.choice(first_names)
    ln = random.choice(last_names)
    suffix = random.randint(10, 99)
    uname = f"{fn.lower()}{suffix}"
    pwd = f"{fn.lower()}@{random.randint(100, 999)}"
    phone = f"+91 98{random.randint(100, 999)} {random.randint(10000, 99999)}"
    vtype = random.choice(["Mini", "Sedan", "Auto", "Bike", "SUV"])
    return await api_register_account(
        RegisterAccountRequest(
            username=uname,
            phone=phone,
            full_name=f"{fn} {ln}",
            password=pwd,
            role=role,
            gender="female",
            vehicle_type=vtype,
        )
    )


# ---------------------------------------------------------------------------
# FULL-AUTO RANDOM AI WORLD (SHOWCASE MODE FOR JUDGES)
# ---------------------------------------------------------------------------
@fastapi_app.get("/api/auto-world/status")
async def api_auto_world_status():
    return auto_world.get_state()


@fastapi_app.post("/api/auto-world/toggle")
async def api_auto_world_toggle(req: AutoWorldToggleRequest):
    if req.running:
        state = await auto_world.start(interval_sec=req.interval_sec)
        append_audit_log("admin", "AUTO_WORLD_STARTED", "FULL_AUTO_AI", f"Autonomous random Patna AI showcase started (interval={state['interval_sec']}s).")
    else:
        state = await auto_world.stop()
        append_audit_log("admin", "AUTO_WORLD_STOPPED", "FULL_AUTO_AI", "Autonomous random AI showcase paused.")
    return state


@fastapi_app.post("/api/auto-world/trigger-random")
async def api_auto_world_trigger_random():
    ev = await auto_world.trigger_random_event(source="admin_button")
    return {"ok": True, "event": ev, "state": auto_world.get_state()}


# ---------------------------------------------------------------------------
# RIDE BOOKING, 4-DIGIT RIDE PIN & LIFECYCLE
# ---------------------------------------------------------------------------
@fastapi_app.get("/api/rides/passenger-limits")
async def api_get_passenger_limits():
    return {"limits": MAX_PASSENGERS_BY_TYPE}


@fastapi_app.post("/api/rides/book")
async def api_book_ride(req: BookRideRequest):
    return await api_book_with_passengers(req)


async def api_book_ride_core(
    req: BookRideRequest,
    passenger_profiles: Optional[List[Dict[str, Any]]] = None,
):
    night = is_night_active()
    enforce_women_only = req.women_only or (req.vehicle_type == "Women-Only")

    if req.route_polyline and len(req.route_polyline) >= 2:
        polyline = resample_polyline(req.route_polyline, 100)
        metrics = estimate_road_metrics(
            req.pickup_lat, req.pickup_lng, req.drop_lat, req.drop_lng, req.distance_km, req.duration_min
        )
        dist_km, dur_min = metrics["distance_km"], metrics["duration_min"]
    else:
        polyline, dist_km, dur_min = await fetch_or_build_route_polyline(
            req.pickup_lat, req.pickup_lng, req.drop_lat, req.drop_lng
        )

    with db_cursor() as cur:
        cur.execute("UPDATE rides SET status = 'completed' WHERE status NOT IN ('completed', 'cancelled');")
        cur.execute("SELECT * FROM vehicle_rates WHERE vehicle_type = ?;", (req.vehicle_type,))
        rate = row_to_dict(cur.fetchone())
        if not rate:
            cur.execute("SELECT * FROM vehicle_rates ORDER BY sort_order ASC LIMIT 1;")
            rate = row_to_dict(cur.fetchone())

        if enforce_women_only:
            cur.execute("SELECT * FROM drivers WHERE is_online = 1 AND verified_female = 1;")
        else:
            cur.execute("SELECT * FROM drivers WHERE is_online = 1;")
        candidates = rows_to_list(cur.fetchall())
        if not candidates:
            raise HTTPException(status_code=400, detail="No eligible verified chauffeurs online right now.")

    chosen = autopilot_select_best_driver(
        candidates=candidates,
        pickup_lat=req.pickup_lat,
        pickup_lng=req.pickup_lng,
        requested_vehicle=req.vehicle_type,
        women_only=enforce_women_only,
        autopilot_mode=get_autopilot_mode(),
    )

    # Clear any old anti-poaching or post-ride watches on this driver once a new authorized ride is booked
    _anti_poaching_watches.pop(chosen["id"], None)
    _post_ride_watches.pop(chosen["id"], None)

    # Compute cab-coming-to-pickup route from driver's current location to passenger pickup
    drv_lat = float(chosen.get("lat") or req.pickup_lat)
    drv_lng = float(chosen.get("lng") or req.pickup_lng)
    if haversine_km(drv_lat, drv_lng, req.pickup_lat, req.pickup_lng) < 0.25:
        drv_lat = round(req.pickup_lat + 0.0068, 6)
        drv_lng = round(req.pickup_lng - 0.0055, 6)

    pickup_poly, pickup_dist_km, pickup_eta_min = await fetch_or_build_route_polyline(
        drv_lat, drv_lng, req.pickup_lat, req.pickup_lng
    )
    pickup_eta_rounded = max(1, min(9, round(pickup_eta_min)))

    fare_info = calculate_open_formula_fare(rate, dist_km, dur_min, is_night=night)
    ride_id = f"WEEO-{uuid.uuid4().hex[:6].upper()}"
    ride_pin = str(random.randint(1000, 9999))
    now_iso = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    profiles_to_store = passenger_profiles if passenger_profiles is not None else []
    incar_cam_ok = supports_incar_camera(rate["vehicle_type"])

    init_telemetry = {
        "phase": "approaching_pickup",
        "speed_kmh": 28.0,
        "deviation_meters": 0.0,
        "stopped_seconds": 0.0,
        "is_night": night,
        "face_verified": False,
        "pin_verified": False,
        "incar_camera_active": incar_cam_ok,
        "women_only": enforce_women_only,
        "pickup_distance_m": round(pickup_dist_km * 1000.0),
        "pickup_eta_min": pickup_eta_rounded,
        "eta_remaining_min": pickup_eta_rounded,
        "progress_pct": 0.0,
        "pickup_polyline": pickup_poly,
        "ai_reasoning": (
            f"Chauffeur {chosen['name']} is on the way to pick you up (~{pickup_eta_rounded} min). "
            f"{req.passenger_count} passenger(s) registered • "
            + ("Mandatory Women-Shield In-Car Cam armed." if incar_cam_ok else "Two-Wheeler GPS SafePulse & Phone Face Check active.")
        ),
    }

    with db_cursor() as cur:
        cur.execute(
            """
            INSERT INTO rides (
                id, rider_name, rider_verified, pickup_name, pickup_lat, pickup_lng,
                drop_name, drop_lat, drop_lng, vehicle_type, women_only,
                driver_id, status, lifecycle_stage, ride_pin, pin_verified,
                face_verified, face_confidence, incar_camera_active,
                fare_inr, distance_km, duration_min, is_night,
                safety_score, deviation_meters, current_lat, current_lng,
                payment_method, payment_status, route_polyline_json, telemetry_json, created_at,
                passenger_count, passenger_faces_b64, passengers_verified
            ) VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'driver_arriving', 'driver_arriving', ?, 0, 0, 0.0, ?, ?, ?, ?, ?, 99, 0.0, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, 0);
            """,
            (
                ride_id,
                req.rider_name,
                req.pickup_name,
                req.pickup_lat,
                req.pickup_lng,
                req.drop_name,
                req.drop_lat,
                req.drop_lng,
                rate["vehicle_type"],
                1 if enforce_women_only else 0,
                chosen["id"],
                ride_pin,
                1 if incar_cam_ok else 0,
                fare_info["total_fare"],
                dist_km,
                dur_min,
                1 if night else 0,
                drv_lat,
                drv_lng,
                req.payment_method,
                json.dumps(polyline),
                json.dumps(init_telemetry),
                now_iso,
                req.passenger_count,
                json.dumps(profiles_to_store),
            ),
        )
        cur.execute("UPDATE drivers SET lat = ?, lng = ? WHERE id = ?;", (drv_lat, drv_lng, chosen["id"]))
        cur.execute("SELECT * FROM rides WHERE id = ?;", (ride_id,))
        created_ride = enrich_ride(row_to_dict(cur.fetchone()))

    sim_manager.load_ride(created_ride, pickup_polyline=pickup_poly, auto_approach=True)
    ev = sim_manager.push_timeline(
        "ride",
        f"Ride {ride_id} Booked • Cab Coming ({pickup_eta_rounded}m)",
        f"{chosen['name']} en-route to pickup • {req.passenger_count} passenger(s) • PIN {ride_pin}",
    )
    append_audit_log(
        "rider",
        "RIDE_BOOKED",
        ride_id,
        f"Assigned {chosen['id']} ({chosen['plate_number']}) • {req.passenger_count} passenger(s) enrolled • Cab approaching pickup.",
    )

    await broadcast_event("ride:updated", {"ride": created_ride})
    await broadcast_event("autopilot:decisions", {"decisions": get_autopilot_decisions(35)})
    await broadcast_event("sim:timeline_event", ev)
    return {"ride": created_ride}


@fastapi_app.post("/api/rides/{ride_id}/verify-passengers")
async def api_driver_verify_passengers(ride_id: str, req: VerifyPassengersRequest):
    """Driver camera verification of passenger(s) before starting the trip."""
    frames = list(req.frames_b64 or [])
    if req.frame_b64:
        frames.append(req.frame_b64)
    res = await asyncio.to_thread(api_verify_passengers, ride_id, frames)
    enriched = enrich_ride(res["ride"])
    ev = sim_manager.push_timeline(
        "biometric",
        f"Driver Camera Verified Passengers ({ride_id})",
        f"Matched {enriched['passenger_count']} passenger(s) at pickup ({res['verification'].get('confidence_pct', 94)}%).",
    )
    await broadcast_event("ride:updated", {"ride": enriched})
    await broadcast_event("sim:timeline_event", ev)
    return {"ok": True, "ride": enriched, "verification": res["verification"]}


@fastapi_app.post("/api/rides/{ride_id}/verify-pin")
async def api_verify_ride_pin(ride_id: str, req: PinVerifyRequest):
    pin_invalid = False
    updated_raw = None
    with db_cursor() as cur:
        cur.execute("SELECT * FROM rides WHERE id = ?;", (ride_id,))
        ride = row_to_dict(cur.fetchone())
        if not ride:
            raise HTTPException(status_code=404, detail="Ride not found.")
        if ride["ride_pin"] != req.pin.strip():
            pin_invalid = True
        else:
            cur.execute(
                "UPDATE rides SET pin_verified = 1, lifecycle_stage = 'pin_verified' WHERE id = ?;",
                (ride_id,),
            )
            cur.execute("SELECT * FROM rides WHERE id = ?;", (ride_id,))
            updated_raw = row_to_dict(cur.fetchone())

    if pin_invalid:
        append_audit_log("driver", "RIDE_PIN_FAILED", ride_id, f"Driver entered wrong PIN '{req.pin}'. Ride blocked.")
        raise HTTPException(status_code=400, detail="Wrong 4-digit Ride PIN! Ask the rider for the PIN shown on their screen.")

    updated = enrich_ride(updated_raw)

    append_audit_log("driver", "RIDE_PIN_VERIFIED", ride_id, "4-digit Uber/Ola Ride PIN verified at pickup.")
    ev = sim_manager.push_timeline("pin", f"Ride PIN Verified ({ride_id})", "4-digit passenger handshake completed.")
    await broadcast_event("ride:updated", {"ride": updated})
    await broadcast_event("sim:timeline_event", ev)
    return {"ok": True, "ride": updated}


@fastapi_app.post("/api/rides/{ride_id}/start-trip")
async def api_start_verified_trip(ride_id: str):
    with db_cursor() as cur:
        cur.execute("SELECT * FROM rides WHERE id = ?;", (ride_id,))
        ride = row_to_dict(cur.fetchone())
        if not ride:
            raise HTTPException(status_code=404, detail="Ride not found.")
        if not bool(ride.get("pin_verified")):
            raise HTTPException(status_code=403, detail="RIDE PIN REQUIRED: Enter the rider's 4-digit PIN before starting the trip.")
        if bool(ride["women_only"]) and not bool(ride["face_verified"]):
            raise HTTPException(
                status_code=403,
                detail="STRICT BIOMETRIC LOCK: Pass strict 1:1 Driver Face & 3D Liveness Re-Check before starting a Women-Only trip.",
            )
        if not bool(ride.get("rider_verified_driver")):
            raise HTTPException(
                status_code=403,
                detail="PASSENGER PHONE CHECK REQUIRED: Passenger must verify the driver's face from their phone before starting the ride.",
            )
        enrolled_profiles = parse_passenger_profiles(ride.get("passenger_faces_b64"))
        if enrolled_profiles and int(ride.get("passengers_verified") or 0) < 1:
            raise HTTPException(
                status_code=403,
                detail="PASSENGER CAMERA CHECK REQUIRED: Driver must verify passenger face(s) via camera before starting the ride.",
            )
        incar_cam_ok = supports_incar_camera(ride.get("vehicle_type"))
        if bool(ride["women_only"]) and incar_cam_ok and not bool(ride.get("incar_camera_active", 1)):
            raise HTTPException(
                status_code=403,
                detail="MANDATORY WOMEN-SHIELD CAMERA: In-car safety camera must be active for enclosed Women-Only vehicles.",
            )
        cur.execute(
            "UPDATE rides SET status = 'in_progress', lifecycle_stage = 'trip_start', incar_camera_active = ? WHERE id = ?;",
            (1 if incar_cam_ok else 0, ride_id),
        )
        cur.execute("SELECT * FROM rides WHERE id = ?;", (ride_id,))
        updated = enrich_ride(row_to_dict(cur.fetchone()))

    sim_manager.start_trip_phase()
    append_audit_log("driver", "TRIP_STARTED", ride_id, "PIN + Driver Face + Passenger Camera verified; Mandatory Women-Shield In-Car Camera active.")
    ev = sim_manager.push_timeline("lifecycle", f"Trip Started ({ride_id})", "PIN + Driver & Passenger Faces verified • Moving to destination.")
    await broadcast_event("ride:updated", {"ride": updated})
    await broadcast_event("sim:state", sim_manager.get_sim_state())
    await broadcast_event("sim:timeline_event", ev)
    return {"ok": True, "ride": updated}


@fastapi_app.post("/api/rides/{ride_id}/rate")
async def api_rate_ride(ride_id: str, req: RideRatingRequest):
    with db_cursor() as cur:
        cur.execute("UPDATE rides SET rider_rating = ?, tip_inr = ?, lifecycle_stage = 'rated' WHERE id = ?;", (req.rating, req.tip_inr, ride_id))
    ev = sim_manager.push_timeline("rating", f"Rider Rated {req.rating}★", f"Tip ₹{int(req.tip_inr)} added (100% to chauffeur).")
    await broadcast_event("sim:timeline_event", ev)
    return {"ok": True}


@fastapi_app.get("/api/rides/{ride_id}")
async def api_get_ride(ride_id: str):
    with db_cursor() as cur:
        cur.execute("SELECT * FROM rides WHERE id = ?;", (ride_id,))
        ride = enrich_ride(row_to_dict(cur.fetchone()))
    if not ride:
        raise HTTPException(status_code=404, detail="Ride not found.")
    return {"ride": ride}


@fastapi_app.post("/api/rides/{ride_id}/complete")
async def api_complete_ride(ride_id: str):
    sim_manager.set_moving(False)
    sim_manager.set_deviation(False)
    now_str = datetime.now().strftime("%H:%M:%S")
    with db_cursor() as cur:
        cur.execute("SELECT * FROM rides WHERE id = ?;", (ride_id,))
        ride = row_to_dict(cur.fetchone())
        if not ride:
            raise HTTPException(status_code=404, detail="Ride not found.")
        cur.execute(
            "UPDATE rides SET status = 'completed', lifecycle_stage = 'trip_end', payment_status = 'success' WHERE id = ?;",
            (ride_id,),
        )
        cur.execute("SELECT name FROM drivers WHERE id = ?;", (ride["driver_id"],))
        d_row = cur.fetchone()
        driver_name = d_row["name"] if d_row else "Sunita Devi"

        pay_id = f"PAY-{uuid.uuid4().hex[:6].upper()}"
        cur.execute(
            "INSERT INTO payments (id, ride_id, payer_name, method, amount_inr, status, note, created_at) VALUES (?, ?, ?, ?, ?, 'success', 'Zero-Surge Fair Settlement', ?);",
            (pay_id, ride_id, ride["rider_name"], ride.get("payment_method", "UPI"), ride["fare_inr"], now_str),
        )

        rec_id = f"rec_{uuid.uuid4().hex[:6]}"
        cur.execute(
            """
            INSERT INTO recent_rides (
                id, destination_name, destination_address, pickup_name,
                pickup_lat, pickup_lng, drop_lat, drop_lng,
                vehicle_type, fare_inr, distance_km, duration_min,
                ride_date, driver_name, women_only
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Just now', ?, ?);
            """,
            (
                rec_id,
                ride["drop_name"].split(",")[0],
                ride["drop_name"],
                ride["pickup_name"],
                ride["pickup_lat"],
                ride["pickup_lng"],
                ride["drop_lat"],
                ride["drop_lng"],
                ride["vehicle_type"],
                ride["fare_inr"],
                ride["distance_km"],
                ride["duration_min"],
                driver_name,
                ride["women_only"],
            ),
        )

    _latest_incar_frames.pop(ride_id, None)
    post_ride_watch = None
    if supports_incar_camera(ride.get("vehicle_type")):
        drv_id = ride["driver_id"]
        plate_num = "Unknown"
        with db_cursor() as cur:
            cur.execute("SELECT plate_number FROM drivers WHERE id = ?;", (drv_id,))
            prow = cur.fetchone()
            if prow:
                plate_num = prow["plate_number"]
        post_ride_watch = {
            "ride_id": ride_id,
            "driver_id": drv_id,
            "rider_name": ride.get("rider_name", "Passenger"),
            "plate_number": plate_num,
            "drop_lat": float(ride.get("current_lat") or ride.get("drop_lat") or 25.6093),
            "drop_lng": float(ride.get("current_lng") or ride.get("drop_lng") or 85.1376),
            "distance_moved_m": 0.0,
            "threshold_m": POST_RIDE_ALERT_DIST_M,
            "last_person_count": 1,
            "alerted": False,
            "active": True,
            "started_at": now_str,
        }
        _post_ride_watches[drv_id] = post_ride_watch
        await broadcast_event("incar:post_ride_watch", {"watch": post_ride_watch})
        ev = sim_manager.push_timeline(
            "safety",
            f"Post-Ride >100m Cabin Watch ({ride_id})",
            f"Monitoring {plate_num} after trip end — alerts if passenger stays inside & car moves >100m.",
        )
        await broadcast_event("sim:timeline_event", ev)

    append_audit_log("system", "RIDE_COMPLETED", ride_id, f"Settled ₹{ride['fare_inr']} via {ride.get('payment_method', 'UPI')}; post-ride >100m watch armed.")
    await broadcast_event("ride:completed", {"ride_id": ride_id, "post_ride_watch": post_ride_watch})
    return {"ok": True, "ride_id": ride_id, "post_ride_watch": post_ride_watch}


@fastapi_app.post("/api/rides/{ride_id}/cancel")
async def api_cancel_ride(ride_id: str):
    sim_manager.set_moving(False)
    sim_manager.set_deviation(False)
    cancelled_ride = None
    with db_cursor() as cur:
        cur.execute("SELECT * FROM rides WHERE id = ?;", (ride_id,))
        cancelled_ride = row_to_dict(cur.fetchone())
        cur.execute("UPDATE rides SET status = 'cancelled', lifecycle_stage = 'cancelled' WHERE id = ?;", (ride_id,))
    _latest_incar_frames.pop(ride_id, None)

    watch_info = None
    if cancelled_ride and bool(cancelled_ride.get("women_only")) and supports_incar_camera(cancelled_ride.get("vehicle_type")):
        drv_id = cancelled_ride["driver_id"]
        expires_at = (datetime.now() + timedelta(minutes=20)).strftime("%H:%M:%S")
        watch_info = {
            "ride_id": ride_id,
            "driver_id": drv_id,
            "rider_name": cancelled_ride.get("rider_name", "Women-Shield Rider"),
            "active": True,
            "check_interval_sec": 120,
            "started_at": datetime.now().strftime("%H:%M:%S"),
            "expires_at": expires_at,
            "reason": "Women-Shield ride cancelled — In-Car Camera checking every 2 min for off-app poaching (≥2 people in car).",
        }
        _anti_poaching_watches[drv_id] = watch_info
        ev = sim_manager.push_timeline(
            "safety",
            f"Women-Shield Anti-Poaching Watch ({ride_id})",
            "Ride cancelled — Mandatory In-Car Camera monitoring cabin every 2 min for off-app ride.",
        )
        await broadcast_event("incar:anti_poaching_watch", {"watch": watch_info})
        await broadcast_event("sim:timeline_event", ev)

    append_audit_log("rider", "RIDE_CANCELLED", ride_id, "Trip cancelled. Anti-poaching watch armed if Women-Shield.")
    await broadcast_event("ride:cancelled", {"ride_id": ride_id, "anti_poaching_watch": watch_info})
    return {"ok": True, "anti_poaching_watch": watch_info}


# ---------------------------------------------------------------------------
# DOCUMENT OCR, ANPR NUMBER-PLATE VERIFICATION & HUMAN REVIEW QUEUE
# ---------------------------------------------------------------------------
@fastapi_app.post("/api/docs/scan")
async def api_scan_driver_document(req: DocumentScanRequest):
    with db_cursor() as cur:
        cur.execute("SELECT * FROM drivers WHERE id = ?;", (req.driver_id,))
        drv = row_to_dict(cur.fetchone())
        if not drv:
            raise HTTPException(status_code=404, detail="Driver not found.")

    img_b64 = req.image_b64
    if req.generate_sample or not img_b64:
        img_b64 = await asyncio.to_thread(
            generate_sample_document_b64,
            req.doc_type,
            drv["name"],
            drv["plate_number"],
            req.sample_expired,
            req.sample_mismatch,
        )

    ocr_res = await asyncio.to_thread(
        ocr_engine.analyze_driver_document,
        req.doc_type,
        img_b64,
        drv["name"],
        drv["plate_number"],
    )

    status = autopilot_evaluate_document(ocr_res, drv["name"], autopilot_mode=get_autopilot_mode())
    doc_id = f"doc_{uuid.uuid4().hex[:7]}"
    now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")

    with db_cursor() as cur:
        cur.execute(
            """
            INSERT INTO driver_documents (
                id, driver_id, driver_name, doc_type, extracted_name,
                extracted_number, expiry_date, is_expired, is_mismatch,
                ocr_confidence, status, flag_reason, raw_ocr_text, doc_image_b64, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
            """,
            (
                doc_id,
                drv["id"],
                drv["name"],
                req.doc_type,
                ocr_res["extracted_name"],
                ocr_res["extracted_number"],
                ocr_res["expiry_date"],
                1 if ocr_res["is_expired"] else 0,
                1 if ocr_res["is_mismatch"] else 0,
                ocr_res["ocr_confidence"],
                status,
                ocr_res["flag_reason"],
                ocr_res["raw_ocr_text"],
                img_b64,
                now_str,
            ),
        )
        if req.doc_type == "number_plate":
            cur.execute(
                "UPDATE drivers SET anpr_verified = ? WHERE id = ?;",
                (0 if ocr_res["is_mismatch"] else 1, drv["id"]),
            )

    new_trust = refresh_driver_trust(drv["id"])
    append_audit_log(
        "driver",
        f"OCR_{req.doc_type.upper()}_SCANNED",
        drv["id"],
        f"Status={status} • Number={ocr_res['extracted_number']} • Trust={new_trust}/100"
        + (f" • Flag={ocr_res['flag_reason']}" if ocr_res["flag_reason"] else ""),
    )

    with db_cursor() as cur:
        cur.execute("SELECT * FROM driver_documents ORDER BY created_at DESC LIMIT 30;")
        all_docs = rows_to_list(cur.fetchall())
        cur.execute("SELECT * FROM drivers ORDER BY verified_female DESC, trust_score DESC;")
        all_drivers = rows_to_list(cur.fetchall())
        for d in all_drivers:
            d.pop("embedding_json", None)

    await broadcast_event("docs:updated", {"driver_documents": all_docs})
    await broadcast_event("fleet:update", {"drivers": all_drivers})
    await broadcast_event("autopilot:decisions", {"decisions": get_autopilot_decisions(35)})
    return {"ok": True, "document": {**ocr_res, "id": doc_id, "status": status, "doc_image_b64": img_b64}, "trust_score": new_trust}


@fastapi_app.post("/api/docs/{doc_id}/review")
async def api_review_document(doc_id: str, req: DocumentReviewRequest):
    new_status = "auto_approved" if req.decision == "approved" else "rejected"
    with db_cursor() as cur:
        cur.execute("SELECT * FROM driver_documents WHERE id = ?;", (doc_id,))
        doc = row_to_dict(cur.fetchone())
        if not doc:
            raise HTTPException(status_code=404, detail="Document not found.")
        cur.execute(
            "UPDATE driver_documents SET status = ?, is_expired = CASE WHEN ? = 'approved' THEN 0 ELSE is_expired END, is_mismatch = CASE WHEN ? = 'approved' THEN 0 ELSE is_mismatch END WHERE id = ?;",
            (new_status, req.decision, req.decision, doc_id),
        )
    new_trust = refresh_driver_trust(doc["driver_id"])
    append_audit_log("admin", f"DOC_REVIEW_{req.decision.upper()}", doc_id, f"Admin reviewed {doc['doc_type']} for {doc['driver_name']} -> Trust={new_trust}/100.")

    with db_cursor() as cur:
        cur.execute("SELECT * FROM driver_documents ORDER BY created_at DESC LIMIT 30;")
        all_docs = rows_to_list(cur.fetchall())
        cur.execute("SELECT * FROM drivers ORDER BY verified_female DESC, trust_score DESC;")
        all_drivers = rows_to_list(cur.fetchall())
        for d in all_drivers:
            d.pop("embedding_json", None)

    await broadcast_event("docs:updated", {"driver_documents": all_docs})
    await broadcast_event("fleet:update", {"drivers": all_drivers})
    return {"ok": True, "driver_documents": all_docs, "trust_score": new_trust}


# ---------------------------------------------------------------------------
# FACIAL BIOMETRIC VERIFICATION (AES-256 ENCRYPTED EMBEDDINGS)
# ---------------------------------------------------------------------------
@fastapi_app.post("/api/face/register")
async def api_face_register(req: FaceRegisterRequest):
    extraction = ai_engine.extract_face_and_liveness(req.frames_b64)
    if not extraction["ok"]:
        await broadcast_event("ai:logs_refresh", {"logs": get_recent_ai_logs(35)})
        raise HTTPException(status_code=400, detail=extraction["reason"])

    profile_id = f"face_{uuid.uuid4().hex[:8]}"
    now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    thumb = req.frames_b64[0] if req.frames_b64 else None
    enc_vec = encrypt_payload(extraction["embedding"])

    with db_cursor() as cur:
        # Cleanly replace any stale old driver template when re-enrolling this chauffeur
        if req.role == "driver" and req.linked_driver_id:
            cur.execute(
                "DELETE FROM face_profiles WHERE role = 'driver' AND linked_driver_id = ?;",
                (req.linked_driver_id,),
            )
        cur.execute(
            """
            INSERT INTO face_profiles (
                id, person_name, role, gender, linked_driver_id,
                embedding_json, embedding_enc, snapshot_b64, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);
            """,
            (
                profile_id,
                req.person_name.strip(),
                req.role,
                req.gender.lower(),
                req.linked_driver_id,
                json.dumps(extraction["embedding"]),
                enc_vec,
                thumb,
                now_str,
            ),
        )
        if req.linked_driver_id:
            cur.execute(
                "UPDATE drivers SET embedding_json = ?, face_registered = 1 WHERE id = ?;",
                (enc_vec, req.linked_driver_id),
            )

        cur.execute(
            "SELECT id, person_name, role, gender, linked_driver_id, snapshot_b64, created_at FROM face_profiles ORDER BY created_at DESC;"
        )
        enrolled = rows_to_list(cur.fetchall())

    # Update driver trust score AFTER closing outer write transaction (prevents SQLite database is locked!)
    if req.linked_driver_id:
        refresh_driver_trust(req.linked_driver_id)

    append_audit_log(
        req.role,
        "AES_FACE_EMBEDDING_ENROLLED",
        profile_id,
        f"Enrolled 128-D SFace biometric for {req.person_name} (3D Liveness {extraction['liveness_score']}%, AES-256 encrypted).",
    )
    autopilot_fraud_scan(get_autopilot_mode())

    await broadcast_event("face:profiles_updated", {"enrolled_faces": enrolled})
    return {
        "ok": True,
        "profile_id": profile_id,
        "person_name": req.person_name,
        "liveness_score": extraction["liveness_score"],
        "latency_ms": extraction["latency_ms"],
        "enrolled_faces": enrolled,
    }


@fastapi_app.delete("/api/face/profiles")
async def api_clear_enrolled_faces():
    with db_cursor() as cur:
        cur.execute("DELETE FROM face_profiles;")
    append_audit_log("admin", "FACE_PROFILES_RESET", "ALL", "Cleared enrolled biometric templates.")
    await broadcast_event("face:profiles_updated", {"enrolled_faces": []})
    return {"ok": True, "enrolled_faces": []}


@fastapi_app.post("/api/face/verify")
async def api_face_verify(req: FaceVerifyRequest):
    with db_cursor() as cur:
        ride_row = None
        if req.ride_id:
            cur.execute("SELECT * FROM rides WHERE id = ?;", (req.ride_id,))
            ride_row = row_to_dict(cur.fetchone())
        driver_id = req.driver_id or (ride_row["driver_id"] if ride_row else "drv_sunita")
        cur.execute("SELECT * FROM drivers WHERE id = ?;", (driver_id,))
        driver_row = row_to_dict(cur.fetchone())
        if not driver_row:
            cur.execute("SELECT * FROM drivers WHERE verified_female = 1 LIMIT 1;")
            driver_row = row_to_dict(cur.fetchone())

    result = ai_engine.verify_driver_identity(
        frames_b64=req.frames_b64,
        driver_row=driver_row,
        women_only_required=req.women_only_required,
    )

    append_audit_log(
        "driver",
        "FACE_RECHECK_PASSED" if result["verified"] else "FACE_RECHECK_BLOCKED",
        driver_row["id"],
        f"Verified={result['verified']} • Confidence={result.get('confidence_pct', 0)}% • {result.get('reason', 'OK')[:95]}",
    )

    if result["verified"] and ride_row:
        _failed_face_attempts.pop(ride_row["id"], None)
        is_rider_phone = req.verified_by == "rider_phone"
        with db_cursor() as cur:
            if is_rider_phone:
                cur.execute(
                    "UPDATE rides SET face_verified = 1, rider_verified_driver = 1, face_confidence = ?, face_verified_name = ?, status = 'verified_ready' WHERE id = ?;",
                    (result["confidence_pct"], result["matched_name"], ride_row["id"]),
                )
            else:
                cur.execute(
                    "UPDATE rides SET face_verified = 1, face_confidence = ?, face_verified_name = ?, status = 'verified_ready' WHERE id = ?;",
                    (result["confidence_pct"], result["matched_name"], ride_row["id"]),
                )
            cur.execute("SELECT * FROM rides WHERE id = ?;", (ride_row["id"],))
            updated_ride = enrich_ride(row_to_dict(cur.fetchone()))
        if is_rider_phone:
            ev = sim_manager.push_timeline(
                "biometric",
                f"Passenger Verified Driver on Phone ({ride_row['id']})",
                f"Matched {result['matched_name']} ({result['confidence_pct']}%) via Passenger Phone Camera.",
            )
            await broadcast_event("sim:timeline_event", ev)
        await broadcast_event("ride:updated", {"ride": updated_ride})
    elif not result["verified"] and ride_row and not result.get("needs_enrollment"):
        key = ride_row["id"]
        _failed_face_attempts[key] = _failed_face_attempts.get(key, 0) + 1
        if _failed_face_attempts[key] >= 2:
            snap = req.frames_b64[0] if req.frames_b64 else None
            await _create_and_broadcast_sos(
                SOSAlertRequest(
                    ride_id=ride_row["id"],
                    rider_name=ride_row.get("rider_name", "Priya Sharma"),
                    alert_type="BIOMETRIC_IMPERSONATION_LOCKOUT",
                    trigger_source=f"Strict Face Re-Check Failed {_failed_face_attempts[key]}x ({result.get('reason', 'Mismatch')[:80]})",
                    stealth=False,
                    lat=ride_row["current_lat"],
                    lng=ride_row["current_lng"],
                    snapshot_b64=snap,
                )
            )

    await broadcast_event("face:verification_result", {**result, "ride_id": req.ride_id})
    await broadcast_event("ai:logs_refresh", {"logs": get_recent_ai_logs(35)})
    return result


@fastapi_app.post("/api/rides/{ride_id}/rider-verify-driver")
async def api_rider_verify_driver_on_phone(ride_id: str, req: FaceVerifyRequest):
    """Dedicated endpoint for Passenger verifying the Driver from their phone camera before starting the ride."""
    req.ride_id = ride_id
    req.verified_by = "rider_phone"
    return await api_face_verify(req)


@fastapi_app.post("/api/face/verify-rider")
async def api_face_verify_rider(req: RiderVerifyRequest):
    result = ai_engine.verify_or_enroll_rider(req.frames_b64, rider_name=req.rider_name)
    if result.get("verified") and result.get("enrolled_new") and result.get("embedding"):
        profile_id = f"rider_{uuid.uuid4().hex[:7]}"
        now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        thumb = req.frames_b64[0] if req.frames_b64 else None
        enc_vec = encrypt_payload(result["embedding"])
        with db_cursor() as cur:
            cur.execute(
                """
                INSERT INTO face_profiles (
                    id, person_name, role, gender, linked_driver_id,
                    embedding_json, embedding_enc, snapshot_b64, created_at
                ) VALUES (?, ?, 'rider', 'female', NULL, ?, ?, ?, ?);
                """,
                (profile_id, req.rider_name, json.dumps(result["embedding"]), enc_vec, thumb, now_str),
            )
            cur.execute(
                "SELECT id, person_name, role, gender, linked_driver_id, snapshot_b64, created_at FROM face_profiles ORDER BY created_at DESC;"
            )
            enrolled = rows_to_list(cur.fetchall())
        append_audit_log("rider", "RIDER_BIOMETRIC_ENROLLED", profile_id, f"AES-256 Rider Women-Only Network Pass enrolled for {req.rider_name}.")
        await broadcast_event("face:profiles_updated", {"enrolled_faces": enrolled})
        result.pop("embedding", None)
    return result


# ---------------------------------------------------------------------------
# IN-CAR DRIVER SAFETY CAMERA (RAM HEARTBEAT + ENCRYPTED SOS BURST + 7-DAY AUTO-DELETE)
# ---------------------------------------------------------------------------
@fastapi_app.post("/api/incar/heartbeat")
async def api_incar_camera_heartbeat(req: InCarHeartbeatRequest):
    """
    Analyses the live in-car camera frame locally in RAM ONLY (never written to disk).
    1. Buffers last 4 frames in volatile RAM for instant burst capture ONLY if SOS triggers.
    2. Verifies driver identity mid-ride.
    3. Counts cabin occupants & matches against booked passenger faces.
    4. Enforces Women-Shield Post-Cancel Anti-Poaching Guard (if >=2 people in cancelled cab -> CRITICAL SOS!).
    """
    if req.ride_id:
        buf = _latest_incar_frames.get(req.ride_id, [])
        buf.append(req.frame_b64)
        _latest_incar_frames[req.ride_id] = buf[-4:]

    with db_cursor() as cur:
        cur.execute("SELECT * FROM drivers WHERE id = ?;", (req.driver_id,))
        drv = row_to_dict(cur.fetchone())
        ride = None
        if req.ride_id:
            cur.execute("SELECT * FROM rides WHERE id = ?;", (req.ride_id,))
            ride = row_to_dict(cur.fetchone())

    driver_name = drv["name"] if drv else "Sunita Devi"
    watch = _anti_poaching_watches.get(req.driver_id)
    post_cancel_watch = bool(
        (watch and watch.get("active"))
        or (ride is not None and ride.get("status") == "cancelled")
    )
    expected_passengers = max(1, int(ride.get("passenger_count") or 1)) if ride else 1
    p_embs: List[List[float]] = []
    if ride and ride.get("passenger_faces_b64"):
        for prof in parse_passenger_profiles(ride.get("passenger_faces_b64")):
            if prof.get("embedding_enc"):
                emb = decrypt_payload(prof["embedding_enc"])
                if emb:
                    p_embs.append(emb)

    check = await asyncio.to_thread(
        ai_engine.analyze_incar_frame_in_memory,
        req.frame_b64,
        req.driver_id,
        driver_name,
        expected_passengers,
        p_embs,
        post_cancel_watch,
    )

    # Track passenger count for post-ride >100m watch if a ride just completed
    post_watch = _post_ride_watches.get(req.driver_id)
    if post_watch and post_watch.get("active"):
        post_watch["last_person_count"] = int(check.get("faces_detected") or 0)
        if (
            not post_watch.get("alerted")
            and float(post_watch.get("distance_moved_m") or 0.0) > POST_RIDE_ALERT_DIST_M
            and int(check.get("faces_detected") or 0) >= 2
        ):
            post_watch["alerted"] = True
            await _create_and_broadcast_sos(
                SOSAlertRequest(
                    ride_id=post_watch["ride_id"],
                    rider_name=post_watch["rider_name"],
                    alert_type="POST_RIDE_PASSENGER_STILL_IN_CAR",
                    trigger_source=(
                        f"Post-Ride Alert: Passenger still in {post_watch['plate_number']} "
                        f"({check.get('faces_detected')} people) & car moved {round(post_watch['distance_moved_m'])}m (>100m)!"
                    ),
                    stealth=False,
                    lat=float(post_watch["drop_lat"]),
                    lng=float(post_watch["drop_lng"]),
                    incar_frames_b64=[req.frame_b64],
                )
            )
            await broadcast_event("incar:post_ride_watch", {"watch": post_watch})

    # --- 10-SECOND GRACE PERIOD FOR WRONG / UNRECOGNIZED FACE ---
    timer_key = f"{req.driver_id}:{req.ride_id or 'idle'}"
    now_ts = datetime.now().timestamp()
    has_face_mismatch = bool(check.get("wrong_driver") or int(check.get("unrecognized_faces") or 0) > 0)

    if has_face_mismatch:
        t_entry = _wrong_face_timers.get(timer_key)
        if not t_entry:
            t_entry = {"started_at": now_ts, "alerted": False}
            _wrong_face_timers[timer_key] = t_entry
        elapsed = now_ts - t_entry["started_at"]
        remaining = max(0, int(math.ceil(WRONG_FACE_GRACE_SEC - elapsed)))

        if elapsed < WRONG_FACE_GRACE_SEC:
            # Hold alert for 10s so normal head turns do not cause false alarms
            updated_boxes = []
            for b in check.get("boxes", []):
                bc = dict(b)
                if bc.get("color") == "#E11D48" or "WRONG" in str(bc.get("label", "")) or "Unverified" in str(bc.get("label", "")):
                    bc["color"] = "#F59E0B"
                    bc["label"] = f"Verifying face… {remaining}s"
                updated_boxes.append(bc)
            check["boxes"] = updated_boxes
            check["pending_verification"] = True
            check["pending_seconds_remaining"] = remaining
            check["wrong_driver_confirmed"] = False
            check["wrong_driver"] = False
            check["unrecognized_faces"] = 0
            check["note"] = f"Head moved? Re-checking face for {remaining}s (green if confirmed)..."
        elif not t_entry.get("alerted"):
            # Full 10 seconds elapsed with persistent wrong/unrecognized face -> confirmed alert!
            t_entry["alerted"] = True
            check["pending_verification"] = False
            check["pending_seconds_remaining"] = 0
            check["wrong_driver_confirmed"] = True
            if check.get("wrong_driver"):
                check["note"] = f"CONFIRMED (10s): Wrong driver face detected! Alerting Admin."
            else:
                check["note"] = f"CONFIRMED (10s): Unrecognized passenger face detected! Alerting Admin."
        else:
            # Already alerted during this mismatch streak
            check["pending_verification"] = False
            check["pending_seconds_remaining"] = 0
            check["wrong_driver_confirmed"] = True
            check["wrong_driver"] = False
            check["unrecognized_faces"] = 0
    else:
        was_checking = _wrong_face_timers.pop(timer_key, None) is not None
        check["pending_verification"] = False
        check["pending_seconds_remaining"] = 0
        if was_checking and check.get("face_visible"):
            check["note"] = f"Face confirmed ✓ (GREEN) • {check.get('faces_detected', 0)}/{check.get('expected_occupants', 2)} verified"

    if check.get("poaching_detected"):
        watch_ride_id = (watch or {}).get("ride_id") or req.ride_id
        occ_res = api_monitor_occupancy(
            ride_id=watch_ride_id,
            occupancy_count=int(check.get("faces_detected") or 2),
            post_cancel=True,
            driver_id=req.driver_id,
            frame_b64=req.frame_b64,
        )
        if occ_res.get("alert"):
            await broadcast_event("sos:admin_alert", {"alert": sanitize_sos_row(occ_res["alert"])})
            await broadcast_event("autopilot:decisions", {"decisions": get_autopilot_decisions(35)})
            ev = sim_manager.push_timeline("sos", f"ANTI-POACHING ALERT ({occ_res['alert_id']})", occ_res["message"])
            await broadcast_event("sim:timeline_event", ev)
        check["alert_id"] = occ_res.get("alert_id")
    elif (check.get("occupancy_mismatch") or check.get("unrecognized_faces", 0) > 0) and req.ride_id:
        occ_res = api_monitor_occupancy(
            ride_id=req.ride_id,
            occupancy_count=int(check.get("faces_detected") or 1),
            post_cancel=False,
            driver_id=req.driver_id,
            unrecognized_faces=int(check.get("unrecognized_faces") or 0),
            matched_passengers=int(check.get("matched_passengers") or 0),
            frame_b64=req.frame_b64,
        )
        if occ_res.get("alert"):
            await broadcast_event("sos:admin_alert", {"alert": sanitize_sos_row(occ_res["alert"])})
            await broadcast_event("autopilot:decisions", {"decisions": get_autopilot_decisions(35)})
            ev = sim_manager.push_timeline("sos", f"Occupancy Alert ({occ_res['alert_id']})", occ_res["message"])
            await broadcast_event("sim:timeline_event", ev)
        check["alert_id"] = occ_res.get("alert_id")

    if check.get("wrong_driver") and req.ride_id and ride:
        await broadcast_event(
            "safety:checkin_required",
            {
                "ride_id": ride["id"],
                "safety_score": 32,
                "deviation_meters": ride.get("deviation_meters", 0),
                "stopped_seconds": 0,
                "reasoning": f"In-Car Safety Camera Alert (10s confirmed): {check['note']} Are you safe?",
                "countdown_seconds": 10,
            },
        )
        await _create_and_broadcast_sos(
            SOSAlertRequest(
                ride_id=ride["id"],
                rider_name=ride["rider_name"],
                alert_type="WRONG_DRIVER_MID_RIDE",
                trigger_source=f"In-Car Camera 10s Confirmed Mismatch ({check.get('confidence_pct', 0)}%)",
                stealth=False,
                lat=ride["current_lat"],
                lng=ride["current_lng"],
                incar_frames_b64=[req.frame_b64],
            )
        )
    return check


@fastapi_app.post("/api/incar/occupancy")
async def api_incar_occupancy(req: Dict[str, Any]):
    """
    Explicit 2-minute In-Car Camera Occupancy & Anti-Poaching Check.
    Accepts either a live camera frame (`frame_b64`) or an explicit `occupancy_count` (for demo/sim).
    """
    ride_id = req.get("ride_id")
    driver_id = req.get("driver_id")
    post_cancel = bool(req.get("post_cancel", False))
    frame_b64 = req.get("frame_b64")
    occupancy_count = req.get("occupancy_count")
    unrecognized_faces = int(req.get("unrecognized_faces", 0))
    matched_passengers = None

    if frame_b64 and occupancy_count is None:
        check = await asyncio.to_thread(
            ai_engine.analyze_incar_frame_in_memory,
            frame_b64,
            driver_id or "drv_sunita",
            "Driver",
            1,
            None,
            post_cancel,
        )
        occupancy_count = int(check.get("faces_detected", 0))
        unrecognized_faces = int(check.get("unrecognized_faces", 0))
        matched_passengers = int(check.get("matched_passengers", 0))

    if occupancy_count is None:
        occupancy_count = 2 if post_cancel else 1

    res = api_monitor_occupancy(
        ride_id=ride_id,
        occupancy_count=int(occupancy_count),
        post_cancel=post_cancel,
        driver_id=driver_id,
        unrecognized_faces=unrecognized_faces,
        matched_passengers=matched_passengers,
        frame_b64=frame_b64,
    )
    if res.get("alert"):
        sanitized = sanitize_sos_row(res["alert"])
        res["alert"] = sanitized
        await broadcast_event("sos:admin_alert", {"alert": sanitized})
        await broadcast_event("autopilot:decisions", {"decisions": get_autopilot_decisions(35)})
        ev = sim_manager.push_timeline(
            "sos",
            f"{'Anti-Poaching SOS' if post_cancel else 'Occupancy SOS'} ({res['alert_id']})",
            res["message"],
        )
        await broadcast_event("sim:timeline_event", ev)
    return res


@fastapi_app.get("/api/incar/anti-poaching-watch")
async def api_get_anti_poaching_watches():
    return {"watches": list(_anti_poaching_watches.values())}


@fastapi_app.post("/api/incar/anti-poaching-watch/clear")
async def api_clear_anti_poaching_watch(req: Dict[str, Any]):
    drv_id = req.get("driver_id")
    if drv_id:
        _anti_poaching_watches.pop(drv_id, None)
    else:
        _anti_poaching_watches.clear()
    await broadcast_event("incar:anti_poaching_watch", {"watch": None})
    return {"ok": True}


@fastapi_app.get("/api/incar/post-ride-watch")
async def api_get_post_ride_watches():
    return {"watches": list(_post_ride_watches.values())}


@fastapi_app.post("/api/incar/post-ride-watch/clear")
async def api_clear_post_ride_watch(req: Dict[str, Any]):
    drv_id = req.get("driver_id")
    if drv_id:
        _post_ride_watches.pop(drv_id, None)
    else:
        _post_ride_watches.clear()
    await broadcast_event("incar:post_ride_watch", {"watch": None})
    return {"ok": True}


@fastapi_app.post("/api/incar/post-ride-watch/simulate-move")
async def api_simulate_post_ride_move(req: Dict[str, Any]):
    """Demo helper: simulates car moving >100m after ride finish with passenger still inside."""
    drv_id = req.get("driver_id") or "drv_sunita"
    dist_m = float(req.get("distance_m") or 135.0)
    person_count = int(req.get("person_count") or 2)
    watch = _post_ride_watches.get(drv_id)
    if not watch:
        watch = {
            "ride_id": req.get("ride_id") or f"DONE-{uuid.uuid4().hex[:5].upper()}",
            "driver_id": drv_id,
            "rider_name": "Priya Sharma",
            "plate_number": "BR 01 PW 4821",
            "drop_lat": 25.6093,
            "drop_lng": 85.1376,
            "distance_moved_m": dist_m,
            "threshold_m": POST_RIDE_ALERT_DIST_M,
            "last_person_count": person_count,
            "alerted": False,
            "active": True,
            "started_at": datetime.now().strftime("%H:%M:%S"),
        }
        _post_ride_watches[drv_id] = watch
    else:
        watch["distance_moved_m"] = dist_m
        watch["last_person_count"] = person_count

    alert_saved = None
    if dist_m > POST_RIDE_ALERT_DIST_M and person_count >= 2 and not watch.get("alerted"):
        watch["alerted"] = True
        alert_saved = await _create_and_broadcast_sos(
            SOSAlertRequest(
                ride_id=watch["ride_id"],
                rider_name=watch["rider_name"],
                alert_type="POST_RIDE_PASSENGER_STILL_IN_CAR",
                trigger_source=(
                    f"Post-Ride Alert: Passenger still in {watch['plate_number']} "
                    f"({person_count} people) & car moved {round(dist_m)}m (>100m) after ride finished!"
                ),
                stealth=False,
                lat=float(watch["drop_lat"]),
                lng=float(watch["drop_lng"]),
            )
        )
    await broadcast_event("incar:post_ride_watch", {"watch": watch})
    return {"ok": True, "watch": watch, "alert": alert_saved}


async def _create_and_broadcast_sos(req: SOSAlertRequest) -> Dict[str, Any]:
    alert_id = f"SOS-{uuid.uuid4().hex[:6].upper()}"
    now_dt = datetime.now()
    now_str = now_dt.strftime("%H:%M:%S")
    expires_str = (now_dt + timedelta(days=7)).strftime("%Y-%m-%d %H:%M:%S")

    driver_id = "drv_sunita"
    driver_name = "Unassigned"
    plate_number = "N/A"
    lat, lng = req.lat, req.lng
    speed_kmh = req.speed_kmh
    deviation_m = 0.0

    with db_cursor() as cur:
        if req.ride_id:
            cur.execute("SELECT * FROM rides WHERE id = ?;", (req.ride_id,))
            ride = row_to_dict(cur.fetchone())
            if ride:
                lat = ride["current_lat"] or lat
                lng = ride["current_lng"] or lng
                driver_id = ride["driver_id"]
                deviation_m = float(ride.get("deviation_meters") or 0.0)
                tel = ride.get("telemetry_json") or {}
                if isinstance(tel, dict):
                    speed_kmh = float(tel.get("speed_kmh") or speed_kmh)
                cur.execute("SELECT name, plate_number FROM drivers WHERE id = ?;", (driver_id,))
                drv = cur.fetchone()
                if drv:
                    driver_name = drv["name"]
                    plate_number = drv["plate_number"]

    # Gather 3-5 In-Car Cabin Burst Snapshots (from request, RAM volatile ring buffer, or simulated cabin HUD)
    incar_burst = list(req.incar_frames_b64 or [])
    if not incar_burst and req.ride_id and req.ride_id in _latest_incar_frames:
        incar_burst = list(_latest_incar_frames[req.ride_id])
    if not incar_burst:
        incar_burst = await asyncio.to_thread(
            generate_simulated_incar_burst,
            req.ride_id or alert_id,
            driver_name,
            plate_number,
            lat,
            lng,
            4,
        )

    triage = autopilot_triage_sos(
        alert_type=req.alert_type,
        stealth=req.stealth,
        deviation_m=deviation_m,
        speed_kmh=speed_kmh,
        transcript=req.transcript,
        incar_count=len(incar_burst),
        autopilot_mode=get_autopilot_mode(),
    )

    enc_rider_snap = encrypt_payload(req.snapshot_b64) if req.snapshot_b64 else None
    enc_incar_burst = encrypt_payload(incar_burst)

    ai_note = (
        f"[AI Triage: {triage['severity'].upper()}] "
        + ("STEALTH DISGUISED PANIC (Rider phone kept calm). " if req.stealth else "DIRECT PRIORITY SOS. ")
        + f"AES-256 encrypted {len(incar_burst)} in-car cabin burst frames (7-day auto-delete: {expires_str[:10]})."
    )

    with db_cursor() as cur:
        cur.execute(
            """
            INSERT INTO sos_alerts (
                id, ride_id, driver_id, rider_name, driver_name, plate_number,
                alert_type, trigger_source, stealth, lat, lng, speed_kmh,
                transcript, snapshot_b64, snapshot_enc, incar_snapshots_enc,
                ai_assessment, triage_severity, triage_summary, flagged_keep,
                expires_at, resolved, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 0, ?);
            """,
            (
                alert_id,
                req.ride_id,
                driver_id,
                req.rider_name,
                driver_name,
                plate_number,
                req.alert_type,
                req.trigger_source,
                1 if req.stealth else 0,
                lat,
                lng,
                speed_kmh,
                req.transcript,
                req.snapshot_b64,
                enc_rider_snap,
                enc_incar_burst,
                ai_note,
                triage["severity"],
                triage["summary"],
                expires_str,
                now_str,
            ),
        )
        cur.execute("SELECT * FROM sos_alerts WHERE id = ?;", (alert_id,))
        saved = sanitize_sos_row(row_to_dict(cur.fetchone()))

    append_audit_log(
        "safety_engine",
        "SOS_ENCRYPTED_BURST_STORED",
        alert_id,
        f"Type={req.alert_type} • Stealth={req.stealth} • {len(incar_burst)} In-Car frames AES-256 encrypted (Expires {expires_str[:10]}).",
    )
    ev = sim_manager.push_timeline("sos", f"{'Stealth SOS' if req.stealth else 'Priority SOS'} ({alert_id})", triage["summary"])

    await broadcast_event("sos:admin_alert", {"alert": saved})
    await broadcast_event("autopilot:decisions", {"decisions": get_autopilot_decisions(35)})
    await broadcast_event("sim:timeline_event", ev)
    return saved


@fastapi_app.post("/api/safety/sos")
async def api_trigger_sos(req: SOSAlertRequest):
    saved = await _create_and_broadcast_sos(req)
    return {"ok": True, "alert_id": saved["id"], "stealth": bool(saved["stealth"])}


@fastapi_app.get("/api/safety/sos/{alert_id}/snapshots")
async def api_view_encrypted_sos_snapshots(alert_id: str):
    """Decrypts AES-256 In-Car Cabin Burst + Rider Front Snapshot and writes an immutable audit log!"""
    with db_cursor() as cur:
        cur.execute("SELECT * FROM sos_alerts WHERE id = ?;", (alert_id,))
        al = row_to_dict(cur.fetchone())
        if not al:
            raise HTTPException(status_code=404, detail="SOS incident not found.")

    rider_snap = decrypt_payload(al.get("snapshot_enc")) or al.get("snapshot_b64")
    incar_burst = decrypt_payload(al.get("incar_snapshots_enc")) or []

    audit_entry = append_audit_log(
        "admin",
        "ADMIN_VIEWED_INCIDENT_SNAPSHOTS",
        alert_id,
        f"Decrypted {len(incar_burst)} in-car cabin frames + rider snapshot for incident review.",
    )
    await broadcast_event("audit:new", audit_entry)
    return {
        "ok": True,
        "alert_id": alert_id,
        "rider_snapshot_b64": rider_snap,
        "incar_burst_b64": incar_burst if isinstance(incar_burst, list) else [],
        "expires_at": al.get("expires_at"),
        "flagged_keep": bool(al.get("flagged_keep")),
    }


@fastapi_app.post("/api/safety/sos/{alert_id}/flag")
async def api_flag_sos_retention(alert_id: str):
    with db_cursor() as cur:
        cur.execute("SELECT flagged_keep FROM sos_alerts WHERE id = ?;", (alert_id,))
        row = cur.fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="SOS not found.")
        next_flag = 0 if row["flagged_keep"] else 1
        cur.execute("UPDATE sos_alerts SET flagged_keep = ? WHERE id = ?;", (next_flag, alert_id))
        cur.execute("SELECT * FROM sos_alerts ORDER BY created_at DESC LIMIT 20;")
        alerts = [sanitize_sos_row(r) for r in rows_to_list(cur.fetchall())]

    append_audit_log(
        "admin",
        "SOS_RETENTION_FLAG_TOGGLED",
        alert_id,
        "Flagged to preserve beyond 7-day auto-delete." if next_flag else "Restored standard 7-day auto-delete policy.",
    )
    await broadcast_event("sos:list_updated", {"sos_alerts": alerts})
    return {"ok": True, "flagged_keep": bool(next_flag), "sos_alerts": alerts}


@fastapi_app.post("/api/safety/sos/{alert_id}/resolve")
async def api_resolve_sos(alert_id: str):
    with db_cursor() as cur:
        cur.execute("UPDATE sos_alerts SET resolved = 1 WHERE id = ?;", (alert_id,))
        cur.execute("SELECT * FROM sos_alerts ORDER BY created_at DESC LIMIT 20;")
        alerts = [sanitize_sos_row(r) for r in rows_to_list(cur.fetchall())]
    append_audit_log("admin", "SOS_RESOLVED", alert_id, "Incident marked resolved by Admin.")
    await broadcast_event("sos:list_updated", {"sos_alerts": alerts})
    return {"ok": True, "sos_alerts": alerts}


@fastapi_app.post("/api/safety/checkin-ack")
async def api_checkin_ack(req: CheckinAckRequest):
    if req.safe:
        sim_manager.reset_checkin_flag()
        append_audit_log("rider", "SAFETY_CHECKIN_CONFIRMED_SAFE", req.ride_id, "Rider dismissed 10s AI anomaly check-in.")
        return {"ok": True, "status": "acknowledged_safe"}
    return {"ok": True, "status": "escalating"}


# ---------------------------------------------------------------------------
# LOCAL AI START/STOP, RETRAIN, CHAT & OFFLINE VOICE
# ---------------------------------------------------------------------------
@fastapi_app.get("/api/ai/status")
async def api_ai_status():
    return await ai_engine.get_status()


@fastapi_app.post("/api/ai/start")
async def api_ai_start(req: AIStartRequest):
    status = await ai_engine.start_engine(requested_model=req.model)
    append_audit_log("admin", "LOCAL_AI_STARTED", status.get("active_model", "Edge"), "Started Local AI Stack (<4.5GB RTX 3050 profile).")
    await broadcast_event("ai:status", status)
    await broadcast_event("ai:logs_refresh", {"logs": get_recent_ai_logs(35)})
    return status


@fastapi_app.post("/api/ai/stop")
async def api_ai_stop():
    status = await ai_engine.stop_engine()
    append_audit_log("admin", "LOCAL_AI_STOPPED", "STANDBY", "Paused Local AI Engine.")
    await broadcast_event("ai:status", status)
    return status


@fastapi_app.post("/api/ai/retrain")
async def api_ai_retrain():
    report = await ai_engine.retrain_compatible_models_live()
    status = await ai_engine.get_status()
    append_audit_log("admin", "LOCAL_NEURAL_RETRAINED", "SafePulse_MLP", "Retrained Telemetry, Distress NLP & Liveness MLP models locally.")
    await broadcast_event("ai:status", status)
    await broadcast_event("ai:logs_refresh", {"logs": get_recent_ai_logs(35)})
    return {"ok": True, "training_report": report, "ai_status": status}


@fastapi_app.get("/api/chatbot/models")
async def api_chatbot_models():
    """Lists locally installed Ollama models for the /chatbot test playground."""
    try:
        async with httpx.AsyncClient(timeout=3.0) as client:
            r = await client.get("http://127.0.0.1:11434/api/tags")
            if r.status_code == 200:
                models = [m.get("name") for m in (r.json().get("models") or []) if m.get("name")]
                return {"online": True, "models": models}
    except Exception:
        pass
    return {"online": False, "models": ["weeo-qwen3:4b", "qwen3:4b"]}


def _ensure_chat_memory_table() -> None:
    with db_cursor() as cur:
        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS chat_memory (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                session_id TEXT NOT NULL,
                role TEXT NOT NULL,
                content TEXT NOT NULL,
                model TEXT,
                latency_ms REAL,
                valid_json INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL
            );
            """
        )


@fastapi_app.get("/api/chatbot/history")
async def api_chatbot_history(session_id: str = "default"):
    """Loads persisted chat memory for the given session_id."""
    _ensure_chat_memory_table()
    sid = (session_id or "default").strip()[:80]
    with db_cursor() as cur:
        cur.execute(
            "SELECT id, role, content, model, latency_ms, valid_json, created_at FROM chat_memory WHERE session_id = ? ORDER BY id ASC LIMIT 100;",
            (sid,),
        )
        rows = rows_to_list(cur.fetchall())
    for r in rows:
        r["valid_json"] = bool(r.get("valid_json"))
    return {"ok": True, "session_id": sid, "messages": rows}


@fastapi_app.delete("/api/chatbot/history")
async def api_chatbot_clear_history(session_id: str = "default"):
    """Clears persisted chat memory for the given session_id."""
    _ensure_chat_memory_table()
    sid = (session_id or "default").strip()[:80]
    with db_cursor() as cur:
        cur.execute("DELETE FROM chat_memory WHERE session_id = ?;", (sid,))
    return {"ok": True, "session_id": sid}


@fastapi_app.post("/api/chatbot/test")
async def api_chatbot_test(req: Dict[str, Any]):
    """
    Dedicated interactive chatbot test endpoint wired straight to local Ollama (weeo-qwen3:4b).
    Supports persistent SQLite chat memory (session_id), JSON mode, latency measurement, and fallback.
    """
    import time as _t

    _ensure_chat_memory_table()
    model = str(req.get("model") or "weeo-qwen3:4b").strip()
    json_mode = bool(req.get("json_mode", False))
    session_id = str(req.get("session_id") or "default").strip()[:80]
    user_msg = str(req.get("message") or "").strip()
    incoming_msgs = req.get("messages") or []

    if not user_msg and incoming_msgs:
        user_msg = str(incoming_msgs[-1].get("content") or "").strip()
    if not user_msg:
        raise HTTPException(status_code=400, detail="message or messages is required.")

    # Load prior persistent turns from SQLite (up to 24 messages of memory)
    with db_cursor() as cur:
        cur.execute(
            "SELECT role, content FROM chat_memory WHERE session_id = ? ORDER BY id DESC LIMIT 24;",
            (session_id,),
        )
        db_hist = list(reversed(rows_to_list(cur.fetchall())))

    messages = db_hist + [{"role": "user", "content": user_msg}]

    payload: Dict[str, Any] = {
        "model": model,
        "messages": messages[-24:],
        "stream": False,
        "think": False,
        "options": {"temperature": 0.1 if json_mode else 0.25, "num_predict": 320},
    }
    if json_mode:
        payload["format"] = "json"
    if not json_mode:
        # Enforce clean direct output (prevents Qwen3 chain-of-thought leakage & never asks for rider PIN)
        safety_guard = {
            "role": "system",
            "content": (
                "Output ONLY the final helpful answer inside JSON {\"answer\":\"...\"}. "
                "Use the conversation memory to remember facts the user told you (like their name, city, ride, or preference). "
                "Be concise and warm. NEVER ask a rider to share their Ride PIN or OTP. "
                "If someone asks a rider to cancel off-app ('ride cancel karne bol rahe hain'), warn them NOT to cancel, "
                "explain the 2-minute Women-Shield anti-poaching camera guard, and remind them of Stealth SOS (3 taps on ETA shield) or 112."
            ),
        }
        payload["messages"] = [safety_guard] + messages[-24:]
        payload["format"] = {
            "type": "object",
            "properties": {"answer": {"type": "string"}},
            "required": ["answer"],
        }
        payload["options"]["num_predict"] = 220

    import re as _re

    t0 = _t.perf_counter()
    now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    try:
        async with httpx.AsyncClient(timeout=60.0) as client:
            resp = await client.post("http://127.0.0.1:11434/api/chat", json=payload)
            dt_ms = round((_t.perf_counter() - t0) * 1000.0, 1)
            if resp.status_code == 200:
                data = resp.json()
                raw_reply = ((data.get("message") or {}).get("content") or "").strip()
                # Strip any <think>...</think> tags if emitted
                raw_reply = _re.sub(r"<think>.*?</think>", "", raw_reply, flags=_re.S).strip()

                if json_mode:
                    reply = raw_reply
                    valid_json = False
                    if reply:
                        try:
                            json.loads(reply)
                            valid_json = True
                        except Exception:
                            valid_json = False
                else:
                    # Extract clean plain-text answer from structured wrapper
                    reply = raw_reply
                    try:
                        parsed = json.loads(raw_reply)
                        if isinstance(parsed, dict) and isinstance(parsed.get("answer"), str):
                            reply = parsed["answer"].strip()
                    except Exception:
                        pass
                    # Strip stray markdown asterisks/backticks for crisp chat bubble display
                    reply = _re.sub(r"\*\*(.*?)\*\*", r"\1", reply)
                    reply = reply.replace("`", "").strip()
                    valid_json = False

                final_reply = reply or "How can I help you with WeeO RIDE V2?"
                with db_cursor() as cur:
                    cur.execute(
                        "INSERT INTO chat_memory (session_id, role, content, model, latency_ms, valid_json, created_at) VALUES (?, 'user', ?, ?, NULL, 0, ?);",
                        (session_id, user_msg, model, now_str),
                    )
                    cur.execute(
                        "INSERT INTO chat_memory (session_id, role, content, model, latency_ms, valid_json, created_at) VALUES (?, 'assistant', ?, ?, ?, ?, ?);",
                        (session_id, final_reply, model, dt_ms, 1 if valid_json else 0, now_str),
                    )

                return {
                    "ok": True,
                    "reply": final_reply,
                    "model": model,
                    "source": "ollama_local",
                    "latency_ms": dt_ms,
                    "valid_json": valid_json,
                    "memory_turns": len(messages) + 1,
                }
    except Exception:
        pass

    # Fallback to built-in rule/ML safety assistant if Ollama is offline
    last_text = user_msg
    settings = get_settings_dict()
    secret_phrase = settings.get("stealth_code_phrase", "can we stop at the medical store")
    fb = await ai_engine.analyze_message_or_voice(text=last_text, secret_code_phrase=secret_phrase)
    fb_reply = fb.get("reply") or "Local Ollama is offline. Rule-based safety fallback active."
    fb_ms = round((_t.perf_counter() - t0) * 1000.0, 1)
    with db_cursor() as cur:
        cur.execute(
            "INSERT INTO chat_memory (session_id, role, content, model, latency_ms, valid_json, created_at) VALUES (?, 'user', ?, 'rule-fallback', NULL, 0, ?);",
            (session_id, user_msg, now_str),
        )
        cur.execute(
            "INSERT INTO chat_memory (session_id, role, content, model, latency_ms, valid_json, created_at) VALUES (?, 'assistant', ?, 'rule-fallback', ?, 0, ?);",
            (session_id, fb_reply, fb_ms, now_str),
        )
    return {
        "ok": True,
        "reply": fb_reply,
        "model": "rule-fallback",
        "source": "fallback",
        "latency_ms": fb_ms,
        "valid_json": False,
        "memory_turns": len(messages) + 1,
    }


@fastapi_app.post("/api/ai/chat")
async def api_ai_chat(req: AIChatRequest):
    settings = get_settings_dict()
    secret_phrase = settings.get("stealth_code_phrase", "can we stop at the medical store")
    result = await ai_engine.analyze_message_or_voice(
        text=req.message, secret_code_phrase=secret_phrase, fare_context=req.fare_context
    )
    if result["stealth_sos_triggered"]:
        await _create_and_broadcast_sos(
            SOSAlertRequest(
                ride_id=req.ride_id,
                alert_type="STEALTH_CODE_WORD_SOS",
                trigger_source=f"Voice/Chat Code Phrase ({result['trigger_reason']})",
                stealth=True,
                lat=req.lat,
                lng=req.lng,
                transcript=req.message,
                snapshot_b64=req.snapshot_b64,
            )
        )
    await broadcast_event("ai:logs_refresh", {"logs": get_recent_ai_logs(35)})
    return result


@fastapi_app.post("/api/ai/voice-offline")
async def api_ai_voice_offline(req: OfflineVoiceRequest):
    stt = await asyncio.to_thread(ai_engine.transcribe_offline_wav, req.wav_b64)
    transcript = (stt.get("transcript") or "").strip()
    if not transcript:
        return {
            "ok": False,
            "transcript": "",
            "reply": "Could not hear clear speech—hold mic closer and speak naturally (Offline Vosk STT active).",
            "stealth_sos_triggered": False,
        }
    settings = get_settings_dict()
    secret_phrase = settings.get("stealth_code_phrase", "can we stop at the medical store")
    result = await ai_engine.analyze_message_or_voice(
        text=transcript, secret_code_phrase=secret_phrase, fare_context=req.fare_context
    )
    if result["stealth_sos_triggered"]:
        await _create_and_broadcast_sos(
            SOSAlertRequest(
                ride_id=req.ride_id,
                alert_type="OFFLINE_VOICE_STEALTH_SOS",
                trigger_source=f"Offline Vosk Voice + Neural MLP ({result['trigger_reason']})",
                stealth=True,
                lat=req.lat,
                lng=req.lng,
                transcript=transcript,
                snapshot_b64=req.snapshot_b64,
            )
        )
    return {"ok": True, "transcript": transcript, **result}


# ---------------------------------------------------------------------------
# AI OPERATIONS AUTOPILOT & SECURITY AUDIT ENDPOINTS
# ---------------------------------------------------------------------------
@fastapi_app.post("/api/autopilot/config")
async def api_autopilot_config(req: AutopilotConfigRequest):
    with db_cursor() as cur:
        if req.enabled is not None:
            cur.execute("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('autopilot_enabled', ?);", ("true" if req.enabled else "false",))
        if req.mode in ("Manual", "Assisted", "Full Auto"):
            cur.execute("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('autopilot_mode', ?);", (req.mode,))
    s = get_settings_dict()
    payload = {
        "autopilot_enabled": s.get("autopilot_enabled", "true") == "true",
        "autopilot_mode": s.get("autopilot_mode", "Full Auto"),
    }
    record_autopilot_decision(
        "config",
        payload["autopilot_mode"],
        f"Autopilot Mode → {payload['autopilot_mode']}",
        f"Autopilot enabled={payload['autopilot_enabled']}.",
        "Updated autonomous dispatch, triage & verification policy.",
    )
    await broadcast_event("autopilot:config", payload)
    await broadcast_event("autopilot:decisions", {"decisions": get_autopilot_decisions(35)})
    return payload


@fastapi_app.post("/api/autopilot/decision/{decision_id}/override")
async def api_override_autopilot_decision(decision_id: int):
    with db_cursor() as cur:
        cur.execute("UPDATE autopilot_decisions SET status = 'admin_overridden' WHERE id = ?;", (decision_id,))
    append_audit_log("admin", "AUTOPILOT_DECISION_OVERRIDDEN", str(decision_id), "Admin manually overrode Autopilot action.")
    decisions = get_autopilot_decisions(35)
    await broadcast_event("autopilot:decisions", {"decisions": decisions})
    return {"ok": True, "decisions": decisions}


@fastapi_app.get("/api/autopilot/report")
async def api_autopilot_daily_report():
    return await generate_daily_executive_report()


@fastapi_app.post("/api/autopilot/fraud-scan")
async def api_run_fraud_scan():
    findings = autopilot_fraud_scan(get_autopilot_mode())
    await broadcast_event("autopilot:decisions", {"decisions": get_autopilot_decisions(35)})
    return {"ok": True, "findings": findings}


@fastapi_app.post("/api/autopilot/support-draft")
async def api_draft_support_reply(req: SupportDraftRequest):
    q = req.query.lower()
    if "lost" in q or "left" in q or "bag" in q or "phone" in q:
        draft = "We have locked your recent trip record and pinged your verified chauffeur directly to secure your item. Reply 'CONNECT' to open a masked call."
    elif "refund" in q or "overcharge" in q or "payment" in q:
        draft = "WeeO enforces our Zero-Surge Open Formula. We audited your trip telemetry and credited an instant refund to your WeeO Wallet."
    else:
        draft = "SafePulse AI Support here—your trip is protected by 100% local edge safety monitoring and ₹0 dynamic surge pricing."

    if ai_engine.started and ai_engine.ollama_connected and ai_engine.active_ollama_model:
        llm = await ai_engine._query_ollama(
            f"Draft a polite 2-sentence customer support reply from WeeO RIDE Admin for {req.sender_role} message: '{req.query}'",
            max_tokens=75,
        )
        if llm:
            draft = llm
    return {"ok": True, "draft_reply": draft}


@fastapi_app.get("/api/security/audit-verify")
async def api_verify_audit_chain():
    return verify_audit_chain_integrity()


# ---------------------------------------------------------------------------
# ADMIN SIMULATION LAB ("SIMULATE EVERYTHING" — NO PHONE NEEDED!)
# ---------------------------------------------------------------------------
async def _ensure_active_sim_ride() -> Dict[str, Any]:
    with db_cursor() as cur:
        cur.execute("SELECT * FROM rides WHERE status NOT IN ('completed', 'cancelled') ORDER BY created_at DESC LIMIT 1;")
        existing = row_to_dict(cur.fetchone())
    if existing:
        enriched = enrich_ride(existing)
        if sim_manager.active_ride_id != existing["id"]:
            sim_manager.load_ride(enriched)
        return enriched

    anchor_lat = sim_manager.fleet_anchor_lat
    anchor_lng = sim_manager.fleet_anchor_lng
    booked = await api_book_ride(
        BookRideRequest(
            rider_name="Priya Sharma (Virtual)",
            pickup_name="Central Metro Plaza",
            pickup_lat=anchor_lat,
            pickup_lng=anchor_lng,
            drop_name="South Enclave Hub",
            drop_lat=round(anchor_lat - 0.032, 6),
            drop_lng=round(anchor_lng + 0.018, 6),
            vehicle_type="Women-Only",
            women_only=True,
            skip_face_check=True,
        )
    )
    return booked["ride"]


@fastapi_app.post("/api/sim/fleet/spawn")
async def api_sim_spawn_fleet(req: FleetSpawnRequest):
    female_names = ["Deepika Verma", "Pooja Iyer", "Neha Rawat", "Shalini Roy", "Kiran Bedi", "Nandini Rao"]
    male_names = ["Arjun Mehta", "Suresh Yadav", "Rohan Das", "Manoj Tiwari"]
    models_map = {
        "Auto": "Bajaj RE EV Rickshaw",
        "Bike": "Ola S1 Pro EV",
        "Mini": "Tata Tiago EV",
        "Sedan": "Hyundai Verna SX",
        "SUV": "MG ZS EV Exclusive",
    }
    vtype = "Mini" if req.vehicle_type == "Women-Only" else req.vehicle_type
    anchor_lat, anchor_lng = sim_manager.fleet_anchor_lat, sim_manager.fleet_anchor_lng

    with db_cursor() as cur:
        for _ in range(max(1, min(15, req.count))):
            did = f"vdrv_{uuid.uuid4().hex[:6]}"
            name = random.choice(female_names if req.verified_female else male_names)
            plate = f"DL {random.randint(1,12):02d} EV {random.randint(1000,9999)}"
            lat = round(anchor_lat + random.uniform(-0.012, 0.012), 6)
            lng = round(anchor_lng + random.uniform(-0.012, 0.012), 6)
            cur.execute(
                """
                INSERT INTO drivers (
                    id, name, gender, verified_female, vehicle_type, vehicle_model,
                    plate_number, rating, trips_count, phone, avatar_color,
                    lat, lng, heading, is_online, languages, badge_note,
                    face_registered, trust_score, battery_pct, speed_kmh,
                    doc_status, anpr_verified, camera_policy_accepted,
                    route_compliance_pct, complaints_count, is_virtual
                ) VALUES (?, ?, ?, ?, ?, ?, ?, 4.92, 310, '+91 98000 00000', '#000000', ?, ?, ?, 1, 'Hindi, English', 'Virtual Sim Fleet Unit', 1, 95, ?, ?, 'verified', 1, 1, 99.1, 0, 1);
                """,
                (
                    did,
                    name,
                    "female" if req.verified_female else "male",
                    1 if req.verified_female else 0,
                    vtype,
                    models_map.get(vtype, "Tata Tiago EV"),
                    plate,
                    lat,
                    lng,
                    round(random.uniform(0, 359), 1),
                    req.battery_pct,
                    req.speed_kmh,
                ),
            )
        cur.execute("SELECT * FROM drivers ORDER BY verified_female DESC, trust_score DESC;")
        drivers = rows_to_list(cur.fetchall())
        for d in drivers:
            d.pop("embedding_json", None)

    ev = sim_manager.push_timeline("fleet", f"Spawned {req.count} Virtual {vtype} Unit(s)", f"Female Verified={req.verified_female} • Battery={req.battery_pct}%")
    await broadcast_event("fleet:update", {"drivers": drivers})
    await broadcast_event("sim:timeline_event", ev)
    return {"ok": True, "drivers": drivers}


@fastapi_app.post("/api/sim/fleet/remove")
async def api_sim_remove_fleet(req: FleetRemoveRequest):
    with db_cursor() as cur:
        cur.execute("SELECT id FROM drivers WHERE is_virtual = 1 LIMIT ?;", (max(1, req.count),))
        ids = [r["id"] for r in cur.fetchall()]
        for i in ids:
            cur.execute("DELETE FROM drivers WHERE id = ?;", (i,))
        cur.execute("SELECT * FROM drivers ORDER BY verified_female DESC, trust_score DESC;")
        drivers = rows_to_list(cur.fetchall())
        for d in drivers:
            d.pop("embedding_json", None)

    ev = sim_manager.push_timeline("fleet", f"Removed {len(ids)} Virtual Cab(s)", "Fleet scaled down.")
    await broadcast_event("fleet:update", {"drivers": drivers})
    await broadcast_event("sim:timeline_event", ev)
    return {"ok": True, "removed": len(ids), "drivers": drivers}


@fastapi_app.post("/api/sim/virtual-rider")
async def api_sim_virtual_rider():
    names = ["Neha Kapoor (Virtual)", "Zoya Khan (Virtual)", "Aarti Nair (Virtual)", "Simran Kaur (Virtual)"]
    rname = random.choice(names)
    alat, alng = sim_manager.fleet_anchor_lat, sim_manager.fleet_anchor_lng
    res = await api_book_ride(
        BookRideRequest(
            rider_name=rname,
            pickup_name=f"{rname.split()[0]}'s Live Pickup",
            pickup_lat=round(alat + random.uniform(-0.005, 0.005), 6),
            pickup_lng=round(alng + random.uniform(-0.005, 0.005), 6),
            drop_name="Tech Park Gate 2",
            drop_lat=round(alat - 0.026, 6),
            drop_lng=round(alng + 0.022, 6),
            vehicle_type=random.choice(["Auto", "Bike", "Mini", "Sedan", "Women-Only"]),
            women_only=True,
            skip_face_check=True,
        )
    )
    ride = res["ride"]
    with db_cursor() as cur:
        cur.execute(
            "UPDATE rides SET pin_verified = 1, face_verified = 1, passengers_verified = 1, rider_verified_driver = 1, face_confidence = 97.9, face_verified_name = ?, status = 'in_progress', lifecycle_stage = 'trip_start' WHERE id = ?;",
            (ride["driver"]["name"], ride["id"]),
        )
        cur.execute("SELECT * FROM rides WHERE id = ?;", (ride["id"],))
        updated = enrich_ride(row_to_dict(cur.fetchone()))
    sim_manager.start_trip_phase()
    ev = sim_manager.push_timeline("rider", f"Virtual Rider {rname} Active", f"Auto-verified PIN {ride['ride_pin']} & Face • Gliding on map.")
    await broadcast_event("ride:updated", {"ride": updated})
    await broadcast_event("sim:state", sim_manager.get_sim_state())
    await broadcast_event("sim:timeline_event", ev)
    return {"ok": True, "ride": updated}


@fastapi_app.post("/api/sim/lifecycle")
async def api_sim_lifecycle_step(req: LifecycleStageRequest):
    stage = req.stage
    if stage in ("request", "driver_assigned"):
        ride = await _ensure_active_sim_ride()
        ev = sim_manager.push_timeline("lifecycle", f"Stage → {stage.upper()}", f"Ride {ride['id']} assigned to {ride['driver']['name']}.")
        await broadcast_event("sim:timeline_event", ev)
        return {"ok": True, "ride": ride}

    ride = await _ensure_active_sim_ride()
    rid = ride["id"]

    if stage == "driver_arriving":
        with db_cursor() as cur:
            cur.execute("UPDATE rides SET lifecycle_stage = 'driver_arriving', status = 'arriving' WHERE id = ?;", (rid,))
            cur.execute("SELECT * FROM rides WHERE id = ?;", (rid,))
            ride = enrich_ride(row_to_dict(cur.fetchone()))
    elif stage == "pin_verify":
        with db_cursor() as cur:
            cur.execute(
                "UPDATE rides SET pin_verified = 1, face_verified = 1, face_confidence = 98.2, face_verified_name = ?, lifecycle_stage = 'pin_verified', status = 'verified_ready' WHERE id = ?;",
                (ride["driver"]["name"], rid),
            )
            cur.execute("SELECT * FROM rides WHERE id = ?;", (rid,))
            ride = enrich_ride(row_to_dict(cur.fetchone()))
    elif stage == "trip_start":
        with db_cursor() as cur:
            cur.execute(
                "UPDATE rides SET pin_verified = 1, face_verified = 1, face_confidence = 98.2, lifecycle_stage = 'trip_start', status = 'in_progress' WHERE id = ?;",
                (rid,),
            )
            cur.execute("SELECT * FROM rides WHERE id = ?;", (rid,))
            ride = enrich_ride(row_to_dict(cur.fetchone()))
        sim_manager.set_moving(True)
    elif stage == "trip_end":
        await api_complete_ride(rid)
        ev = sim_manager.push_timeline("lifecycle", "Stage → TRIP_END", f"Ride {rid} arrived safely.")
        await broadcast_event("sim:timeline_event", ev)
        return {"ok": True}
    elif stage == "payment":
        await api_sim_payment(SimPaymentRequest(method="UPI", outcome="success", amount_inr=ride["fare_inr"], ride_id=rid))
    elif stage == "rating":
        await api_rate_ride(rid, RideRatingRequest(rating=5, tip_inr=25.0))

    ev = sim_manager.push_timeline("lifecycle", f"Lifecycle → {stage.upper()}", f"Ride {rid} advanced.")
    await broadcast_event("ride:updated", {"ride": ride})
    await broadcast_event("sim:state", sim_manager.get_sim_state())
    await broadcast_event("sim:timeline_event", ev)
    return {"ok": True, "ride": ride}


@fastapi_app.post("/api/sim/event")
async def api_sim_trigger_event(req: SimEventRequest):
    ev_type = req.event_type
    ride = await _ensure_active_sim_ride()
    rid = ride["id"]

    if ev_type == "route_deviation":
        sim_manager.unscheduled_stop = False
        sim_manager.gps_loss_active = False
        sim_manager.set_deviation(True)
        detail = "Cab forced >185m off the primary corridor."
    elif ev_type == "unscheduled_stop":
        sim_manager.moving = True
        sim_manager.unscheduled_stop = True
        sim_manager.stopped_seconds = 18.0
        sim_manager.checkin_sent_for_incident = False
        detail = "Cab halted unscheduled >18s mid-corridor."
    elif ev_type == "speeding":
        sim_manager.moving = True
        sim_manager.forced_speed_kmh = 98.0
        detail = "Simulated dangerous urban overspeeding (98 km/h)."
    elif ev_type == "harsh_braking":
        sim_manager.forced_speed_kmh = 12.0
        await broadcast_event(
            "safety:checkin_required",
            {
                "ride_id": rid,
                "safety_score": 58,
                "deviation_meters": ride.get("deviation_meters", 0),
                "stopped_seconds": 0,
                "reasoning": "IMU Telemetry: Harsh braking (-8.4 m/s²) detected! Checking passenger safety.",
                "countdown_seconds": 10,
            },
        )
        detail = "Harsh braking (-8.4 m/s²) IMU spike triggered 10s check-in."
    elif ev_type == "gps_loss":
        sim_manager.gps_loss_active = not sim_manager.gps_loss_active
        detail = f"GPS telemetry loss {'ENGAGED' if sim_manager.gps_loss_active else 'RESTORED'}."
    elif ev_type == "phone_offline":
        await api_toggle_offline_mode(OfflineModeRequest(offline_mode=True))
        detail = "Simulated cellular blackout → Switched to 100% Local Offline Edge Mode."
    elif ev_type == "wrong_driver_face":
        await broadcast_event(
            "safety:checkin_required",
            {
                "ride_id": rid,
                "safety_score": 28,
                "deviation_meters": ride.get("deviation_meters", 0),
                "stopped_seconds": 0,
                "reasoning": "CRITICAL: In-Car Safety Camera detected an UNREGISTERED face in the driver seat mid-ride!",
                "countdown_seconds": 10,
            },
        )
        await _create_and_broadcast_sos(
            SOSAlertRequest(
                ride_id=rid,
                rider_name=ride["rider_name"],
                alert_type="WRONG_DRIVER_MID_RIDE",
                trigger_source="In-Car Safety Camera Mid-Ride Identity Mismatch (22.4% similarity)",
                stealth=False,
                lat=ride["current_lat"],
                lng=ride["current_lng"],
            )
        )
        detail = "In-Car Camera flagged wrong driver mid-ride + captured cabin burst!"
    elif ev_type == "stealth_sos":
        await _create_and_broadcast_sos(
            SOSAlertRequest(
                ride_id=rid,
                rider_name=ride["rider_name"],
                alert_type="STEALTH_PANIC_SOS",
                trigger_source="Simulated Stealth 3-Tap Trigger (Phone Kept Calm)",
                stealth=True,
                lat=ride["current_lat"],
                lng=ride["current_lng"],
            )
        )
        detail = "Disguised Stealth SOS + 4 encrypted in-car snapshots pushed to Admin."
    elif ev_type == "normal_sos":
        await _create_and_broadcast_sos(
            SOSAlertRequest(
                ride_id=rid,
                rider_name=ride["rider_name"],
                alert_type="EMERGENCY_SOS",
                trigger_source="One-Tap Priority Red SOS",
                stealth=False,
                lat=ride["current_lat"],
                lng=ride["current_lng"],
            )
        )
        detail = "Priority Emergency SOS + encrypted cabin burst dispatched."
    elif ev_type == "code_phrase":
        await api_ai_chat(
            AIChatRequest(
                message="Can we stop at the medical store?",
                ride_id=rid,
                lat=ride["current_lat"],
                lng=ride["current_lng"],
            )
        )
        detail = "Voice secret code-phrase detected → Silent Stealth SOS + cabin burst."
    elif ev_type == "fake_driver_attempt":
        await api_scan_driver_document(
            DocumentScanRequest(
                driver_id=ride["driver_id"],
                doc_type="driving_licence",
                generate_sample=True,
                sample_mismatch=True,
            )
        )
        detail = "Fake driver DL name mismatch caught by local PaddleOCR & blocked!"
    elif ev_type == "expired_doc":
        await api_scan_driver_document(
            DocumentScanRequest(
                driver_id=ride["driver_id"],
                doc_type="driving_licence",
                generate_sample=True,
                sample_expired=True,
            )
        )
        detail = "Expired Driving Licence caught by local PaddleOCR & routed to review queue!"
    else:
        sim_manager.forced_speed_kmh = None
        sim_manager.unscheduled_stop = False
        sim_manager.gps_loss_active = False
        sim_manager.set_deviation(False)
        detail = "Cleared active anomalies; restored normal corridor telemetry."

    ev = sim_manager.push_timeline("safety", f"Event: {ev_type.upper()}", detail)
    await broadcast_event("sim:state", sim_manager.get_sim_state())
    await broadcast_event("sim:timeline_event", ev)
    return {"ok": True, "detail": detail, "sim_state": sim_manager.get_sim_state()}


@fastapi_app.post("/api/sim/environment")
async def api_sim_environment(req: SimEnvironmentRequest):
    with db_cursor() as cur:
        if req.is_night is not None:
            clock_str = "11:30 PM" if req.is_night else "06:45 PM"
            cur.execute("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('is_night_mode', ?);", ("true" if req.is_night else "false",))
            cur.execute("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('simulated_clock', ?);", (clock_str,))
        if req.traffic is not None:
            cur.execute("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('env_traffic', ?);", ("true" if req.traffic else "false",))
        if req.rain is not None:
            cur.execute("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('env_rain', ?);", ("true" if req.rain else "false",))
        if req.poor_internet is not None:
            cur.execute("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('env_poor_internet', ?);", ("true" if req.poor_internet else "false",))
            ai_engine.offline_mode = req.poor_internet
            cur.execute("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('offline_mode', ?);", ("true" if req.poor_internet else "false",))
        if req.demand_spike is not None:
            cur.execute("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('env_demand_spike', ?);", ("true" if req.demand_spike else "false",))

        cur.execute("SELECT * FROM vehicle_rates ORDER BY sort_order ASC;")
        rates = rows_to_list(cur.fetchall())

    s = get_settings_dict()
    night = s.get("is_night_mode", "false") == "true"
    spike = s.get("env_demand_spike", "false") == "true"
    fares = calculate_all_fares(rates, 5.4, 15.0, is_night=night)
    if spike:
        for f in fares:
            agg = round((f["base_fare"] + f["distance_cost"] + f["duration_cost"]) * 2.85)
            f["comparison"]["aggregator_surge_multiplier"] = 2.85
            f["comparison"]["aggregator_estimated_fare"] = agg
            f["comparison"]["rider_saves_inr"] = max(0, agg - f["total_fare"])

    ev = sim_manager.push_timeline(
        "env",
        "Environment Updated",
        f"Night={night} • Traffic={s.get('env_traffic')} • Rain={s.get('env_rain')} • DemandSpike={spike} (WeeO Surge: ₹0!)",
    )
    await broadcast_event("env:updated", {"settings": s, "default_fares": fares})
    await broadcast_event("env:night_mode", {"is_night_mode": night, "simulated_clock": s.get("simulated_clock", "06:45 PM"), "default_fares": fares})
    await broadcast_event("sim:timeline_event", ev)
    return {"ok": True, "settings": s, "default_fares": fares}


@fastapi_app.post("/api/sim/payment")
async def api_sim_payment(req: SimPaymentRequest):
    pay_id = f"PAY-{uuid.uuid4().hex[:6].upper()}"
    now_str = datetime.now().strftime("%H:%M:%S")
    s = get_settings_dict()
    wallet = float(s.get("rider_wallet_inr", "850") or 850.0)

    note = f"{req.method} payment {req.outcome}"
    if req.outcome == "topup":
        wallet += req.amount_inr
        note = f"Wallet topped up +₹{int(req.amount_inr)} (Balance ₹{int(wallet)})"
    elif req.outcome == "refund":
        wallet += req.amount_inr
        note = f"Instant Fair-Price Refund +₹{int(req.amount_inr)} to Wallet"
    elif req.method == "Wallet" and req.outcome == "success":
        wallet = max(0.0, wallet - req.amount_inr)

    with db_cursor() as cur:
        cur.execute("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('rider_wallet_inr', ?);", (str(round(wallet, 2)),))
        cur.execute(
            "INSERT INTO payments (id, ride_id, payer_name, method, amount_inr, status, note, created_at) VALUES (?, ?, 'Priya Sharma', ?, ?, ?, ?, ?);",
            (pay_id, req.ride_id, req.method, req.amount_inr, req.outcome, note, now_str),
        )
        cur.execute("SELECT * FROM payments ORDER BY created_at DESC LIMIT 20;")
        payments = rows_to_list(cur.fetchall())

    ev = sim_manager.push_timeline("payment", f"Payment {req.method} → {req.outcome.upper()}", note)
    await broadcast_event("payments:updated", {"payments": payments, "rider_wallet_inr": wallet})
    await broadcast_event("sim:timeline_event", ev)
    return {"ok": True, "payments": payments, "rider_wallet_inr": wallet}


@fastapi_app.post("/api/sim/clock")
async def api_sim_clock(req: SimClockRequest):
    if req.speed_multiplier in (1, 5, 20):
        sim_manager.speed_multiplier = req.speed_multiplier
        with db_cursor() as cur:
            cur.execute("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('sim_speed_multiplier', ?);", (str(req.speed_multiplier),))
    if req.playing is not None:
        await _ensure_active_sim_ride()
        sim_manager.set_moving(req.playing)
    ev = sim_manager.push_timeline(
        "clock",
        f"Clock {'PLAYING' if sim_manager.moving else 'PAUSED'} @ {sim_manager.speed_multiplier}×",
        "Simulation time multiplier updated.",
    )
    await broadcast_event("sim:state", sim_manager.get_sim_state())
    await broadcast_event("sim:timeline_event", ev)
    return sim_manager.get_sim_state()


async def _execute_scenario_steps_bg(name: str, steps: List[str]) -> None:
    sim_manager.push_timeline("scenario", f"Running Scenario: {name}", f"{len(steps)} automated stages")
    await broadcast_event("sim:state", sim_manager.get_sim_state())
    for step in steps:
        if step == "night_on":
            await api_sim_environment(SimEnvironmentRequest(is_night=True))
        elif step == "demand_spike":
            await api_sim_environment(SimEnvironmentRequest(demand_spike=True, rain=True))
        elif step == "offline_on":
            await api_toggle_offline_mode(OfflineModeRequest(offline_mode=True))
        elif step == "spawn_ride":
            await _ensure_active_sim_ride()
        elif step == "pin_verify":
            await api_sim_lifecycle_step(LifecycleStageRequest(stage="pin_verify"))
        elif step == "start_move":
            await api_sim_lifecycle_step(LifecycleStageRequest(stage="trip_start"))
        elif step in ("route_deviation", "stealth_sos", "fake_driver_attempt", "expired_doc", "wrong_driver_face"):
            await api_sim_trigger_event(SimEventRequest(event_type=step))
        elif step == "complete_pay":
            await asyncio.sleep(2.5)
            await api_sim_lifecycle_step(LifecycleStageRequest(stage="payment"))
            await api_sim_lifecycle_step(LifecycleStageRequest(stage="rating"))
        await asyncio.sleep(1.6)


@fastapi_app.post("/api/sim/scenario/run")
async def api_run_scenario(req: ScenarioRunRequest):
    steps = req.steps or []
    name = "Custom Scenario"
    if req.scenario_id:
        with db_cursor() as cur:
            cur.execute("SELECT * FROM sim_scenarios WHERE id = ?;", (req.scenario_id,))
            sc = row_to_dict(cur.fetchone())
            if sc:
                name = sc["name"]
                steps = sc["steps_json"] if isinstance(sc["steps_json"], list) else []
    if not steps:
        raise HTTPException(status_code=400, detail="Scenario has no steps.")
    asyncio.create_task(_execute_scenario_steps_bg(name, steps))
    return {"ok": True, "name": name, "steps": steps}


@fastapi_app.post("/api/sim/scenario/save")
async def api_save_custom_scenario(req: ScenarioSaveRequest):
    sc_id = f"scen_{uuid.uuid4().hex[:6]}"
    now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    with db_cursor() as cur:
        cur.execute(
            "INSERT INTO sim_scenarios (id, name, description, steps_json, is_preset, created_at) VALUES (?, ?, ?, ?, 0, ?);",
            (sc_id, req.name.strip(), req.description.strip(), json.dumps(req.steps), now_str),
        )
        cur.execute("SELECT * FROM sim_scenarios ORDER BY is_preset DESC, created_at DESC;")
        scenarios = rows_to_list(cur.fetchall())

        cur.execute(
            "SELECT id, username, phone, full_name, role, demo_password, linked_driver_id, gender, created_at FROM user_accounts ORDER BY role DESC, id ASC;"
        )
        user_accounts = rows_to_list(cur.fetchall())
    return {"ok": True, "sim_scenarios": scenarios}


@fastapi_app.post("/api/sim/reset")
async def api_reset_full_demo():
    sim_manager.set_moving(False)
    sim_manager.set_deviation(False)
    sim_manager.unscheduled_stop = False
    sim_manager.gps_loss_active = False
    sim_manager.forced_speed_kmh = None
    sim_manager.speed_multiplier = 1
    sim_manager.timeline_events = []
    ai_engine.offline_mode = False

    with db_cursor() as cur:
        for tbl in ("rides", "sos_alerts", "otp_sessions"):
            cur.execute(f"DELETE FROM {tbl};")
    seed_database(force_reset=True)
    append_audit_log("admin", "DEMO_RESET_TO_SEED", "ALL", "Restored clean seeded drivers, documents, rates & scenarios.")
    ev = sim_manager.push_timeline("system", "Demo Reset Complete", "Clean seeded Indian dataset restored.")
    await broadcast_event("sim:reset", {"ok": True})
    await broadcast_event("sim:timeline_event", ev)
    return {"ok": True}


# ---------------------------------------------------------------------------
# LEGACY ADMIN & REAL-LOCATION ENDPOINTS
# ---------------------------------------------------------------------------
@fastapi_app.post("/api/settings/offline-mode")
async def api_toggle_offline_mode(req: OfflineModeRequest):
    ai_engine.offline_mode = req.offline_mode
    with db_cursor() as cur:
        cur.execute("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('offline_mode', ?);", ("true" if req.offline_mode else "false",))
    status = await ai_engine.get_status()
    await broadcast_event("env:offline_mode", {"offline_mode": req.offline_mode})
    await broadcast_event("ai:status", status)
    return {"ok": True, "offline_mode": req.offline_mode, "ai_status": status}


@fastapi_app.post("/api/settings/code-phrase")
async def api_update_code_phrase(req: CodePhraseUpdate):
    phrase = req.phrase.strip().lower()
    if len(phrase) < 4:
        raise HTTPException(status_code=400, detail="Code phrase must be at least 4 characters.")
    with db_cursor() as cur:
        cur.execute("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('stealth_code_phrase', ?);", (phrase,))
    await broadcast_event("settings:updated", {"stealth_code_phrase": phrase})
    return {"ok": True, "stealth_code_phrase": phrase}


@fastapi_app.post("/api/admin/simulate/night")
async def api_toggle_night(req: NightModeRequest):
    return await api_sim_environment(SimEnvironmentRequest(is_night=req.is_night))


@fastapi_app.post("/api/admin/simulate/ride")
async def api_simulate_ride(req: SimControlRequest):
    await _ensure_active_sim_ride()
    state = sim_manager.get_sim_state()
    if req.moving is not None:
        state = sim_manager.set_moving(req.moving)
    if req.deviating is not None:
        state = sim_manager.set_deviation(req.deviating)
    await broadcast_event("sim:state", state)
    return state


@fastapi_app.put("/api/admin/rates")
async def api_update_rate(req: RateUpdateRequest):
    with db_cursor() as cur:
        cur.execute(
            """
            UPDATE vehicle_rates
            SET base_fare = ?, fuel_rate_per_km = ?, time_rate_per_min = ?, night_driver_bonus = ?
            WHERE vehicle_type = ?;
            """,
            (req.base_fare, req.fuel_rate_per_km, req.time_rate_per_min, req.night_driver_bonus, req.vehicle_type),
        )
        cur.execute("SELECT * FROM vehicle_rates ORDER BY sort_order ASC;")
        rates = rows_to_list(cur.fetchall())
    fares = calculate_all_fares(rates, 5.4, 15.0, is_night=is_night_active())
    append_audit_log("admin", "RATES_UPDATED", req.vehicle_type, f"Base ₹{req.base_fare}, Fuel ₹{req.fuel_rate_per_km}/km")
    await broadcast_event("rates:updated", {"rates": rates, "default_fares": fares})
    return {"ok": True, "rates": rates, "default_fares": fares}


@fastapi_app.patch("/api/admin/drivers/{driver_id}")
async def api_patch_driver(driver_id: str, req: DriverVerifyPatch):
    with db_cursor() as cur:
        cur.execute(
            "UPDATE drivers SET verified_female = ?, is_online = ? WHERE id = ?;",
            (1 if req.verified_female else 0, 1 if req.is_online else 0, driver_id),
        )
        cur.execute("SELECT * FROM drivers ORDER BY verified_female DESC, trust_score DESC;")
        drivers = rows_to_list(cur.fetchall())
        for d in drivers:
            d.pop("embedding_json", None)
    append_audit_log("admin", "DRIVER_ELIGIBILITY_UPDATED", driver_id, f"WomenOnly={req.verified_female}, Online={req.is_online}")
    await broadcast_event("fleet:update", {"drivers": drivers})
    return {"ok": True, "drivers": drivers}


@fastapi_app.post("/api/driver/gps")
async def api_driver_live_gps(req: DriverGpsUpdateRequest):
    # Check Post-Ride >100m Passenger-Still-In-Car Watch on every live driver GPS update!
    post_watch = _post_ride_watches.get(req.driver_id)
    if post_watch and post_watch.get("active"):
        moved_m = round(
            haversine_km(post_watch["drop_lat"], post_watch["drop_lng"], req.lat, req.lng) * 1000.0,
            1,
        )
        post_watch["distance_moved_m"] = moved_m
        await broadcast_event("incar:post_ride_watch", {"watch": post_watch})
        if (
            moved_m > POST_RIDE_ALERT_DIST_M
            and not post_watch.get("alerted")
            and int(post_watch.get("last_person_count") or 0) >= 2
        ):
            post_watch["alerted"] = True
            await _create_and_broadcast_sos(
                SOSAlertRequest(
                    ride_id=post_watch["ride_id"],
                    rider_name=post_watch["rider_name"],
                    alert_type="POST_RIDE_PASSENGER_STILL_IN_CAR",
                    trigger_source=(
                        f"Post-Ride Alert: Passenger still in {post_watch['plate_number']} "
                        f"({post_watch['last_person_count']} people) & car moved {round(moved_m)}m (>100m) after drop-off!"
                    ),
                    stealth=False,
                    lat=req.lat,
                    lng=req.lng,
                )
            )
            await broadcast_event("incar:post_ride_watch", {"watch": post_watch})

    with db_cursor() as cur:
        cur.execute("UPDATE drivers SET lat = ?, lng = ?, heading = ? WHERE id = ?;", (req.lat, req.lng, req.heading, req.driver_id))
        if req.ride_id:
            cur.execute("SELECT * FROM rides WHERE id = ?;", (req.ride_id,))
            ride = row_to_dict(cur.fetchone())
            if ride and ride["status"] not in ("completed", "cancelled"):
                poly = ride.get("route_polyline_json") or []
                dev_m = distance_to_polyline_meters(req.lat, req.lng, poly)
                tel = {
                    "speed_kmh": round(req.speed_kmh, 1),
                    "deviation_meters": dev_m,
                    "stopped_seconds": 0.0,
                    "is_night": bool(ride["is_night"]),
                    "face_verified": bool(ride["face_verified"]),
                    "women_only": bool(ride["women_only"]),
                }
                ai_eval = await ai_engine.evaluate_ride_telemetry(tel)
                cur.execute(
                    "UPDATE rides SET current_lat = ?, current_lng = ?, deviation_meters = ?, safety_score = ? WHERE id = ?;",
                    (req.lat, req.lng, dev_m, ai_eval["safety_score"], req.ride_id),
                )
                await broadcast_event(
                    "ride:telemetry",
                    {
                        "ride_id": req.ride_id,
                        "status": ride["status"],
                        "current_lat": req.lat,
                        "current_lng": req.lng,
                        "heading": req.heading,
                        "safety_score": ai_eval["safety_score"],
                        "deviation_meters": dev_m,
                        "stopped_seconds": 0.0,
                        "speed_kmh": round(req.speed_kmh, 1),
                        "eta_remaining_min": max(1, round(ride["duration_min"])),
                        "progress_pct": 40.0,
                        "ai_reasoning": ai_eval["reasoning"],
                        "deviating_sim": dev_m > 150,
                        "moving_sim": True,
                        "trail": [[req.lat, req.lng]],
                    },
                )
    return {"ok": True}


@fastapi_app.get("/api/location/ip-fallback")
async def api_ip_location_fallback():
    if ai_engine.offline_mode:
        return {"ok": False, "offline": True}
    try:
        async with httpx.AsyncClient(timeout=2.8) as client:
            resp = await client.get("http://ip-api.com/json/?fields=status,city,regionName,country,lat,lon")
            if resp.status_code == 200:
                d = resp.json()
                if d.get("status") == "success" and d.get("lat") and d.get("lon"):
                    city = d.get("city") or "Current Area"
                    region = d.get("regionName") or ""
                    return {
                        "ok": True,
                        "lat": round(float(d["lat"]), 6),
                        "lng": round(float(d["lon"]), 6),
                        "short_name": city,
                        "address": f"{city}{', ' + region if region else ''}",
                    }
    except Exception:
        pass
    return {"ok": False}


async def _serve_patna_layer_tile(layer: str, z: int, x: int, y: int) -> Response:
    norm_layer = "satellite" if layer == "satellite" else "street"
    cached = lookup_or_overzoom_patna_tile(norm_layer, z, x, y)

    if not ai_engine.offline_mode:
        if has_exact_tile(norm_layer, z, x, y) and cached:
            return Response(content=cached[0], media_type=cached[1], headers={"Cache-Control": "public, max-age=604800"})

        sub = ["a", "b", "c", "d"][(x + y) % 4]
        if norm_layer == "satellite":
            url = f"https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
            ct = "image/jpeg"
        else:
            url = f"https://{sub}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png?key={CARTO_API_KEY}"
            ct = "image/png"
        try:
            async with httpx.AsyncClient(timeout=3.0, headers={"User-Agent": "WeeORide-PatnaMap/2.0"}) as client:
                r = await client.get(url)
                if r.status_code == 200 and len(r.content) > 400:
                    save_patna_tile(norm_layer, z, x, y, r.content, ct)
                    return Response(content=r.content, media_type=ct, headers={"Cache-Control": "public, max-age=604800"})
        except Exception:
            pass

    if cached:
        return Response(content=cached[0], media_type=cached[1], headers={"Cache-Control": "public, max-age=604800"})

    fb_bytes, fb_ct = render_fallback_tile(norm_layer)
    return Response(content=fb_bytes, media_type=fb_ct)


@fastapi_app.get("/api/offline-tiles/satellite/{z}/{x}/{y}.jpg")
async def api_serve_patna_satellite_tile(z: int, x: int, y: int):
    return await _serve_patna_layer_tile("satellite", z, x, y)


@fastapi_app.get("/api/offline-tiles/street/{z}/{x}/{y}.png")
async def api_serve_patna_street_tile(z: int, x: int, y: int):
    return await _serve_patna_layer_tile("street", z, x, y)


@fastapi_app.get("/api/offline-tiles/{z}/{x}/{y}.png")
async def api_serve_patna_street_tile_legacy(z: int, x: int, y: int):
    return await _serve_patna_layer_tile("street", z, x, y)


@fastapi_app.get("/api/location/reverse")
async def api_reverse_geocode(lat: float, lng: float):
    nearest_pt = min(PATNA_GAZETTEER, key=lambda p: math.hypot(p["lat"] - lat, p["lng"] - lng))
    pt_dist_km = haversine_km(lat, lng, nearest_pt["lat"], nearest_pt["lng"])
    offline_short = nearest_pt["short"] if pt_dist_km < 12.0 else f"GPS ({lat:.4f}, {lng:.4f})"
    offline_addr = (
        f"Near {nearest_pt['name']}"
        if pt_dist_km < 12.0
        else f"Live GPS Pin ({lat:.5f}, {lng:.5f})"
    )

    if ai_engine.offline_mode:
        return {"ok": True, "short_name": offline_short, "address": offline_addr}
    try:
        async with httpx.AsyncClient(timeout=3.0, headers={"User-Agent": "WeeORide-Patna/2.0"}) as client:
            resp = await client.get(
                "https://nominatim.openstreetmap.org/reverse",
                params={"format": "jsonv2", "lat": lat, "lon": lng, "zoom": 18, "addressdetails": 1},
            )
            if resp.status_code == 200:
                data = resp.json()
                addr = data.get("address") or {}
                primary = (
                    addr.get("road")
                    or addr.get("neighbourhood")
                    or addr.get("suburb")
                    or addr.get("residential")
                    or addr.get("village")
                    or addr.get("town")
                    or addr.get("city")
                )
                secondary = addr.get("suburb") or addr.get("city_district") or addr.get("city") or addr.get("state")
                short_name = primary or secondary or offline_short
                parts = []
                for p in [primary, secondary, addr.get("city") or addr.get("state")]:
                    if p and p not in parts:
                        parts.append(p)
                full_addr = ", ".join(parts) if parts else (data.get("display_name") or offline_addr)
                return {"ok": True, "short_name": short_name, "address": full_addr}
    except Exception:
        pass
    return {"ok": True, "short_name": offline_short, "address": offline_addr}


@fastapi_app.get("/api/location/search")
async def api_search_real_places(q: str, lat: float = 25.6185, lng: float = 85.1447):
    query = (q or "").strip()
    patna_hits = search_patna_gazetteer(query, near_lat=lat, near_lng=lng, limit=6)
    if len(query) < 2 or ai_engine.offline_mode:
        return {"results": patna_hits}
    try:
        viewbox = f"{lng - 0.35},{lat + 0.35},{lng + 0.35},{lat - 0.35}"
        async with httpx.AsyncClient(timeout=3.0, headers={"User-Agent": "WeeORide-Patna/2.0"}) as client:
            resp = await client.get(
                "https://nominatim.openstreetmap.org/search",
                params={
                    "format": "jsonv2",
                    "q": query,
                    "countrycodes": "in",
                    "viewbox": viewbox,
                    "bounded": 0,
                    "limit": 5,
                    "addressdetails": 1,
                },
            )
            if resp.status_code == 200:
                results = list(patna_hits[:3])
                seen = {r["short"].lower() for r in results}
                for it in resp.json() or []:
                    disp = it.get("display_name") or query
                    short = it.get("name") or disp.split(",")[0]
                    if short.lower() not in seen:
                        seen.add(short.lower())
                        results.append(
                            {
                                "short": short,
                                "name": ", ".join([s.strip() for s in disp.split(",")[:4]]),
                                "lat": round(float(it["lat"]), 6),
                                "lng": round(float(it["lon"]), 6),
                            }
                        )
                return {"results": results[:7]}
    except Exception:
        pass
    return {"results": patna_hits}


@fastapi_app.post("/api/location/sync-fleet")
async def api_sync_fleet_to_real_location(req: LocationSyncRequest):
    dist_from_anchor = haversine_km(sim_manager.fleet_anchor_lat, sim_manager.fleet_anchor_lng, req.lat, req.lng)
    sim_manager.fleet_anchor_lat = req.lat
    sim_manager.fleet_anchor_lng = req.lng

    with db_cursor() as cur:
        cur.execute("SELECT * FROM drivers;")
        drivers = rows_to_list(cur.fetchall())
        if dist_from_anchor > 1.8 or any(haversine_km(req.lat, req.lng, d["lat"], d["lng"]) > 4.0 for d in drivers):
            offsets = [
                (0.0024, 0.0028, 115.0),
                (-0.0029, -0.0022, 42.0),
                (0.0036, -0.0031, 210.0),
                (-0.0042, 0.0039, 315.0),
                (0.0016, 0.0035, 85.0),
                (0.0045, 0.0052, 170.0),
                (-0.0038, -0.0048, 260.0),
            ]
            for idx, drv in enumerate(drivers):
                dlat, dlng, hdg = offsets[idx % len(offsets)]
                nlat, nlng = round(req.lat + dlat, 6), round(req.lng + dlng, 6)
                cur.execute("UPDATE drivers SET lat = ?, lng = ?, heading = ? WHERE id = ?;", (nlat, nlng, hdg, drv["id"]))
                drv["lat"], drv["lng"], drv["heading"] = nlat, nlng, hdg
                drv.pop("embedding_json", None)
        else:
            for drv in drivers:
                drv.pop("embedding_json", None)

    await broadcast_event("fleet:update", {"drivers": drivers})
    return {"ok": True, "drivers": drivers}


if FRONTEND_DIST.exists():
    assets_dir = FRONTEND_DIST / "assets"
    if assets_dir.exists():
        fastapi_app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

    @fastapi_app.get("/{full_path:path}")
    async def serve_pwa_spa(full_path: str):
        if full_path.startswith("api/") or full_path.startswith("socket.io"):
            raise HTTPException(status_code=404)
        no_cache_headers = {"Cache-Control": "no-store, no-cache, must-revalidate, max-age=0"}
        candidate = FRONTEND_DIST / full_path
        if full_path and candidate.exists() and candidate.is_file():
            if full_path in ("sw.js", "index.html", "manifest.webmanifest"):
                return FileResponse(str(candidate), headers=no_cache_headers)
            return FileResponse(str(candidate))
        index_html = FRONTEND_DIST / "index.html"
        if index_html.exists():
            return FileResponse(str(index_html), headers=no_cache_headers)
        return {"status": "WeeO RIDE V2 API Running"}


app = socketio.ASGIApp(sio, other_asgi_app=fastapi_app)

if __name__ == "__main__":
    import uvicorn

    port = int(os.getenv("PORT", "8000"))
    uvicorn.run("main:app", host="0.0.0.0", port=port, reload=True)
