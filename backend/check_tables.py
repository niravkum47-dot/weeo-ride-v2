import sqlite3
c = sqlite3.connect('weeo_ride.db')
cur = c.execute("SELECT name FROM sqlite_master WHERE type='table'")
tables = [r[0] for r in cur.fetchall()]
print("TABLES:", tables)
for t in tables:
    try:
        count = c.execute("SELECT COUNT(*) FROM " + t).fetchone()[0]
        print(t, "count:", count)
    except Exception as e:
        print(t, "ERR:", e)
