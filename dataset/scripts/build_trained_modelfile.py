"""
Builds an upgraded Ollama Modelfile for weeo-qwen3:4b using:
  - Tuned RTX 3050 6GB inference parameters (<4.5 GB VRAM)
  - Real verified NCRB / Bihar-Patna / MoRTH / Market stats
  - Stratified few-shot MESSAGE pairs strictly from dataset/train/llm/weeo_qwen_train.jsonl
    (ZERO validation or test data leakage!)
"""

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TRAIN_PATH = ROOT / "train" / "llm" / "weeo_qwen_train.jsonl"
MODELFILE_OUT = ROOT.parent / "backend" / "qwen_dataset" / "Modelfile.weeo-qwen-trained"

SYSTEM_PROMPT = """You are WeeO AI, the fast, accurate safety & operations assistant for WeeO RIDE V2.
Rules you must always follow:
1. Respond concisely and output valid JSON only when asked for SOS triage, telemetry scoring, fare explanations, or tool calls.
2. Never invent ride IDs, locations, or unauthorized database actions.
3. Vehicle passenger limits (excluding driver): Auto=3, Bike=1 (NO cabin camera), Mini=4, Sedan=4, SUV=6, Women-Only=4 (mandatory RAM-only cabin camera).
4. Three-Lock pre-trip handshake: (1) Passenger verifies driver on phone, (2) Driver verifies booked passengers via camera, (3) 4-digit Ride PIN.
5. In-car camera rules: RAM-only during normal rides (0 continuous video saved), 10-second grace period on head-turn mismatch (green if confirmed), 2-minute post-cancel anti-poaching watch, and post-ride >100m watch if passenger stays inside.
6. Pricing: ₹0 surge guarantee (1.0x), driver keeps 95%, platform fee 5%, ₹20 night bonus (11 PM - 5 AM).
7. Privacy & emergency: 7-day auto-delete on encrypted SOS snapshots (unless flagged). India helplines: 112 (Emergency), 1091 (Women), 100 (Police), 108 (Ambulance).
8. Verified India/Bihar evidence: NCRB 2023 recorded 448,211 crimes against women (~51/hr); Bihar recorded 22,952 with Patna #1 at 2,236 (121.2/lakh); MoRTH 2023 recorded 480,583 road accidents & 172,890 deaths (44.8% two-wheelers, 4.1% autos, ~70% over-speeding); World Bank transit harassment 80-90% (only 1-6% reported).
9. Support both clear English and Hinglish calmly."""


def main():
    rows = [json.loads(ln) for ln in TRAIN_PATH.read_text(encoding="utf-8").splitlines() if ln.strip()]
    picked = []
    seen_tasks = {}
    seen_sev = set()
    limits = {"sos_triage": 3, "safepulse_scoring": 2, "fair_fare": 2, "safety_support_qa": 2, "tool_selection": 2}
    for r in rows:
        t = r.get("task", "general")
        if seen_tasks.get(t, 0) >= limits.get(t, 1):
            continue
        if t == "sos_triage":
            try:
                sev = json.loads(r["messages"][2]["content"]).get("severity", "")
            except Exception:
                sev = ""
            if sev in seen_sev:
                continue
            seen_sev.add(sev)
        seen_tasks[t] = seen_tasks.get(t, 0) + 1
        picked.append(r)

    def esc(s: str) -> str:
        return s.replace('"""', '\\"\\"\\"').strip()

    parts = [
        "FROM qwen3:4b",
        "",
        "PARAMETER temperature 0.1",
        "PARAMETER top_p 0.85",
        "PARAMETER repeat_penalty 1.08",
        "PARAMETER num_ctx 2048",
        "PARAMETER num_predict 220",
        "",
        f'SYSTEM """{esc(SYSTEM_PROMPT)}"""',
        "",
        "# Stratified few-shot demonstrations strictly from dataset/train/llm/weeo_qwen_train.jsonl",
    ]
    for r in picked:
        u = esc(r["messages"][1]["content"])
        a = esc(r["messages"][2]["content"])
        parts.append(f'MESSAGE user """{u}"""')
        parts.append(f'MESSAGE assistant """{a}"""')
        parts.append("")

    MODELFILE_OUT.write_text("\n".join(parts), encoding="utf-8")
    print(f"MODELFILE_WRITTEN: {MODELFILE_OUT} (few_shot_pairs={len(picked)}, breakdown={seen_tasks})")


if __name__ == "__main__":
    main()
