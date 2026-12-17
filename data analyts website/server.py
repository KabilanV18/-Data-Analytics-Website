"""Flask authentication & SQLite-backed web server for Lucent Analytics."""

from __future__ import annotations

import os
import re
from datetime import timedelta
from pathlib import Path
from typing import Optional
from urllib.parse import quote

from dotenv import load_dotenv
from flask import Flask, jsonify, make_response, redirect, request, send_from_directory, session
from google.auth.transport import requests as google_requests
from google.oauth2 import id_token as google_id_token
from werkzeug.middleware.proxy_fix import ProxyFix
from werkzeug.security import check_password_hash, generate_password_hash

import db

BASE_DIR = Path(__file__).resolve().parent
_IS_CLOUD = bool(
    os.getenv("RENDER")
    or os.getenv("RAILWAY_ENVIRONMENT")
    or os.getenv("PYTHONANYWHERE_DOMAIN")
    or os.getenv("VERCEL")
)
load_dotenv(BASE_DIR / ".env", override=not _IS_CLOUD)

GOOGLE_CLIENT_ID_PLACEHOLDER = "YOUR_GOOGLE_CLIENT_ID.apps.googleusercontent.com"

PROTECTED_HTML_FILES = {
    "index.html",
    "services.html",
    "industries.html",
    "case-studies.html",
    "about.html",
    "contact.html",
    "privacy.html",
    "terms.html",
    "admin.html",
}

CLEAN_PAGE_ALIASES = {
    "home": "index.html",
    "services": "services.html",
    "industries": "industries.html",
    "case-studies": "case-studies.html",
    "about": "about.html",
    "contact": "contact.html",
    "privacy": "privacy.html",
    "terms": "terms.html",
    "admin": "admin.html",
}

EMAIL_RE = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]{2,}$")

app = Flask(__name__, static_folder=None)
app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1, x_proto=1, x_host=1, x_port=1)
app.secret_key = os.getenv("FLASK_SECRET_KEY", "dev-change-this-secret-key")
_secure_cookie = os.getenv("SESSION_COOKIE_SECURE", "").strip().lower() in {"1", "true", "yes"} or _IS_CLOUD
app.config.update(
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SAMESITE="Lax",
    SESSION_COOKIE_SECURE=_secure_cookie,
    PERMANENT_SESSION_LIFETIME=timedelta(days=7),
)


def _get_google_client_id() -> str:
    val = os.getenv("GOOGLE_CLIENT_ID", "").strip()
    if not val or val == GOOGLE_CLIENT_ID_PLACEHOLDER:
        return ""
    return val


def _allow_only_gmail() -> bool:
    return os.getenv("ALLOW_ONLY_GMAIL", "false").strip().lower() in {"1", "true", "yes"}


def _get_admin_emails():
    raw = os.getenv("ADMIN_EMAILS", "lucentanalytics@gmail.com")
    emails = {part.strip().lower() for part in raw.split(",") if part.strip()}
    return emails


def _is_admin_user(user) -> bool:
    if not isinstance(user, dict):
        return False
    email = (user.get("email") or "").strip().lower()
    return bool(email and email in _get_admin_emails())


def _is_safe_next_url(target: Optional[str]) -> bool:
    if not target:
        return False
    if not target.startswith("/"):
        return False
    if target.startswith("//") or target.startswith("/\\"):
        return False
    return True


def _get_authenticated_user():
    user = session.get("user")
    if isinstance(user, dict) and user.get("id") and user.get("email"):
        return user
    return None


def _serve_no_cache_html(filename: str):
    resp = make_response(send_from_directory(BASE_DIR, filename))
    resp.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
    resp.headers["Pragma"] = "no-cache"
    return resp


def _redirect_to_login():
    requested = request.full_path if request.query_string else request.path
    requested = requested.rstrip("?") or "/"
    if not _is_safe_next_url(requested) or requested.startswith("/login"):
        requested = "/"
    return redirect(f"/login?next={quote(requested, safe='/?=&')}")


@app.route("/assets/<path:filename>")
def serve_assets(filename: str):
    return send_from_directory(BASE_DIR / "assets", filename)


@app.route("/login")
@app.route("/login.html")
def login_page():
    if _get_authenticated_user():
        next_url = request.args.get("next", "/")
        return redirect(next_url if _is_safe_next_url(next_url) else "/")
    return _serve_no_cache_html("login.html")


@app.route("/")
def root_page():
    if not _get_authenticated_user():
        return _redirect_to_login()
    return _serve_no_cache_html("index.html")


@app.route("/<path:req_path>")
def page_router(req_path: str):
    clean = req_path.strip("/")
    stripped = clean.rstrip(".,);:")
    if stripped != clean and (stripped in PROTECTED_HTML_FILES or stripped in CLEAN_PAGE_ALIASES or stripped == "login"):
        return redirect(f"/{stripped}")

    target_file = None

    if clean in PROTECTED_HTML_FILES:
        target_file = clean
    elif clean in CLEAN_PAGE_ALIASES:
        target_file = CLEAN_PAGE_ALIASES[clean]

    if not target_file:
        return jsonify({"error": "Not found"}), 404

    if not _get_authenticated_user():
        return _redirect_to_login()

    return _serve_no_cache_html(target_file)


@app.get("/api/health")
def api_health():
    db_ok, db_msg = db.test_connection()
    google_id = _get_google_client_id()
    return jsonify(
        {
            "status": "ok",
            "database": "sqlite",
            "googleOAuthConfigured": bool(google_id),
            "dbConfigured": db.is_db_configured(),
            "dbConnected": db_ok,
            "dbMessage": db_msg,
        }
    )


@app.get("/api/auth/config")
def api_auth_config():
    google_id = _get_google_client_id()
    db_ok, db_msg = db.test_connection()
    return jsonify(
        {
            "database": "sqlite",
            "googleClientId": google_id,
            "googleClientIdConfigured": bool(google_id),
            "allowOnlyGmail": _allow_only_gmail(),
            "dbConfigured": db.is_db_configured(),
            "dbConnected": db_ok,
            "dbMessage": db_msg,
        }
    )


@app.get("/api/auth/me")
def api_auth_me():
    user = _get_authenticated_user()
    if not user:
        return jsonify({"authenticated": False, "user": None, "isAdmin": False}), 401
    return jsonify({"authenticated": True, "user": user, "isAdmin": _is_admin_user(user)})


@app.get("/api/admin/records")
def api_admin_records():
    user = _get_authenticated_user()
    if not user:
        return jsonify({"ok": False, "error": "Authentication required."}), 401
    if not _is_admin_user(user):
        return (
            jsonify(
                {
                    "ok": False,
                    "code": "FORBIDDEN",
                    "error": (
                        f"Admin access is restricted. Currently signed in as {user.get('email')}. "
                        "Sign in with an email listed in ADMIN_EMAILS in .env (default: lucentanalytics@gmail.com)."
                    ),
                    "signedInEmail": user.get("email"),
                    "allowedAdmins": sorted(_get_admin_emails()),
                }
            ),
            403,
        )

    try:
        data = db.get_admin_dashboard_data()
    except (db.DatabaseError, OSError, ValueError) as exc:
        return jsonify({"ok": False, "error": f"SQLite query failed: {exc}"}), 503

    return jsonify({"ok": True, "data": data})


def _finish_session(user_record, next_url: Optional[str]):
    session.permanent = True
    session["user"] = user_record

    safe_next = next_url or "/"
    if not _is_safe_next_url(safe_next) or safe_next.startswith("/login"):
        safe_next = "/"

    return jsonify({"ok": True, "user": user_record, "redirectTo": safe_next})


def _validate_gmail(email: str) -> Optional[str]:
    if not EMAIL_RE.match(email):
        return "Please enter a valid Gmail address."
    if not (email.endswith("@gmail.com") or email.endswith("@googlemail.com")):
        return "Please enter a valid @gmail.com email address."
    return None


def _persist_login_and_respond(
    google_sub: str,
    email: str,
    full_name: str,
    google_name: Optional[str],
    picture_url: Optional[str],
    email_verified: bool,
    next_url: Optional[str],
):
    try:
        user_record = db.upsert_user(
            google_sub=google_sub,
            email=email,
            full_name=full_name,
            google_name=google_name,
            picture_url=picture_url,
            email_verified=email_verified,
            ip_address=request.remote_addr,
            user_agent=request.headers.get("User-Agent"),
        )
    except (db.DatabaseError, OSError, ValueError) as exc:
        return (
            jsonify(
                {
                    "ok": False,
                    "error": f"Could not save login to SQLite database: {exc}",
                }
            ),
            503,
        )

    return _finish_session(user_record, next_url)


@app.post("/api/auth/register")
def api_auth_register():
    payload = request.get_json(silent=True) or {}
    full_name = (payload.get("fullName") or payload.get("displayName") or "").strip()[:255]
    email = (payload.get("email") or "").strip().lower()[:320]
    password = payload.get("password") or ""

    if len(full_name) < 2:
        return jsonify({"ok": False, "error": "Please enter your full name (at least 2 characters)."}), 400

    email_err = _validate_gmail(email)
    if email_err:
        return jsonify({"ok": False, "error": email_err}), 400

    if len(password) < 6 or len(password) > 128:
        return jsonify({"ok": False, "error": "Password must be between 6 and 128 characters."}), 400

    try:
        user_record = db.register_gmail_password_user(
            email=email,
            full_name=full_name,
            password_hash=generate_password_hash(password),
            ip_address=request.remote_addr,
            user_agent=request.headers.get("User-Agent"),
        )
    except ValueError as exc:
        if str(exc) == "EMAIL_EXISTS":
            return (
                jsonify(
                    {
                        "ok": False,
                        "code": "EMAIL_EXISTS",
                        "error": "An account with this Gmail already exists. Switch to Log In.",
                    }
                ),
                409,
            )
        return jsonify({"ok": False, "error": f"Registration error: {exc}"}), 400
    except (db.DatabaseError, OSError) as exc:
        return jsonify({"ok": False, "error": f"Could not save user to SQLite database: {exc}"}), 503

    return _finish_session(user_record, payload.get("next"))


@app.post("/api/auth/gmail-login")
def api_auth_gmail_login():
    payload = request.get_json(silent=True) or {}
    email = (payload.get("email") or "").strip().lower()[:320]
    password = payload.get("password") or ""
    preferred_name = (payload.get("fullName") or payload.get("displayName") or "").strip()[:255]

    email_err = _validate_gmail(email)
    if email_err:
        return jsonify({"ok": False, "error": email_err}), 400

    if not password:
        return jsonify({"ok": False, "error": "Please enter your password."}), 400

    try:
        existing = db.get_user_auth_by_email(email)
        if not existing:
            return (
                jsonify(
                    {
                        "ok": False,
                        "code": "USER_NOT_FOUND",
                        "error": "No account found for this Gmail ID. Switch to Create Account to register.",
                    }
                ),
                401,
            )

        stored_hash = existing.get("password_hash")
        if not stored_hash:
            return (
                jsonify(
                    {
                        "ok": False,
                        "code": "PASSWORD_NOT_SET",
                        "error": "No password is set for this Gmail yet. Switch to Create Account to set one.",
                    }
                ),
                401,
            )

        if not check_password_hash(stored_hash, password):
            return (
                jsonify(
                    {
                        "ok": False,
                        "code": "INVALID_PASSWORD",
                        "error": "Incorrect password. Please try again.",
                    }
                ),
                401,
            )

        user_record = db.record_password_login(
            user_id=int(existing["id"]),
            full_name=preferred_name if len(preferred_name) >= 2 else None,
            ip_address=request.remote_addr,
            user_agent=request.headers.get("User-Agent"),
        )
    except (db.DatabaseError, OSError, ValueError) as exc:
        return jsonify({"ok": False, "error": f"SQLite login error: {exc}"}), 503

    return _finish_session(user_record, payload.get("next"))


@app.post("/api/auth/google")
def api_auth_google():
    google_client_id = _get_google_client_id()
    if not google_client_id:
        return (
            jsonify(
                {
                    "ok": False,
                    "error": "Google OAuth is not configured yet. Add your GOOGLE_CLIENT_ID in .env and restart the server.",
                }
            ),
            503,
        )

    payload = request.get_json(silent=True) or {}
    credential = (payload.get("credential") or "").strip()
    preferred_name = (payload.get("displayName") or "").strip()

    if not credential:
        return jsonify({"ok": False, "error": "Missing Google sign-in credential token."}), 400

    try:
        idinfo = google_id_token.verify_oauth2_token(
            credential,
            google_requests.Request(),
            google_client_id,
        )
    except Exception as exc:
        return jsonify({"ok": False, "error": f"Google token verification failed: {exc}"}), 401

    if idinfo.get("iss") not in ("accounts.google.com", "https://accounts.google.com"):
        return jsonify({"ok": False, "error": "Invalid token issuer."}), 401

    email = (idinfo.get("email") or "").strip().lower()
    email_verified = bool(idinfo.get("email_verified"))
    google_sub = (idinfo.get("sub") or "").strip()
    google_name = (idinfo.get("name") or "").strip()
    picture = (idinfo.get("picture") or "").strip()

    if not email or not google_sub:
        return jsonify({"ok": False, "error": "Google account did not return an email address."}), 400

    if not email_verified:
        return jsonify({"ok": False, "error": "Please sign in with a verified Google account."}), 403

    if _allow_only_gmail() and not (email.endswith("@gmail.com") or email.endswith("@googlemail.com")):
        return (
            jsonify(
                {
                    "ok": False,
                    "error": "Only @gmail.com accounts are permitted for entry.",
                }
            ),
            403,
        )

    full_name = (preferred_name or google_name or email.split("@")[0])[:255]

    return _persist_login_and_respond(
        google_sub=google_sub,
        email=email,
        full_name=full_name,
        google_name=google_name or None,
        picture_url=picture or None,
        email_verified=email_verified,
        next_url=payload.get("next"),
    )


@app.post("/api/auth/logout")
def api_auth_logout():
    session.clear()
    return jsonify({"ok": True, "redirectTo": "/login"})


@app.post("/api/consultations")
def api_consultations():
    user = _get_authenticated_user()
    if not user:
        return jsonify({"ok": False, "error": "Authentication required."}), 401

    payload = request.get_json(silent=True) or {}
    full_name = (payload.get("fullName") or "").strip()
    work_email = (payload.get("workEmail") or "").strip().lower()
    company = (payload.get("company") or "").strip()
    role = (payload.get("role") or "").strip()
    goal = (payload.get("goal") or "").strip()

    if len(full_name) < 2:
        return jsonify({"ok": False, "error": "Please enter your full name."}), 400
    if not EMAIL_RE.match(work_email):
        return jsonify({"ok": False, "error": "Please enter a valid work email address."}), 400
    if len(company) < 2:
        return jsonify({"ok": False, "error": "Please enter your company name."}), 400
    if not role:
        return jsonify({"ok": False, "error": "Please select your role."}), 400
    if len(goal) < 10:
        return jsonify({"ok": False, "error": "Please describe what you would like to improve (min 10 chars)."}), 400

    try:
        record_id = db.save_consultation(user["id"], full_name, work_email, company, role, goal)
    except (db.DatabaseError, OSError, ValueError) as exc:
        return jsonify({"ok": False, "error": f"Database error: {exc}"}), 503

    return jsonify({"ok": True, "id": record_id})


@app.post("/api/newsletter")
def api_newsletter():
    user = _get_authenticated_user()
    if not user:
        return jsonify({"ok": False, "error": "Authentication required."}), 401

    payload = request.get_json(silent=True) or {}
    email = (payload.get("email") or "").strip().lower()

    if not EMAIL_RE.match(email):
        return jsonify({"ok": False, "error": "Please enter a valid email address."}), 400

    try:
        db.save_newsletter(email)
    except (db.DatabaseError, OSError, ValueError) as exc:
        return jsonify({"ok": False, "error": f"Database error: {exc}"}), 503

    return jsonify({"ok": True})


if __name__ == "__main__":
    host = os.getenv("HOST", "127.0.0.1").strip() or "127.0.0.1"
    port = int(os.getenv("PORT", "3000"))
    app.run(host=host, port=port, debug=False)
