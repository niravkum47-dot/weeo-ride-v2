"""
Ride Risk Prediction Model
===========================
Predicts operational ride risk using historical/simulated telemetry features.
Outputs: risk category, calibrated probability, contributing features,
recommended safety checks.
"""

import numpy as np
from sklearn.ensemble import RandomForestClassifier
from sklearn.calibration import CalibratedClassifierCV
from sklearn.model_selection import train_test_split

class RideRiskPredictor:
    """
    Risk prediction model for rides.
    Features: speed, deviation, stop duration, time of day, distance,
    distance-to-next, historical incidents.
    Labels: LOW_RISK, MEDIUM_RISK, HIGH_RISK
    """
    
    def __init__(self, model_path=None):
        self.model = None
        self.model_path = model_path
        self.classes = ["LOW_RISK", "MEDIUM_RISK", "HIGH_RISK"]
        
    def train(self, X, y, n_estimators=100):
        """
        Train RandomForest + CalibratedClassifierCV.
        X: features array (n_samples, n_features)
        y: target labels (LOW_RISK, MEDIUM_RISK, HIGH_RISK)
        """
        from sklearn.ensemble import RandomForestClassifier
        from sklearn.calibration import CalibratedClassifierCV
        
        X_train, X_test, y_train, y_test = train_test_split(
            X, y, test_size=0.2, random_state=42
        )
        
        clf = RandomForestClassifier(
            n_estimators=n_estimators, max_depth=6, random_state=42,
            n_jobs=1, class_weight="balanced"
        )
        clf.fit(X_train, y_train)
        
        # Calibrated classifier
        calibrated = CalibratedClassifierCV(clf, cv=3)
        calibrated.fit(X_train, y_train)
        
        # Evaluate on test
        y_pred = calibrated.predict(X_test)
        accuracy = np.mean(y_pred == y_test)
        
        self.model = calibrated
        self.feature_names = [f"feature_{i}" for i in range(X.shape[1])]
        
        return {
            "accuracy": accuracy,
            "classes": self.classes,
            "test_size": len(X_test)
        }
    
    def predict(self, features: list) -> dict:
        """
        Predict risk category and probability.
        Returns: {risk, probability, confidence, contributing_features}
        """
        if self.model is None:
            raise ValueError("Model not trained")
            
        x = np.array([features])
        proba = self.model.predict_proba(x)[0]
        
        # Get predicted class and probability
        pred_idx = np.argmax(proba)
        risk = self.classes[pred_idx]
        prob = proba[pred_idx]
        
        # Get feature importances (if available)
        contributing = {}
        try:
            if hasattr(self.model, "estimators_"):
                # For RandomForest, get feature importance
                importances = self.model.feature_importances_
                total = sum(importances)
                for i, imp in enumerate(importances):
                    if total > 0 and imp / total > 0.05:
                        contributing[self.feature_names[i]] = round(imp / total, 3)
        except Exception:
            pass
            
        return {
            "risk": risk,
            "probability": round(float(prob), 4),
            "confidence": round(float(prob), 3),
            "contributing_features": contributing
        }
    
    def get_feature_importance(self) -> list:
        if self.model is None:
            return []
        try:
            if hasattr(self.model, "estimators_"):
                importances = self.model.feature_importances_
                return [(self.feature_names[i], round(imp, 4)) for i, imp in enumerate(importances)]
        except Exception:
            pass
        return []
    
    def recommend_checks(self, features: list) -> list:
        """Based on feature values, recommend safety checks."""
        checks = []
        speed = features[0] if len(features) > 0 else 0
        deviation = features[1] if len(features) > 1 else 0
        stop = features[2] if len(features) > 2 else 0
        night = features[3] if len(features) > 3 else 0
        
        if deviation > 100:
            checks.append("Require face re-verification before departure")
        if stop > 15:
            checks.append("Schedule additional safety check-in")
        if speed > 90:
            checks.append("Alert driver for overspeeding")
        if night == 1:
            checks.append("In-Car camera active")
        if not checks:
            checks.append("Standard pre-trip checklist")
        return checks
