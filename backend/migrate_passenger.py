import sqlite3
import os

DB = "weeo_ride.db"
conn = sqlite3.connect(DB)
cur = conn.cursor()

# Check if rides table has passenger_count column
cur.execute("PRAGMA table_info(rides)")
cols = [r[1] for r in cur.fetchall()]

print("Current rides columns:", cols)

if "passenger_count" not in cols:
    cur.execute("ALTER TABLE rides ADD COLUMN passenger_count INTEGER NOT NULL DEFAULT 1")
    print("Added passenger_count column")
    
if "passenger_faces_b64" not in cols:
    cur.execute("ALTER TABLE rides ADD COLUMN passenger_faces_b64 TEXT")
    print("Added passenger_faces_b64 column")
    
if "passengers_verified" not in cols:
    cur.execute("ALTER TABLE rides ADD COLUMN passengers_verified INTEGER NOT NULL DEFAULT 0")
    print("Added passengers_verified column")

# Check if face_profiles table exists
cur.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='face_profiles'")
if cur.fetchone() is None:
    print("face_profiles table does not exist")
else:
    cur.execute("PRAGMA table_info(face_profiles)")
    face_cols = [r[1] for r in cur.fetchall()]
    print("Current face_profiles columns:", face_cols)
    
    if "linked_ride_id" not in face_cols:
        cur.execute("ALTER TABLE face_profiles ADD COLUMN linked_ride_id TEXT")
        print("Added linked_ride_id column to face_profiles")
    
conn.commit()
conn.close()
print("Database migration complete")