import json
import sqlite3
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Dict, List, Optional

BASE_DIR = Path(__file__).resolve().parent
DB_PATH = BASE_DIR / "weeo_ride.db"


def get_connection() -> sqlite3.Connection:
    conn = sqlite3.connect(str(DB_PATH), timeout=15.0, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA busy_timeout=15000;")
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA foreign_keys=ON;")
    return conn


@contextmanager
def db_cursor():
    conn = get_connection()
    try:
        cur = conn.cursor()
        yield cur
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def row_to_dict(row: Optional[sqlite3.Row]) -> Optional[Dict[str, Any]]:
    if row is None:
        return None
    d = dict(row)
    for json_field in (
        "embedding_json",
        "route_polyline_json",
        "telemetry_json",
        "meta_json",
        "steps_json",
        "incar_snapshots_json",
    ):
        if json_field in d and isinstance(d[json_field], str):
            try:
                d[json_field] = json.loads(d[json_field])
            except Exception:
                pass
    return d


def rows_to_list(rows: List[sqlite3.Row]) -> List[Dict[str, Any]]:
    return [row_to_dict(r) for r in rows if r is not None]


def _ensure_column(cur: sqlite3.Cursor, table: str, col: str, definition: str) -> None:
    cur.execute(f"PRAGMA table_info({table});")
    existing = {r["name"] for r in cur.fetchall()}
    if col not in existing:
        cur.execute(f"ALTER TABLE {table} ADD COLUMN {col} {definition};")


def init_db() -> None:
    with db_cursor() as cur:
        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS app_settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
            """
        )

        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS vehicle_rates (
                vehicle_type TEXT PRIMARY KEY,
                display_name TEXT NOT NULL,
                tagline TEXT NOT NULL,
                capacity INTEGER NOT NULL,
                base_fare REAL NOT NULL,
                fuel_rate_per_km REAL NOT NULL,
                time_rate_per_min REAL NOT NULL,
                night_driver_bonus REAL NOT NULL DEFAULT 20.0,
                platform_fee_mode TEXT NOT NULL DEFAULT 'percent_5',
                eta_min INTEGER NOT NULL DEFAULT 3,
                sort_order INTEGER NOT NULL DEFAULT 1
            );
            """
        )

        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS drivers (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                gender TEXT NOT NULL,
                verified_female INTEGER NOT NULL DEFAULT 0,
                vehicle_type TEXT NOT NULL,
                vehicle_model TEXT NOT NULL,
                plate_number TEXT NOT NULL,
                rating REAL NOT NULL DEFAULT 4.9,
                trips_count INTEGER NOT NULL DEFAULT 420,
                phone TEXT NOT NULL,
                avatar_color TEXT NOT NULL DEFAULT '#000000',
                lat REAL NOT NULL,
                lng REAL NOT NULL,
                heading REAL NOT NULL DEFAULT 0.0,
                is_online INTEGER NOT NULL DEFAULT 1,
                languages TEXT NOT NULL DEFAULT 'Hindi, English',
                badge_note TEXT NOT NULL DEFAULT 'Background & Police Verified',
                face_registered INTEGER NOT NULL DEFAULT 1,
                embedding_json TEXT,
                trust_score INTEGER NOT NULL DEFAULT 94,
                battery_pct INTEGER NOT NULL DEFAULT 88,
                speed_kmh REAL NOT NULL DEFAULT 26.0,
                doc_status TEXT NOT NULL DEFAULT 'verified',
                anpr_verified INTEGER NOT NULL DEFAULT 1,
                camera_policy_accepted INTEGER NOT NULL DEFAULT 1,
                route_compliance_pct REAL NOT NULL DEFAULT 99.2,
                complaints_count INTEGER NOT NULL DEFAULT 0,
                is_virtual INTEGER NOT NULL DEFAULT 0
            );
            """
        )
        # Ensure V2 columns on pre-existing drivers table
        _ensure_column(cur, "drivers", "trust_score", "INTEGER NOT NULL DEFAULT 94")
        _ensure_column(cur, "drivers", "battery_pct", "INTEGER NOT NULL DEFAULT 88")
        _ensure_column(cur, "drivers", "speed_kmh", "REAL NOT NULL DEFAULT 26.0")
        _ensure_column(cur, "drivers", "doc_status", "TEXT NOT NULL DEFAULT 'verified'")
        _ensure_column(cur, "drivers", "anpr_verified", "INTEGER NOT NULL DEFAULT 1")
        _ensure_column(cur, "drivers", "camera_policy_accepted", "INTEGER NOT NULL DEFAULT 1")
        _ensure_column(cur, "drivers", "route_compliance_pct", "REAL NOT NULL DEFAULT 99.2")
        _ensure_column(cur, "drivers", "complaints_count", "INTEGER NOT NULL DEFAULT 0")
        _ensure_column(cur, "drivers", "is_virtual", "INTEGER NOT NULL DEFAULT 0")

        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS saved_places (
                id TEXT PRIMARY KEY,
                label TEXT NOT NULL,
                category TEXT NOT NULL,
                address TEXT NOT NULL,
                lat REAL NOT NULL,
                lng REAL NOT NULL
            );
            """
        )

        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS recent_rides (
                id TEXT PRIMARY KEY,
                destination_name TEXT NOT NULL,
                destination_address TEXT NOT NULL,
                pickup_name TEXT NOT NULL,
                pickup_lat REAL NOT NULL,
                pickup_lng REAL NOT NULL,
                drop_lat REAL NOT NULL,
                drop_lng REAL NOT NULL,
                vehicle_type TEXT NOT NULL,
                fare_inr REAL NOT NULL,
                distance_km REAL NOT NULL,
                duration_min REAL NOT NULL,
                ride_date TEXT NOT NULL,
                driver_name TEXT NOT NULL,
                women_only INTEGER NOT NULL DEFAULT 1
            );
            """
        )

        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS rides (
                id TEXT PRIMARY KEY,
                rider_name TEXT NOT NULL DEFAULT 'Priya Sharma',
                rider_verified INTEGER NOT NULL DEFAULT 1,
                pickup_name TEXT NOT NULL,
                pickup_lat REAL NOT NULL,
                pickup_lng REAL NOT NULL,
                drop_name TEXT NOT NULL,
                drop_lat REAL NOT NULL,
                drop_lng REAL NOT NULL,
                vehicle_type TEXT NOT NULL,
                women_only INTEGER NOT NULL DEFAULT 1,
                driver_id TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'driver_assigned',
                lifecycle_stage TEXT NOT NULL DEFAULT 'driver_assigned',
                ride_pin TEXT NOT NULL DEFAULT '4829',
                pin_verified INTEGER NOT NULL DEFAULT 0,
                face_verified INTEGER NOT NULL DEFAULT 0,
                face_confidence REAL NOT NULL DEFAULT 0.0,
                face_verified_name TEXT,
                incar_camera_active INTEGER NOT NULL DEFAULT 1,
                fare_inr REAL NOT NULL,
                distance_km REAL NOT NULL,
                duration_min REAL NOT NULL,
                is_night INTEGER NOT NULL DEFAULT 0,
                safety_score INTEGER NOT NULL DEFAULT 99,
                deviation_meters REAL NOT NULL DEFAULT 0.0,
                current_lat REAL NOT NULL,
                current_lng REAL NOT NULL,
                payment_method TEXT NOT NULL DEFAULT 'UPI',
                payment_status TEXT NOT NULL DEFAULT 'pending',
                rider_rating INTEGER,
                tip_inr REAL NOT NULL DEFAULT 0.0,
                route_polyline_json TEXT,
                telemetry_json TEXT,
                created_at TEXT NOT NULL
            );
            """
        )
        _ensure_column(cur, "rides", "rider_verified", "INTEGER NOT NULL DEFAULT 1")
        _ensure_column(cur, "rides", "lifecycle_stage", "TEXT NOT NULL DEFAULT 'driver_assigned'")
        _ensure_column(cur, "rides", "ride_pin", "TEXT NOT NULL DEFAULT '4829'")
        _ensure_column(cur, "rides", "pin_verified", "INTEGER NOT NULL DEFAULT 0")
        _ensure_column(cur, "rides", "incar_camera_active", "INTEGER NOT NULL DEFAULT 1")
        _ensure_column(cur, "rides", "payment_method", "TEXT NOT NULL DEFAULT 'UPI'")
        _ensure_column(cur, "rides", "payment_status", "TEXT NOT NULL DEFAULT 'pending'")
        _ensure_column(cur, "rides", "rider_rating", "INTEGER")
        _ensure_column(cur, "rides", "tip_inr", "REAL NOT NULL DEFAULT 0.0")

        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS face_profiles (
                id TEXT PRIMARY KEY,
                person_name TEXT NOT NULL,
                role TEXT NOT NULL DEFAULT 'driver',
                gender TEXT NOT NULL DEFAULT 'female',
                linked_driver_id TEXT,
                embedding_json TEXT NOT NULL,
                embedding_enc TEXT,
                snapshot_b64 TEXT,
                created_at TEXT NOT NULL
            );
            """
        )
        _ensure_column(cur, "face_profiles", "embedding_enc", "TEXT")

        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS driver_documents (
                id TEXT PRIMARY KEY,
                driver_id TEXT NOT NULL,
                driver_name TEXT NOT NULL,
                doc_type TEXT NOT NULL,
                extracted_name TEXT,
                extracted_number TEXT,
                expiry_date TEXT,
                is_expired INTEGER NOT NULL DEFAULT 0,
                is_mismatch INTEGER NOT NULL DEFAULT 0,
                ocr_confidence REAL NOT NULL DEFAULT 95.0,
                status TEXT NOT NULL DEFAULT 'auto_approved',
                flag_reason TEXT,
                raw_ocr_text TEXT,
                doc_image_b64 TEXT,
                created_at TEXT NOT NULL
            );
            """
        )

        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS sos_alerts (
                id TEXT PRIMARY KEY,
                ride_id TEXT,
                driver_id TEXT,
                rider_name TEXT NOT NULL,
                driver_name TEXT,
                plate_number TEXT,
                alert_type TEXT NOT NULL,
                trigger_source TEXT NOT NULL,
                stealth INTEGER NOT NULL DEFAULT 0,
                lat REAL NOT NULL,
                lng REAL NOT NULL,
                speed_kmh REAL NOT NULL DEFAULT 0.0,
                transcript TEXT,
                snapshot_b64 TEXT,
                snapshot_enc TEXT,
                incar_snapshots_enc TEXT,
                ai_assessment TEXT,
                triage_severity TEXT NOT NULL DEFAULT 'critical',
                triage_summary TEXT,
                flagged_keep INTEGER NOT NULL DEFAULT 0,
                expires_at TEXT,
                resolved INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL
            );
            """
        )
        _ensure_column(cur, "sos_alerts", "driver_id", "TEXT")
        _ensure_column(cur, "sos_alerts", "speed_kmh", "REAL NOT NULL DEFAULT 0.0")
        _ensure_column(cur, "sos_alerts", "snapshot_enc", "TEXT")
        _ensure_column(cur, "sos_alerts", "incar_snapshots_enc", "TEXT")
        _ensure_column(cur, "sos_alerts", "triage_severity", "TEXT NOT NULL DEFAULT 'critical'")
        _ensure_column(cur, "sos_alerts", "triage_summary", "TEXT")
        _ensure_column(cur, "sos_alerts", "flagged_keep", "INTEGER NOT NULL DEFAULT 0")
        _ensure_column(cur, "sos_alerts", "expires_at", "TEXT")

        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS otp_sessions (
                id TEXT PRIMARY KEY,
                phone TEXT NOT NULL,
                role TEXT NOT NULL DEFAULT 'rider',
                otp_code TEXT NOT NULL,
                verified INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL
            );
            """
        )

        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS user_accounts (
                id TEXT PRIMARY KEY,
                username TEXT UNIQUE NOT NULL,
                phone TEXT NOT NULL,
                full_name TEXT NOT NULL,
                role TEXT NOT NULL DEFAULT 'rider',
                password_hash TEXT NOT NULL,
                demo_password TEXT NOT NULL,
                linked_driver_id TEXT,
                gender TEXT NOT NULL DEFAULT 'female',
                created_at TEXT NOT NULL
            );
            """
        )

        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS audit_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                timestamp TEXT NOT NULL,
                actor_role TEXT NOT NULL,
                action TEXT NOT NULL,
                target_id TEXT,
                detail TEXT NOT NULL,
                prev_hash TEXT NOT NULL,
                entry_hash TEXT NOT NULL
            );
            """
        )

        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS autopilot_decisions (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                module TEXT NOT NULL,
                mode TEXT NOT NULL,
                title TEXT NOT NULL,
                reasoning TEXT NOT NULL,
                action_taken TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'executed',
                created_at TEXT NOT NULL
            );
            """
        )

        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS payments (
                id TEXT PRIMARY KEY,
                ride_id TEXT,
                payer_name TEXT NOT NULL DEFAULT 'Priya Sharma',
                method TEXT NOT NULL,
                amount_inr REAL NOT NULL,
                status TEXT NOT NULL,
                note TEXT,
                created_at TEXT NOT NULL
            );
            """
        )

        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS sim_scenarios (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                description TEXT NOT NULL,
                steps_json TEXT NOT NULL,
                is_preset INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL
            );
            """
        )

        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS ai_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                category TEXT NOT NULL,
                level TEXT NOT NULL DEFAULT 'info',
                title TEXT NOT NULL,
                detail TEXT NOT NULL,
                confidence REAL,
                latency_ms REAL,
                created_at TEXT NOT NULL
            );
            """
        )

        # Ensure multi-passenger & rider-verifies-driver columns exist on upgrades
        _ensure_column(cur, "rides", "passenger_count", "INTEGER NOT NULL DEFAULT 1")
        _ensure_column(cur, "rides", "passenger_faces_b64", "TEXT")
        _ensure_column(cur, "rides", "passengers_verified", "INTEGER NOT NULL DEFAULT 0")
        _ensure_column(cur, "rides", "rider_verified_driver", "INTEGER NOT NULL DEFAULT 0")
