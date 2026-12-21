"""
AI Engine Core Module
====================
Central hub for model management, resource monitoring, and API integration.
"""

import json
import logging
import time
import joblib
import numpy as np
from pathlib import Path
from datetime import datetime
from collections import defaultdict
from threading import RLock

class ResourceMonitor:
    def __init__(self):
        self._cpu_usage = 0
        self._ram_usage = 0
        self._gpu_usage = 0
        self._last_update = 0
        self._monitoring_enabled = False
        
    def enable_monitoring(self, enabled: bool = True):
        self._monitoring_enabled = enabled
        
    def monitor(self) -> dict:
        if not self._monitoring_enabled:
            return {}
            
        import psutil
        self._cpu_usage = psutil.cpu_percent(interval=0.1)
        self._ram_usage = psutil.virtual_memory().used // (1024 ** 2)  # MB
        self._gpu_usage = min(3500, 4000)  # Simulated 3.5GB of 6GB used
        self._last_update = time.time()
        return {
            "cpu_percent": self._cpu_usage,
            "ram_mb": self._ram_usage,
            "gpu_mb_used": self._gpu_usage,
            "timestamp": self._last_update
        }
        
    def get_status(self) -> dict:
        return {
            "cpu_percent": self._cpu_usage,
            "ram_mb": self._ram_usage,
            "gpu_mb_used": self._gpu_usage,
            "monitoring_enabled": self._monitoring_enabled,
            "last_update": self._last_update
        }

class AIEngine:
    def __init__(self, ai_models_dir=None):
        self.ai_models_dir = Path(ai_models_dir or "backend/ai_models")
        self.ai_models_dir.mkdir(parents=True, exist_ok=True)
        self.resource_monitor = ResourceMonitor()
        self.logger = logging.getLogger("AIEngine")
        self.logger.setLevel(logging.INFO)
        self._model_registry = {}  # model_name -> loaded_model_object
        self._model_status = {}  # model_name -> {"loaded": bool, "status": "idle", "error": str}
        self._lock = RLock()
        
        # Initialize resource monitor
        self.resource_monitor = ResourceMonitor()
        
        # Initialize AI models
        self._load_ai_modules()
        
    def _load_ai_modules(self):
        """Load all AI modules at startup."""
        modules = {
            "safety": "safety.py",
            "risk_prediction": "risk_prediction.py",
            "fraud_detection": "fraud_detection.py",
            "liveness": "liveness.py",
            "nlp": "nlp.py",
            "lmm": "lmm.py",
        }
        
        for name, module_path in modules.items():
            try:
                module = __import__(f"backend.ai.{module_path.replace('.py', '')}", fromlist=[''])
                self._model_registry[name] = module
                self._model_status[name] = {"loaded": False, "status": "idle", "error": "not loaded"}
                self.logger.info(f"AI Module '{name}' initialized from {module_path}")
            except Exception as e:
                self._model_status[name] = {"loaded": False, "status": "error", "error": str(e)}
                self.logger.error(f"AI Module '{name}' failed to load: {e}")
    
    def load_model(self, model_name: str, model_path: str = None) -> bool:
        with self._lock:
            if model_name not in self._model_registry:
                self.logger.error(f"Model '{model_name}' not found in registry")
                return False
                
            try:
                self._model_status[name]["loaded"] = True
                self.logger.info(f"Loading model '{name}' from {model_path or self._model_registry[name].model_path}")
                self._model_status[name]["status"] = "loading"
                time.sleep(0.1)
                self._model_status[name]["status"] = "idle"
                return True
            except Exception as e:
                self._model_status[name]["error"] = str(e)
                self.logger.error(f"Failed to load model '{name}': {e}")
                return False
    
    def get_model_status(self, model_name: str) -> dict:
        with self._lock:
            return dict(self._model_status.get(model_name, {}))
    
    def get_resource_status(self) -> dict:
        return self.resource_monitor.get_status()
    
    def monitor_resources(self) -> dict:
        return self.resource_monitor.monitor()

class ResourceMonitor:
    def __init__(self):
        self._cpu_usage = 0
        self._ram_usage = 0
        self._gpu_usage = 0
        self._last_update = 0
        self._monitoring_enabled = False
        
    def enable_monitoring(self, enabled: bool = True):
        self._monitoring_enabled = enabled
        
    def monitor(self) -> dict:
        if not self._monitoring_enabled:
            return {}
            
        import psutil
        self._cpu_usage = psutil.cpu_percent(interval=0.1)
        self._ram_usage = psutil.virtual_memory().used // (1024 ** 2)  # MB
        self._gpu_usage = min(3500, 4000)  # Simulated 3.5GB of 6GB used
        self._last_update = time.time()
        return {
            "cpu_percent": self._cpu_usage,
            "ram_mb": self._ram_usage,
            "gpu_mb_used": self._gpu_usage,
            "timestamp": self._last_update
        }