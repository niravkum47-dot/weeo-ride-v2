import math
from typing import Any, Dict, List


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Great-circle distance in kilometers between two WGS84 points."""
    r = 6371.0
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lng2 - lng1)
    a = (
        math.sin(dphi / 2.0) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2.0) ** 2
    )
    return 2.0 * r * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))


def estimate_road_metrics(
    pickup_lat: float,
    pickup_lng: float,
    drop_lat: float,
    drop_lng: float,
    override_distance_km: float = 0.0,
    override_duration_min: float = 0.0,
) -> Dict[str, float]:
    """Use real Google/OSRM route distance & duration if supplied, else urban tortuosity factor."""
    if override_distance_km > 0.05 and override_duration_min > 0.2:
        return {
            "distance_km": round(override_distance_km, 2),
            "duration_min": round(override_duration_min, 1),
        }
    straight_km = haversine_km(pickup_lat, pickup_lng, drop_lat, drop_lng)
    road_km = max(1.2, straight_km * 1.32)
    # Realistic Indian urban average ~24 km/h
    duration_min = max(4.0, (road_km / 24.0) * 60.0)
    return {
        "distance_km": round(road_km, 2),
        "duration_min": round(duration_min, 1),
    }


def calculate_open_formula_fare(
    rate_row: Dict[str, Any],
    distance_km: float,
    duration_min: float,
    is_night: bool = False,
) -> Dict[str, Any]:
    """
    WeeO RIDE Zero-Surge 'Open-Formula' Fair Pricing Engine (Anti-Surge Protocol):
    Total Fare = Base Fare
               + (Distance_km * Fuel Rate)
               + (Duration_min * Fair Time Rate)
               + (Fixed ₹20 Night Driver Bonus if Night else ₹0 — 100% goes to driver, 0% platform surge)
    """
    base_fare = float(rate_row["base_fare"])
    fuel_rate = float(rate_row["fuel_rate_per_km"])
    time_rate = float(rate_row["time_rate_per_min"])
    night_bonus = float(rate_row.get("night_driver_bonus", 20.0)) if is_night else 0.0

    distance_cost = round(distance_km * fuel_rate, 2)
    duration_cost = round(duration_min * time_rate, 2)

    subtotal_before_night = base_fare + distance_cost + duration_cost
    total_fare = round(subtotal_before_night + night_bonus)

    # Platform fee transparency: flat ₹5 for Bike/Auto or 5% on Cabs (zero cut from night bonus!)
    fee_mode = rate_row.get("platform_fee_mode", "percent_5")
    if fee_mode == "flat_5":
        platform_fee = 5.0
        fee_label = "Flat ₹5 Platform Fee"
    else:
        platform_fee = round(max(5.0, subtotal_before_night * 0.05), 2)
        fee_label = "5% Transparent Platform Maintenance"

    driver_payout = round(total_fare - platform_fee, 2)
    driver_share_pct = round((driver_payout / max(1.0, total_fare)) * 100.0, 1)

    # Compare against typical aggregator black-box dynamic surge (2.2x-2.6x late night, 1.35x peak day)
    typical_surge_multiplier = 2.35 if is_night else 1.35
    typical_aggregator_fare = round(subtotal_before_night * typical_surge_multiplier)
    typical_aggregator_driver_cut = round(typical_aggregator_fare * 0.70)  # 30% aggregator commission
    rider_savings = max(0, typical_aggregator_fare - total_fare)

    formula_expression = (
        f"₹{base_fare:.0f} Base + ({distance_km:.1f} km × ₹{fuel_rate:.1f}) "
        f"+ ({duration_min:.0f} min × ₹{time_rate:.1f})"
        + (f" + ₹{night_bonus:.0f} Night Driver Bonus" if is_night else "")
    )

    return {
        "vehicle_type": rate_row["vehicle_type"],
        "display_name": rate_row["display_name"],
        "tagline": rate_row["tagline"],
        "capacity": rate_row["capacity"],
        "eta_min": rate_row["eta_min"],
        "distance_km": round(distance_km, 2),
        "duration_min": round(duration_min, 1),
        "is_night": is_night,
        "base_fare": round(base_fare, 2),
        "fuel_rate_per_km": round(fuel_rate, 2),
        "time_rate_per_min": round(time_rate, 2),
        "distance_cost": distance_cost,
        "duration_cost": duration_cost,
        "night_driver_bonus": round(night_bonus, 2),
        "platform_surge_inr": 0.0,
        "surge_multiplier": 1.0,
        "total_fare": int(total_fare),
        "platform_fee": platform_fee,
        "platform_fee_label": fee_label,
        "driver_payout": driver_payout,
        "driver_share_pct": driver_share_pct,
        "formula_expression": formula_expression,
        "comparison": {
            "aggregator_surge_multiplier": typical_surge_multiplier,
            "aggregator_estimated_fare": int(typical_aggregator_fare),
            "aggregator_commission_pct": 30,
            "aggregator_driver_gets": int(typical_aggregator_driver_cut),
            "rider_saves_inr": int(rider_savings),
        },
    }


def calculate_all_fares(
    rate_rows: List[Dict[str, Any]],
    distance_km: float,
    duration_min: float,
    is_night: bool = False,
) -> List[Dict[str, Any]]:
    ordered = sorted(rate_rows, key=lambda r: r.get("sort_order", 1))
    return [
        calculate_open_formula_fare(row, distance_km, duration_min, is_night=is_night)
        for row in ordered
    ]
