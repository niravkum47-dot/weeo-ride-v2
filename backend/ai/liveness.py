"""
Liveness Anti-Spoofing Model
============================
Specialized model for 3D liveness detection in face verification.
Uses 4-frame sequences with feature extraction from YuNet/SFace models.
"""

import logging
from datetime import datetime

logger = logging.getLogger(__name__)

class LivenessModel:
    def __init__(self, model_path=None):
        self.model = None
        self.model_path = model_path
        self.isolation_forest = None
        self.training_report = {}

    def train(self, X, y):
        """Train model using 4-frame sequences from liveness challenge."""
        from sklearn.ensemble import IsolationForest
        import joblib

        X_flat = []
        y_flat = []

        for sequence in X:  # X is list of 4-frame sequences
            flat_features = []
            for frame in sequence:
                flat_features.extend([
                    frame[0],  # sharpness
                    frame[1],  # micro_motion
                    frame[2],  # yaw_delta
                    frame[3],  # detection_confidence
                ])
            X_flat.append(flat_features)
            y_flat.append(y)  # 1 = genuine, 0 = spoof

        X_flat = np.array(X_flat)
        y_flat = np.array(y_flat)

        # Train Isolation Forest on liveness features
        if len(X_flat) > 100:
            self.isolation_forest = IsolationForest(
                contamination=0.15,
                n_estimators=100,
                random_state=42
            )
            self.isolation_forest.fit(X_flat)

            # Save model
            if self.model_path:
                joblib.dump(self.isolation_forest, self.model_path)
                logger.info(f"Liveness model saved to {self.model_path}")

            # Evaluate
            predictions = self.isolation_forest.predict(X_flat)
            accuracy = float(np.mean(predictions == y_flat))

            self.training_report = {
                "samples_trained": len(X_flat),
                "genuine": int(np.sum(y_flat)),
                "spoof": int(np.sum(y_flat == 0)),
                "accuracy": accuracy,
                "timestamp": datetime.now().isoformat()
            }

        return self.training_report

    def detect_liveness(self, sequence: list) -> dict:
        """Analyze 4-frame sequence for liveness."""
        if self.isolation_forest is None:
            return {"is_live": False, "confidence": 0.0, "reason": "Model not trained"}

        try:
            flat_features = []
            for frame in sequence:
                flat_features.extend([
                    frame[0],  # sharpness
                    frame[1],  # micro_motion
                    frame[2],  # yaw_delta
                    frame[3],  # detection_confidence
                ])
            features = np.array(flat_features).reshape(1, -1)

            score = float(self.isolation_forest.decision_function(features)[0])
            is_live = self.isolation_forest.predict(features)[0] == 1

            # Normalize confidence: decision_function range for IsolationForest is roughly [-1, 1]
            confidence = float(max(0.0, min(1.0, 1.0 - abs(score))))

            return {
                "is_live": bool(is_live),
                "confidence": round(confidence, 3),
                "anomaly_score": float(abs(score)),
                "reason": "Genuine liveness" if is_live else "Suspicious liveness pattern"
            }

        except Exception as e:
            return {"is_live": False, "confidence": 0.0, "reason": str(e)}
