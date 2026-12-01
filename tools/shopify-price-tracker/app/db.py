"""SQLite storage. Single-tenant, local tool — two small tables, no ORM.

WAL mode + check_same_thread=False so the scheduler's periodic writes don't collide
with concurrent API reads in the same process.
"""

import sqlite3
from datetime import datetime, timezone

_SCHEMA = """
CREATE TABLE IF NOT EXISTS competitors (
    id INTEGER PRIMARY KEY,
    label TEXT NOT NULL,
    url TEXT NOT NULL,
    your_price REAL,
    your_currency TEXT,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS price_snapshots (
    id INTEGER PRIMARY KEY,
    competitor_id INTEGER NOT NULL REFERENCES competitors(id) ON DELETE CASCADE,
    price REAL,
    currency TEXT,
    in_stock INTEGER,
    title TEXT,
    status TEXT NOT NULL,
    error_detail TEXT,
    scraped_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_snapshots_competitor ON price_snapshots(competitor_id, id);
"""


def get_connection(db_path: str) -> sqlite3.Connection:
    conn = sqlite3.connect(db_path, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA foreign_keys=ON")
    return conn


def init_schema(conn: sqlite3.Connection) -> None:
    conn.executescript(_SCHEMA)
    conn.commit()


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _row_to_competitor(row: sqlite3.Row) -> dict:
    return {
        "id": row["id"],
        "label": row["label"],
        "url": row["url"],
        "your_price": row["your_price"],
        "your_currency": row["your_currency"],
        "created_at": row["created_at"],
    }


def _row_to_snapshot(row: sqlite3.Row) -> dict:
    return {
        "id": row["id"],
        "competitor_id": row["competitor_id"],
        "price": row["price"],
        "currency": row["currency"],
        "in_stock": None if row["in_stock"] is None else bool(row["in_stock"]),
        "title": row["title"],
        "status": row["status"],
        "error_detail": row["error_detail"],
        "scraped_at": row["scraped_at"],
    }


def create_competitor(conn, label: str, url: str, your_price=None, your_currency=None) -> dict:
    cursor = conn.execute(
        "INSERT INTO competitors (label, url, your_price, your_currency, created_at) "
        "VALUES (?, ?, ?, ?, ?)",
        (label, url, your_price, your_currency, _now()),
    )
    conn.commit()
    return get_competitor(conn, cursor.lastrowid)


def get_competitor(conn, competitor_id: int) -> dict | None:
    row = conn.execute("SELECT * FROM competitors WHERE id = ?", (competitor_id,)).fetchone()
    return _row_to_competitor(row) if row else None


def list_competitors(conn) -> list[dict]:
    rows = conn.execute("SELECT * FROM competitors ORDER BY id").fetchall()
    return [_row_to_competitor(row) for row in rows]


def update_competitor(conn, competitor_id: int, **fields) -> dict | None:
    """fields: any of label/url/your_price/your_currency. Only provided keys are updated."""
    allowed = {"label", "url", "your_price", "your_currency"}
    updates = {key: value for key, value in fields.items() if key in allowed}
    if not updates:
        return get_competitor(conn, competitor_id)

    set_clause = ", ".join(f"{key} = ?" for key in updates)
    conn.execute(
        f"UPDATE competitors SET {set_clause} WHERE id = ?",
        (*updates.values(), competitor_id),
    )
    conn.commit()
    return get_competitor(conn, competitor_id)


def delete_competitor(conn, competitor_id: int) -> bool:
    cursor = conn.execute("DELETE FROM competitors WHERE id = ?", (competitor_id,))
    conn.commit()
    return cursor.rowcount > 0


def create_snapshot(
    conn,
    competitor_id: int,
    price,
    currency,
    in_stock,
    title,
    status: str,
    error_detail=None,
) -> dict:
    cursor = conn.execute(
        "INSERT INTO price_snapshots "
        "(competitor_id, price, currency, in_stock, title, status, error_detail, scraped_at) "
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        (
            competitor_id,
            price,
            currency,
            None if in_stock is None else int(in_stock),
            title,
            status,
            error_detail,
            _now(),
        ),
    )
    conn.commit()
    row = conn.execute("SELECT * FROM price_snapshots WHERE id = ?", (cursor.lastrowid,)).fetchone()
    return _row_to_snapshot(row)


def list_snapshots(conn, competitor_id: int, limit: int = 100) -> list[dict]:
    """Chronological, oldest first — matches what price_analysis expects."""
    rows = conn.execute(
        "SELECT * FROM price_snapshots WHERE competitor_id = ? ORDER BY id DESC LIMIT ?",
        (competitor_id, limit),
    ).fetchall()
    return [_row_to_snapshot(row) for row in reversed(rows)]


def get_latest_snapshot(conn, competitor_id: int) -> dict | None:
    row = conn.execute(
        "SELECT * FROM price_snapshots WHERE competitor_id = ? ORDER BY id DESC LIMIT 1",
        (competitor_id,),
    ).fetchone()
    return _row_to_snapshot(row) if row else None
