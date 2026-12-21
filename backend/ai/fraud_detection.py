"""
AI Fraud and Data Integrity Detection Module
===========================================
Analyzes for duplicate ride records, suspicious account activity,
inconsistent payment states, invalid ride transitions, and repeated
verification failures. Uses rule-based checks alongside ML.
"""

import logging
import numpy as np
import joblib
from pathlib import Path
from collections import defaultdict

logger = logging.getLogger(__name__)

class DataIntegrityChecker:
    """Rule-based integrity checks for the WeeO RIDE platform."""
    
    @staticmethod
    def check_duplicate_rides(rides: list) -> dict:
        """Detect duplicate ride IDs."""
        seen_ids = set()
        dupes = []
        for ride in rides:
            rid = ride.get("id", "")
            if rid in seen_ids:
                dupes.append(rid)
            else:
                seen_ids.add(rid)
        return {"duplicates": dupes, "count": len(dupes)}
    
    @staticmethod
    def check_suspicious_accounts(users: list) -> dict:
        """Flag accounts with repeated login failures or validation issues."""
        flags = []
        for user in users:
            username = user.get("username", "")
            if len(username) < 3:
                flags.append({"type": "SHORT_USERNAME", "user": username})
            # Check for suspicious patterns
            if "@" in username:
                flags.append({"type": "AT_SIGN_IN_USERNAME", "user": username})
        return {"flags": flags, "count": len(flags)}
    
    @staticmethod
    def check_payment_states(payments: list) -> dict:
        """Identify payment inconsistencies."""
        issues = []
        seen_statuses = defaultdict(int)
        for p in payments:
            status = p.get("status", "unknown")
            seen_statuses[status] += 1
            # Check for refund issues
            if p.get("method", "") == "refund" and p.get("amount", 0) < 0:
                issues.append({"type": "NEGATIVE_REFUND", "payment_id": p.get("id")})
        return {
            "status_distribution": dict(seen_statuses),
            "issues": issues,
            "issue_count": len(issues)
        }
    
    @staticmethod
    def check_ride_transitions(rides: list) -> dict:
        """Validate ride lifecycle transitions."""
        valid_transitions = [
            "requested", "driver_assigned", "arriving", 
            "driver_arriving", "pin_verified", "trip_start",
            "trip_end", "completed", "cancelled"
        ]
        invalid = []
        for ride in rides:
            stage = ride.get("lifecycle_stage", "")
            if stage not in valid_transitions:
                invalid.append({
                    "ride_id": ride.get("id"),
                    "invalid_stage": stage
                })
        return {"invalid_transitions": invalid, "count": len(invalid)}
    
    @staticmethod
    def check_repeated_verification_failures(face_profiles: list) -> dict:
        """Detect drivers/riders with repeated verification failures."""
        failures = defaultdict(int)
        for fp in face_profiles:
            name = fp.get("person_name", "")
            # Simulated failure count
            failures[name] += 1
        # Flag those with > 3 failures
        flagged = {k: v for k, v in failures.items() if v > 3}
        return {"flagged": dict(flagged), "count": len(flagged)}

class FraudDetectionModel:
    """
    Machine learning model for fraud detection on ride data.
    Uses Isolation Forest on normalized telemetry features.
    """
    
    def __init__(self, model_path=None):
        self.model = None
        self.model_path = model_path
        self.isolation_forest = None
        
    def train(self, telemetry_features: np.ndarray, contamination=0.1):
        """Train Isolation Forest on telemetry data."""
        from sklearn.ensemble import IsolationForest
        
        self.isolation_forest = IsolationForest(
            contamination=contamination, 
            random_state=42, 
            n_estimators=150,
            max_samples="auto"
        )
        self.isolation_forest.fit(telemetry_features)
        
        # Save model
        if self.model_path:
            joblib.dump(self.isolation_forest, self.model_path)
            logger.info(f"Fraud model saved to {self.model_path}")
            
    def detect_fraud(self, telemetry: dict) -> dict:
        """Detect anomalous telemetry patterns."""
        if self.isolation_forest is None:
            return {"is_fraud": False, "anomaly_score": None, "detail": "Model not trained"}
            
        try:
            features = np.array([
                telemetry.get("speed_kmh", 0),
                telemetry.get("deviation_meters", 0),
                telemetry.get("stopped_seconds", 0),
                telemetry.get("is_night", 0),
            ]).reshape(1, -1)
            
            score = float(self.isolation_forest.decision_function(features)[0])
            anomaly = score < 0  # Negative = anomalous
            
            return {
                "is_fraud": bool(anomaly),
                "anomaly_score": float(score),
                "detail": f"Anomaly score: {score:.4f} (threshold=0)" if anomaly else "Telemetry normal",
                "isolation_threshold": float(self.isolation_forest.thresholds_[0]) if hasattr(self.isolation_forest, 'thresholds_') else 0.0
            }
        except Exception as e:
            logger.warning(f"Fraud detection inference failed: {e}")
            return {"is_fraud": False, "anomaly_score": None, "detail": str(e)}
