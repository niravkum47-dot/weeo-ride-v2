import json
import time
from pathlib import Path
import httpx

OLLAMA_URL = "http://127.0.0.1:11434/api/chat"
MODEL = "weeo-qwen3:4b"
TEST_PATH = Path(__file__).resolve().parent.parent / "processed" / "weeo_qwen_test.jsonl"


def main():
    rows = [json.loads(line) for line in TEST_PATH.read_text(encoding="utf-8").splitlines() if line.strip()]
    sample = rows[:6]  # Fast live evaluation on held-out test split
    results = []
    latencies = []

    for idx, row in enumerate(sample, 1):
        msgs = row["messages"][:2]  # system + user
        is_json_task = row["task"] in ("sos_triage", "safepulse_scoring", "fair_fare", "tool_selection")
        payload = {
            "model": MODEL,
            "messages": msgs,
            "stream": False,
            "think": False,
            "options": {"temperature": 0.1, "num_predict": 180},
        }
        if is_json_task:
            payload["format"] = "json"
        t0 = time.perf_counter()
        resp = httpx.post(OLLAMA_URL, json=payload, timeout=60.0)
        dt_ms = round((time.perf_counter() - t0) * 1000.0, 1)
        latencies.append(dt_ms)
        data = resp.json()
        content = (data.get("message") or {}).get("content", "").strip()
        valid_json = True
        if is_json_task:
            try:
                json.loads(content)
            except Exception:
                valid_json = False
        results.append({
            "idx": idx,
            "task": row["task"],
            "latency_ms": dt_ms,
            "valid_json": valid_json if is_json_task else None,
            "preview": content[:140],
        })
        print(f"[{idx}/{len(sample)}] task={row['task']} latency={dt_ms}ms valid_json={valid_json if is_json_task else 'n/a'} | {content[:100]!r}")

    avg_ms = round(sum(latencies) / max(1, len(latencies)), 1)
    summary = {"model": MODEL, "evaluated": len(sample), "avg_latency_ms": avg_ms, "results": results}
    out_path = Path(__file__).resolve().parent.parent / "eval_report.json"
    out_path.write_text(json.dumps(summary, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"\nEVAL_SAVED: {out_path} (avg_latency={avg_ms} ms)")


if __name__ == "__main__":
    main()
