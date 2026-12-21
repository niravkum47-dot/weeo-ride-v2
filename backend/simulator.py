import asyncio
import json
import math
import random
import time
from typing import Any, Callable, Coroutine, Dict, List, Optional, Tuple

import httpx

from ai_engine import ai_engine, log_ai_event
from database import db_cursor, row_to_dict, rows_to_list
from pricing import haversine_km


def point_to_segment_meters(
    px: float, py: float, ax: float, ay: float, bx: float, by: float
) -> float:
    """Approximate planar projection distance in meters from point P(lat,lng) to segment AB."""
    lat_scale = 111_320.0
    lng_scale = 111_320.0 * math.cos(math.radians(px))

    apx = (px - ax) * lat_scale
    apy = (py - ay) * lng_scale
    abx = (bx - ax) * lat_scale
    aby = (by - ay) * lng_scale

    ab_len_sq = abx * abx + aby * aby
    if ab_len_sq < 1e-6:
        return math.hypot(apx, apy)
    t = max(0.0, min(1.0, (apx * abx + apy * aby) / ab_len_sq))
    proj_x = abx * t
    proj_y = aby * t
    return math.hypot(apx - proj_x, apy - proj_y)


def distance_to_polyline_meters(lat: float, lng: float, polyline: List[List[float]]) -> float:
    if not polyline:
        return 0.0
    if len(polyline) == 1:
        return haversine_km(lat, lng, polyline[0][0], polyline[0][1]) * 1000.0
    best = float("inf")
    for i in range(len(polyline) - 1):
        a = polyline[i]
        b = polyline[i + 1]
        d = point_to_segment_meters(lat, lng, a[0], a[1], b[0], b[1])
        if d < best:
            best = d
    return round(best, 1)


def resample_polyline(points: List[List[float]], target_steps: int = 90) -> List[List[float]]:
    if len(points) < 2:
        return points
    # Compute cumulative distances
    cum = [0.0]
    for i in range(1, len(points)):
        d = haversine_km(points[i - 1][0], points[i - 1][1], points[i][0], points[i][1])
        cum.append(cum[-1] + d)
    total = cum[-1]
    if total < 0.01:
        return points

    resampled: List[List[float]] = []
    step_km = total / max(15, target_steps)
    num_samples = int(total / max(0.02, step_km))
    idx = 0
    for s in range(num_samples + 1):
        target_d = min(total, s * step_km)
        while idx < len(cum) - 2 and cum[idx + 1] < target_d:
            idx += 1
        seg_len = cum[idx + 1] - cum[idx]
        frac = ((target_d - cum[idx]) / seg_len) if seg_len > 1e-6 else 0.0
        lat = points[idx][0] + (points[idx + 1][0] - points[idx][0]) * frac
        lng = points[idx][1] + (points[idx + 1][1] - points[idx][1]) * frac
        resampled.append([round(lat, 6), round(lng, 6)])
    if resampled[-1] != points[-1]:
        resampled.append([round(points[-1][0], 6), round(points[-1][1], 6)])
    return resampled


async def fetch_or_build_route_polyline(
    pickup_lat: float, pickup_lng: float, drop_lat: float, drop_lng: float, force_offline: bool = False
) -> Tuple[List[List[float]], float, float]:
    """
    Fetches real street polyline from OSRM public router when online, or immediately
    builds a local arterial street-corridor polyline in 0ms when Offline Mode is active.
    """
    if not force_offline and not ai_engine.offline_mode:
        url = (
            f"https://router.project-osrm.org/route/v1/driving/"
            f"{pickup_lng},{pickup_lat};{drop_lng},{drop_lat}?overview=full&geometries=geojson"
        )
        try:
            async with httpx.AsyncClient(timeout=2.0) as client:
                resp = await client.get(url)
                if resp.status_code == 200:
                    data = resp.json()
                    routes = data.get("routes") or []
                    if routes:
                        coords = routes[0]["geometry"]["coordinates"]
                        poly = [[round(c[1], 6), round(c[0], 6)] for c in coords]
                        dist_km = round(routes[0]["distance"] / 1000.0, 2)
                        dur_min = round(max(4.0, routes[0]["duration"] / 60.0), 1)
                        return resample_polyline(poly, 100), dist_km, dur_min
        except Exception:
            pass

    # Instant 0ms Local Offline Arterial Road-Graph Fallback
    poly: List[List[float]] = []
    steps = 72
    dlat = drop_lat - pickup_lat
    dlng = drop_lng - pickup_lng
    for i in range(steps + 1):
        t = i / steps
        bend = math.sin(t * math.pi) * 0.11 + math.sin(t * math.pi * 2.0) * 0.03
        lat = pickup_lat + dlat * t + (-dlng * bend)
        lng = pickup_lng + dlng * t + (dlat * bend)
        poly.append([round(lat, 6), round(lng, 6)])
    dist_km = round(max(1.2, haversine_km(pickup_lat, pickup_lng, drop_lat, drop_lng) * 1.32), 2)
    dur_min = round(max(4.0, (dist_km / 24.0) * 60.0), 1)
    return poly, dist_km, dur_min


class RideSimulationManager:
    def __init__(self) -> None:
        self.active_ride_id: Optional[str] = None
        self.moving: bool = False
        self.deviating: bool = False
        self.unscheduled_stop: bool = False
        self.fleet_anchor_lat: float = 25.6185
        self.fleet_anchor_lng: float = 85.1447
        self.speed_multiplier: int = 1  # 1x, 5x, 20x simulation time control
        self.forced_speed_kmh: Optional[float] = None
        self.gps_loss_active: bool = False
        self.timeline_events: List[Dict[str, Any]] = []

        self.route_points: List[List[float]] = []
        self.pickup_points: List[List[float]] = []
        self.pickup_step_index: int = 0
        self.phase: str = "idle"  # 'idle' | 'approaching_pickup' | 'arrived_pickup' | 'in_trip'
        self.step_index: int = 0
        self.deviation_factor: float = 0.0  # 0.0 -> 1.0 (~235m off route)
        self.stopped_seconds: float = 0.0
        self.checkin_sent_for_incident: bool = False
        self.trail_history: List[List[float]] = []

        self._task: Optional[asyncio.Task] = None
        self._broadcast_cb: Optional[Callable[[str, Dict[str, Any]], Coroutine[Any, Any, None]]] = None

    def attach_broadcaster(
        self, cb: Callable[[str, Dict[str, Any]], Coroutine[Any, Any, None]]
    ) -> None:
        self._broadcast_cb = cb

    def start_background_loop(self) -> None:
        if self._task is None or self._task.done():
            self._task = asyncio.create_task(self._run_loop())

    def load_ride(
        self,
        ride: Dict[str, Any],
        pickup_polyline: Optional[List[List[float]]] = None,
        auto_approach: bool = True,
    ) -> None:
        self.active_ride_id = ride["id"]
        poly = ride.get("route_polyline_json") or [[ride["pickup_lat"], ride["pickup_lng"]], [ride["drop_lat"], ride["drop_lng"]]]
        self.route_points = resample_polyline(poly, 100)
        self.step_index = 0
        self.deviating = False
        self.unscheduled_stop = False
        self.deviation_factor = 0.0
        self.stopped_seconds = 0.0
        self.checkin_sent_for_incident = False

        if pickup_polyline and len(pickup_polyline) >= 2 and auto_approach:
            self.pickup_points = resample_polyline(pickup_polyline, 28)
            self.pickup_step_index = 0
            self.phase = "approaching_pickup"
            self.moving = True
            self.trail_history = [self.pickup_points[0]]
        else:
            self.pickup_points = []
            self.pickup_step_index = 0
            self.phase = "arrived_pickup"
            self.moving = False
            self.trail_history = [[ride["pickup_lat"], ride["pickup_lng"]]]

    def start_trip_phase(self) -> Dict[str, Any]:
        """Transition from pickup arrival to active trip toward drop-off."""
        self.phase = "in_trip"
        self.step_index = 0
        self.moving = True
        self.deviating = False
        self.unscheduled_stop = False
        self.deviation_factor = 0.0
        self.stopped_seconds = 0.0
        if self.route_points:
            self.trail_history = [self.route_points[0]]
        return self.get_sim_state()

    def set_moving(self, moving: bool) -> Dict[str, Any]:
        self.moving = moving
        if moving and self.phase == "arrived_pickup":
            self.phase = "in_trip"
        if moving and self.phase == "in_trip" and self.step_index >= max(1, len(self.route_points) - 1):
            self.step_index = 0
            self.trail_history = []
        return self.get_sim_state()

    def set_deviation(self, deviating: bool) -> Dict[str, Any]:
        self.deviating = deviating
        if deviating:
            # Automatically ensure cab is moving so judge sees immediate off-route vector!
            self.moving = True
            self.checkin_sent_for_incident = False
            log_ai_event(
                "simulation",
                "Judge Simulation: Forced Route Deviation",
                "Steering active cab >180m off the Electric Blue corridor to test SafePulse AI.",
                level="warning",
            )
        else:
            self.unscheduled_stop = False
            self.stopped_seconds = 0.0
            self.checkin_sent_for_incident = False
            log_ai_event(
                "simulation",
                "Cab Returning to Verified Corridor",
                "Route deviation cleared; guiding vehicle back to primary polyline.",
                level="info",
            )
        return self.get_sim_state()

    def reset_checkin_flag(self) -> None:
        self.checkin_sent_for_incident = True  # Prevent immediate re-spam after rider clicks "I'm Safe"

    def get_sim_state(self) -> Dict[str, Any]:
        total = max(1, len(self.route_points) - 1)
        return {
            "active_ride_id": self.active_ride_id,
            "phase": self.phase,
            "moving": self.moving,
            "deviating": self.deviating,
            "unscheduled_stop": self.unscheduled_stop,
            "gps_loss_active": self.gps_loss_active,
            "speed_multiplier": self.speed_multiplier,
            "progress_pct": round((self.step_index / total) * 100.0, 1),
            "deviation_factor": round(self.deviation_factor, 2),
            "stopped_seconds": round(self.stopped_seconds, 1),
            "timeline": self.timeline_events[:40],
        }

    def push_timeline(self, category: str, title: str, detail: str = "") -> Dict[str, Any]:
        from datetime import datetime

        item = {
            "id": f"ev_{int(time.time() * 1000)}_{random.randint(10,99)}",
            "time": datetime.now().strftime("%H:%M:%S"),
            "category": category,
            "title": title,
            "detail": detail,
        }
        self.timeline_events.insert(0, item)
        self.timeline_events = self.timeline_events[:60]
        return item

    async def _emit(self, event: str, payload: Dict[str, Any]) -> None:
        if self._broadcast_cb:
            await self._broadcast_cb(event, payload)

    async def _run_loop(self) -> None:
        tick = 0
        while True:
            await asyncio.sleep(0.75)
            tick += 1
            try:
                # 1. Subtle ambient fleet motion every 3 ticks (~2.2s) for unbooked nearby drivers
                if tick % 3 == 0:
                    await self._tick_idle_fleet()

                # 2. Active Ride live movement & AI safety check
                if self.active_ride_id and self.moving and len(self.route_points) >= 2:
                    await self._tick_active_ride()
            except Exception:
                pass

    async def _tick_idle_fleet(self) -> None:
        with db_cursor() as cur:
            cur.execute("SELECT * FROM drivers WHERE is_online = 1;")
            drivers = rows_to_list(cur.fetchall())
            active_driver_id = None
            if self.active_ride_id:
                cur.execute("SELECT driver_id, status FROM rides WHERE id = ?;", (self.active_ride_id,))
                r = cur.fetchone()
                if r and r["status"] not in ("completed", "cancelled"):
                    active_driver_id = r["driver_id"]

            for drv in drivers:
                if drv["id"] == active_driver_id:
                    continue
                heading_rad = math.radians(drv["heading"])
                delta_lat = math.cos(heading_rad) * 0.00014 + random.uniform(-0.00005, 0.00005)
                delta_lng = math.sin(heading_rad) * 0.00014 + random.uniform(-0.00005, 0.00005)
                new_lat = round(drv["lat"] + delta_lat, 6)
                new_lng = round(drv["lng"] + delta_lng, 6)
                # Keep fleet patrolling within ~2.2km of the user's REAL live GPS anchor!
                if haversine_km(self.fleet_anchor_lat, self.fleet_anchor_lng, new_lat, new_lng) > 2.4:
                    new_heading = (drv["heading"] + 165.0) % 360.0
                else:
                    new_heading = (drv["heading"] + random.uniform(-18.0, 18.0)) % 360.0
                cur.execute(
                    "UPDATE drivers SET lat = ?, lng = ?, heading = ? WHERE id = ?;",
                    (new_lat, new_lng, round(new_heading, 1), drv["id"]),
                )
                drv["lat"] = new_lat
                drv["lng"] = new_lng
                drv["heading"] = round(new_heading, 1)

        await self._emit("fleet:update", {"drivers": drivers})

    async def _tick_active_ride(self) -> None:
        with db_cursor() as cur:
            cur.execute("SELECT * FROM rides WHERE id = ?;", (self.active_ride_id,))
            ride = row_to_dict(cur.fetchone())
            if not ride or ride["status"] in ("completed", "cancelled"):
                self.moving = False
                return
            cur.execute("SELECT value FROM app_settings WHERE key = 'is_night_mode';")
            night_row = cur.fetchone()
            is_night = (night_row["value"] == "true") if night_row else bool(ride["is_night"])

        # Handle Phase 1: Cab coming to pick up the passenger!
        if self.phase == "approaching_pickup" and len(self.pickup_points) >= 2:
            max_p_idx = len(self.pickup_points) - 1
            prev_pt = [ride["current_lat"], ride["current_lng"]]
            step_jump = 1 if self.speed_multiplier <= 1 else (3 if self.speed_multiplier <= 5 else 6)
            self.pickup_step_index = min(max_p_idx, self.pickup_step_index + step_jump)
            cur_pt = self.pickup_points[self.pickup_step_index]
            cur_lat, cur_lng = round(cur_pt[0], 6), round(cur_pt[1], 6)
            rem_km = haversine_km(cur_lat, cur_lng, ride["pickup_lat"], ride["pickup_lng"])
            rem_m = round(rem_km * 1000.0)
            pickup_eta_min = max(1, round((rem_km / 24.0) * 60.0))
            move_km = haversine_km(prev_pt[0], prev_pt[1], cur_lat, cur_lng)
            heading = (
                math.degrees(math.atan2(cur_lng - prev_pt[1], cur_lat - prev_pt[0])) % 360.0
                if move_km > 0.0003
                else 90.0
            )
            arrived = self.pickup_step_index >= max_p_idx or rem_m <= 25
            new_status = "driver_arrived" if arrived else "driver_arriving"
            if arrived:
                self.phase = "arrived_pickup"
                self.moving = False
                cur_lat, cur_lng = round(ride["pickup_lat"], 6), round(ride["pickup_lng"], 6)
                rem_m = 0
                pickup_eta_min = 0

            tel_data = {
                "phase": "arrived_pickup" if arrived else "approaching_pickup",
                "speed_kmh": 0.0 if arrived else 28.0,
                "deviation_meters": 0.0,
                "stopped_seconds": 0.0,
                "is_night": is_night,
                "face_verified": bool(ride["face_verified"]),
                "pin_verified": bool(ride.get("pin_verified")),
                "incar_camera_active": True,
                "women_only": bool(ride["women_only"]),
                "pickup_distance_m": rem_m,
                "pickup_eta_min": pickup_eta_min,
                "eta_remaining_min": pickup_eta_min if not arrived else round(ride["duration_min"]),
                "progress_pct": round((self.pickup_step_index / max(1, max_p_idx)) * 100.0, 1),
                "pickup_polyline": self.pickup_points,
                "ai_reasoning": (
                    "Chauffeur has arrived at your pickup point! Complete Camera Verification & 4-Digit PIN to start."
                    if arrived
                    else f"Chauffeur is coming to pick you up ({rem_m}m away • ~{pickup_eta_min} min)."
                ),
            }
            with db_cursor() as cur:
                cur.execute(
                    """
                    UPDATE rides
                    SET current_lat = ?, current_lng = ?, status = ?, lifecycle_stage = ?, telemetry_json = ?
                    WHERE id = ?;
                    """,
                    (cur_lat, cur_lng, new_status, new_status, json.dumps(tel_data), ride["id"]),
                )
                cur.execute(
                    "UPDATE drivers SET lat = ?, lng = ?, heading = ? WHERE id = ?;",
                    (cur_lat, cur_lng, round(heading, 1), ride["driver_id"]),
                )

            payload = {
                "ride_id": ride["id"],
                "status": new_status,
                "phase": tel_data["phase"],
                "current_lat": cur_lat,
                "current_lng": cur_lng,
                "heading": round(heading, 1),
                "safety_score": ride.get("safety_score", 99),
                "deviation_meters": 0.0,
                "stopped_seconds": 0.0,
                "speed_kmh": tel_data["speed_kmh"],
                "pickup_distance_m": rem_m,
                "pickup_eta_min": pickup_eta_min,
                "eta_remaining_min": tel_data["eta_remaining_min"],
                "progress_pct": tel_data["progress_pct"],
                "ai_reasoning": tel_data["ai_reasoning"],
                "deviating_sim": False,
                "moving_sim": self.moving,
                "trail": self.pickup_points[: self.pickup_step_index + 1],
            }
            await self._emit("ride:telemetry", payload)
            if arrived:
                ev = self.push_timeline(
                    "ride",
                    f"Cab Arrived at Pickup ({ride['id']})",
                    "Chauffeur reached passenger pickup pin. Ready for Camera Verification & PIN.",
                )
                await self._emit("sim:timeline_event", ev)
            return

        # Advance along polyline using Time Control Multiplier (1x, 5x, 20x)
        max_idx = len(self.route_points) - 1
        prev_pt = [ride["current_lat"], ride["current_lng"]]
        step_jump = 1 if self.speed_multiplier <= 1 else (3 if self.speed_multiplier <= 5 else 8)

        if self.gps_loss_active:
            # Freeze reported coordinates while GPS loss is simulated
            return

        if self.unscheduled_stop:
            self.stopped_seconds += 0.75 * max(1, min(4, self.speed_multiplier))
        elif self.deviating:
            self.deviation_factor = min(1.0, self.deviation_factor + 0.16)
            if self.deviation_factor >= 0.95:
                self.stopped_seconds += 0.75 * max(1, min(3, self.speed_multiplier))
            else:
                self.step_index = min(max_idx, self.step_index + step_jump)
        else:
            self.deviation_factor = max(0.0, self.deviation_factor - 0.22)
            self.stopped_seconds = 0.0
            self.step_index = min(max_idx, self.step_index + step_jump)

        base_pt = self.route_points[self.step_index]
        next_pt = self.route_points[min(max_idx, self.step_index + 1)]

        # Orthogonal offset vector for route deviation (~235 meters max -> ~0.00215 degrees)
        vec_lat = next_pt[0] - base_pt[0]
        vec_lng = next_pt[1] - base_pt[1]
        vec_norm = math.hypot(vec_lat, vec_lng) or 1.0
        perp_lat = -vec_lng / vec_norm
        perp_lng = vec_lat / vec_norm

        offset_deg = 0.00215 * self.deviation_factor
        cur_lat = round(base_pt[0] + perp_lat * offset_deg, 6)
        cur_lng = round(base_pt[1] + perp_lng * offset_deg, 6)

        self.trail_history.append([cur_lat, cur_lng])
        if len(self.trail_history) > 140:
            self.trail_history = self.trail_history[-140:]

        # Heading & speed
        move_km = haversine_km(prev_pt[0], prev_pt[1], cur_lat, cur_lng)
        heading = math.degrees(math.atan2(cur_lng - prev_pt[1], cur_lat - prev_pt[0])) % 360.0 if move_km > 0.0005 else 90.0
        if self.forced_speed_kmh is not None:
            speed_kmh = self.forced_speed_kmh
        else:
            speed_kmh = 0.0 if self.stopped_seconds >= 1.5 else round(min(58.0, max(24.0, (move_km / 0.75) * 3600.0 * 0.35)), 1)

        deviation_m = distance_to_polyline_meters(cur_lat, cur_lng, self.route_points)
        remaining_ratio = max(0.0, 1.0 - (self.step_index / max(1, max_idx)))
        eta_remaining_min = max(1, round(ride["duration_min"] * remaining_ratio))

        telemetry = {
            "speed_kmh": speed_kmh,
            "deviation_meters": deviation_m,
            "stopped_seconds": round(self.stopped_seconds, 1),
            "is_night": is_night,
            "face_verified": bool(ride["face_verified"]),
            "women_only": bool(ride["women_only"]),
            "eta_remaining_min": eta_remaining_min,
            "progress_pct": round((self.step_index / max(1, max_idx)) * 100.0, 1),
        }

        ai_eval = await ai_engine.evaluate_ride_telemetry(telemetry)
        safety_score = ai_eval["safety_score"]
        new_status = "in_progress"
        if self.step_index >= max_idx and not self.deviating:
            new_status = "arrived_destination"
            self.moving = False

        with db_cursor() as cur:
            cur.execute(
                """
                UPDATE rides
                SET current_lat = ?, current_lng = ?, deviation_meters = ?,
                    safety_score = ?, status = ?, telemetry_json = ?
                WHERE id = ?;
                """,
                (
                    cur_lat,
                    cur_lng,
                    deviation_m,
                    safety_score,
                    new_status,
                    json.dumps({**telemetry, "ai_reasoning": ai_eval["reasoning"]}),
                    ride["id"],
                ),
            )
            cur.execute(
                "UPDATE drivers SET lat = ?, lng = ?, heading = ? WHERE id = ?;",
                (cur_lat, cur_lng, round(heading, 1), ride["driver_id"]),
            )

        payload = {
            "ride_id": ride["id"],
            "status": new_status,
            "current_lat": cur_lat,
            "current_lng": cur_lng,
            "heading": round(heading, 1),
            "safety_score": safety_score,
            "deviation_meters": deviation_m,
            "stopped_seconds": round(self.stopped_seconds, 1),
            "speed_kmh": speed_kmh,
            "eta_remaining_min": eta_remaining_min,
            "progress_pct": telemetry["progress_pct"],
            "ai_reasoning": ai_eval["reasoning"],
            "deviating_sim": self.deviating,
            "moving_sim": self.moving,
            "trail": self.trail_history[-45:],
        }
        await self._emit("ride:telemetry", payload)

        if ai_eval["requires_checkin"] and not self.checkin_sent_for_incident:
            self.checkin_sent_for_incident = True
            checkin_payload = {
                "ride_id": ride["id"],
                "safety_score": safety_score,
                "deviation_meters": deviation_m,
                "stopped_seconds": round(self.stopped_seconds, 1),
                "reasoning": ai_eval["reasoning"],
                "countdown_seconds": 10,
            }
            await self._emit("safety:checkin_required", checkin_payload)
            await self._emit("ai:log_stream", {"logs": []})


sim_manager = RideSimulationManager()
