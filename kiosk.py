import argparse
import csv
import io
import json
import sqlite3
from contextlib import closing
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
ASSETS = {
    "/": ("index.html", "text/html"),
    "/style.css": ("style.css", "text/css"),
    "/kiosk.js": ("kiosk.js", "text/javascript"),
}


def initialize(database):
    with closing(sqlite3.connect(database)) as db, db:
        db.executescript("""
            CREATE TABLE IF NOT EXISTS transactions (
                id INTEGER PRIMARY KEY,
                escortee TEXT NOT NULL,
                escortee_at TEXT NOT NULL,
                escorter TEXT,
                escorter_at TEXT,
                cancelled_at TEXT
            );
            CREATE UNIQUE INDEX IF NOT EXISTS one_pending ON transactions ((1))
                WHERE escorter IS NULL AND cancelled_at IS NULL;
        """)


def pending(db):
    row = db.execute("""
        SELECT * FROM transactions WHERE escorter IS NULL AND cancelled_at IS NULL
    """).fetchone()
    return dict(row) if row else None


def state(db):
    rows = db.execute("SELECT * FROM transactions ORDER BY id DESC LIMIT 25")
    return {"pending": pending(db), "rows": [dict(row) for row in rows]}


def change(db, route, body):
    db.execute("BEGIN IMMEDIATE")
    current = pending(db)
    if body.get("pending_id") != (current["id"] if current else None):
        return 409, "The transaction changed. Check the prompt and scan again."
    now = datetime.now(timezone.utc).isoformat(timespec="milliseconds")
    if route == "/api/cancel":
        if not current:
            return 409, "There is no pending scan to cancel."
        db.execute("UPDATE transactions SET cancelled_at = ? WHERE id = ?", (now, current["id"]))
    else:
        badge = body.get("badge")
        if not isinstance(badge, str):
            return 400, "Scan a badge to continue."
        badge = badge.strip()
        if not 1 <= len(badge) <= 128 or not badge.isprintable():
            return 400, "The badge must contain 1 to 128 printable characters."
        if not current:
            db.execute("INSERT INTO transactions (escortee, escortee_at) VALUES (?, ?)", (badge, now))
        elif current["escortee"] == badge:
            return 400, "Use a different badge for the escorter."
        else:
            db.execute(
                "UPDATE transactions SET escorter = ?, escorter_at = ? WHERE id = ?",
                (badge, now, current["id"]),
            )
    return 200, None


def export_csv(db):
    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(["Transaction ID", "Status", "Escortee badge", "Escortee scan (UTC)",
                     "Escorter badge", "Escorter scan (UTC)", "Cancelled at (UTC)"])
    for row in db.execute("SELECT * FROM transactions ORDER BY id DESC"):
        status = "Cancelled" if row["cancelled_at"] else "Complete" if row["escorter"] else "Pending"
        # Prevent spreadsheet formula evaluation in badge fields.
        badges = [
            "'" + badge if badge and badge.lstrip().startswith(("=", "+", "-", "@")) else badge
            for badge in (row["escortee"], row["escorter"])
        ]
        writer.writerow([row["id"], status, badges[0], row["escortee_at"],
                         badges[1], row["escorter_at"], row["cancelled_at"]])
    return output.getvalue()


class Handler(BaseHTTPRequestHandler):
    def reply(self, status, content, kind, download=None):
        data = content.encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", kind + "; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy",
                         "default-src 'self'; frame-ancestors 'none'; base-uri 'none'")
        if download:
            self.send_header("Content-Disposition", f'attachment; filename="{download}"')
        self.end_headers()
        self.wfile.write(data)

    def json(self, status, data):
        self.reply(status, json.dumps(data), "application/json")

    def connect(self):
        db = sqlite3.connect(self.server.database)
        db.row_factory = sqlite3.Row
        return closing(db)

    def do_GET(self):
        if self.path in ASSETS:
            filename, kind = ASSETS[self.path]
            self.reply(200, (ROOT / filename).read_text(encoding="utf-8"), kind)
        elif self.path in {"/api/state", "/log.csv"}:
            try:
                with self.connect() as db, db:
                    db.execute("BEGIN")
                    if self.path == "/api/state":
                        self.json(200, state(db))
                    else:
                        self.reply(200, export_csv(db), "text/csv", "escort-log.csv")
            except sqlite3.Error:
                self.json(503, {"error": "The log is unavailable. Try again."})
        else:
            self.send_error(404)

    def do_POST(self):
        if self.path not in {"/api/scan", "/api/cancel"}:
            self.send_error(404)
            return
        if self.headers.get("X-Escort-Kiosk") != "1":
            self.send_error(403)
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 4096:
                raise ValueError
            body = json.loads(self.rfile.read(length))
            if not isinstance(body, dict):
                raise ValueError
        except (ValueError, UnicodeError):
            self.json(400, {"error": "Invalid scan request."})
            return
        try:
            with self.connect() as db, db:
                status, error = change(db, self.path, body)
                result = state(db)
            self.json(status, {**result, "error": error})
        except sqlite3.Error:
            self.json(503, {"error": "The log is unavailable. Check the current prompt before rescanning."})


def main():
    parser = argparse.ArgumentParser(description="Run the local escort badge kiosk.")
    parser.add_argument("--port", type=int, default=3000)
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--database", type=Path, default=ROOT / "escort-log.sqlite3")
    args = parser.parse_args()
    initialize(args.database)
    with ThreadingHTTPServer((args.host, args.port), Handler) as server:
        server.database = args.database
        print(f"Escort kiosk running at http://{args.host}:{args.port}", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
