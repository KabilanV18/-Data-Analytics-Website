"""SQLite 3 persistence layer for Lucent Analytics."""

from __future__ import annotations

import os
import sqlite3
import tempfile
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env", override=False)

DatabaseError = sqlite3.Error
_INITIALIZED_PATHS: set[str] = set()


def _is_serverless_readonly() -> bool:
    return bool(
        os.getenv("VERCEL")
        or os.getenv("VERCEL_ENV")
        or os.getenv("AWS_LAMBDA_FUNCTION_NAME")
    )


def get_db_path() -> Path:
    """Resolve a writable SQLite database path (falls back to /tmp on read-only serverless hosts)."""
    raw = os.getenv("SQLITE_DB_PATH", "data/lucent_analytics.db").strip() or "data/lucent_analytics.db"
    candidate = Path(raw)
    if not candidate.is_absolute():
        candidate = BASE_DIR / candidate

    if _is_serverless_readonly() and str(candidate.parent) != tempfile.gettempdir():
        return Path(tempfile.gettempdir()) / "lucent_analytics.db"

    try:
        candidate.parent.mkdir(parents=True, exist_ok=True)
        if not os.access(candidate.parent, os.W_OK):
            return Path(tempfile.gettempdir()) / "lucent_analytics.db"
    except OSError:
        return Path(tempfile.gettempdir()) / "lucent_analytics.db"

    return candidate


def is_db_configured() -> bool:
    """SQLite requires no external server credentials and is always ready."""
    return True


def _connect() -> sqlite3.Connection:
    db_path = get_db_path()
    try:
        db_path.parent.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(str(db_path), timeout=15, check_same_thread=False)
    except (OSError, sqlite3.OperationalError):
        fallback = Path(tempfile.gettempdir()) / "lucent_analytics.db"
        fallback.parent.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(str(fallback), timeout=15, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    conn.execute("PRAGMA busy_timeout = 5000;")
    return conn


def ensure_database_and_tables() -> None:
    """Create the SQLite database file and schema tables if they do not exist yet."""
    db_path = get_db_path()
    key = str(db_path.resolve())
    if key in _INITIALIZED_PATHS and db_path.exists():
        return

    conn = _connect()
    try:
        try:
            conn.execute("PRAGMA journal_mode = WAL;")
        except sqlite3.OperationalError:
            pass
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS users (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              google_sub TEXT NOT NULL UNIQUE,
              email TEXT NOT NULL UNIQUE,
              password_hash TEXT NULL,
              full_name TEXT NOT NULL,
              google_name TEXT NULL,
              picture_url TEXT NULL,
              email_verified INTEGER NOT NULL DEFAULT 1,
              login_count INTEGER NOT NULL DEFAULT 1,
              created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
              last_login_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
            );

            CREATE TABLE IF NOT EXISTS login_events (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              user_id INTEGER NOT NULL,
              email TEXT NOT NULL,
              full_name TEXT NOT NULL,
              ip_address TEXT NULL,
              user_agent TEXT NULL,
              logged_in_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
              FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
            );

            CREATE INDEX IF NOT EXISTS idx_login_events_user ON login_events (user_id);

            CREATE TABLE IF NOT EXISTS consultation_requests (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              user_id INTEGER NULL,
              full_name TEXT NOT NULL,
              work_email TEXT NOT NULL,
              company TEXT NOT NULL,
              role TEXT NOT NULL,
              goal TEXT NOT NULL,
              created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
              FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL
            );

            CREATE INDEX IF NOT EXISTS idx_consultations_user ON consultation_requests (user_id);

            CREATE TABLE IF NOT EXISTS newsletter_subscribers (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              email TEXT NOT NULL UNIQUE,
              subscribed_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
            );
            """
        )
        conn.commit()
        _INITIALIZED_PATHS.add(key)
    finally:
        conn.close()


def test_connection() -> Tuple[bool, str]:
    """Check whether the SQLite database file is accessible and initialized."""
    try:
        ensure_database_and_tables()
        conn = _connect()
        try:
            conn.execute("SELECT 1").fetchone()
        finally:
            conn.close()
        return True, f"Connected to SQLite ({get_db_path().name})."
    except (sqlite3.Error, OSError, ValueError) as exc:
        _INITIALIZED_PATHS.discard(str(get_db_path().resolve()))
        return False, f"SQLite connection failed: {exc}"


def _format_session_user(row: sqlite3.Row) -> Dict[str, Any]:
    return {
        "id": int(row["id"]),
        "email": row["email"],
        "name": row["full_name"],
        "googleName": row["google_name"] or row["full_name"],
        "picture": row["picture_url"] or "",
        "loginCount": int(row["login_count"]),
    }


def _record_login_event(
    conn: sqlite3.Connection,
    row: sqlite3.Row,
    ip_address: Optional[str],
    user_agent: Optional[str],
) -> None:
    conn.execute(
        """
        INSERT INTO login_events (user_id, email, full_name, ip_address, user_agent)
        VALUES (?, ?, ?, ?, ?)
        """,
        (
            row["id"],
            row["email"],
            row["full_name"],
            (ip_address or "")[:64],
            (user_agent or "")[:512],
        ),
    )


def upsert_user(
    google_sub: str,
    email: str,
    full_name: str,
    google_name: Optional[str],
    picture_url: Optional[str],
    email_verified: bool,
    ip_address: Optional[str],
    user_agent: Optional[str],
) -> Dict[str, Any]:
    """Insert or update a Google/Gmail user and record the login event in SQLite."""
    ensure_database_and_tables()
    conn = _connect()
    try:
        existing = conn.execute(
            "SELECT * FROM users WHERE google_sub = ? OR email = ? LIMIT 1",
            (google_sub, email),
        ).fetchone()

        if existing:
            next_sub = google_sub if (email_verified or not existing["email_verified"]) else existing["google_sub"]
            next_verified = 1 if (email_verified or existing["email_verified"]) else 0
            next_google_name = google_name if google_name is not None else existing["google_name"]
            next_picture = picture_url if picture_url is not None else existing["picture_url"]
            conn.execute(
                """
                UPDATE users
                SET google_sub = ?,
                    email = ?,
                    full_name = ?,
                    google_name = ?,
                    picture_url = ?,
                    email_verified = ?,
                    login_count = login_count + 1,
                    last_login_at = datetime('now', 'localtime')
                WHERE id = ?
                """,
                (
                    next_sub,
                    email,
                    full_name,
                    next_google_name,
                    next_picture,
                    next_verified,
                    existing["id"],
                ),
            )
            user_id = int(existing["id"])
        else:
            cur = conn.execute(
                """
                INSERT INTO users (google_sub, email, full_name, google_name, picture_url, email_verified, login_count)
                VALUES (?, ?, ?, ?, ?, ?, 1)
                """,
                (
                    google_sub,
                    email,
                    full_name,
                    google_name,
                    picture_url,
                    1 if email_verified else 0,
                ),
            )
            user_id = int(cur.lastrowid)

        row = conn.execute("SELECT * FROM users WHERE id = ? LIMIT 1", (user_id,)).fetchone()
        if not row:
            raise RuntimeError("User record could not be loaded after SQLite upsert.")

        _record_login_event(conn, row, ip_address, user_agent)
        conn.commit()
        return _format_session_user(row)
    finally:
        conn.close()


def upsert_google_user(*args, **kwargs) -> Dict[str, Any]:
    """Backward-compatible alias for Google OAuth user persistence."""
    return upsert_user(*args, **kwargs)


def register_gmail_password_user(
    email: str,
    full_name: str,
    password_hash: str,
    ip_address: Optional[str],
    user_agent: Optional[str],
) -> Dict[str, Any]:
    """Create a new Gmail + Password user (or add a password to a passwordless row) and log sign-in."""
    ensure_database_and_tables()
    conn = _connect()
    try:
        existing = conn.execute(
            "SELECT * FROM users WHERE email = ? LIMIT 1",
            (email,),
        ).fetchone()

        if existing and existing["password_hash"]:
            raise ValueError("EMAIL_EXISTS")

        if existing:
            conn.execute(
                """
                UPDATE users
                SET full_name = ?,
                    password_hash = ?,
                    login_count = login_count + 1,
                    last_login_at = datetime('now', 'localtime')
                WHERE id = ?
                """,
                (full_name, password_hash, existing["id"]),
            )
            user_id = int(existing["id"])
        else:
            cur = conn.execute(
                """
                INSERT INTO users (google_sub, email, password_hash, full_name, email_verified, login_count)
                VALUES (?, ?, ?, ?, 0, 1)
                """,
                (f"gmail:{email}", email, password_hash, full_name),
            )
            user_id = int(cur.lastrowid)

        row = conn.execute("SELECT * FROM users WHERE id = ? LIMIT 1", (user_id,)).fetchone()
        if not row:
            raise RuntimeError("User record could not be loaded after SQLite registration.")

        _record_login_event(conn, row, ip_address, user_agent)
        conn.commit()
        return _format_session_user(row)
    finally:
        conn.close()


def get_user_auth_by_email(email: str) -> Optional[Dict[str, Any]]:
    """Fetch user authentication record by email for password verification."""
    ensure_database_and_tables()
    conn = _connect()
    try:
        row = conn.execute(
            "SELECT id, email, password_hash, full_name, google_name, picture_url, login_count "
            "FROM users WHERE email = ? LIMIT 1",
            (email,),
        ).fetchone()
        return dict(row) if row else None
    finally:
        conn.close()


def record_password_login(
    user_id: int,
    full_name: Optional[str],
    ip_address: Optional[str],
    user_agent: Optional[str],
) -> Dict[str, Any]:
    """Increment login count, optionally update display name, and record a login event."""
    ensure_database_and_tables()
    conn = _connect()
    try:
        if full_name:
            conn.execute(
                "UPDATE users SET full_name = ?, login_count = login_count + 1, "
                "last_login_at = datetime('now', 'localtime') WHERE id = ?",
                (full_name, user_id),
            )
        else:
            conn.execute(
                "UPDATE users SET login_count = login_count + 1, "
                "last_login_at = datetime('now', 'localtime') WHERE id = ?",
                (user_id,),
            )

        row = conn.execute("SELECT * FROM users WHERE id = ? LIMIT 1", (user_id,)).fetchone()
        if not row:
            raise RuntimeError("User record disappeared during login.")

        _record_login_event(conn, row, ip_address, user_agent)
        conn.commit()
        return _format_session_user(row)
    finally:
        conn.close()


def save_consultation(
    user_id: Optional[int],
    full_name: str,
    work_email: str,
    company: str,
    role: str,
    goal: str,
) -> int:
    """Persist a consultation form submission into SQLite."""
    ensure_database_and_tables()
    conn = _connect()
    try:
        cur = conn.execute(
            """
            INSERT INTO consultation_requests (user_id, full_name, work_email, company, role, goal)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (user_id, full_name, work_email, company, role, goal),
        )
        conn.commit()
        return int(cur.lastrowid)
    finally:
        conn.close()


def save_newsletter(email: str) -> None:
    """Persist a newsletter subscription into SQLite."""
    ensure_database_and_tables()
    conn = _connect()
    try:
        conn.execute(
            """
            INSERT INTO newsletter_subscribers (email)
            VALUES (?)
            ON CONFLICT(email) DO UPDATE SET subscribed_at = datetime('now', 'localtime')
            """,
            (email,),
        )
        conn.commit()
    finally:
        conn.close()


def get_admin_dashboard_data(limit: int = 200) -> Dict[str, Any]:
    """Load summary metrics and recent records across all tables for the Admin Viewer."""
    ensure_database_and_tables()
    conn = _connect()
    try:
        total_users = int(conn.execute("SELECT COUNT(*) FROM users").fetchone()[0])
        total_logins = int(conn.execute("SELECT COUNT(*) FROM login_events").fetchone()[0])
        total_consultations = int(conn.execute("SELECT COUNT(*) FROM consultation_requests").fetchone()[0])
        total_subscribers = int(conn.execute("SELECT COUNT(*) FROM newsletter_subscribers").fetchone()[0])

        users_rows = conn.execute(
            """
            SELECT id, full_name, email, email_verified, (password_hash IS NOT NULL) AS has_password,
                   login_count, created_at, last_login_at
            FROM users
            ORDER BY last_login_at DESC, id DESC
            LIMIT ?
            """,
            (limit,),
        ).fetchall()
        users: List[Dict[str, Any]] = [
            {
                "id": int(r["id"]),
                "fullName": r["full_name"],
                "email": r["email"],
                "emailVerified": bool(r["email_verified"]),
                "hasPassword": bool(r["has_password"]),
                "loginCount": int(r["login_count"]),
                "createdAt": str(r["created_at"] or ""),
                "lastLoginAt": str(r["last_login_at"] or ""),
            }
            for r in users_rows
        ]

        event_rows = conn.execute(
            """
            SELECT id, user_id, full_name, email, ip_address, logged_in_at
            FROM login_events
            ORDER BY logged_in_at DESC, id DESC
            LIMIT ?
            """,
            (limit,),
        ).fetchall()
        login_events: List[Dict[str, Any]] = [
            {
                "id": int(r["id"]),
                "userId": int(r["user_id"]),
                "fullName": r["full_name"],
                "email": r["email"],
                "ipAddress": r["ip_address"] or "-",
                "loggedInAt": str(r["logged_in_at"] or ""),
            }
            for r in event_rows
        ]

        consult_rows = conn.execute(
            """
            SELECT id, full_name, work_email, company, role, goal, created_at
            FROM consultation_requests
            ORDER BY created_at DESC, id DESC
            LIMIT ?
            """,
            (limit,),
        ).fetchall()
        consultations: List[Dict[str, Any]] = [
            {
                "id": int(r["id"]),
                "fullName": r["full_name"],
                "workEmail": r["work_email"],
                "company": r["company"],
                "role": r["role"],
                "goal": r["goal"],
                "createdAt": str(r["created_at"] or ""),
            }
            for r in consult_rows
        ]

        sub_rows = conn.execute(
            """
            SELECT id, email, subscribed_at
            FROM newsletter_subscribers
            ORDER BY subscribed_at DESC, id DESC
            LIMIT ?
            """,
            (limit,),
        ).fetchall()
        subscribers: List[Dict[str, Any]] = [
            {
                "id": int(r["id"]),
                "email": r["email"],
                "subscribedAt": str(r["subscribed_at"] or ""),
            }
            for r in sub_rows
        ]

        return {
            "counts": {
                "users": total_users,
                "loginEvents": total_logins,
                "consultations": total_consultations,
                "subscribers": total_subscribers,
            },
            "users": users,
            "loginEvents": login_events,
            "consultations": consultations,
            "subscribers": subscribers,
        }
    finally:
        conn.close()
