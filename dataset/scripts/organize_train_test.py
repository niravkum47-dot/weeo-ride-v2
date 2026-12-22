"""
Adds newly gathered real Bihar/Patna NCRB + MoRTH road safety data and arranges
all WeeO RIDE V2 datasets into standard ML train/val/test folder layouts:
  dataset/
    train/{csv, images, llm}/
    val/{csv, images, llm}/
    test/{csv, images, llm}/
    reference/                (verified public reports & domain facts)
    split_manifest.csv
    DATASET_SUMMARY.json
"""

import csv
import json
import random
import shutil
from collections import defaultdict
from pathlib import Path

SEED = 42
random.seed(SEED)

ROOT = Path(__file__).resolve().parent.parent
CSV_DIR = ROOT / "csv"
IMG_DIR = ROOT / "images"
LLM_DIR = ROOT / "llm_jsonl"
REF_DIR = ROOT / "reference"

for split in ("train", "val", "test"):
    for sub in ("csv", "images", "llm"):
        (ROOT / split / sub).mkdir(parents=True, exist_ok=True)
REF_DIR.mkdir(parents=True, exist_ok=True)


def write_csv(path: Path, headers: list, rows: list) -> int:
    with path.open("w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh)
        w.writerow(headers)
        w.writerows(rows)
    return len(rows)


def read_csv(path: Path):
    with path.open("r", encoding="utf-8") as fh:
        r = list(csv.reader(fh))
    return r[0], r[1:]


def add_new_public_data() -> int:
    rows = [
        ("Bihar Women Safety", "Total Crimes Against Women in Bihar (2023)", 22952, "cases/year", "NCRB / State Police 2023", "verified_public_report"),
        ("Patna Women Safety", "Total Crimes Against Women in Patna District (2023)", 2236, "cases/year", "NCRB District Data 2023 (#1 in Bihar)", "verified_public_report"),
        ("Patna Women Safety", "Patna Crime Rate Against Women (2023)", 121.2, "per lakh women", "NCRB / Dataful 2023", "verified_public_report"),
        ("Bihar Comparison", "Muzaffarpur Crimes Against Women (2023)", 1210, "cases/year", "NCRB District Data 2023 (#2 in Bihar)", "verified_public_report"),
        ("India Road Safety", "Total Road Accidents (2022)", 461312, "accidents/year", "MoRTH Road Accidents in India 2022", "verified_public_report"),
        ("India Road Safety", "Total Road Fatalities (2022)", 168491, "deaths/year", "MoRTH Road Accidents in India 2022", "verified_public_report"),
        ("India Road Safety", "Total Road Accidents (2023)", 480583, "accidents/year", "MoRTH Road Accidents in India 2023 (+4.2%)", "verified_public_report"),
        ("India Road Safety", "Total Road Fatalities (2023)", 172890, "deaths/year", "MoRTH Road Accidents in India 2023 (+2.6%)", "verified_public_report"),
        ("2-Wheeler Risk", "Two-Wheeler Share of Total Road Fatalities (2022)", 44.5, "percent", "MoRTH 2022 (~74,978 deaths)", "verified_public_report"),
        ("2-Wheeler Risk", "Two-Wheeler Share of Total Road Fatalities (2023)", 44.8, "percent", "MoRTH 2023 (~77,455+ deaths)", "verified_public_report"),
        ("Auto-Rickshaw Risk", "Three-Wheeler/Auto Share of Fatalities (2022)", 3.9, "percent", "MoRTH 2022 (~6,570 deaths)", "verified_public_report"),
        ("Auto-Rickshaw Risk", "Three-Wheeler/Auto Share of Fatalities (2023)", 4.1, "percent", "MoRTH 2023 (~7,160 deaths)", "verified_public_report"),
        ("Driver Behavior", "Fatalities Linked to Over-Speeding", 70, "percent (68-71%)", "MoRTH 2022-2023", "verified_public_report"),
        ("Demographics", "Share of Victims Aged 18-45 Years", 66.5, "percent", "MoRTH 2022-2023", "verified_public_report"),
    ]
    out_path = CSV_DIR / "bihar_patna_and_road_safety_stats.csv"
    n = write_csv(out_path, ["category", "metric", "value", "unit", "source", "data_origin"], rows)
    shutil.copy2(out_path, REF_DIR / out_path.name)
    return n


def copy_reference_files():
    for fname in (
        "ncrb_women_safety_india_stats.csv",
        "vehicle_limits_and_pricing.csv",
        "patna_locations_gazetteer.csv",
    ):
        src = CSV_DIR / fname
        if src.exists():
            shutil.copy2(src, REF_DIR / fname)


def split_telemetry_csv(manifest_rows: list):
    hdr, rows = read_csv(CSV_DIR / "safepulse_telemetry_dataset.csv")
    split_idx = hdr.index("split")
    buckets = {"train": [], "val": [], "test": []}
    for r in rows:
        sp = r[split_idx] if r[split_idx] in buckets else "train"
        buckets[sp].append(r)
    for sp, srows in buckets.items():
        out = ROOT / sp / "csv" / f"safepulse_telemetry_{sp}.csv"
        n = write_csv(out, hdr, srows)
        manifest_rows.append([sp, "csv_tabular", f"{sp}/csv/{out.name}", n])


def split_llm_jsonl_and_csv(manifest_rows: list):
    for sp in ("train", "val", "test"):
        src = LLM_DIR / f"weeo_qwen_{sp}.jsonl"
        if not src.exists():
            continue
        dst_jsonl = ROOT / sp / "llm" / f"weeo_qwen_{sp}.jsonl"
        shutil.copy2(src, dst_jsonl)
        lines = [ln for ln in src.read_text(encoding="utf-8").splitlines() if ln.strip()]
        manifest_rows.append([sp, "llm_jsonl", f"{sp}/llm/{dst_jsonl.name}", len(lines)])

        csv_rows = []
        for idx, ln in enumerate(lines, 1):
            obj = json.loads(ln)
            msgs = obj.get("messages", [])
            user_txt = msgs[1]["content"] if len(msgs) > 1 else ""
            asst_txt = msgs[2]["content"] if len(msgs) > 2 else ""
            csv_rows.append([idx, obj.get("task", "general"), user_txt, asst_txt, sp, "domain_synthetic_grounded"])
        dst_csv = ROOT / sp / "csv" / f"qwen_llm_{sp}.csv"
        n = write_csv(dst_csv, ["id", "task", "user_prompt", "expected_assistant_response", "split", "data_origin"], csv_rows)
        manifest_rows.append([sp, "csv_llm_mirror", f"{sp}/csv/{dst_csv.name}", n])


def split_images_stratified(manifest_rows: list):
    hdr, rows = read_csv(IMG_DIR / "images_manifest.csv")
    by_class = defaultdict(list)
    for r in rows:
        rel_path, category, cls_lbl = r[0], r[1], r[2]
        by_class[f"{category}/{cls_lbl}"].append(r)

    counts = {"train": 0, "val": 0, "test": 0}
    for cls_key, items in sorted(by_class.items()):
        random.shuffle(items)
        n = len(items)
        for i, r in enumerate(items):
            if n == 1:
                sp = "train"
            elif n == 2:
                sp = "train" if i == 0 else "test"
            else:
                if i == 0:
                    sp = "test"
                elif i == 1 and n >= 4:
                    sp = "val"
                else:
                    sp = "train"
            src = ROOT / r[0]
            dst_dir = ROOT / sp / "images" / r[1] / r[2]
            dst_dir.mkdir(parents=True, exist_ok=True)
            if src.exists():
                shutil.copy2(src, dst_dir / src.name)
                counts[sp] += 1

    for sp in ("train", "val", "test"):
        manifest_rows.append([sp, "images_labeled", f"{sp}/images/", counts[sp]])


def main():
    new_pub_rows = add_new_public_data()
    copy_reference_files()

    manifest_rows = []
    split_telemetry_csv(manifest_rows)
    split_llm_jsonl_and_csv(manifest_rows)
    split_images_stratified(manifest_rows)
    manifest_rows.append(["reference", "csv_public_stats", "reference/bihar_patna_and_road_safety_stats.csv", new_pub_rows])

    write_csv(
        ROOT / "split_manifest.csv",
        ["split", "modality", "path", "sample_count"],
        manifest_rows,
    )

    summary = {
        "seed": SEED,
        "new_verified_public_rows_added": new_pub_rows,
        "layout": {
            "train": "dataset/train/{csv, images, llm}/",
            "val": "dataset/val/{csv, images, llm}/",
            "test": "dataset/test/{csv, images, llm}/",
            "reference": "dataset/reference/ (verified NCRB, Bihar/Patna, MoRTH, World Bank, Ola, Oxford)",
        },
        "manifest": [
            {"split": r[0], "modality": r[1], "path": r[2], "sample_count": r[3]}
            for r in manifest_rows
        ],
    }
    (ROOT / "DATASET_SUMMARY.json").write_text(json.dumps(summary, indent=2, ensure_ascii=False), encoding="utf-8")
    print(json.dumps(summary, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
