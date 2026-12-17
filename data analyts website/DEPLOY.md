# Deploying Lucent Analytics Online (Flask + SQLite)

With **SQLite** (`data/lucent_analytics.db`), no separate MySQL server is required—Python creates and manages the database file automatically.

---

## Option A — PythonAnywhere (Best Free Hosting for Flask + Persistent SQLite)

PythonAnywhere provides a persistent filesystem on its free plan, so your SQLite database file (`data/lucent_analytics.db`) stays saved permanently across restarts:

1. Sign up at [pythonanywhere.com](https://www.pythonanywhere.com/) and upload your project files (or `lucent-analytics-flask-sqlite.zip` unzipped into `/home/yourusername/lucent-analytics`).
2. Open a **Bash** console and install dependencies:
   ```bash
   cd ~/lucent-analytics
   pip install -r requirements.txt
   ```
3. Create `.env` inside `~/lucent-analytics`:
   ```env
   FLASK_SECRET_KEY=your-long-random-secret-string
   SQLITE_DB_PATH=data/lucent_analytics.db
   ADMIN_EMAILS=lucentanalytics@gmail.com,kabilanvellaiyan@gmail.com
   ```
4. In the **Web** tab → **Add a new web app → Manual configuration (Python 3.10+)** → open the **WSGI configuration file** and set:
   ```python
   import sys
   sys.path.insert(0, '/home/yourusername/lucent-analytics')
   from server import app as application
   ```
5. Click **Reload** — your public `https://yourusername.pythonanywhere.com` URL is live for everyone.

---

## Option B — Railway / Render (with Persistent Volume)

1. Push the project to **GitHub** (without `.env`, `.venv/`, or `data/`).
2. Create a Web Service from GitHub (`pip install -r requirements.txt`, `gunicorn server:app --bind 0.0.0.0:$PORT --workers 2 --threads 4 --timeout 60`, health check `/api/health`).
3. Mount a persistent volume (e.g., at `/app/data`) and set `SQLITE_DB_PATH=/app/data/lucent_analytics.db`, `FLASK_SECRET_KEY`, and `ADMIN_EMAILS`.
   > **Note:** Without a persistent volume on Railway/Render, redeploys overwrite ephemeral local files (`data/lucent_analytics.db`). For persistent SQLite without paid volumes, use **Option A (PythonAnywhere)**.
