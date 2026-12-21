import asyncio
import random
from datetime import datetime
from typing import Any, Callable, Coroutine, Dict, List, Optional

from ai_engine import ai_engine, log_ai_event
from autopilot import record_autopilot_decision
from database import db_cursor, row_to_dict, rows_to_list
from patna_offline_map import PATNA_GAZETTEER
from simulator import sim_manager


class AutoWorldEngine:
    """
    Full-Auto Random AI Director ("AI Autonomous World").
    Autonomously runs random Patna rides, AI dispatch, safety anomalies,
    environment shifts, payments, ratings, and fraud scans live for judges.
    """

    def __init__(self) -> None:
        self.running: bool = False
        self.interval_sec: float = 6.5
        self.events_executed: int = 0
        self.cycle_in_anomaly: int = 0
        self.last_event: Optional[Dict[str, Any]] = None
        self.feed: List[Dict[str, Any]] = []
        self._task: Optional[asyncio.Task] = None
        self._callbacks: Dict[str, Callable[..., Coroutine[Any, Any, Any]]] = {}
        self._lock = asyncio.Lock()

    def attach_callbacks(self, callbacks: Dict[str, Callable[..., Coroutine[Any, Any, Any]]]) -> None:
        self._callbacks = callbacks

    def get_state(self) -> Dict[str, Any]:
        return {
            "running": self.running,
            "interval_sec": self.interval_sec,
            "events_executed": self.events_executed,
            "last_event": self.last_event,
            "feed": self.feed[:25],
        }

    async def start(self, interval_sec: Optional[float] = None) -> Dict[str, Any]:
        if interval_sec is not None:
            self.interval_sec = max(3.0, min(20.0, float(interval_sec)))
        self.running = True
        if self._task is None or self._task.done():
            self._task = asyncio.create_task(self._loop())
        await self._emit_state()
        # Fire an immediate first event so the judge sees instant action!
        asyncio.create_task(self.trigger_random_event(source="auto_start"))
        return self.get_state()

    async def stop(self) -> Dict[str, Any]:
        self.running = False
        if self._task and not self._task.done():
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
        self._task = None
        await self._emit_state()
        return self.get_state()

    async def _emit_state(self) -> None:
        cb = self._callbacks.get("broadcast")
        if cb:
            await cb("autoworld:state", self.get_state())

    async def _narrate(self, action_title: str, raw_detail: str) -> str:
        """Fast 1-line AI Director commentary using qwen3:4b when warm, instant fallback otherwise."""
        if ai_engine.started and ai_engine.ollama_connected and ai_engine.active_ollama_model and not ai_engine.offline_mode:
            try:
                llm_note = await asyncio.wait_for(
                    ai_engine._query_ollama(
                        f"You are WeeO RIDE's live AI Operations Director in Patna. Write ONE crisp 14-word commentary on: {action_title} — {raw_detail}",
                        max_tokens=40,
                    ),
                    timeout=2.5,
                )
                if llm_note:
                    return llm_note.strip().strip('"')
            except Exception:
                pass
        return raw_detail

    def _record_event(self, category: str, title: str, detail: str, ai_note: str) -> Dict[str, Any]:
        self.events_executed += 1
        ev = {
            "id": self.events_executed,
            "time": datetime.now().strftime("%H:%M:%S"),
            "category": category,
            "title": title,
            "detail": detail,
            "ai_note": ai_note,
            "engine": ai_engine.active_ollama_model if (ai_engine.started and ai_engine.ollama_connected) else "Local Neural Autopilot",
        }
        self.last_event = ev
        self.feed.insert(0, ev)
        self.feed = self.feed[:30]
        return ev

    async def _loop(self) -> None:
        while self.running:
            mult = max(1, int(sim_manager.speed_multiplier or 1))
            wait_s = max(2.2, self.interval_sec / min(mult, 4))
            await asyncio.sleep(wait_s)
            if not self.running:
                break
            try:
                await self.trigger_random_event(source="auto_loop")
            except Exception as e:
                log_ai_event("autopilot", "Auto-World tick recovered", str(e)[:120], level="warning")

    async def trigger_random_event(self, source: str = "manual") -> Dict[str, Any]:
        async with self._lock:
            with db_cursor() as cur:
                cur.execute(
                    "SELECT * FROM rides WHERE status NOT IN ('completed', 'cancelled') ORDER BY created_at DESC LIMIT 1;"
                )
                active_ride = row_to_dict(cur.fetchone())

                cur.execute("SELECT full_name, username FROM user_accounts WHERE role = 'rider';")
                riders = rows_to_list(cur.fetchall())

            # 1. If no active ride exists, immediately dispatch a random Patna ride!
            if not active_ride:
                return await self._action_random_patna_ride(riders)

            # 2. If currently in an anomaly state, let it run 1 cycle then resolve so demo stays lively
            in_anomaly = bool(
                sim_manager.deviating
                or sim_manager.unscheduled_stop
                or sim_manager.gps_loss_active
                or (sim_manager.forced_speed_kmh and sim_manager.forced_speed_kmh > 70)
            )
            if in_anomaly:
                self.cycle_in_anomaly += 1
                if self.cycle_in_anomaly >= 2:
                    self.cycle_in_anomaly = 0
                    return await self._action_clear_anomaly()

            # 3. Weighted random action across the whole platform
            progress_ratio = 0.0
            if sim_manager.route_points:
                progress_ratio = sim_manager.step_index / max(1, len(sim_manager.route_points) - 1)

            if progress_ratio >= 0.72:
                return await self._action_complete_and_pay(active_ride)

            choices = [
                ("safety_event", 30),
                ("environment", 20),
                ("complete_and_rebook", 18),
                ("payment_or_wallet", 12),
                ("fleet_or_fraud", 12),
                ("clear_or_cruise", 8),
            ]
            names, weights = zip(*choices)
            pick = random.choices(names, weights=weights, k=1)[0]

            if pick == "safety_event":
                return await self._action_random_safety_event(active_ride)
            if pick == "environment":
                return await self._action_random_environment()
            if pick == "complete_and_rebook":
                return await self._action_complete_and_pay(active_ride)
            if pick == "payment_or_wallet":
                return await self._action_random_payment(active_ride)
            if pick == "fleet_or_fraud":
                return await self._action_fleet_or_fraud()
            return await self._action_clear_anomaly()

    async def _action_random_patna_ride(self, riders: List[Dict[str, Any]]) -> Dict[str, Any]:
        pts = random.sample(PATNA_GAZETTEER, 2)
        pickup, drop = pts[0], pts[1]
        rider_row = random.choice(riders) if riders else {"full_name": "Priya Sharma"}
        rider_name = rider_row["full_name"]
        vtype = random.choice(["Women-Only", "Mini", "Sedan", "Auto", "Bike", "SUV"])
        women_only = vtype == "Women-Only" or random.random() < 0.78

        book_cb = self._callbacks.get("book_random_ride")
        if book_cb:
            ride = await book_cb(
                rider_name=rider_name,
                pickup_name=pickup["short"],
                pickup_lat=pickup["lat"],
                pickup_lng=pickup["lng"],
                drop_name=drop["short"],
                drop_lat=drop["lat"],
                drop_lng=drop["lng"],
                vehicle_type=vtype,
                women_only=women_only,
            )
            drv_name = ride.get("driver", {}).get("name", "Verified Chauffeur")
            fare = int(round(ride.get("fare_inr", 0)))
            raw = f"{rider_name} booked {vtype} ({pickup['short']} → {drop['short']}, ₹{fare}, ₹0 surge). AI dispatched {drv_name} & verified PIN/Face."
            ai_note = await self._narrate("Autonomous Patna Dispatch", raw)
            record_autopilot_decision(
                "auto_world",
                "Full Auto",
                f"Auto-Dispatched {pickup['short']} → {drop['short']}",
                f"Rider {rider_name} • {vtype} • ₹{fare}",
                ai_note,
            )
            ev = self._record_event("dispatch", f"Random Patna Ride: {pickup['short']} → {drop['short']}", raw, ai_note)
            await self._broadcast_event(ev)
            return ev
        return self._record_event("system", "Idle", "Book callback not attached", "Waiting for callbacks.")

    async def _action_random_safety_event(self, active_ride: Dict[str, Any]) -> Dict[str, Any]:
        event_pool = [
            ("route_deviation", "Route Deviation (>185m off Patna corridor)"),
            ("unscheduled_stop", "Unscheduled Mid-Route Halt (>18s)"),
            ("speeding", "Urban Overspeeding Alert (98 km/h)"),
            ("harsh_braking", "Harsh Braking IMU Spike (-8.4 m/s²)"),
            ("stealth_sos", "Disguised Stealth SOS + 4 Encrypted Cabin Snapshots"),
            ("code_phrase", "Voice Code-Phrase Detected → Silent Stealth SOS"),
            ("wrong_driver_face", "In-Car Camera Mid-Ride Face Mismatch"),
            ("expired_doc", "Local PaddleOCR Flagged Expired Driving Licence"),
            ("fake_driver_attempt", "Local OCR Blocked Fake Driver Name Mismatch"),
        ]
        ev_type, label = random.choice(event_pool)
        cb = self._callbacks.get("trigger_safety_event")
        if cb:
            await cb(ev_type)
        raw = f"Active ride {active_ride['id']} ({active_ride['rider_name']}): {label}. SafePulse AI scored risk & alerted Admin."
        ai_note = await self._narrate(f"Safety Anomaly: {ev_type}", raw)
        ev = self._record_event("safety", f"AI Safety Trigger: {label}", raw, ai_note)
        await self._broadcast_event(ev)
        return ev

    async def _action_clear_anomaly(self) -> Dict[str, Any]:
        cb = self._callbacks.get("trigger_safety_event")
        if cb:
            await cb("clear")
        raw = "SafePulse AI confirmed corridor recovery & restored normal Patna route gliding."
        ai_note = await self._narrate("Corridor Restored", raw)
        ev = self._record_event("recovery", "AI Restored Safe Corridor", raw, ai_note)
        await self._broadcast_event(ev)
        return ev

    async def _action_random_environment(self) -> Dict[str, Any]:
        mode = random.choice(["night_storm_spike", "peak_traffic", "calm_evening"])
        cb = self._callbacks.get("toggle_environment")
        if mode == "night_storm_spike":
            if cb:
                await cb(is_night=True, rain=True, demand_spike=True, traffic=True)
            title = "Night 11:30 PM + Rain + 3× Demand Spike"
            raw = "Rival apps surged 2.85×; WeeO Open Formula locked ₹0 surge + ₹20 direct night driver bonus."
        elif mode == "peak_traffic":
            if cb:
                await cb(is_night=False, rain=False, demand_spike=True, traffic=True)
            title = "Patna Peak Traffic + High Demand"
            raw = "Heavy Bailey Road / Gandhi Maidan traffic simulated; WeeO kept 0% surge & transparent fare."
        else:
            if cb:
                await cb(is_night=False, rain=False, demand_spike=False, traffic=False)
            title = "Clear Patna Evening Restored"
            raw = "Weather & traffic cleared across Patna; normal ETAs active."

        ai_note = await self._narrate(title, raw)
        ev = self._record_event("environment", title, raw, ai_note)
        await self._broadcast_event(ev)
        return ev

    async def _action_complete_and_pay(self, active_ride: Dict[str, Any]) -> Dict[str, Any]:
        method = random.choice(["UPI", "Wallet", "Card", "Cash"])
        rating = random.choices([5, 4], weights=[82, 18], k=1)[0]
        tip = random.choice([0, 10, 20, 30, 50])
        cb = self._callbacks.get("complete_and_pay")
        if cb:
            await cb(active_ride["id"], float(active_ride.get("fare_inr", 120.0)), method, rating, float(tip))
        raw = f"Ride {active_ride['id']} completed safely • Paid ₹{int(round(active_ride.get('fare_inr', 120)))} via {method} • Rated {rating}★ (+₹{tip} tip)."
        ai_note = await self._narrate("Trip Completed & Settled", raw)
        ev = self._record_event("settlement", f"Trip Completed ({method} • {rating}★)", raw, ai_note)
        await self._broadcast_event(ev)
        return ev

    async def _action_random_payment(self, active_ride: Dict[str, Any]) -> Dict[str, Any]:
        method = random.choice(["UPI", "Card", "Wallet"])
        outcome = random.choice(["topup", "refund", "success"])
        amount = random.choice([150.0, 250.0, 500.0]) if outcome == "topup" else float(active_ride.get("fare_inr", 110.0))
        cb = self._callbacks.get("sim_payment")
        if cb:
            await cb(method, outcome, amount, active_ride["id"])
        raw = f"Autonomous finance event: {method} {outcome.upper()} of ₹{int(round(amount))} logged."
        ai_note = await self._narrate("Payment Event", raw)
        ev = self._record_event("payment", f"Payment {method} → {outcome.upper()}", raw, ai_note)
        await self._broadcast_event(ev)
        return ev

    async def _action_fleet_or_fraud(self) -> Dict[str, Any]:
        if random.random() < 0.55:
            cb = self._callbacks.get("spawn_fleet")
            vtype = random.choice(["Mini", "Sedan", "Auto", "Bike"])
            if cb:
                await cb(vtype)
            raw = f"AI Demand Balancer spawned a verified-female {vtype} unit in Patna."
            ai_note = await self._narrate("Autonomous Fleet Scaling", raw)
            ev = self._record_event("fleet", f"Auto-Spawned Female {vtype} in Patna", raw, ai_note)
        else:
            cb = self._callbacks.get("fraud_scan")
            findings = await cb() if cb else []
            raw = f"Autonomous Fraud Scan audited fleet biometrics, GPS & cancellations ({len(findings)} finding(s))."
            ai_note = await self._narrate("AI Fraud Audit", raw)
            ev = self._record_event("fraud", "AI Fraud & Biometric Integrity Scan", raw, ai_note)
        await self._broadcast_event(ev)
        return ev

    async def _broadcast_event(self, ev: Dict[str, Any]) -> None:
        cb = self._callbacks.get("broadcast")
        if cb:
            await cb("autoworld:event", ev)
            await cb("autoworld:state", self.get_state())


auto_world = AutoWorldEngine()
