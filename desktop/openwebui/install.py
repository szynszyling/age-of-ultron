#!/usr/bin/env python3
"""Put the widget's filter into Open WebUI, or take it out again.

    python3 install.py [--remove] [path to webui.db]

The database is copied to ~/.local/share/holo-widget/ first."""
import json
import os
import sqlite3
import sys
import time
from pathlib import Path

ID = "holo_widget"
args = [a for a in sys.argv[1:] if a != "--remove"]
db = Path(args[0] if args else Path(os.environ.get("DATA_DIR", "/var/lib/open-webui")) / "webui.db")
if not db.exists():
    sys.exit(f"no Open WebUI database at {db}: give its path")

keep = Path.home() / ".local/share/holo-widget"
keep.mkdir(parents=True, exist_ok=True)
os.umask(0o077)
con = sqlite3.connect(db, timeout=30)
backup = sqlite3.connect(keep / f"webui-backup-{time.strftime('%Y%m%d-%H%M%S')}.db")
con.backup(backup)
backup.close()

os.umask(0o007)  # anything SQLite creates stays writable by Open WebUI's group
with con:
    if "--remove" in sys.argv:
        con.execute("delete from function where id=?", (ID,))
        print("Removed the filter.")
    else:
        admin = con.execute("select id from user where role='admin' order by created_at limit 1").fetchone()
        if not admin:
            sys.exit("Open WebUI has no administrator yet")
        content = (Path(__file__).resolve().parent / "holo_widget.py").read_text()
        meta = json.dumps({"description": "Shows J.A.R.V.I.S. thinking on the desktop widget.", "manifest": {"version": "1.0.1"}})
        now = int(time.time())
        con.execute(
            "insert into function (id,user_id,name,type,content,meta,is_active,is_global,updated_at,created_at) "
            "values (?,?,'Holo widget','filter',?,?,1,1,?,?) "
            "on conflict(id) do update set content=excluded.content, meta=excluded.meta, "
            "is_active=1, is_global=1, updated_at=excluded.updated_at",
            (ID, admin[0], content, meta, now, now),
        )
        print("Installed the filter. Send J.A.R.V.I.S. a message to try it.")
con.close()
