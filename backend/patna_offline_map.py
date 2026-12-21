import asyncio
import io
import math
import os
import sqlite3
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple

import httpx
from PIL import Image, ImageDraw

BASE_DIR = Path(__file__).resolve().parent
PATNA_TILES_DB = BASE_DIR / "patna_offline_tiles.sqlite"

# Authenticated CARTO Basemaps API Key (watermark-free Voyager street tiles)
CARTO_API_KEY = os.getenv("CARTO_API_KEY", "cb1_5t3g_1_0de8b0d8661d77cc927a0365").strip()

# Whole Patna Metropolitan Bounding Box (Danapur/Saguna More to Didarganj/Fatuha, Phulwari/AIIMS to Ganga/Digha)
PATNA_BBOX = {
    "min_lat": 25.515,
    "max_lat": 25.665,
    "min_lng": 84.995,
    "max_lng": 85.255,
}

# Comprehensive Patna-Only Gazetteer (Landmarks, Roads, Malls, Stations, Hospitals, Colleges, Colonies)
PATNA_GAZETTEER: List[Dict[str, Any]] = [
    {"short": "Gandhi Maidan", "name": "Gandhi Maidan, Fraser Road Area, Patna, Bihar", "area": "Central Patna", "lat": 25.6185, "lng": 85.1447, "hub": True},
    {"short": "Patna Junction", "name": "Patna Junction Railway Station, Fraser Road, Patna", "area": "Fraser Road", "lat": 25.6033, "lng": 85.1376, "hub": True},
    {"short": "Patna Airport (JAY)", "name": "Jay Prakash Narayan International Airport, Patna", "area": "Sheikhpura", "lat": 25.5913, "lng": 85.0880, "hub": True},
    {"short": "Boring Road Crossing", "name": "Boring Road Crossing, Sri Krishnapuri, Patna", "area": "Boring Road", "lat": 25.6155, "lng": 85.1197, "hub": True},
    {"short": "Kankarbagh Main Rd", "name": "Kankarbagh Main Road, Lohia Nagar, Patna", "area": "Kankarbagh", "lat": 25.5976, "lng": 85.1583, "hub": True},
    {"short": "Bailey Road (Nehru Path)", "name": "Bailey Road, Raja Bazar, Sheikhpura, Patna", "area": "Bailey Road", "lat": 25.6090, "lng": 85.0956, "hub": True},
    {"short": "AIIMS Patna", "name": "All India Institute of Medical Sciences, Phulwari Sharif, Patna", "area": "Phulwari Sharif", "lat": 25.5620, "lng": 85.0419, "hub": True},
    {"short": "NIT Patna", "name": "National Institute of Technology, Ashok Rajpath, Patna", "area": "Mahendru", "lat": 25.6207, "lng": 85.1720, "hub": True},
    {"short": "Danapur Cantt", "name": "Danapur Junction & Cantonment, Patna", "area": "Danapur", "lat": 25.5819, "lng": 85.0450, "hub": True},
    {"short": "Saguna More", "name": "Saguna More, Danapur, Bailey Road, Patna", "area": "Danapur", "lat": 25.6181, "lng": 85.0416, "hub": True},
    {"short": "P&M Mall, Patliputra", "name": "P&M Mall, Patliputra Industrial Area, Patna", "area": "Patliputra", "lat": 25.6305, "lng": 85.1072, "hub": True},
    {"short": "City Centre Mall", "name": "City Centre Mall, Buddha Marg, Patna", "area": "Lodipur", "lat": 25.6128, "lng": 85.1342, "hub": False},
    {"short": "Rajendra Nagar Terminal", "name": "Rajendra Nagar Terminal Station, Kankarbagh, Patna", "area": "Rajendra Nagar", "lat": 25.6019, "lng": 85.1656, "hub": True},
    {"short": "PMCH Hospital", "name": "Patna Medical College & Hospital, Ashok Rajpath, Patna", "area": "Bankipur", "lat": 25.6214, "lng": 85.1606, "hub": False},
    {"short": "IGIMS Hospital", "name": "Indira Gandhi Institute of Medical Sciences, Sheikhpura, Patna", "area": "Sheikhpura", "lat": 25.6114, "lng": 85.0871, "hub": False},
    {"short": "Eco Park (Rajdhani Vatika)", "name": "Eco Park, Strand Road, Patna", "area": "Secretariat", "lat": 25.6030, "lng": 85.1159, "hub": False},
    {"short": "Patna Zoo (Sanjay Gandhi)", "name": "Sanjay Gandhi Biological Park, Bailey Road, Patna", "area": "Rajbansi Nagar", "lat": 25.6020, "lng": 85.1016, "hub": False},
    {"short": "Patliputra Junction", "name": "Patliputra Railway Station, Rukanpura, Patna", "area": "Rukanpura", "lat": 25.6197, "lng": 85.0725, "hub": False},
    {"short": "Marine Drive (JP Ganga Path)", "name": "JP Ganga Path, Digha-PMCH Riverfront, Patna", "area": "Digha", "lat": 25.6365, "lng": 85.1210, "hub": False},
    {"short": "Dakbunglow Crossing", "name": "Dakbunglow Chowk, Fraser Road, Patna", "area": "Central Patna", "lat": 25.6104, "lng": 85.1371, "hub": False},
    {"short": "Income Tax Golambar", "name": "Income Tax Golambar, Nehru Path, Patna", "area": "Kidwaipuri", "lat": 25.6113, "lng": 85.1277, "hub": False},
    {"short": "Rajiv Nagar", "name": "Rajiv Nagar Road No. 24, Patna", "area": "Rajiv Nagar", "lat": 25.6285, "lng": 85.0915, "hub": False},
    {"short": "Anisabad Golambar", "name": "Anisabad More, NH-139, Patna", "area": "Anisabad", "lat": 25.5767, "lng": 85.0937, "hub": False},
    {"short": "Patna Sahib (Harmandir)", "name": "Takht Sri Patna Sahib, Patna City", "area": "Patna City", "lat": 25.5993, "lng": 85.2297, "hub": True},
    {"short": "Zero Mile / Bairiya ISBT", "name": "Patliputra Bus Terminal (ISBT), Zero Mile, Patna", "area": "Kankarbagh South", "lat": 25.5790, "lng": 85.1820, "hub": True},
    {"short": "Kurji Holy Family Hospital", "name": "Kurji More, Digha Road, Patna", "area": "Kurji", "lat": 25.6382, "lng": 85.1079, "hub": False},
    {"short": "Patna Women's College", "name": "Patna Women's College, Bailey Road, Patna", "area": "Bailey Road", "lat": 25.6122, "lng": 85.1225, "hub": False},
    {"short": "Science College Patna", "name": "Patna Science College, Ashok Rajpath, Patna", "area": "University", "lat": 25.6213, "lng": 85.1669, "hub": False},
    {"short": "Golghar", "name": "Golghar Heritage Site, Gandhi Maidan West, Patna", "area": "Central Patna", "lat": 25.6203, "lng": 85.1394, "hub": False},
    {"short": "Bihar Museum", "name": "Bihar Museum, Bailey Road, Patna", "area": "Kidwaipuri", "lat": 25.6075, "lng": 85.1213, "hub": False},
    {"short": "Exhibition Road", "name": "Exhibition Road Crossing, Patna", "area": "Central Patna", "lat": 25.6119, "lng": 85.1436, "hub": False},
    {"short": "Kadamkuan", "name": "Kadamkuan, Nala Road, Patna", "area": "Kadamkuan", "lat": 25.6123, "lng": 85.1544, "hub": False},
    {"short": "Agamkuan", "name": "Agamkuan Overbridge, Gulzarbagh, Patna", "area": "Gulzarbagh", "lat": 25.5956, "lng": 85.1973, "hub": False},
]


def init_patna_tiles_db() -> None:
    conn = sqlite3.connect(str(PATNA_TILES_DB))
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS tiles (
            layer TEXT NOT NULL,
            z INTEGER NOT NULL,
            x INTEGER NOT NULL,
            y INTEGER NOT NULL,
            data BLOB NOT NULL,
            content_type TEXT NOT NULL,
            PRIMARY KEY (layer, z, x, y)
        );
        """
    )
    conn.commit()
    conn.close()


def latlng_to_tile(lat: float, lng: float, z: int) -> Tuple[int, int]:
    n = 2 ** z
    xtile = int((lng + 180.0) / 360.0 * n)
    lat_rad = math.radians(lat)
    ytile = int((1.0 - math.asinh(math.tan(lat_rad)) / math.pi) / 2.0 * n)
    return max(0, min(n - 1, xtile)), max(0, min(n - 1, ytile))


def search_patna_gazetteer(
    query: str, near_lat: float = 25.6185, near_lng: float = 85.1447, limit: int = 7
) -> List[Dict[str, Any]]:
    q = (query or "").strip().lower()
    scored = []
    for item in PATNA_GAZETTEER:
        text = f"{item['short']} {item['name']} {item['area']} patna".lower()
        if not q or q in text or any(tok in text for tok in q.split() if len(tok) >= 2):
            dist = math.hypot(item["lat"] - near_lat, item["lng"] - near_lng)
            exact_bonus = -5.0 if item["short"].lower().startswith(q) else (-2.0 if item["area"].lower().startswith(q) else 0.0)
            scored.append((exact_bonus + dist, item))
    scored.sort(key=lambda pair: pair[0])
    return [
        {
            "short": s[1]["short"],
            "name": s[1]["name"],
            "lat": s[1]["lat"],
            "lng": s[1]["lng"],
            "area": s[1]["area"],
        }
        for s in scored[:limit]
    ]


def get_cached_tile_stats() -> Dict[str, Any]:
    if not PATNA_TILES_DB.exists():
        return {"street": 0, "satellite": 0, "total": 0, "size_mb": 0.0}
    try:
        conn = sqlite3.connect(str(PATNA_TILES_DB))
        rows = conn.execute("SELECT layer, COUNT(*) FROM tiles GROUP BY layer;").fetchall()
        conn.close()
        counts = {r[0]: int(r[1]) for r in rows}
        street = counts.get("street", 0)
        sat = counts.get("satellite", 0)
        size_mb = round(PATNA_TILES_DB.stat().st_size / (1024 * 1024), 2)
        return {"street": street, "satellite": sat, "total": street + sat, "size_mb": size_mb}
    except Exception:
        return {"street": 0, "satellite": 0, "total": 0, "size_mb": 0.0}


def has_exact_tile(layer: str, z: int, x: int, y: int) -> bool:
    if not PATNA_TILES_DB.exists():
        return False
    try:
        conn = sqlite3.connect(str(PATNA_TILES_DB))
        row = conn.execute(
            "SELECT 1 FROM tiles WHERE layer = ? AND z = ? AND x = ? AND y = ?;",
            (layer, z, x, y),
        ).fetchone()
        conn.close()
        return row is not None
    except Exception:
        return False


def lookup_or_overzoom_patna_tile(layer: str, z: int, x: int, y: int) -> Optional[Tuple[bytes, str]]:
    """Exact lookup in patna_offline_tiles.sqlite, with smooth parent overzoom crop up to z=19."""
    if not PATNA_TILES_DB.exists():
        return None
    norm_layer = "satellite" if layer == "satellite" else "street"
    conn = sqlite3.connect(str(PATNA_TILES_DB))
    try:
        row = conn.execute(
            "SELECT data, content_type FROM tiles WHERE layer = ? AND z = ? AND x = ? AND y = ?;",
            (norm_layer, z, x, y),
        ).fetchone()
        if row and row[0]:
            return bytes(row[0]), str(row[1])

        # Smooth parent overzoom when user zooms past z=15/16 offline
        for parent_z in range(z - 1, max(9, z - 6), -1):
            scale = 2 ** (z - parent_z)
            px = x // scale
            py = y // scale
            prow = conn.execute(
                "SELECT data, content_type FROM tiles WHERE layer = ? AND z = ? AND x = ? AND y = ?;",
                (norm_layer, parent_z, px, py),
            ).fetchone()
            if prow and prow[0]:
                img = Image.open(io.BytesIO(prow[0])).convert("RGB")
                w, h = img.size
                sub_w = w / scale
                sub_h = h / scale
                ox = (x % scale) * sub_w
                oy = (y % scale) * sub_h
                cropped = img.crop((ox, oy, ox + sub_w, oy + sub_h)).resize((256, 256), Image.Resampling.BILINEAR)
                buf = io.BytesIO()
                fmt = "JPEG" if norm_layer == "satellite" else "PNG"
                ct = "image/jpeg" if norm_layer == "satellite" else "image/png"
                cropped.save(buf, format=fmt, quality=85) if fmt == "JPEG" else cropped.save(buf, format=fmt)
                return buf.getvalue(), ct
    except Exception:
        return None
    finally:
        conn.close()
    return None


def save_patna_tile(layer: str, z: int, x: int, y: int, data: bytes, content_type: str) -> None:
    norm_layer = "satellite" if layer == "satellite" else "street"
    try:
        conn = sqlite3.connect(str(PATNA_TILES_DB))
        conn.execute(
            "INSERT OR REPLACE INTO tiles (layer, z, x, y, data, content_type) VALUES (?, ?, ?, ?, ?, ?);",
            (norm_layer, z, x, y, data, content_type),
        )
        conn.commit()
        conn.close()
    except Exception:
        pass


def render_fallback_tile(layer: str) -> Tuple[bytes, str]:
    if layer == "satellite":
        img = Image.new("RGB", (256, 256), color=(58, 72, 62))
        draw = ImageDraw.Draw(img)
        draw.rectangle([20, 40, 120, 130], fill=(72, 89, 76))
        draw.line([(0, 128), (256, 128)], fill=(140, 145, 138), width=4)
        buf = io.BytesIO()
        img.save(buf, format="JPEG", quality=75)
        return buf.getvalue(), "image/jpeg"

    img = Image.new("RGB", (256, 256), color=(243, 244, 246))
    draw = ImageDraw.Draw(img)
    for pos in (64, 128, 192):
        draw.line([(0, pos), (256, pos)], fill=(255, 255, 255), width=5)
        draw.line([(pos, 0), (pos, 256)], fill=(255, 255, 255), width=5)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue(), "image/png"


def build_patna_tile_manifest() -> List[Tuple[int, int, int]]:
    """
    Whole Patna ONLY:
    - z=10, 11, 12, 13, 14, 15 covering ENTIRE Patna metro area (Danapur to Patna Sahib, AIIMS to Ganga)
    - z=16 crisp building/street level around Gandhi Maidan, Patna Jn, Boring Rd, Kankarbagh, Bailey Rd & Airport
    """
    coords: Set[Tuple[int, int, int]] = set()
    for z in (10, 11, 12, 13, 14, 15):
        x_min, y_max = latlng_to_tile(PATNA_BBOX["min_lat"], PATNA_BBOX["min_lng"], z)
        x_max, y_min = latlng_to_tile(PATNA_BBOX["max_lat"], PATNA_BBOX["max_lng"], z)
        for tx in range(min(x_min, x_max), max(x_min, x_max) + 1):
            for ty in range(min(y_min, y_max), max(y_min, y_max) + 1):
                coords.add((z, tx, ty))

    # Ultra-crisp z=16 street core in central Patna
    core_patna = [
        (25.6185, 85.1447, 1),  # Gandhi Maidan
        (25.6033, 85.1376, 1),  # Patna Junction
        (25.6155, 85.1197, 1),  # Boring Road
        (25.5913, 85.0880, 1),  # Patna Airport
    ]
    for lat, lng, rad in core_patna:
        cx, cy = latlng_to_tile(lat, lng, 16)
        for dx in range(-rad, rad + 1):
            for dy in range(-rad, rad + 1):
                coords.add((16, cx + dx, cy + dy))

    return sorted(coords)


def tile_url(layer: str, z: int, x: int, y: int, idx: int) -> Tuple[str, str]:
    sub = ["a", "b", "c", "d"][idx % 4]
    if layer == "satellite":
        # High-resolution Esri World Imagery satellite tiles (note Esri uses {z}/{y}/{x} order!)
        return (
            f"https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
            "image/jpeg",
        )
    # Authenticated CARTO Voyager Street tiles (NO watermark!)
    return (
        f"https://{sub}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png?key={CARTO_API_KEY}",
        "image/png",
    )


async def download_whole_patna_offline_pack() -> Dict[str, Any]:
    init_patna_tiles_db()
    tile_coords = build_patna_tile_manifest()

    conn = sqlite3.connect(str(PATNA_TILES_DB))
    existing = {
        (r[0], int(r[1]), int(r[2]), int(r[3]))
        for r in conn.execute("SELECT layer, z, x, y FROM tiles;").fetchall()
    }
    conn.close()

    jobs: List[Tuple[str, int, int, int]] = []
    for layer in ("street", "satellite"):
        for z, x, y in tile_coords:
            if (layer, z, x, y) not in existing:
                jobs.append((layer, z, x, y))

    print(
        f"Whole-Patna Offline Map Pack (Street + Satellite): {len(tile_coords)} coords x 2 layers = {len(tile_coords)*2} tiles ({len(existing)} cached, {len(jobs)} to download)..."
    )
    if not jobs:
        return get_cached_tile_stats()

    sem = asyncio.Semaphore(32)
    downloaded_rows: List[Tuple[str, int, int, int, bytes, str]] = []

    async with httpx.AsyncClient(
        timeout=14.0,
        headers={"User-Agent": "WeeORide-PatnaOfflineMap/2.0"},
    ) as client:

        async def fetch_one(idx: int, layer: str, z: int, x: int, y: int) -> None:
            url, ct = tile_url(layer, z, x, y, idx)
            async with sem:
                for attempt in range(2):
                    try:
                        resp = await client.get(url)
                        if resp.status_code == 200 and len(resp.content) > 400:
                            downloaded_rows.append((layer, z, x, y, resp.content, ct))
                            return
                    except Exception:
                        await asyncio.sleep(0.2 * (attempt + 1))

        batch_size = 240
        for start in range(0, len(jobs), batch_size):
            batch = jobs[start : start + batch_size]
            downloaded_rows.clear()
            await asyncio.gather(*(fetch_one(i, lyr, z, x, y) for i, (lyr, z, x, y) in enumerate(batch)))
            if downloaded_rows:
                conn = sqlite3.connect(str(PATNA_TILES_DB))
                conn.executemany(
                    "INSERT OR REPLACE INTO tiles (layer, z, x, y, data, content_type) VALUES (?, ?, ?, ?, ?, ?);",
                    downloaded_rows,
                )
                conn.commit()
                conn.close()
            print(f"  Cached {min(start + batch_size, len(jobs))}/{len(jobs)} Patna Street & Satellite tiles...")

    stats = get_cached_tile_stats()
    return {**stats, "city": "Patna, Bihar", "db_path": str(PATNA_TILES_DB)}


if __name__ == "__main__":
    summary = asyncio.run(download_whole_patna_offline_pack())
    print("Whole-Patna Street + Satellite Offline Map Pack Installed:", summary)
