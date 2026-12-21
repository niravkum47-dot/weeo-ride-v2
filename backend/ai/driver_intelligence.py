"""
Driver Behavior Intelligence Module
====================================
Detects unusual driving patterns from telemetry using feature engineering
and temporal analysis (acceleration, braking, speed consistency, sudden
changes, GPS reliability).
"""

import numpy as np
from collections import deque

class DriverBehaviorModel:
    def __init__(self, window_size=10):
        self.window_size = window_size
        self.telemetry_buffer = deque(maxlen=window_size)
        self.isolation_forest = None
        self.training_report = {}

    def add_telemetry(self, telemetry: dict):
        """Add new telemetry point to buffer."""
        self.telemetry_buffer.append({
            "speed_kmh": telemetry.get("speed_kmh", 0),
            "acceleration_ms2": telemetry.get("acceleration_ms2", 0),
            "braking_ms2": telemetry.get("braking_ms2", 0),
            "deviation_m": telemetry.get("deviation_meters", 0),
            "gps_ok": telemetry.get("gps_ok", 1),
            "heading_change": telemetry.get("heading_change", 0),
        })

    def extract_features(self) -> list:
        """Extract temporal features from telemetry window."""
        if len(self.telemetry_buffer) < 2:
            return [0, 0, 0, 0, 0, 0]
            
        speeds = [t["speed_kmh"] for t in self.telemetry_buffer]
        accelerations = [t["acceleration_ms2"] for t in self.telemetry_buffer]
        brakings = [t["braking_ms2"] for t in self.telemetry_buffer]
        deviations = [t["deviation_m"] for t in self.telemetry_buffer]
        gps_ok = [t["gps_ok"] for t in self.telemetry_buffer]
        
        # Speed consistency: std/mean ratio
        speed_mean = float(np.mean(speeds)) or 1e-6
        speed_std = float(np.std(speeds))
        speed_consistency = speed_std / speed_mean
        
        # Acceleration patterns
        acc_mean = float(np.mean(accelerations))
        acc_std = float(np.std(accelerations))
        
        # Braking patterns
        brake_mean = float(np.mean(brakings))
        
        # Sudden changes detection
        sudden_changes = 0
        for i in range(1, len(speeds)):
            if abs(speeds[i] - speeds[i-1]) > 25:
                sudden_changes += 1
                
        # GPS reliability
        gps_failures = sum(1 for g in gps_ok if g == 0)
        
        features = [
            speed_consistency,
            acc_std,
            brake_mean,
            sudden_changes / max(1, len(speeds) - 1),
            gps_failures / max(1, len(gps_ok)),
            float(np.max(deviations)),
        ]
        return features
    
    def train(self, normal_samples: np.ndarray):
        """Train Isolation Forest on normal driving patterns."""
        from sklearn.ensemble import IsolationForest
        
        self.isolation_forest = IsolationForest(
            contamination=0.05,
            n_estimators=100,
            random_state=42
        )
        self.isolation_forest.fit(normal_samples)
        self.training_report = {
            "trained_samples": len(normal_samples),
            "timestamp": __import__('datetime').datetime.now().isoformat()
        }
        return self.training_report
    
    def detect_anomaly(self) -> dict:
        """Analyze current telemetry window for unusual driving."""
        if len(self.telemetry_buffer) < 5:
            return {"is_anomaly": False, "confidence": 0.0, "detail": "Insufficient data"}
            
        features = self.extract_features()
        X = np.array(features).reshape(1, -1)
        
        if self.isolation_forest is None:
            return {"is_anomaly": False, "confidence": 0.0, "detail": "Model not trained"}
            
        score = float(self.isolation_forest.decision_function(X)[0])
        is_anomaly = self.isolation_forest.predict(X)[0] == -1
        
        # Normalize score to confidence
        confidence = float(max(0.0, min(1.0, 1.0 - abs(score))))
        
        detail = "Normal driving pattern" if not is_anomaly else "Unusual driving pattern detected"
        
        return {
            "is_anomaly": bool(is_anomaly),
            "confidence": round(confidence, 3),
            "anomaly_score": float(abs(score)),
            "detail": detail,
            "features": features
        }
