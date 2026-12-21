import json
from datetime import datetime
from typing import List

from database import db_cursor, init_db
from security_ocr import append_audit_log, encrypt_payload, hash_password


def _deterministic_demo_embedding(seed_val: int) -> List[float]:
    import math

    vec = [math.sin(seed_val * (i + 1) * 0.37) + 0.5 * math.cos(seed_val * (i + 3) * 0.19) for i in range(128)]
    norm = math.sqrt(sum(x * x for x in vec)) or 1.0
    return [round(x / norm, 6) for x in vec]


def seed_database(force_reset: bool = False) -> None:
    init_db()
    now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    with db_cursor() as cur:
        if force_reset:
            for tbl in (
                "vehicle_rates",
                "drivers",
                "saved_places",
                "recent_rides",
                "app_settings",
                "driver_documents",
                "sim_scenarios",
                "payments",
                "autopilot_decisions",
                "user_accounts",
            ):
                cur.execute(f"DELETE FROM {tbl};")

        cur.execute("SELECT COUNT(*) as cnt FROM vehicle_rates;")
        if cur.fetchone()["cnt"] == 0:
            rates = [
                # (vehicle_type, display_name, tagline, capacity, base_fare, fuel_rate, time_rate, night_bonus, fee_mode, eta_min, sort_order)
                ("Auto", "WeeO Auto", "Doorstep rickshaw • Zero haggling", 3, 30.0, 9.0, 1.0, 20.0, "flat_5", 2, 1),
                ("Bike", "WeeO Bike", "Beat traffic • Female Captains", 1, 20.0, 6.5, 0.75, 20.0, "flat_5", 1, 2),
                ("Mini", "WeeO Mini", "Comfy AC hatchbacks • Everyday", 4, 40.0, 11.5, 1.2, 20.0, "percent_5", 2, 3),
                ("Sedan", "WeeO Prime Sedan", "Spacious sedans • Extra legroom", 4, 55.0, 14.0, 1.5, 20.0, "percent_5", 3, 4),
                ("SUV", "WeeO XL SUV", "6-seater family • Airport luggage", 6, 80.0, 18.5, 2.0, 20.0, "percent_5", 5, 5),
                ("Women-Only", "Women-Only Shield", "100% Verified Female Chauffeur + In-Car Cam", 4, 42.0, 11.5, 1.2, 20.0, "percent_5", 2, 6),
            ]
            cur.executemany(
                """
                INSERT INTO vehicle_rates (
                    vehicle_type, display_name, tagline, capacity,
                    base_fare, fuel_rate_per_km, time_rate_per_min,
                    night_driver_bonus, platform_fee_mode, eta_min, sort_order
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
                """,
                rates,
            )
        else:
            # Ensure 'Women-Only' dedicated tier exists on upgraded DBs
            cur.execute("SELECT COUNT(*) as cnt FROM vehicle_rates WHERE vehicle_type = 'Women-Only';")
            if cur.fetchone()["cnt"] == 0:
                cur.execute(
                    """
                    INSERT INTO vehicle_rates (
                        vehicle_type, display_name, tagline, capacity,
                        base_fare, fuel_rate_per_km, time_rate_per_min,
                        night_driver_bonus, platform_fee_mode, eta_min, sort_order
                    ) VALUES ('Women-Only', 'Women-Only Shield', '100% Verified Female Chauffeur + In-Car Cam', 4, 42.0, 11.5, 1.2, 20.0, 'percent_5', 2, 6);
                    """
                )

        cur.execute("SELECT COUNT(*) as cnt FROM drivers;")
        if cur.fetchone()["cnt"] == 0:
            # Seeded right in Patna, Bihar (Gandhi Maidan / Boring Road / Patna Junction / Bailey Road)
            drivers = [
                (
                    "drv_sunita",
                    "Sunita Devi",
                    "female",
                    1,
                    "Mini",
                    "Maruti Swift ZXi (White)",
                    "BR 01 CW 4821",
                    4.96,
                    1284,
                    "+91 98112 44019",
                    "#000000",
                    25.6198,
                    85.1432,
                    115.0,
                    1,
                    "Hindi, Bhojpuri, Maithili, English",
                    "Gold Female Chauffeur • Self-Defense & In-Car Cam Certified",
                    1,
                    encrypt_payload(_deterministic_demo_embedding(101)),
                    98,
                    94,
                    28.0,
                    "verified",
                    1,
                    1,
                    99.6,
                    0,
                    0,
                ),
                (
                    "drv_ananya",
                    "AnanyaKumari Jha",
                    "female",
                    1,
                    "Sedan",
                    "Honda City ZX (Pearl Silver)",
                    "BR 01 CAS 7790",
                    4.94,
                    942,
                    "+91 98104 33210",
                    "#111827",
                    25.6142,
                    85.1215,
                    42.0,
                    1,
                    "Hindi, Maithili, English",
                    "Verified Female Chauffeur • Night Escort Certified",
                    1,
                    encrypt_payload(_deterministic_demo_embedding(202)),
                    96,
                    89,
                    31.0,
                    "verified",
                    1,
                    1,
                    99.2,
                    0,
                    0,
                ),
                (
                    "drv_kavita",
                    "Kavita Sinha",
                    "female",
                    1,
                    "Auto",
                    "Bajaj RE Electric Auto",
                    "BR 01 ER 6104",
                    4.91,
                    1650,
                    "+91 98711 90823",
                    "#1F2937",
                    25.6052,
                    85.1388,
                    210.0,
                    1,
                    "Hindi, Magahi, English",
                    "Lime-Shield Verified EV Auto Captain",
                    1,
                    encrypt_payload(_deterministic_demo_embedding(303)),
                    95,
                    82,
                    24.0,
                    "verified",
                    1,
                    1,
                    98.9,
                    0,
                    0,
                ),
                (
                    "drv_meera",
                    "Meera Kumari",
                    "female",
                    1,
                    "SUV",
                    "Toyota Innova Hycross (White)",
                    "BR 02 CQ 9200",
                    4.98,
                    780,
                    "+91 99100 55120",
                    "#000000",
                    25.6110,
                    85.1310,
                    315.0,
                    1,
                    "Hindi, English",
                    "Patna-Gaya-Rajgir & Airport Women Escort Specialist",
                    1,
                    encrypt_payload(_deterministic_demo_embedding(404)),
                    99,
                    96,
                    34.0,
                    "verified",
                    1,
                    1,
                    99.8,
                    0,
                    0,
                ),
                (
                    "drv_ritu",
                    "Ritu Singh",
                    "female",
                    1,
                    "Bike",
                    "Ather 450X Gen-3 EV",
                    "BR 06 SB 3391",
                    4.93,
                    1120,
                    "+91 98991 77412",
                    "#18181B",
                    25.6168,
                    85.1510,
                    85.0,
                    1,
                    "Hindi, English",
                    "Verified Female Bike Captain • Extra Helmet",
                    1,
                    encrypt_payload(_deterministic_demo_embedding(505)),
                    94,
                    91,
                    27.0,
                    "verified",
                    1,
                    1,
                    98.7,
                    0,
                    0,
                ),
                (
                    "drv_rajesh",
                    "Rajesh Prasad",
                    "male",
                    0,
                    "Mini",
                    "Hyundai Grand i10 Nios",
                    "BR 01 CAB 1923",
                    4.82,
                    2190,
                    "+91 98180 11294",
                    "#52525B",
                    25.6225,
                    85.1390,
                    170.0,
                    1,
                    "Hindi",
                    "General Fleet • Police & ANPR Verified",
                    1,
                    encrypt_payload(_deterministic_demo_embedding(606)),
                    87,
                    76,
                    26.0,
                    "verified",
                    1,
                    1,
                    96.4,
                    1,
                    0,
                ),
                (
                    "drv_vikram",
                    "Vikram Yadav",
                    "male",
                    0,
                    "Sedan",
                    "Maruti Dzire VXi",
                    "BR 01 CU 8840",
                    4.69,
                    1540,
                    "+91 98119 65021",
                    "#71717A",
                    25.6085,
                    85.1260,
                    260.0,
                    1,
                    "Hindi, English",
                    "General Fleet • Insurance Renewal Pending",
                    1,
                    encrypt_payload(_deterministic_demo_embedding(707)),
                    68,
                    71,
                    25.0,
                    "flagged",
                    1,
                    1,
                    93.5,
                    2,
                    0,
                ),
            ]
            cur.executemany(
                """
                INSERT INTO drivers (
                    id, name, gender, verified_female, vehicle_type,
                    vehicle_model, plate_number, rating, trips_count,
                    phone, avatar_color, lat, lng, heading, is_online,
                    languages, badge_note, face_registered, embedding_json,
                    trust_score, battery_pct, speed_kmh, doc_status,
                    anpr_verified, camera_policy_accepted, route_compliance_pct,
                    complaints_count, is_virtual
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
                """,
                drivers,
            )

        cur.execute("SELECT COUNT(*) as cnt FROM driver_documents;")
        if cur.fetchone()["cnt"] == 0:
            docs = [
                ("doc_1", "drv_sunita", "Sunita Devi", "driving_licence", "SUNITA DEVI", "BR-0120190048291", "2030-08-15", 0, 0, 98.4, "auto_approved", None, "BIHAR TRANSPORT DRIVING LICENCE | SUNITA DEVI | VALID TILL 2030-08-15", None, now_str),
                ("doc_2", "drv_sunita", "Sunita Devi", "vehicle_rc", "SUNITA DEVI", "BR01CW4821", "2032-03-20", 0, 0, 97.9, "auto_approved", None, "RC BR 01 CW 4821 | MARUTI SWIFT ZXI", None, now_str),
                ("doc_3", "drv_sunita", "Sunita Devi", "number_plate", "SUNITA DEVI", "BR01CW4821", None, 0, 0, 99.1, "auto_approved", None, "IND BR 01 CW 4821", None, now_str),
                ("doc_4", "drv_ananya", "AnanyaKumari Jha", "driving_licence", "ANANYAKUMARI JHA", "BR-0120210077901", "2031-05-11", 0, 0, 98.1, "auto_approved", None, "BIHAR TRANSPORT DRIVING LICENCE | ANANYAKUMARI JHA", None, now_str),
                ("doc_5", "drv_vikram", "Vikram Yadav", "insurance", "VIKRAM YADAV", "POL-8840192", "2024-09-10", 1, 0, 94.2, "pending_review", "Document EXPIRED on 2024-09-10 — Auto-flagged by Local PaddleOCR", "COMMERCIAL INSURANCE | VALID TILL 2024-09-10", None, now_str),
            ]
            cur.executemany(
                """
                INSERT INTO driver_documents (
                    id, driver_id, driver_name, doc_type, extracted_name,
                    extracted_number, expiry_date, is_expired, is_mismatch,
                    ocr_confidence, status, flag_reason, raw_ocr_text, doc_image_b64, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
                """,
                docs,
            )

        cur.execute("SELECT COUNT(*) as cnt FROM saved_places;")
        if cur.fetchone()["cnt"] == 0:
            places = [
                ("place_home", "Home", "home", "Boring Road Crossing, Sri Krishnapuri, Patna", 25.6155, 85.1197),
                ("place_work", "Work", "work", "Patna Junction, Fraser Road, Patna", 25.6033, 85.1376),
                ("place_fav1", "Favorites", "favorite", "Jay Prakash Narayan Airport, Patna", 25.5913, 85.0880),
                ("place_demo_aiims", "AIIMS Patna", "demo", "AIIMS Phulwari Sharif, Patna", 25.5620, 85.0419),
                ("place_demo_pm", "P&M Mall", "demo", "P&M Mall, Patliputra Colony, Patna", 25.6305, 85.1072),
                ("place_demo_dan", "Danapur Cantt", "demo", "Danapur Junction & Cantonment, Patna", 25.5819, 85.0450),
            ]
            cur.executemany(
                "INSERT INTO saved_places (id, label, category, address, lat, lng) VALUES (?, ?, ?, ?, ?, ?);",
                places,
            )

        cur.execute("SELECT COUNT(*) as cnt FROM recent_rides;")
        if cur.fetchone()["cnt"] == 0:
            recents = [
                ("rec_1", "Boring Road, Patna", "Sri Krishnapuri, Patna, Bihar", "Gandhi Maidan, Patna", 25.6185, 85.1447, 25.6155, 85.1197, "Women-Only", 86.0, 3.4, 11.0, "Yesterday • 10:15 PM", "Sunita Devi", 1),
                ("rec_2", "Patna Airport (JAY)", "Shaheed Pir Ali Khan Marg, Patna, Bihar", "Patna Junction", 25.6033, 85.1376, 25.5913, 85.0880, "Mini", 128.0, 6.4, 18.0, "18 Dec • 6:20 PM", "AnanyaKumari Jha", 1),
                ("rec_3", "AIIMS Patna", "Phulwari Sharif, Patna, Bihar", "Gandhi Maidan, Patna", 25.6185, 85.1447, 25.5620, 85.0419, "Sedan", 214.0, 11.2, 26.0, "15 Dec • 8:10 PM", "Meera Kumari", 1),
            ]
            cur.executemany(
                """
                INSERT INTO recent_rides (
                    id, destination_name, destination_address, pickup_name,
                    pickup_lat, pickup_lng, drop_lat, drop_lng,
                    vehicle_type, fare_inr, distance_km, duration_min,
                    ride_date, driver_name, women_only
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
                """,
                recents,
            )

        cur.execute("SELECT COUNT(*) as cnt FROM sim_scenarios;")
        if cur.fetchone()["cnt"] == 0:
            presets = [
                ("scen_safe", "Safe Ride", "Full clean Women-Only ride: Dispatch → PIN + Face Verify → Smooth Glide → UPI Payment → 5★ Rating", json.dumps(["spawn_ride", "pin_verify", "start_move", "complete_pay"]), 1, now_str),
                ("scen_dev", "Route Deviation", "Cab veers >185m off the black/lime corridor → AI Safety Score drops → 10s Rider Check-in triggered", json.dumps(["spawn_ride", "pin_verify", "start_move", "route_deviation"]), 1, now_str),
                ("scen_stealth", "Stealth SOS", "Disguised Stealth SOS fired mid-ride → 4 In-Car Cabin Burst Snapshots encrypted & sent to Admin", json.dumps(["spawn_ride", "pin_verify", "start_move", "stealth_sos"]), 1, now_str),
                ("scen_fake_drv", "Fake Driver", "Unauthorized driver fails strict 1:1 Face Re-Check + Expired DL flagged by PaddleOCR", json.dumps(["spawn_ride", "fake_driver_attempt", "expired_doc"]), 1, now_str),
                ("scen_night", "Night Ride (₹0 Surge)", "Switches to 11:30 PM + Rain + 3x Demand Spike → Proves ₹0 Platform Surge + ₹20 Chauffeur Bonus", json.dumps(["night_on", "demand_spike", "spawn_ride"]), 1, now_str),
                ("scen_net", "Network Failure", "Simulates dead cellular Wi-Fi → Switches to 100% Local Offline Vector Map + Edge Neural Autopilot", json.dumps(["offline_on", "spawn_ride", "start_move"]), 1, now_str),
                ("scen_full", "Full Demo Story", "Complete 6-stage automated exhibition story showcasing Dispatch, PIN, Deviation, and Stealth In-Car Burst", json.dumps(["night_on", "spawn_ride", "pin_verify", "start_move", "route_deviation", "stealth_sos"]), 1, now_str),
            ]
            cur.executemany(
                "INSERT INTO sim_scenarios (id, name, description, steps_json, is_preset, created_at) VALUES (?, ?, ?, ?, ?, ?);",
                presets,
            )

        cur.execute("SELECT COUNT(*) as cnt FROM user_accounts;")
        if cur.fetchone()["cnt"] == 0:
            demo_users = [
                # Rider / Consumer Login Accounts
                ("usr_priya", "priya", "+91 98118 70241", "Priya Sharma", "rider", hash_password("priya123"), "priya123", None, "female", now_str),
                ("usr_ananya", "ananya", "+91 98112 77001", "Ananya Verma", "rider", hash_password("ananya123"), "ananya123", None, "female", now_str),
                ("usr_neha", "neha", "+91 98350 44112", "Neha Kumari", "rider", hash_password("neha123"), "neha123", None, "female", now_str),
                # Driver / Chauffeur Partner Login Accounts
                ("usr_drv_sunita", "sunita", "+91 98112 44019", "Sunita Devi", "driver", hash_password("sunita123"), "sunita123", "drv_sunita", "female", now_str),
                ("usr_drv_jha", "jha", "+91 98104 33210", "AnanyaKumari Jha", "driver", hash_password("jha123"), "jha123", "drv_ananya", "female", now_str),
                ("usr_drv_kavita", "kavita", "+91 98711 90823", "Kavita Sinha", "driver", hash_password("kavita123"), "kavita123", "drv_kavita", "female", now_str),
                ("usr_drv_meera", "meera", "+91 99100 55120", "Meera Kumari", "driver", hash_password("meera123"), "meera123", "drv_meera", "female", now_str),
                ("usr_drv_ritu", "ritu", "+91 98991 77412", "Ritu Singh", "driver", hash_password("ritu123"), "ritu123", "drv_ritu", "female", now_str),
                ("usr_drv_rajesh", "rajesh", "+91 98180 11294", "Rajesh Prasad", "driver", hash_password("rajesh123"), "rajesh123", "drv_rajesh", "male", now_str),
            ]
            cur.executemany(
                """
                INSERT INTO user_accounts (
                    id, username, phone, full_name, role, password_hash,
                    demo_password, linked_driver_id, gender, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
                """,
                demo_users,
            )

        cur.execute("SELECT COUNT(*) as cnt FROM app_settings;")
        if cur.fetchone()["cnt"] == 0:
            settings = [
                ("is_night_mode", "false"),
                ("offline_mode", "false"),
                ("simulated_clock", "06:45 PM"),
                ("stealth_code_phrase", "can we stop at the medical store"),
                ("ai_engine_enabled", "false"),
                ("preferred_ollama_model", "qwen3:4b"),
                ("autopilot_enabled", "true"),
                ("autopilot_mode", "Full Auto"),
                ("env_traffic", "false"),
                ("env_rain", "false"),
                ("env_poor_internet", "false"),
                ("env_demand_spike", "false"),
                ("sim_speed_multiplier", "1"),
                ("rider_wallet_inr", "850"),
            ]
            cur.executemany("INSERT INTO app_settings (key, value) VALUES (?, ?);", settings)
        else:
            extra_defaults = [
                ("autopilot_enabled", "true"),
                ("autopilot_mode", "Full Auto"),
                ("env_traffic", "false"),
                ("env_rain", "false"),
                ("env_poor_internet", "false"),
                ("env_demand_spike", "false"),
                ("sim_speed_multiplier", "1"),
                ("rider_wallet_inr", "850"),
            ]
            cur.executemany("INSERT OR IGNORE INTO app_settings (key, value) VALUES (?, ?);", extra_defaults)

    # Record initial genesis audit log if empty
    with db_cursor() as cur:
        cur.execute("SELECT COUNT(*) as cnt FROM audit_logs;")
        has_audit = cur.fetchone()["cnt"] > 0
    if not has_audit:
        append_audit_log(
            "system",
            "PLATFORM_SEED_INITIALIZED",
            "WEEO_V2",
            "Initialized AES-256 encrypted biometric store, PaddleOCR-ONNX verifier, and SHA-256 immutable audit chain.",
        )


if __name__ == "__main__":
    seed_database(force_reset=True)
    print(f"[{datetime.now().isoformat()}] WeeO RIDE V2 SQLite database seeded successfully.")
