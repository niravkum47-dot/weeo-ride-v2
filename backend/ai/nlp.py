"""
AI Operations Assistant - NLP/LLM Module
=========================================
Optimized local LLM integration for safety co-pilot and ride assistance.
Uses structured JSON output with context-aware responses and RAG support.
"""

import json
import logging
import re
from typing import Any, Dict, List, Optional
from datetime import datetime

logger = logging.getLogger(__name__)

class AIAssistant:
    def __init__(self, ollama_host=None, model_name="qwen3:4b"):
        self.ollama_host = ollama_host or "http://localhost:11434"
        self.model_name = model_name
        self.max_tokens = 512
        self.temperature = 0.3
        self.system_prompt = """You are WeeO RIDE's AI Safety Co-Pilot.
        Respond concisely in structured JSON format when asked about ride status.
        Never hallucinate ride information. Never modify database records directly.
        All safety assessments must reference actual telemetry values."""
        
    def chat(self, message: str, context: Optional[Dict] = None) -> Dict[str, Any]:
        """Process user message and return structured AI response."""
        context = context or {}
        
        try:
            return self._query_ollama(message, context)
        except Exception as e:
            logger.warning(f"Ollama inference failed, using fallback: {e}")
            return self._generate_fallback(message, context)
    
    def _query_ollama(self, message: str, context: Dict) -> Dict[str, Any]:
        """Query local Ollama model with structured output."""
        import urllib.request
        import urllib.error
        
        prompt = f"""System: {self.system_prompt}

User message: {message}

Context (if available): {json.dumps(context, default=str)[:500]}

Respond in JSON format with keys: intent, response, confidence, recommended_action, safety_score
If the intent is not safety-related, use intent: "general_chat" and confidence: 0.8."""

        payload = {
            "model": self.model_name,
            "prompt": prompt,
            "stream": False,
            "options": {
                "temperature": self.temperature,
                "num_ctx": 2048,
                "think": False
            }
        }
        
        try:
            data = json.dumps(payload).encode("utf-8")
            req = urllib.request.Request(
                f"{self.ollama_host}/api/generate",
                data=data,
                headers={"Content-Type": "application/json"}
            )
            with urllib.request.urlopen(req, timeout=10) as resp:
                result = json.loads(resp.read().decode())
                response_text = result.get("response", "")
                
                # Try to extract JSON from response
                try:
                    json_match = re.search(r'\{.*\}', response_text, re.DOTALL)
                    if json_match:
                        structured = json.loads(json_match.group())
                    else:
                        structured = {
                            "intent": "general_chat",
                            "response": response_text[:300],
                            "confidence": 0.8,
                            "recommended_action": "none",
                            "safety_score": None
                        }
                    return structured
                except json.JSONDecodeError:
                    return self._generate_fallback(message, context)
        except Exception:
            return self._generate_fallback(message, context)
    
    def _generate_fallback(self, message: str, context: Dict) -> Dict[str, Any]:
        """Generate fallback response when LLM unavailable."""
        message_lower = message.lower()
        
        if "stop" in message_lower or "medical" in message_lower:
            return {
                "intent": "STEALTH_CODE_DISTRESS",
                "response": "Stealth SOS detected. Safety check-in required.",
                "confidence": 0.95,
                "recommended_action": "trigger_safety_checkin",
                "safety_score": None
            }
        elif "help" in message_lower or "unsafe" in message_lower:
            return {
                "intent": "EXPLICIT_DISTRESS",
                "response": "Explicit distress detected. Escalating to Admin SOS console.",
                "confidence": 0.95,
                "recommended_action": "escalate_to_admin",
                "safety_score": None
            }
        elif "fare" in message_lower or "price" in message_lower:
            return {
                "intent": "FARE_AUDIT_QUERY",
                "response": "Use the fare breakdown modal to view transparent pricing.",
                "confidence": 0.85,
                "recommended_action": "show_fare_modal",
                "safety_score": None
            }
        else:
            return {
                "intent": "general_chat",
                "response": "SafePulse AI Co-Pilot ready to assist with ride safety.",
                "confidence": 0.75,
                "recommended_action": "none",
                "safety_score": None
            }
