# WeeO RIDE V2 — Complete Train / Val / Test AI Dataset

This top-level **`dataset/`** folder organizes **real verified Indian public safety & road-accident statistics**, **structured ML CSVs**, **labeled OCR/ANPR/In-Car camera images**, and **Qwen3:4B ChatML JSONL splits** into standard **`train/`**, **`val/`**, and **`test/`** ML directories for training and judge review.

## Folder Layout

```text
dataset/
├── train/
│   ├── csv/          # safepulse_telemetry_train.csv (400), qwen_llm_train.csv (138)
│   ├── images/       # Stratified training images (documents_ocr, anpr_plates, incar_safety_scenarios)
│   └── llm/          # weeo_qwen_train.jsonl (138 ChatML examples)
├── val/
│   ├── csv/          # safepulse_telemetry_val.csv (50), qwen_llm_val.csv (16)
│   ├── images/       # Validation images
│   └── llm/          # weeo_qwen_val.jsonl (16 ChatML examples)
├── test/
│   ├── csv/          # safepulse_telemetry_test.csv (50), qwen_llm_test.csv (14)
│   ├── images/       # Held-out test images
│   └── llm/          # weeo_qwen_test.jsonl (14 ChatML examples)
├── reference/
│   ├── ncrb_women_safety_india_stats.csv      # NCRB 2022-23, World Bank, Ola, ORF, Oxford, Market
│   ├── bihar_patna_and_road_safety_stats.csv  # NEW: Bihar/Patna NCRB 2023 + MoRTH 2022-23 road safety
│   ├── vehicle_limits_and_pricing.csv         # Per-vehicle caps, Bike cam policy & ₹0-surge formula
│   └── patna_locations_gazetteer.csv          # Real Patna landmarks & lat/lng coordinates
├── split_manifest.csv                         # Exact train/val/test counts per modality
├── DATASET_SUMMARY.json
└── scripts/
    ├── generate_all_datasets.py               # Generates base CSVs & labeled images
    └── organize_train_test.py                 # Adds Bihar/Patna + MoRTH data & builds train/val/test
```

## Newly Added Verified Public Data (`reference/bihar_patna_and_road_safety_stats.csv`)
- **Bihar (NCRB 2023)**: `22,952` crimes against women; **Patna** ranked **#1 in Bihar** with `2,236` cases (`121.2` per lakh women) vs Muzaffarpur (`1,210`).
- **India Road Safety (MoRTH 2022–2023)**: `4,80,583` accidents & `1,72,890` fatalities in 2023 (`4,61,312` & `1,68,491` in 2022).
- **Two-Wheelers & Auto-Rickshaws**: Two-wheelers represent **`44.8%`** of fatalities (`~77,455+`), auto-rickshaws **`4.1%`** (`~7,160`), and over-speeding **`68–71%`** — directly validating our overspeeding, Bike SafePulse, and Auto safety checks.

## Rebuild Train / Val / Test Splits
```bash
backend\.venv\Scripts\python.exe dataset\scripts\generate_all_datasets.py
backend\.venv\Scripts\python.exe dataset\scripts\organize_train_test.py
```

## Data Ethics & Transparency
Public statistics in `reference/` cite official reports (**NCRB**, **MoRTH**, **World Bank**, **Ola Mobility Institute**, **ORF**, **Oxford Economics**, **Mordor Intelligence**). Synthetic training records (telemetry CSVs, Qwen JSONL/CSV, OCR/ANPR/HUD images) are explicitly labeled with **zero real personal photos or PII**.
