import hashlib
import json
import random
from collections import Counter
from pathlib import Path

SEED = 42
random.seed(SEED)

BASE_DIR = Path(__file__).resolve().parent.parent
RAW_DIR = BASE_DIR / "raw"
OUT_DIR = BASE_DIR / "processed"
OUT_DIR.mkdir(parents=True, exist_ok=True)

FACTS = json.loads((RAW_DIR / "weeo_domain_facts.json").read_text(encoding="utf-8"))

SYSTEM_PROMPT = (
    "You are WeeO AI, the efficient safety & operations assistant for WeeO RIDE V2. "
    "Respond concisely, accurately, and in structured JSON whenever asked for triage, telemetry, pricing, or tool calls. "
    "Never hallucinate ride IDs or modify databases without authorization. "
    "Always prioritize women's safety, privacy (RAM-only in-car camera, 7-day SOS retention), and ₹0 surge transparency."
)


def make_example(task: str, user: str, assistant: str, group: str) -> dict:
    return {
        "task": task,
        "group": group,
        "messages": [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": user},
            {"role": "assistant", "content": assistant},
        ],
    }


def build_sos_triage_examples() -> list:
    examples = []
    scenarios = [
        ("OFF_APP_POACHING_ALERT", "critical", "Women-Shield ride cancelled; 2-min in-car camera detected 2 people inside {plate} near {loc}.", "Notify Admin Command Center and ERSS 112 immediately; preserve encrypted cabin snapshot burst."),
        ("POST_RIDE_PASSENGER_STILL_IN_CAR", "critical", "Ride marked completed at {loc}, but car moved {dist}m (>100m) with {cnt} people still inside {plate}.", "Trigger immediate safety check-in to rider, lock post-ride evidence, and alert Admin & 112."),
        ("WRONG_DRIVER_MID_RIDE", "critical", "In-car camera confirmed wrong driver face for 10 full seconds (cosine {cos}) on ride {rid} near {loc}.", "Send 'Are you safe?' popup to rider, freeze payout, and escalate to Admin SOS Console."),
        ("STEALTH_PANIC_SOS", "critical", "Rider tapped live ETA shield 3 times silently while travelling near {loc} at {spd} km/h (deviation {dev}m).", "Keep rider screen calm (no loud alarm), stream encrypted cabin burst & live GPS to Admin & guardians."),
        ("CODE_PHRASE_DIST Ep", "critical", "Offline Vosk detected secret code-phrase '{phrase}' during night ride {rid} near {loc}.", "Dispatch silent Stealth SOS, start encrypted evidence capture, and notify guardians + 112."),
        ("OCCUPANCY_MISMATCH_TOO_MANY", "high", "In-car camera counted {cnt} occupants in {veh} booked for {booked} passenger(s) (+1 driver) near {loc}.", "Warn Admin Console, prompt rider safety check-in, and keep 2-minute cabin monitoring active."),
        ("ROUTE_DEVIATION_NIGHT", "high", "Night ride {rid} deviated {dev}m off corridor and stopped for {stop}s near {loc}.", "Trigger 10-second 'Are you safe?' check-in; escalate to SOS if rider does not respond safe."),
        ("HEAD_TURN_TRANSIENT", "low", "Face mismatch lasted only 3 seconds while driver turned head near {loc}; matched green at second 4.", "Do not raise SOS; log transient recovery inside 10-second grace window."),
        ("FALSE_ALARM_SAFE_ACK", "low", "Rider tapped 'I am Safe' after brief traffic stop of {stop}s near {loc} (deviation {dev}m).", "Close check-in alert, restore normal SafePulse monitoring, and log resolution."),
        ("GPS_LOSS_TUNNEL", "medium", "GPS paused for 18s near {loc} on ride {rid}; driver face matches green.", "Maintain last known coordinates, switch to offline dead-reckoning watch, and check again in 15s."),
    ]
    plates = ["BR 01 PW 4821", "BR 01 EV 2094", "BR 01 CD 7712", "BR 01 AA 3108", "BR 01 KB 6650"]
    phrases = ["blue umbrella", "call mom at ten", "wrong chai stall", "silver notebook"]
    locs = FACTS["patna_landmarks"]

    for i in range(60):
        sc_type, sev, tmpl, action = scenarios[i % len(scenarios)]
        if sc_type == "CODE_PHRASE_DIST Ep":
            sc_type = "CODE_PHRASE_DISTRESS"
        loc = locs[i % len(locs)]
        plate = plates[i % len(plates)]
        rid = f"WEEO-{1000 + i}"
        dist = 115 + (i % 7) * 22
        dev = 165 + (i % 8) * 30 if "DEVIATION" in sc_type or "STEALTH" in sc_type else (i % 4) * 12
        spd = 22 + (i % 5) * 9
        stop = 25 + (i % 6) * 15
        cnt = 4 if "TOO_MANY" in sc_type else 2
        booked = 2
        veh = "Auto" if i % 2 == 0 else "Mini"
        cos = round(0.18 + (i % 4) * 0.04, 2)
        phrase = phrases[i % len(phrases)]

        prompt = f"Triage this WeeO safety event and return JSON only:\nType: {sc_type}\nDetails: " + tmpl.format(
            plate=plate, loc=loc, dist=dist, cnt=cnt, cos=cos, rid=rid, spd=spd, dev=dev, phrase=phrase, stop=stop, booked=booked, veh=veh
        )
        ans = json.dumps(
            {
                "alert_type": sc_type,
                "severity": sev,
                "notify_admin": sev in ("critical", "high"),
                "notify_authorities_112": sev == "critical",
                "keep_rider_screen_calm": sc_type in ("STEALTH_PANIC_SOS", "CODE_PHRASE_DISTRESS"),
                "recommended_action": action,
                "recommended_tool": "trigger_stealth_sos" if sc_type in ("STEALTH_PANIC_SOS", "CODE_PHRASE_DISTRESS") else ("escalate_to_admin" if sev in ("critical", "high") else "check_ride_telemetry"),
            },
            ensure_ascii=False,
        )
        examples.append(make_example("sos_triage", prompt, ans, f"triage_{sc_type}_{i // 10}"))
    return examples


def build_safepulse_examples() -> list:
    examples = []
    locs = FACTS["patna_landmarks"]
    for i in range(45):
        dev = [10, 45, 95, 165, 240, 320][i % 6]
        stop = [0, 12, 30, 65, 110][i % 5]
        night = i % 2 == 1
        speed = [0, 18, 28, 42, 74, 96][i % 6]
        face_ok = i % 7 != 0
        women_only = i % 3 != 0

        score = 98
        reasons = []
        if dev > 150:
            score -= 38
            reasons.append(f"off-route by {dev}m")
        elif dev > 80:
            score -= 12
            reasons.append(f"minor offset {dev}m")
        if stop >= 60:
            score -= 22
            reasons.append(f"unscheduled stop {stop}s")
        if speed >= 70:
            score -= 18
            reasons.append(f"overspeeding {speed} km/h")
        if night and (dev > 80 or stop >= 60):
            score -= 12
            reasons.append("night-window risk multiplier")
        if not face_ok:
            score -= 25
            reasons.append("face re-check pending 10s grace")
        score = max(12, min(100, score))
        checkin = score < 65
        level = "SAFE" if score >= 80 else ("CAUTION" if score >= 60 else "ALERT")

        prompt = (
            f"Score this active ride telemetry near {locs[i % len(locs)]} and return JSON only: "
            f"deviation_m={dev}, stopped_s={stop}, speed_kmh={speed}, is_night={night}, "
            f"face_verified={face_ok}, women_only={women_only}."
        )
        ans = json.dumps(
            {
                "safety_score": score,
                "status": level,
                "requires_checkin": checkin,
                "summary": ", ".join(reasons) if reasons else "Normal corridor speed and verified identity.",
            }
        )
        examples.append(make_example("safepulse_scoring", prompt, ans, f"telemetry_{level}_{i // 9}"))
    return examples


def build_fare_examples() -> list:
    examples = []
    vtypes = list(FACTS["vehicle_limits_excluding_driver"].keys())
    for i in range(42):
        vt = vtypes[i % len(vtypes)]
        cfg = FACTS["vehicle_limits_excluding_driver"][vt]
        dist_km = round(2.2 + (i % 9) * 1.4, 1)
        dur_min = round(dist_km * 2.8, 0)
        night = i % 3 == 0
        base = cfg["base_fare_inr"]
        dist_cost = round(dist_km * cfg["per_km_inr"])
        time_cost = round(dur_min * cfg["per_min_inr"])
        night_bonus = 20 if night else 0
        total = round(base + dist_cost + time_cost + night_bonus)
        driver_payout = round(total * 0.95)
        platform_fee = total - driver_payout

        prompt = (
            f"Explain this WeeO RIDE {vt} fare clearly for a rider (JSON only): "
            f"distance_km={dist_km}, duration_min={int(dur_min)}, is_night={night}, demand_spike={i % 4 == 0}."
        )
        ans = json.dumps(
            {
                "vehicle_type": vt,
                "surge_multiplier": 1.0,
                "total_fare_inr": total,
                "driver_payout_inr": driver_payout,
                "platform_fee_inr": platform_fee,
                "explanation": (
                    f"₹{base} base + ₹{dist_cost} ({dist_km} km) + ₹{time_cost} ({int(dur_min)} min)"
                    + (f" + ₹20 night driver bonus" if night else "")
                    + f" = ₹{total}. ₹0 surge guarantee applies even during peak demand. Driver keeps 95% (₹{driver_payout})."
                ),
            },
            ensure_ascii=False,
        )
        examples.append(make_example("fair_fare", prompt, ans, f"fare_{vt}_{i // 7}"))
    return examples


def build_qa_and_support_examples() -> list:
    pairs = [
        ("How many passengers can sit in an Auto on WeeO RIDE?", "Auto carries a maximum of 3 passengers (excluding the driver). All 3 passenger faces must be scanned and verified before booking.", "rules_auto"),
        ("Can I book a Bike with 2 passengers?", "No. Bike allows a maximum of 1 passenger (excluding the rider/driver). Please select Auto (max 3), Mini/Sedan (max 4), or SUV (max 6).", "rules_bike"),
        ("Does a Bike ride have an in-car camera?", "No. In-car cabin cameras are disabled for Bikes and two-wheelers because mounting a cabin camera on a bike is impractical. Bike rides are protected by live GPS SafePulse, two-way phone face verification, 4-digit Ride PIN, and Stealth SOS.", "rules_bike_cam"),
        ("What is the passenger limit for SUV and Women-Only?", "SUV carries up to 6 passengers (excluding driver). Women-Only carries up to 4 passengers (excluding driver) with a mandatory RAM-only in-car camera.", "rules_limits"),
        ("What happens if a driver asks me to cancel the ride and pay cheaper off-app?", "Do not cancel. If a Women-Shield enclosed ride is cancelled, WeeO RIDE keeps a 20-minute Anti-Poaching Watch active and checks the cabin every 2 minutes. If 2 or more people remain inside, a CRITICAL OFF_APP_POACHING_ALERT is sent to Admin & authorities (112).", "anti_poaching"),
        ("What if I forget to exit or the car keeps driving after the ride finishes?", "After completing a ride on an enclosed vehicle, WeeO RIDE arms a Post-Ride >100m Watch. If the car moves more than 100 meters from drop-off while 2 or more people are still detected inside, a CRITICAL SOS alert is dispatched automatically.", "post_ride_100m"),
        ("Why does the in-car camera wait 10 seconds before raising a wrong-face alert?", "To prevent false alarms when a driver or passenger momentarily turns their head. The box turns amber with a 10-second countdown; if the face matches again within 10 seconds it turns green immediately.", "grace_10s"),
        ("Does the in-car camera record video all the time?", "No. During normal rides, frames are analysed only in volatile RAM and discarded immediately — zero continuous video is recorded or uploaded. Encrypted snapshots are stored only during SOS or confirmed alerts and auto-delete after 7 days.", "privacy_ram"),
        ("How does the 3-Lock pre-trip verification work?", "A ride cannot start until all 3 locks pass: (1) Passenger scans and verifies the driver's face from their own phone, (2) Driver scans boarding passenger(s) against booked SFace profiles, and (3) Driver enters the 4-digit Ride PIN.", "three_lock"),
        ("How do I trigger Stealth SOS without alerting the driver?", "Tap the live ETA shield 3 times rapidly or speak your secret voice code-phrase. Your screen stays completely calm while an encrypted cabin snapshot burst and live GPS are sent silently to Admin and guardians.", "stealth_sos"),
        ("Why do you keep an offline mode if production runs on cloud servers?", "In production, WeeO RIDE runs on scalable cloud servers with live maps. Offline mode provides an exhibition/workshop demo fallback when Wi-Fi is unavailable and protects riders in zero-signal areas.", "offline_mode"),
        ("Bhaiya ride cancel karne bol rahe hain, kya karoon?", "Ride cancel mat kijiye! Agar Women-Shield ride cancel hoti hai to in-car camera har 2 minute me cabin check karta hai aur 2+ log dikhne par turant Admin aur Police (112) ko alert bhej deta hai. Safe feel na ho to Stealth SOS (ETA shield par 3 tap) dabaiye.", "hinglish_poaching"),
        ("Mujhe darr lag raha hai, driver ne rasta badal diya hai.", "Aap turant Stealth SOS trigger kijiye (ETA shield par 3 baar tap karein) ya 112 dial karein. Aapka live GPS aur encrypted cabin alert turant Admin Command Center ko bhej diya jayega.", "hinglish_distress"),
        ("What is the driver payout and surge policy?", "WeeO RIDE guarantees ₹0 surge (1.0x multiplier) even during rain or peak demand. Drivers keep 95% of every fare with only a 5% platform fee.", "pricing_policy"),
        ("I left my bag in the cab. What should I do?", "Open Activity → select your completed trip ID → contact support with the trip ID. Never share your OTP or PIN. Support can message the verified driver immediately via the Admin console.", "support_lost_item"),
        ("Why does WeeO RIDE use a hybrid Women-Only + AI-shield fleet?", "Less than 1% of commercial drivers in India are women, so pure women-only fleets face night shortages. A hybrid model guarantees 24×7 availability with AI protection on every ride while 95% payouts attract more women drivers.", "market_hybrid"),
        ("What real data proves women's safety ride-hailing is needed in India?", "NCRB reports 4,48,211 crimes against women in a year (~51/hour), including 85,310 abductions and 83,344 assaults. World Bank transit studies show 80–90% of women face commuting harassment, yet only 1–6% report it. Only 9% call public transit 'very safe' (Ola Mobility Institute), while 75% of working women choose cabs primarily for safety.", "market_stats"),
        ("How are face embeddings and SOS photos protected?", "All 128-D SFace embeddings and SOS cabin snapshot bursts are AES-256 encrypted, access-controlled by role-based JWT auth, auto-deleted after 7 days (unless flagged), and tracked in an immutable audit log.", "security_aes"),
    ]
    out = []
    for q, a, g in pairs:
        out.append(make_example("safety_support_qa", q, a, g))
    # Add paraphrased variations with group separation
    paraphrases = [
        ("How many people allowed in Mini vs Sedan?", "Both Mini and Sedan allow a maximum of 4 passengers (excluding the driver). Every passenger's face must be verified at booking.", "rules_limits"),
        ("Bike pe camera kyun nahi hai?", "Bike/2-wheeler par cabin camera lagana practical nahi hai, isliye Bike rides me in-car camera band rehta hai. Unhe live GPS SafePulse, phone face verification, 4-digit PIN, aur Stealth SOS se secure kiya jata hai.", "rules_bike_cam"),
        ("Driver ka face phone se scan karna zaroori hai?", "Haan. Trip tab tak start nahi ho sakti jab tak passenger apne phone ke camera se driver ka face verify na kare (Lock 1), driver passengers ko verify na kare (Lock 2), aur 4-digit PIN match na ho (Lock 3).", "three_lock"),
        ("Head hilaane par wrong face alert aa jayega kya?", "Nahi. Camera 10 second tak wait karta hai aur amber countdown dikhata hai. Agar 10 second ke andar face wapas match ho jaye to box GREEN ho jata hai aur koi false alarm nahi bajta.", "grace_10s"),
        ("Ride khatam hone ke baad bhi agar main car me rahoon aur car chale to?", "Drop-off ke baad Post-Ride >100m Watch active rehta hai. Agar car 100 meter se zyada chale aur cabin me 2+ log dikhein, to turant CRITICAL SOS alert Admin ko jata hai.", "post_ride_100m"),
        ("Help me silently without driver knowing", "Tap the live ETA shield 3 times to trigger Stealth SOS. Your phone screen stays calm while live GPS and encrypted cabin snapshots go straight to the Admin Console. Call 112 if immediately threatened.", "stealth_sos"),
        ("What is the emergency helpline number in India?", "National Emergency: 112, Women Helpline: 1091, Police: 100, Ambulance: 108.", "emergency_nums"),
        ("Can an admin view my in-car camera live anytime?", "No. Normal operation is RAM-only with zero continuous saving or streaming. Encrypted snapshot bursts are captured only on SOS or confirmed safety alerts, and every admin view is recorded in an immutable audit log.", "privacy_ram"),
    ]
    for q, a, g in paraphrases:
        out.append(make_example("safety_support_qa", q, a, g))
    return out


def build_tool_calling_examples() -> list:
    examples = [
        ("Passenger tapped ETA shield 3 times on ride WEEO-1042 near Bailey Road.", {"tool": "trigger_stealth_sos", "args": {"ride_id": "WEEO-1042", "location": "Bailey Road", "stealth": True}}),
        ("Check telemetry for ride WEEO-2088 with 220m route deviation.", {"tool": "check_ride_telemetry", "args": {"ride_id": "WEEO-2088", "deviation_meters": 220}}),
        ("Why did my 6.5 km Mini ride cost ₹152?", {"tool": "explain_fair_fare", "args": {"vehicle_type": "Mini", "distance_km": 6.5, "reported_fare_inr": 152}}),
        ("Cancelled Women-Shield ride WEEO-3310 still shows 2 people in cab.", {"tool": "run_anti_poaching_check", "args": {"ride_id": "WEEO-3310", "occupancy_count": 2, "post_cancel": True}}),
        ("Completed ride WEEO-5120 moved 145m with 2 people inside.", {"tool": "run_post_ride_100m_check", "args": {"ride_id": "WEEO-5120", "distance_moved_m": 145, "occupancy_count": 2}}),
        ("Driver DL BR01202000123 expired last month.", {"tool": "verify_driver_documents", "args": {"doc_type": "driving_licence", "doc_number": "BR01202000123", "flag_expired": True}}),
        ("Draft a calm reply for a rider asking about a lost phone in her cab.", {"tool": "draft_support_reply", "args": {"topic": "lost_item", "tone": "calm_helpful"}}),
        ("Critical wrong-driver mismatch confirmed after 10 seconds on ride WEEO-7741.", {"tool": "escalate_to_admin", "args": {"ride_id": "WEEO-7741", "reason": "wrong_driver_10s_confirmed", "severity": "critical"}}),
        ("Rider pressed the red SOS button near Gandhi Maidan.", {"tool": "trigger_priority_sos", "args": {"location": "Gandhi Maidan", "stealth": False}}),
        ("Check passenger count on Auto WEEO-8821 booked for 3 passengers.", {"tool": "check_ride_telemetry", "args": {"ride_id": "WEEO-8821", "expected_passengers": 3, "vehicle_type": "Auto"}}),
    ]
    out = []
    for i, (prompt, payload) in enumerate(examples):
        out.append(make_example("tool_selection", f"Select the exact backend tool as JSON:\n{prompt}", json.dumps(payload), f"tool_{i}"))
    return out


def main():
    raw_all = (
        build_sos_triage_examples()
        + build_safepulse_examples()
        + build_fare_examples()
        + build_qa_and_support_examples()
        + build_tool_calling_examples()
    )

    # Deduplicate by normalized user prompt
    seen = set()
    clean = []
    for ex in raw_all:
        key = hashlib.sha256(ex["messages"][1]["content"].strip().lower().encode("utf-8")).hexdigest()
        if key in seen:
            continue
        seen.add(key)
        clean.append(ex)

    # Group-aware split (80% train / 10% val / 10% test) to prevent leakage
    groups = sorted({ex["group"] for ex in clean})
    random.shuffle(groups)
    n_groups = len(groups)
    train_g = set(groups[: int(n_groups * 0.80)])
    val_g = set(groups[int(n_groups * 0.80) : int(n_groups * 0.90)])

    train, val, test = [], [], []
    for ex in clean:
        if ex["group"] in train_g:
            train.append(ex)
        elif ex["group"] in val_g:
            val.append(ex)
        else:
            test.append(ex)

    for fname, rows in (
        ("weeo_qwen_train.jsonl", train),
        ("weeo_qwen_val.jsonl", val),
        ("weeo_qwen_test.jsonl", test),
        ("weeo_qwen_all.jsonl", clean),
    ):
        with (OUT_DIR / fname).open("w", encoding="utf-8") as fh:
            for r in rows:
                fh.write(json.dumps({"messages": r["messages"], "task": r["task"]}, ensure_ascii=False) + "\n")

    task_counts = Counter(ex["task"] for ex in clean)
    report = {
        "seed": SEED,
        "data_origin": "Curated domain-synthetic instruction dataset grounded in WeeO RIDE V2 schemas, Patna landmarks, and verified NCRB/World Bank/Oxford Economics statistics (not fabricated historical trip logs).",
        "total_unique_examples": len(clean),
        "duplicates_removed": len(raw_all) - len(clean),
        "splits": {
            "train": len(train),
            "val": len(val),
            "test": len(test),
        },
        "tasks": dict(task_counts),
        "files": [
            "processed/weeo_qwen_train.jsonl",
            "processed/weeo_qwen_val.jsonl",
            "processed/weeo_qwen_test.jsonl",
            "processed/weeo_qwen_all.jsonl",
        ],
    }
    (BASE_DIR / "dataset_report.json").write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
    print(json.dumps(report, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
