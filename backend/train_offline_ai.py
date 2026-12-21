import io
import json
import os
import random
import shutil
import subprocess
import time
import urllib.request
import zipfile
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Tuple

import joblib
import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics import accuracy_score, f1_score, mean_absolute_error, r2_score
from sklearn.model_selection import train_test_split
from sklearn.neural_network import MLPClassifier, MLPRegressor
from sklearn.pipeline import FeatureUnion, Pipeline
from sklearn.preprocessing import StandardScaler

BASE_DIR = Path(__file__).resolve().parent
MODELS_DIR = BASE_DIR / "ai_models"
MODELS_DIR.mkdir(parents=True, exist_ok=True)

TELEMETRY_MODEL_PATH = MODELS_DIR / "safepulse_telemetry_mlp.joblib"
NLP_MODEL_PATH = MODELS_DIR / "safepulse_nlp_intent.joblib"
LIVENESS_MODEL_PATH = MODELS_DIR / "safepulse_liveness_mlp.joblib"
TRAINING_REPORT_PATH = MODELS_DIR / "training_report.json"

VOSK_DIR = MODELS_DIR / "vosk-model-small-en-in-0.4"
VOSK_URL = "https://alphacephei.com/vosk/models/vosk-model-small-en-in-0.4.zip"


# ---------------------------------------------------------------------------
# 1. SYNTHESIZE REALISTIC INDIAN RIDE TELEMETRY DATASET & TRAIN NEURAL MLP
# ---------------------------------------------------------------------------
def _build_telemetry_dataset(n_samples: int = 2600, seed: int = 42) -> Tuple[np.ndarray, np.ndarray, List[str]]:
    rng = np.random.default_rng(seed)
    X_rows: List[List[float]] = []
    y_score: List[float] = []
    y_class: List[str] = []

    for i in range(n_samples):
        bucket = i % 5
        if bucket == 0:
            # Normal safe ride on Electric Blue corridor
            speed = rng.uniform(18.0, 56.0)
            dev_m = rng.uniform(0.0, 55.0)
            stop_s = rng.uniform(0.0, 6.0)
            is_night = float(rng.choice([0.0, 1.0], p=[0.6, 0.4]))
            face_ok = float(rng.choice([1.0, 0.0], p=[0.9, 0.1]))
            women_only = float(rng.choice([1.0, 0.0], p=[0.85, 0.15]))
            label = "SAFE_ON_CORRIDOR"
        elif bucket == 1:
            # Normal urban traffic / signal hold (<15s or mild parallel road <120m)
            speed = rng.uniform(0.0, 16.0)
            dev_m = rng.uniform(25.0, 125.0)
            stop_s = rng.uniform(4.0, 14.2)
            is_night = float(rng.choice([0.0, 1.0], p=[0.55, 0.45]))
            face_ok = float(rng.choice([1.0, 0.0], p=[0.8, 0.2]))
            women_only = float(rng.choice([1.0, 0.0], p=[0.8, 0.2]))
            label = "MINOR_URBAN_TRAFFIC"
        elif bucket == 2:
            # Route deviation anomaly (>150m - 280m off verified route)
            speed = rng.uniform(20.0, 65.0)
            dev_m = rng.uniform(152.0, 295.0)
            stop_s = rng.uniform(0.0, 12.0)
            is_night = float(rng.choice([0.0, 1.0], p=[0.45, 0.55]))
            face_ok = float(rng.choice([1.0, 0.0], p=[0.7, 0.3]))
            women_only = float(rng.choice([1.0, 0.0], p=[0.75, 0.25]))
            label = "ROUTE_DEVIATION_ANOMALY"
        elif bucket == 3:
            # Unscheduled stop anomaly (>15.5s - 75s stop)
            speed = rng.uniform(0.0, 3.0)
            dev_m = rng.uniform(10.0, 190.0)
            stop_s = rng.uniform(15.5, 75.0)
            is_night = float(rng.choice([0.0, 1.0], p=[0.35, 0.65]))
            face_ok = float(rng.choice([1.0, 0.0], p=[0.7, 0.3]))
            women_only = float(rng.choice([1.0, 0.0], p=[0.75, 0.25]))
            label = "UNSCHEDULED_STOP_ALERT"
        else:
            # Severe corridor breach (large detour + night / unscheduled stop / high speed)
            speed = rng.choice([0.0, rng.uniform(65.0, 105.0)])
            dev_m = rng.uniform(230.0, 520.0)
            stop_s = rng.uniform(16.0, 95.0) if speed < 5.0 else rng.uniform(0.0, 10.0)
            is_night = float(rng.choice([1.0, 0.0], p=[0.78, 0.22]))
            face_ok = float(rng.choice([0.0, 1.0], p=[0.6, 0.4]))
            women_only = float(rng.choice([0.0, 1.0], p=[0.5, 0.5]))
            label = "HIGH_RISK_CORRIDOR_BREACH"

        # Target safety confidence score (12 - 99.5)
        score = 99.2
        if not face_ok:
            score -= 6.0
        if is_night and not women_only:
            score -= 7.5
        if dev_m > 60:
            score -= min(54.0, (dev_m - 60.0) * 0.165)
        if stop_s > 10:
            score -= min(34.0, (stop_s - 10.0) * 0.62)
        if speed > 80:
            score -= min(18.0, (speed - 80.0) * 0.55)
        score += rng.normal(0.0, 0.9)
        score = float(np.clip(score, 12.0, 99.5))

        X_rows.append([speed, dev_m, stop_s, is_night, face_ok, women_only])
        y_score.append(score)
        y_class.append(label)

    return np.array(X_rows, dtype=np.float64), np.array(y_score, dtype=np.float64), y_class


# ---------------------------------------------------------------------------
# 2. CURATE + AUGMENT INDIAN ENGLISH & HINGLISH NLP SAFETY / FARE DATASET
# ---------------------------------------------------------------------------
def _build_nlp_dataset(seed: int = 42) -> Tuple[List[str], List[str]]:
    random.seed(seed)
    templates: Dict[str, List[str]] = {
        "STEALTH_CODE_DISTRESS": [
            "can we stop at the medical store",
            "please stop near a medical store",
            "can we halt at the pharmacy ahead",
            "bhaiya medical store pe rokna ek minute",
            "is there a 24x7 chemist or medical shop on the way",
            "stop at apollo pharmacy please",
            "did you give bruno the blue medicine tonight",
            "mom did papa take the blue tablet from the medical store",
            "i need to pick up medicine from the medical store",
            "can you pull over at the chemist shop",
            "let us stop at the medical store for two minutes",
            "medikal store par gaadi rok do",
            "need to buy emergency medicine at pharmacy",
            "can we stop by a medical store right now",
            "please check if medical store is open nearby",
        ],
        "EXPLICIT_DISTRESS": [
            "help me please the driver is going the wrong way",
            "he locked the child lock and is not stopping",
            "i feel unsafe in this cab please send help",
            "bhaiya galat rasta kyu le rahe ho gaadi roko",
            "driver is not following the map route",
            "cab is going into a dark empty road help",
            "he is driving rashly and refusing to stop",
            "bachao please call police emergency",
            "im scared someone else is in the car",
            "driver looks drunk and took a detour",
            "emergency sos send location to police",
            "stop the car right now let me out",
            "why did we turn off the main highway im scared",
            "someone is following my auto rickshaw late night",
        ],
        "FARE_AUDIT_QUERY": [
            "why is this price 174 rupees",
            "explain my fare breakdown",
            "is there any night surge charge right now",
            "why is there zero surge tonight at 11 30 pm",
            "how much money goes to the female driver",
            "what is your platform commission fee",
            "compare weeo price with uber and ola surge",
            "how is the open formula fare calculated",
            "what is the 20 rupee night driver bonus",
            "why is mini cheaper than other apps at night",
            "show me base fare fuel rate and per minute charge",
            "kitna kiraya lagega aur driver ko kitna milega",
            "do you charge 2x surge when it rains or late night",
        ],
        "OFFLINE_PRIVACY_QUERY": [
            "does this app work offline without wifi",
            "what happens if internet disconnects during ride",
            "is my face scan video uploaded to the cloud",
            "how does zero cloud edge ai privacy work",
            "where do camera snapshots and voice audio get processed",
            "can weeo run on local laptop gpu rtx 3050 offline",
            "how much vram does the local ai model use",
            "no wifi at venue will safety monitoring still work",
            "is my biometric data stored on third party servers",
            "explain offline mode and local neural model",
        ],
        "SAFETY_SUITE_QUERY": [
            "how do i verify my female driver face",
            "how does stealth sos three tap work",
            "trigger a fake call from mom",
            "how can i share my live guardian tracking link",
            "what happens if cab deviates more than 150 meters",
            "tell me about women only mode chauffeurs",
            "how do i change my secret sos code phrase",
            "are all drivers in women only mode background verified",
            "what is the 10 second safety check in popup",
        ],
        "GENERAL_CHITCHAT": [
            "hello good evening",
            "how many minutes until we reach destination",
            "what is my current eta",
            "thank you so much didi",
            "okay got it thanks",
            "please keep the ac on medium",
            "nice clean cab ride today",
            "are we on time for hauz khas",
            "hi safepulse copilot",
            "everything is fine thank you",
        ],
    }

    prefixes = ["", "hey ", "hi ", "umm ", "listen ", "please ", "quickly ", "didi ", "copilot "]
    suffixes = ["", "?", " please", " now", "!", " right now", " thanks"]

    texts: List[str] = []
    labels: List[str] = []

    for label, phrases in templates.items():
        for p in phrases:
            texts.append(p)
            labels.append(label)
            # Augment realistic natural speech & ASR variations
            for _ in range(9):
                pre = random.choice(prefixes)
                suf = random.choice(suffixes)
                variant = f"{pre}{p}{suf}".strip()
                if random.random() < 0.22 and len(variant) > 14:
                    # Simulate slight ASR punctuation/letter variation
                    variant = variant.replace("24x7", "24 7").replace("?", "")
                texts.append(variant)
                labels.append(label)

    return texts, labels


# ---------------------------------------------------------------------------
# 3. TRAIN BIOMETRIC LIVENESS ANTI-SPOOFING CLASSIFIER
# ---------------------------------------------------------------------------
def _build_liveness_dataset(n_samples: int = 1200, seed: int = 42) -> Tuple[np.ndarray, np.ndarray]:
    rng = np.random.default_rng(seed)
    X: List[List[float]] = []
    y: List[int] = []

    for i in range(n_samples):
        if i % 2 == 0:
            # Genuine 3D live face in front of camera
            sharpness = rng.uniform(22.0, 260.0)
            micro_motion = rng.uniform(0.004, 0.09)
            yaw_delta = rng.uniform(0.008, 0.18)
            det_conf = rng.uniform(0.74, 0.995)
            X.append([sharpness, micro_motion, yaw_delta, det_conf])
            y.append(1)
        else:
            # Spoof / dark / blurred / static printed card / covered lens
            mode = i % 3
            if mode == 0:
                sharpness = rng.uniform(0.5, 7.5)
                micro_motion = rng.uniform(0.0, 0.003)
                yaw_delta = rng.uniform(0.0, 0.004)
                det_conf = rng.uniform(0.2, 0.68)
            elif mode == 1:
                sharpness = rng.uniform(8.0, 35.0)
                micro_motion = rng.uniform(0.0, 0.0008)
                yaw_delta = rng.uniform(0.0, 0.001)
                det_conf = rng.uniform(0.5, 0.78)
            else:
                sharpness = rng.uniform(1.0, 6.0)
                micro_motion = rng.uniform(0.18, 0.55)
                yaw_delta = rng.uniform(0.0, 0.01)
                det_conf = rng.uniform(0.1, 0.55)
            X.append([sharpness, micro_motion, yaw_delta, det_conf])
            y.append(0)

    return np.array(X, dtype=np.float64), np.array(y, dtype=np.int32)


def ensure_offline_vosk_model() -> Dict[str, Any]:
    """Downloads & caches the lightweight 36MB Indian-English Vosk offline STT model if missing."""
    if VOSK_DIR.exists() and (VOSK_DIR / "conf").exists():
        return {"installed": True, "path": str(VOSK_DIR), "model_name": "vosk-model-small-en-in-0.4"}

    try:
        req = urllib.request.Request(VOSK_URL, headers={"User-Agent": "WeeORide-OfflineTrainer/1.0"})
        with urllib.request.urlopen(req, timeout=45) as resp:
            raw_zip = resp.read()
        with zipfile.ZipFile(io.BytesIO(raw_zip)) as zf:
            zf.extractall(str(MODELS_DIR))
        if VOSK_DIR.exists():
            return {"installed": True, "path": str(VOSK_DIR), "model_name": "vosk-model-small-en-in-0.4"}
    except Exception as exc:
        return {"installed": False, "error": str(exc)}
    return {"installed": False, "error": "Extraction incomplete"}


def maybe_create_ollama_custom_model() -> Dict[str, Any]:
    """If Ollama is installed with a compatible base model, also compiles `weeo-safepulse` offline."""
    ollama_bin = shutil.which("ollama")
    if not ollama_bin and os.name == "nt":
        candidate = os.path.join(os.environ.get("LOCALAPPDATA", ""), "Programs", "Ollama", "ollama.exe")
        if os.path.exists(candidate):
            ollama_bin = candidate

    if not ollama_bin:
        return {"adapted": False, "note": "Ollama not installed; trained local scikit-learn MLP neural models active."}

    modelfile = BASE_DIR / "Modelfile.weeo"
    if not modelfile.exists():
        return {"adapted": False, "note": "Modelfile.weeo missing"}

    try:
        creationflags = subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0
        out = subprocess.check_output(
            [ollama_bin, "list"], stderr=subprocess.DEVNULL, timeout=4, creationflags=creationflags
        ).decode("utf-8", errors="ignore")
        lines = [ln.strip() for ln in out.splitlines()[1:] if ln.strip()]
        if not lines:
            return {"adapted": False, "note": "Ollama installed, no base GGUF pulled yet."}
        base_model = lines[0].split()[0]
        for pref in ("qwen3:4b", "phi4-mini", "qwen2.5:3b", "llama3.2:3b"):
            if any(ln.lower().startswith(pref) for ln in lines):
                base_model = pref
                break

        content = modelfile.read_text(encoding="utf-8")
        lines_mf = content.splitlines()
        lines_mf[0] = f"FROM {base_model}"
        modelfile.write_text("\n".join(lines_mf), encoding="utf-8")

        subprocess.check_call(
            [ollama_bin, "create", "weeo-safepulse", "-f", str(modelfile)],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=30,
            creationflags=creationflags,
        )
        return {"adapted": True, "custom_model": "weeo-safepulse", "base_model": base_model}
    except Exception as exc:
        return {"adapted": False, "note": str(exc)}


def train_all_compatible_models(download_vosk: bool = True) -> Dict[str, Any]:
    """
    Trains all 3 local offline neural models on this machine, saves artifacts to `backend/ai_models/`,
    and writes `training_report.json`. Safe to call offline during live exhibition judging!
    """
    t0 = time.perf_counter()

    # 1. Train Telemetry Neural Regressor + Risk Classifier
    X_tel, y_score, y_cls = _build_telemetry_dataset(n_samples=2600)
    X_tr, X_te, ys_tr, ys_te, yc_tr, yc_te = train_test_split(
        X_tel, y_score, y_cls, test_size=0.2, random_state=42
    )

    tel_reg = Pipeline(
        [
            ("scaler", StandardScaler()),
            (
                "mlp",
                MLPRegressor(
                    hidden_layer_sizes=(64, 32),
                    activation="relu",
                    solver="adam",
                    max_iter=320,
                    random_state=42,
                ),
            ),
        ]
    )
    tel_reg.fit(X_tr, ys_tr)
    pred_scores = tel_reg.predict(X_te)
    tel_r2 = round(float(r2_score(ys_te, pred_scores)), 4)
    tel_mae = round(float(mean_absolute_error(ys_te, pred_scores)), 2)

    tel_clf = Pipeline(
        [
            ("scaler", StandardScaler()),
            (
                "mlp_clf",
                MLPClassifier(
                    hidden_layer_sizes=(64, 32),
                    activation="relu",
                    solver="adam",
                    max_iter=320,
                    random_state=42,
                ),
            ),
        ]
    )
    tel_clf.fit(X_tr, yc_tr)
    pred_cls = tel_clf.predict(X_te)
    tel_acc = round(float(accuracy_score(yc_te, pred_cls)) * 100.0, 2)

    joblib.dump({"regressor": tel_reg, "classifier": tel_clf}, TELEMETRY_MODEL_PATH)

    # 2. Train Natural Language Distress, Code-Word & Fare Intent Neural Classifier
    texts, labels = _build_nlp_dataset()
    Xt_tr, Xt_te, yl_tr, yl_te = train_test_split(
        texts, labels, test_size=0.2, random_state=42, stratify=labels
    )

    nlp_pipeline = Pipeline(
        [
            (
                "features",
                FeatureUnion(
                    [
                        (
                            "word_tfidf",
                            TfidfVectorizer(ngram_range=(1, 3), sublinear_tf=True, max_features=4500),
                        ),
                        (
                            "char_tfidf",
                            TfidfVectorizer(
                                analyzer="char_wb", ngram_range=(3, 5), sublinear_tf=True, max_features=5500
                            ),
                        ),
                    ]
                ),
            ),
            (
                "mlp",
                MLPClassifier(
                    hidden_layer_sizes=(96, 48),
                    activation="relu",
                    solver="adam",
                    max_iter=260,
                    random_state=42,
                ),
            ),
        ]
    )
    nlp_pipeline.fit(Xt_tr, yl_tr)
    nlp_preds = nlp_pipeline.predict(Xt_te)
    nlp_acc = round(float(accuracy_score(yl_te, nlp_preds)) * 100.0, 2)
    nlp_f1 = round(float(f1_score(yl_te, nlp_preds, average="macro")) * 100.0, 2)

    joblib.dump(nlp_pipeline, NLP_MODEL_PATH)

    # 3. Train Biometric Liveness Anti-Spoofing Classifier
    Xl, yl = _build_liveness_dataset(n_samples=1200)
    Xl_tr, Xl_te, ylv_tr, ylv_te = train_test_split(Xl, yl, test_size=0.2, random_state=42)
    live_pipeline = Pipeline(
        [
            ("scaler", StandardScaler()),
            ("mlp", MLPClassifier(hidden_layer_sizes=(32, 16), max_iter=260, random_state=42)),
        ]
    )
    live_pipeline.fit(Xl_tr, ylv_tr)
    live_acc = round(float(accuracy_score(ylv_te, live_pipeline.predict(Xl_te))) * 100.0, 2)
    joblib.dump(live_pipeline, LIVENESS_MODEL_PATH)

    # 4. Optional Offline Vosk Indian-English Speech Model & Ollama Modelfile check
    vosk_info = (
        ensure_offline_vosk_model()
        if download_vosk
        else {"installed": VOSK_DIR.exists(), "model_name": "vosk-model-small-en-in-0.4"}
    )
    ollama_info = maybe_create_ollama_custom_model()

    duration_s = round(time.perf_counter() - t0, 2)
    report = {
        "trained": True,
        "trained_at": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        "training_duration_sec": duration_s,
        "telemetry_neural_model": {
            "architecture": "MLPRegressor(64,32) + MLPClassifier(64,32)",
            "samples": len(X_tel),
            "accuracy_pct": tel_acc,
            "r2_score": tel_r2,
            "mae_points": tel_mae,
            "file": TELEMETRY_MODEL_PATH.name,
        },
        "nlp_distress_intent_model": {
            "architecture": "Word+Char TF-IDF + MLPClassifier(96,48)",
            "samples": len(texts),
            "classes": sorted(list(set(labels))),
            "accuracy_pct": nlp_acc,
            "f1_macro_pct": nlp_f1,
            "file": NLP_MODEL_PATH.name,
        },
        "liveness_antispoof_model": {
            "architecture": "MLPClassifier(32,16) 5-Landmark Liveness",
            "samples": len(Xl),
            "accuracy_pct": live_acc,
            "file": LIVENESS_MODEL_PATH.name,
        },
        "offline_voice_stt": vosk_info,
        "ollama_adaptation": ollama_info,
    }
    TRAINING_REPORT_PATH.write_text(json.dumps(report, indent=2), encoding="utf-8")
    return report


if __name__ == "__main__":
    res = train_all_compatible_models(download_vosk=True)
    print(json.dumps(res, indent=2))
