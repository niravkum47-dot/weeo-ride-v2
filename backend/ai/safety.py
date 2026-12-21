"""
SafePulse Safety Intelligence Module
=====================================
Implements anomaly detection for ride telemetry using Isolation Forest
(unsupervised) + feature-based rules. Provides anomaly scores and
confidence estimates without binary false alarms.
"""

import logging
import numpy as np

logger = logging.getLogger(__name__)

# Thresholds for anomaly decision (calibrated via Isolation Forest)
ANOMALY_THRESHOLD = -0.5

# Safety anomaly feature thresholds
ANOMALY_RULES = {
    "route_deviation": {"threshold_m": 185.0},
    "unscheduled_stop": {"threshold_s": 15.0},
    "speeding": {"threshold_kmh": 98.0},
}

class SafePulseSafetyIntelligence:
    """
    Wrapper around IsolationForest for telemetry anomaly detection.
    Returns anomaly score, reason, and confidence.
    """
    
    def __init__(self, model_path=None):
        self.model_path = model_path
        self.model = None
        
    def load_model(self, path=None):
        import joblib
        path = path or self.model_path
        if path and path.exists():
            self.model = joblib.load(path)
        return self
    
    def analyze_telemetry(self, telemetry: dict) -> dict:
        """
        telemetry dict may contain:
        - speed_kmh, deviation_meters, stopped_seconds, is_night,
          gps_ok, incar_active, communication_ok
        Returns anomaly score, reason, and confidence.
        """
        score = 0.0
        reasons = []
        
        # Rule-based anomaly detection (explicit thresholds)
        if telemetry.get("deviation_meters", 0) > ANOMALY_RULES["route_deviation"]["threshold_m"]:
            score = max(score, min(1.0, (telemetry["deviation_meters"] - 185.0) / 300.0))
            reasons.append(f"Route deviation {telemetry['deviation_meters']:.0f}m > 185m")
            
        if telemetry.get("stopped_seconds", 0) > ANOMALY_RULES["unscheduled_stop"]["threshold_s"]:
            score = max(score, min(1.0, (telemetry["stopped_seconds"] - 15.0) / 80.0))
            reasons.append(f"Unscheduled stop {telemetry['stopped_seconds']:.1f}s > 15s")
            
        if telemetry.get("speed_kmh", 0) > ANOMALY_RULES["speeding"]["threshold_kmh"]:
            score = max(score, min(1.0, (telemetry["speed_kmh"] - 98.0) / 40.0))
            reasons.append(f"Speeding {telemetry['speed_kmh']:.1f} km/h > 98 km/h")
            
        # Isolation Forest anomaly score (if model loaded)
        iso_score = None
        if self.model is not None:
            try:
                model = self.model
                features = self.extract_features(telemetry)
                iso_score = float(np.clip(-1.0 * (model.decision_function(features)[0]), 0.0, 1.0))
            except Exception as e:
                logger.warning(f"IsolationForest inference failed: {e}")
        
        # Combine scores: rules + model
        combined = max(score, iso_score if iso_score is not None else 0.0)
        confidence = min(0.99, combined * 1.3)
        
        return {
            "anomaly_score": round(float(combined), 4),
            "is_anomaly": bool(combined > 0.3),
            "confidence": round(float(confidence), 3),
            "reasons": reasons,
            "score_breakdown": {
                "rule_based": round(float(score), 4),
                "isolation_forest": round(float(iso_score), 4) if iso_score is not None else None,
            }
        }
    
    def extract_features(self, telemetry: dict) -> np.ndarray:
        return np.array([
            float(telemetry.get("speed_kmh", 0)),
            float(telemetry.get("deviation_meters", 0)),
            float(telemetry.get("stopped_seconds", 0)),
            float(telemetry.get("is_night", 0)),
            float(telemetry.get("gps_ok", 1)),
            float(telemetry.get("communication_ok", 1)),
        ], dtype=np.float64)
    
    def set_threshold(self, threshold: float):
        global ANOMALY_THRESHOLD
        ANOMALY_THRESHOLD = threshold
