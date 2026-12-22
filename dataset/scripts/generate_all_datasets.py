"""
WeeO RIDE V2 — Judge-Ready Multi-Modal Dataset Builder
Generates:
  dataset/csv/         — Structured CSVs (real NCRB/World Bank stats, telemetry ML, SOS triage, pricing, Patna, Qwen CSV)
  dataset/images/      — Labeled image dataset (OCR docs, ANPR plates, In-Car Camera safety scenario cards)
  dataset/llm_jsonl/   — Copies of train/val/test ChatML JSONL splits for Qwen3:4B
  dataset/DATASET_SUMMARY.json
"""

import csv
import json
import random
import shutil
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

SEED = 42
random.seed(SEED)

ROOT = Path(__file__).resolve().parent.parent
PROJECT_ROOT = ROOT.parent
BACKEND_DIR = PROJECT_ROOT / "backend"
CSV_DIR = ROOT / "csv"
IMG_DIR = ROOT / "images"
LLM_DIR = ROOT / "llm_jsonl"

for d in (
    CSV_DIR,
    LLM_DIR,
    IMG_DIR / "documents_ocr" / "valid",
    IMG_DIR / "documents_ocr" / "flagged_expired_or_mismatch",
    IMG_DIR / "anpr_plates",
    IMG_DIR / "incar_safety_scenarios" / "normal_verified_cabin",
    IMG_DIR / "incar_safety_scenarios" / "grace_period_10s",
    IMG_DIR / "incar_safety_scenarios" / "anti_poaching_alert",
    IMG_DIR / "incar_safety_scenarios" / "post_ride_100m_alert",
):
    d.mkdir(parents=True, exist_ok=True)


def get_font(size: int, bold: bool = False):
    candidates = [
        r"C:\Windows\Fonts\arialbd.ttf" if bold else r"C:\Windows\Fonts\arial.ttf",
        r"C:\Windows\Fonts\calibrib.ttf" if bold else r"C:\Windows\Fonts\calibri.ttf",
    ]
    for path in candidates:
        if Path(path).exists():
            try:
                return ImageFont.truetype(path, size)
            except Exception:
                pass
    return ImageFont.load_default()


def write_csv(path: Path, headers: list, rows: list) -> int:
    with path.open("w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh)
        w.writerow(headers)
        w.writerows(rows)
    return len(rows)


def build_csvs() -> dict:
    counts = {}

    # 1. Real Verified India Women's Safety & Market Statistics (cited sources for judges)
    stats_rows = [
        ("India Crime", "Total Crimes Against Women (2022)", 445256, "cases/year", "NCRB Crime in India 2022", "verified_public_report"),
        ("India Crime", "Total Crimes Against Women (2023)", 448211, "cases/year", "NCRB Crime in India 2023", "verified_public_report"),
        ("India Crime", "Average Hourly Crimes Against Women", 51, "cases/hour", "NCRB 2022-2023", "verified_public_report"),
        ("India Crime", "Kidnapping & Abduction of Women (2022)", 85310, "cases/year", "NCRB 2022 (~233/day)", "verified_public_report"),
        ("India Crime", "Assault on Women - Sec 354 IPC (2022)", 83344, "cases/year", "NCRB 2022 (~228/day)", "verified_public_report"),
        ("India Crime", "Rape - Sec 376 IPC (2022)", 31516, "cases/year", "NCRB 2022", "verified_public_report"),
        ("Transit Safety", "Women Commuters Facing Transit Harassment (Low)", 80, "percent", "World Bank / Urban Transit Studies", "verified_public_report"),
        ("Transit Safety", "Women Commuters Facing Transit Harassment (High)", 90, "percent", "World Bank / Urban Transit Studies", "verified_public_report"),
        ("Transit Safety", "Transit Harassment Reported to Police (Low)", 1, "percent", "Indian Transit Safety Studies", "verified_public_report"),
        ("Transit Safety", "Transit Harassment Reported to Police (High)", 6, "percent", "Indian Transit Safety Studies", "verified_public_report"),
        ("Transit Safety", "Women Calling Public Transit 'Very Safe'", 9, "percent", "Ola Mobility Institute", "verified_public_report"),
        ("Transit Safety", "Women Viewing Public Transit Unsafe", 57, "percent", "Observer Research Foundation (ORF)", "verified_public_report"),
        ("Transit Safety", "Women Feeling Unsafe in Last-Mile Transit", 82, "percent", "ORF / Urban Safety Surveys (77-88%)", "verified_public_report"),
        ("Transit Safety", "Women Still Anxious in Regular Cab Apps", 38, "percent", "Sheshakti Suraksha Survey", "verified_public_report"),
        ("Market Demand", "Working Women Choosing Cabs Primarily for Safety", 75, "percent", "Oxford Economics / Business Standard", "verified_public_report"),
        ("Market Demand", "Female Commercial Drivers in India", 1, "percent (<1%)", "PolicyCircle / Economic Survey", "verified_public_report"),
        ("Market Demand", "Female Labour Force Participation Rate (FLFPR)", 41.7, "percent", "India Economic Survey", "verified_public_report"),
        ("Market Growth", "India Taxi Market Size (2025 est. midpoint)", 12.2, "USD billion", "Mordor Intelligence (10.7-13.7B)", "verified_public_report"),
        ("Market Growth", "India Taxi Market Forecast (2031-32 est. midpoint)", 33.5, "USD billion", "Mordor Intelligence (31-36B)", "verified_public_report"),
        ("Market Growth", "EV Ride-Hailing Forecast (2030)", 3.18, "USD billion", "MarqStats (31.04% CAGR)", "verified_public_report"),
        ("Economic Impact", "Additional Women Entering Urban Workforce via Safe Rides", 500000, "women+", "Oxford Economics / Uber Study", "verified_public_report"),
    ]
    counts["ncrb_women_safety_india_stats.csv"] = write_csv(
        CSV_DIR / "ncrb_women_safety_india_stats.csv",
        ["category", "metric", "value", "unit", "source", "data_origin"],
        stats_rows,
    )

    # 2. Vehicle Limits & Zero-Surge Pricing
    v_rows = [
        ("Auto", 3, "yes", "optional_mandatory_if_women_shield", 35, 11.0, 1.5, 20, 1.0, 95, 5),
        ("Bike", 1, "no", "disabled_2_wheeler_gps_and_phone_face_only", 20, 6.0, 1.0, 20, 1.0, 95, 5),
        ("Mini", 4, "yes", "optional_mandatory_if_women_shield", 50, 13.0, 1.8, 20, 1.0, 95, 5),
        ("Sedan", 4, "yes", "optional_mandatory_if_women_shield", 65, 16.0, 2.0, 20, 1.0, 95, 5),
        ("SUV", 6, "yes", "optional_mandatory_if_women_shield", 90, 20.0, 2.5, 20, 1.0, 95, 5),
        ("Women-Only", 4, "yes", "mandatory_ram_only_plus_2min_anti_poaching", 55, 13.0, 1.8, 20, 1.0, 95, 5),
    ]
    counts["vehicle_limits_and_pricing.csv"] = write_csv(
        CSV_DIR / "vehicle_limits_and_pricing.csv",
        [
            "vehicle_type", "max_passengers_excl_driver", "incar_camera_supported",
            "camera_policy", "base_fare_inr", "per_km_inr", "per_min_inr",
            "night_bonus_inr", "surge_multiplier", "driver_payout_pct", "platform_fee_pct",
        ],
        v_rows,
    )

    # 3. SafePulse Telemetry ML Training CSV (500 labeled rows, transparent synthetic origin)
    tel_rows = []
    vtypes = ["Auto", "Bike", "Mini", "Sedan", "SUV", "Women-Only"]
    for i in range(500):
        vt = vtypes[i % len(vtypes)]
        is_night = 1 if (i % 5 in (1, 3)) else 0
        women_only = 1 if (vt == "Women-Only" or i % 3 == 0) else 0
        face_verified = 0 if (i % 17 == 0) else 1
        bucket = i % 10
        if bucket < 6:
            # Normal safe ride
            speed = round(random.uniform(16, 48), 1)
            dev = round(random.uniform(0, 65), 1)
            stop = round(random.uniform(0, 22), 1)
            harsh_brake = 0
            label = "SAFE_ON_CORRIDOR"
        elif bucket < 8:
            # Caution: minor deviation / stop
            speed = round(random.uniform(0, 58), 1)
            dev = round(random.uniform(80, 148), 1)
            stop = round(random.uniform(25, 65), 1)
            harsh_brake = 1 if i % 4 == 0 else 0
            label = "CAUTION_CHECK_IN"
        else:
            # High-risk anomaly: big deviation, long stop, or overspeeding
            speed = round(random.uniform(72, 102) if i % 2 == 0 else random.uniform(0, 12), 1)
            dev = round(random.uniform(155, 420), 1)
            stop = round(random.uniform(60, 240), 1)
            harsh_brake = 1 if i % 3 == 0 else 0
            label = "ALERT_SOS_REVIEW"

        score = 98
        if dev > 150:
            score -= 36
        elif dev > 80:
            score -= 14
        if stop >= 60:
            score -= 22
        if speed >= 70:
            score -= 18
        if harsh_brake:
            score -= 8
        if is_night and (dev > 80 or stop >= 60):
            score -= 12
        if not face_verified:
            score -= 24
        score = max(10, min(100, score))
        split = "train" if i < 400 else ("val" if i < 450 else "test")
        tel_rows.append([
            f"TEL-{1000+i}", vt, speed, dev, stop, harsh_brake, is_night,
            face_verified, women_only, score, label, split, "simulated_for_ml_training"
        ])
    counts["safepulse_telemetry_dataset.csv"] = write_csv(
        CSV_DIR / "safepulse_telemetry_dataset.csv",
        [
            "sample_id", "vehicle_type", "speed_kmh", "deviation_meters", "stopped_seconds",
            "harsh_braking", "is_night", "face_verified", "women_only",
            "safety_score_0_100", "risk_label", "split", "data_origin",
        ],
        tel_rows,
    )

    # 4. Patna Locations Gazetteer CSV
    patna_places = [
        ("Patna Junction", 25.6030, 85.1376, "Rail Hub"),
        ("Boring Road Crossing", 25.6165, 85.1190, "Commercial / Coaching"),
        ("Gandhi Maidan", 25.6185, 85.1447, "Central Landmark"),
        ("Kankarbagh", 25.5988, 85.1585, "Residential"),
        ("Bailey Road", 25.6093, 85.1066, "Main Arterial"),
        ("AIIMS Patna", 25.5624, 85.0411, "Hospital"),
        ("Danapur Station", 25.6152, 85.0415, "Rail Hub"),
        ("Jay Prakash Narayan Airport", 25.5913, 85.0880, "Airport"),
        ("Rajendra Nagar Terminal", 25.6019, 85.1636, "Rail Hub"),
        ("Fraser Road", 25.6105, 85.1398, "Business District"),
        ("Dakbunglow Crossing", 25.6099, 85.1379, "Central Junction"),
        ("Patliputra Colony", 25.6295, 85.1072, "Residential"),
    ]
    counts["patna_locations_gazetteer.csv"] = write_csv(
        CSV_DIR / "patna_locations_gazetteer.csv",
        ["landmark_name", "lat", "lng", "zone_type"],
        patna_places,
    )

    # 5. SOS Triage & Qwen LLM Instructions CSV (mirroring processed JSONL)
    qwen_all_path = BACKEND_DIR / "qwen_dataset" / "processed" / "weeo_qwen_all.jsonl"
    qwen_csv_rows = []
    if qwen_all_path.exists():
        for idx, line in enumerate(qwen_all_path.read_text(encoding="utf-8").splitlines(), 1):
            if not line.strip():
                continue
            obj = json.loads(line)
            msgs = obj.get("messages", [])
            user_txt = msgs[1]["content"] if len(msgs) > 1 else ""
            asst_txt = msgs[2]["content"] if len(msgs) > 2 else ""
            qwen_csv_rows.append([idx, obj.get("task", "general"), user_txt, asst_txt, "domain_synthetic_grounded"])
    counts["qwen_llm_instructions.csv"] = write_csv(
        CSV_DIR / "qwen_llm_instructions.csv",
        ["id", "task", "user_prompt", "expected_assistant_response", "data_origin"],
        qwen_csv_rows,
    )

    # Copy JSONL splits cleanly into top-level dataset/llm_jsonl/
    for name in ("weeo_qwen_train.jsonl", "weeo_qwen_val.jsonl", "weeo_qwen_test.jsonl", "weeo_qwen_all.jsonl"):
        src = BACKEND_DIR / "qwen_dataset" / "processed" / name
        if src.exists():
            shutil.copy2(src, LLM_DIR / name)

    return counts


def make_doc_card(out_path: Path, title: str, fields: list, badge_text: str, badge_color: tuple):
    img = Image.new("RGB", (640, 380), (248, 250, 252))
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, 640, 58], fill=(0, 0, 0))
    d.rectangle([0, 58, 640, 66], fill=(198, 224, 0))
    d.text((20, 16), title, fill=(255, 255, 255), font=get_font(22, bold=True))
    d.rounded_rectangle([420, 12, 620, 46], radius=8, fill=badge_color)
    d.text((435, 19), badge_text, fill=(255, 255, 255) if badge_color[0] > 180 else (0, 0, 0), font=get_font(15, bold=True))

    y = 95
    for k, v in fields:
        d.text((28, y), f"{k}:", fill=(100, 116, 139), font=get_font(16, bold=True))
        d.text((220, y), v, fill=(15, 23, 42), font=get_font(18, bold=True))
        y += 46

    d.rectangle([24, 326, 616, 360], fill=(241, 245, 249), outline=(203, 213, 225))
    d.text((38, 335), "WeeO RIDE V2  •  SYNTHETIC OCR TRAINING SAMPLE (NO REAL PII)", fill=(71, 85, 105), font=get_font(12, bold=True))
    img.save(out_path, "JPEG", quality=92)
    return img.size


def make_plate_img(out_path: Path, plate_text: str, is_ev: bool = False):
    bg = (22, 163, 74) if is_ev else (255, 255, 255)
    fg = (255, 255, 255) if is_ev else (15, 23, 42)
    img = Image.new("RGB", (520, 150), bg)
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([8, 8, 512, 142], radius=14, outline=(0, 0, 0), width=6)
    d.rectangle([16, 16, 68, 134], fill=(29, 78, 216))
    d.text((25, 62), "IND", fill=(255, 255, 255), font=get_font(18, bold=True))
    d.text((92, 46), plate_text, fill=fg, font=get_font(48, bold=True))
    img.save(out_path, "JPEG", quality=92)
    return img.size


def make_incar_hud_card(out_path: Path, header: str, count_badge: str, badge_bg: tuple, boxes: list, footer_note: str):
    img = Image.new("RGB", (640, 420), (18, 20, 24))
    d = ImageDraw.Draw(img)
    # Cabin grid lines
    for gx in range(0, 640, 80):
        d.line([(gx, 0), (gx, 420)], fill=(32, 36, 44), width=1)
    for gy in range(0, 420, 60):
        d.line([(0, gy), (640, gy)], fill=(32, 36, 44), width=1)

    # Top HUD pills
    d.rounded_rectangle([14, 14, 340, 44], radius=6, fill=(0, 0, 0), outline=(198, 224, 0), width=1)
    d.text((24, 21), header, fill=(198, 224, 0), font=get_font(13, bold=True))
    d.rounded_rectangle([465, 14, 626, 46], radius=8, fill=badge_bg)
    d.text((480, 21), count_badge, fill=(255, 255, 255) if badge_bg[0] > 180 else (0, 0, 0), font=get_font(15, bold=True))

    # Person bounding boxes
    for (x1, y1, x2, y2, lbl, col) in boxes:
        d.rectangle([x1, y1, x2, y2], outline=col, width=4)
        # Subtle silhouette inside box
        cx = (x1 + x2) // 2
        d.ellipse([cx - 34, y1 + 28, cx + 34, y1 + 102], outline=(148, 163, 184), width=2)
        d.arc([cx - 60, y1 + 110, cx + 60, y2 + 40], 180, 360, fill=(148, 163, 184), width=2)
        d.rectangle([x1, y1 - 24, min(630, x1 + max(150, len(lbl) * 9)), y1], fill=col)
        d.text((x1 + 8, y1 - 20), lbl, fill=(255, 255, 255) if col[0] > 180 and col[1] < 100 else (0, 0, 0), font=get_font(13, bold=True))

    # Footer
    d.rectangle([0, 376, 640, 420], fill=(0, 0, 0))
    d.text((18, 390), footer_note, fill=(228, 228, 231), font=get_font(13, bold=True))
    img.save(out_path, "JPEG", quality=92)
    return img.size


def build_images() -> list:
    manifest = []

    # Valid OCR documents
    valid_docs = [
        ("dl_valid_sunita.jpg", "DRIVING LICENCE (BIHAR)", [("Name", "Sunita Devi"), ("DL No", "BR01-2021-004821"), ("Vehicle", "LMV-TR / Cab"), ("Valid Till", "2031-08-15")], "VALID [OK]", (198, 224, 0)),
        ("rc_valid_swift.jpg", "VEHICLE RC (BIHAR)", [("Owner", "Sunita Devi"), ("Reg No", "BR 01 PW 4821"), ("Model", "Maruti Swift ZXi"), ("Valid Till", "2035-04-10")], "VALID [OK]", (198, 224, 0)),
        ("ins_valid_ev.jpg", "COMMERCIAL INSURANCE", [("Insured", "Kavita Kumari"), ("Plate", "BR 01 EV 2094"), ("Policy", "INS-8841209"), ("Valid Till", "2028-11-30")], "VALID [OK]", (198, 224, 0)),
        ("id_valid_gov.jpg", "VERIFIED GOVT ID (SYNTHETIC)", [("Name", "Meera Yadav"), ("Gender", "Female"), ("ID Ref", "XXXX-XXXX-4912"), ("City", "Patna, Bihar")], "VERIFIED [OK]", (198, 224, 0)),
    ]
    for fname, title, fields, badge, col in valid_docs:
        p = IMG_DIR / "documents_ocr" / "valid" / fname
        w, h = make_doc_card(p, title, fields, badge, col)
        manifest.append([str(p.relative_to(ROOT)).replace("\\", "/"), "documents_ocr", "valid", w, h, "synthetic_ocr_training"])

    # Flagged / Expired OCR documents
    bad_docs = [
        ("dl_expired_test.jpg", "DRIVING LICENCE (BIHAR)", [("Name", "Demo Driver"), ("DL No", "BR01-2014-001122"), ("Vehicle", "LMV-TR / Cab"), ("Valid Till", "2021-03-10")], "EXPIRED [X]", (225, 29, 72)),
        ("rc_mismatch_plate.jpg", "VEHICLE RC (BIHAR)", [("Owner", "Unknown Holder"), ("Reg No", "BR 01 ZZ 9999"), ("Expected", "BR 01 PW 4821"), ("Status", "Plate Mismatch")], "FLAGGED [X]", (225, 29, 72)),
        ("ins_expired_test.jpg", "COMMERCIAL INSURANCE", [("Insured", "Test Unit"), ("Plate", "BR 01 AA 3108"), ("Policy", "INS-0091234"), ("Valid Till", "2022-01-01")], "EXPIRED [X]", (225, 29, 72)),
    ]
    for fname, title, fields, badge, col in bad_docs:
        p = IMG_DIR / "documents_ocr" / "flagged_expired_or_mismatch" / fname
        w, h = make_doc_card(p, title, fields, badge, col)
        manifest.append([str(p.relative_to(ROOT)).replace("\\", "/"), "documents_ocr", "flagged_expired_or_mismatch", w, h, "synthetic_ocr_training"])

    # ANPR Plates
    plates = [
        ("BR01PW4821.jpg", "BR 01 PW 4821", False),
        ("BR01EV2094.jpg", "BR 01 EV 2094", True),
        ("BR01CD7712.jpg", "BR 01 CD 7712", False),
        ("BR01AA3108.jpg", "BR 01 AA 3108", False),
        ("BR01EV6650.jpg", "BR 01 EV 6650", True),
    ]
    for fname, txt, is_ev in plates:
        p = IMG_DIR / "anpr_plates" / fname
        w, h = make_plate_img(p, txt, is_ev=is_ev)
        manifest.append([str(p.relative_to(ROOT)).replace("\\", "/"), "anpr_plates", "ev_plate" if is_ev else "standard_plate", w, h, "synthetic_anpr_training"])

    # In-Car Camera Safety Scenario Reference Cards (matching live UI HUD)
    scenarios = [
        ("normal_verified_cabin", "cabin_normal_2of2.jpg", "RAM-ONLY • LIVE PERSON BOXES", "COUNT: 2 / 2", (198, 224, 0),
         [(85, 110, 275, 340, "Driver • Sunita ✓", (198, 224, 0)), (360, 120, 550, 340, "Passenger #1 ✓", (198, 224, 0))],
         "NORMAL: Verified driver + 1 booked passenger • 0 continuous video recorded."),
        ("normal_verified_cabin", "cabin_normal_auto_3pass.jpg", "RAM-ONLY • AUTO (MAX 3 PASS)", "COUNT: 4 / 4", (198, 224, 0),
         [(35, 120, 175, 330, "Driver ✓", (198, 224, 0)), (185, 130, 320, 330, "Pass #1 ✓", (198, 224, 0)), (330, 130, 465, 330, "Pass #2 ✓", (198, 224, 0)), (475, 130, 605, 330, "Pass #3 ✓", (198, 224, 0))],
         "NORMAL: Full Auto capacity (1 driver + 3 verified passengers) matched."),
        ("grace_period_10s", "cabin_grace_headturn_7s.jpg", "RAM-ONLY • 10s GRACE TIMER", "VERIFYING: 7s", (245, 158, 11),
         [(100, 115, 290, 340, "Verifying face… 7s", (245, 158, 11)), (365, 120, 545, 340, "Passenger #1 ✓", (198, 224, 0))],
         "GRACE PERIOD: Head moved — waits 10s before SOS; turns GREEN if confirmed."),
        ("anti_poaching_alert", "cabin_poaching_2ppl_cancelled.jpg", "WOMEN-SHIELD 2-MIN CHECK", "ALERT: 2 / 1", (225, 29, 72),
         [(85, 110, 275, 340, "Driver • Sunita", (198, 224, 0)), (355, 115, 555, 340, "ALERT: Off-App #2!", (225, 29, 72))],
         "CRITICAL OFF_APP_POACHING_ALERT: 2 people in CANCELLED cab → Admin & 112!"),
        ("post_ride_100m_alert", "cabin_post_ride_140m.jpg", "POST-RIDE >100m WATCH", "140m / 100m!", (225, 29, 72),
         [(85, 110, 275, 340, "Driver • Sunita", (198, 224, 0)), (355, 115, 555, 340, "STILL IN CAR (>100m)", (225, 29, 72))],
         "CRITICAL POST_RIDE_PASSENGER_STILL_IN_CAR: Moved 140m after drop-off!"),
    ]
    for folder, fname, hdr, badge, bbg, boxes, foot in scenarios:
        p = IMG_DIR / "incar_safety_scenarios" / folder / fname
        w, h = make_incar_hud_card(p, hdr, badge, bbg, boxes, foot)
        manifest.append([str(p.relative_to(ROOT)).replace("\\", "/"), "incar_safety_scenarios", folder, w, h, "synthetic_visual_scenario"])

    write_csv(
        IMG_DIR / "images_manifest.csv",
        ["relative_path", "category", "class_label", "width_px", "height_px", "data_origin"],
        manifest,
    )
    return manifest


def main():
    csv_counts = build_csvs()
    img_manifest = build_images()
    summary = {
        "seed": SEED,
        "folder": "dataset/",
        "csv_row_counts": csv_counts,
        "total_csv_rows": sum(csv_counts.values()),
        "total_labeled_images": len(img_manifest),
        "llm_jsonl_files": [
            "llm_jsonl/weeo_qwen_train.jsonl",
            "llm_jsonl/weeo_qwen_val.jsonl",
            "llm_jsonl/weeo_qwen_test.jsonl",
            "llm_jsonl/weeo_qwen_all.jsonl",
        ],
        "transparency_note": (
            "Public research statistics in ncrb_women_safety_india_stats.csv are sourced from NCRB, World Bank, "
            "Ola Mobility Institute, Oxford Economics, ORF, and Mordor Intelligence. Telemetry rows, LLM examples, "
            "and images are clearly labeled synthetic training/demo samples with zero real personal PII."
        ),
    }
    (ROOT / "DATASET_SUMMARY.json").write_text(json.dumps(summary, indent=2, ensure_ascii=False), encoding="utf-8")
    print(json.dumps(summary, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
